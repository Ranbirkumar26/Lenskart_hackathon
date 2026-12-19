// Trace a box after it has shipped. Pure functions: check rows in, a story of the box out.
// Used when a customer gets the wrong or a defective pair: who packed it, when, what was verified,
// and the most likely point where the check let it through.
import { CATALOG } from './catalog.js';

export const DEFECTS = {
  wrong_lens: { label: 'Wrong lens or power', step: 'lens' },
  wrong_frame: { label: 'Wrong frame', step: 'frame' },
  missing_item: { label: 'Item missing from box', step: null },
  damaged: { label: 'Damaged in the box', step: null },
  other: { label: 'Other', step: null },
};

const name = code => CATALOG[code]?.name || (/^ORD-/.test(code || '') ? 'Order slip' : code || 'unknown item');
const isPhotoRead = s => (s || '').startsWith('AI') || (s || '').includes('OCR');
const isPass = r => r.verdict === 'pass' || (r.review_status === 'approved' && r.provisional_verdict === 'pass');
const isMatch = r => ['next', 'pass'].includes(r.verdict) || (r.review_status === 'approved' && ['next', 'pass'].includes(r.provisional_verdict));

// Rows for one order, any order of arrival. Escape reports are kept apart from the packing history.
export function buildTrace(orderId, rows) {
  const all = [...rows].sort((a, b) => (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : (a.id || 0) - (b.id || 0)));
  const escapes = all.filter(r => r.verdict === 'escaped');
  const history = all.filter(r => r.verdict !== 'escaped');

  // A pack attempt starts at each slip scan and ends at a pass or a restart.
  const attempts = [];
  let cur = null;
  for (const r of history) {
    if (r.step === 'slip' && r.verdict === 'start') { cur = { rows: [r] }; attempts.push(cur); continue; }
    if (!cur) { cur = { rows: [] }; attempts.push(cur); }
    cur.rows.push(r);
    if (r.verdict === 'restart' || isPass(r)) cur = null;
  }
  const passed = attempts.filter(a => a.rows.some(isPass));
  const sealed = passed[passed.length - 1] || null;   // the attempt that ended with "Pack it"
  const passRow = sealed ? sealed.rows.find(isPass) : null;

  // Evidence comes from the sealed attempt, or from the last attempt if the order never passed.
  const basis = sealed || attempts[attempts.length - 1] || null;
  const verified = {};
  for (const step of ['slip', 'frame', 'lens']) {
    const src = basis ? basis.rows : [];
    const r = [...src].reverse().find(x => x.step === step && (step === 'slip' ? x.verdict === 'start' : isMatch(x)));
    verified[step] = r ? { code: r.scanned_code, name: name(r.scanned_code), source: r.source, confidence: r.confidence,
      at: r.created_at, review: r.review_status || null, reviewedBy: r.reviewed_by || null } : null;
  }

  const flags = [];
  if (!history.length) {
    flags.push({ kind: 'no_record', step: null, rank: 0, title: 'No check on record',
      detail: `Order ${orderId} was never scanned at a packing station. It was packed outside the check, or the station was offline and never synced.` });
  } else if (!sealed) {
    const last = history[history.length - 1];
    flags.push({ kind: 'skipped', step: null, rank: 0, title: 'Box left without a full check',
      detail: (last.verdict === 'restart'
        ? `The packer restarted the order at the ${last.step} step at ${hhmm(last.created_at)} and never finished it.`
        : `The last scan was the ${last.step} at ${hhmm(last.created_at)} (${last.verdict.replace('_', ' ')}).`) +
        ' Frame and lens never both matched, so the station never said "Pack it".' });
  }
  if (basis) {
    for (const r of basis.rows) {
      if (r.review_status === 'approved' && (r.step === 'frame' || r.step === 'lens')) {
        flags.push({ kind: 'hitl', step: r.step, rank: 1, at: r.created_at, title: `${cap(r.step)} read from a photo and approved by a supervisor`,
          detail: `${r.source || 'The AI'} read "${r.raw_text || ''}" as ${r.scanned_code} at ${Math.round((r.confidence || 0) * 100)}% sure. ${r.reviewed_by || 'A supervisor'} approved it at ${hhmm(r.reviewed_at || r.created_at)}. If the packet said something else, this is where it slipped through.` });
      }
    }
    for (const step of ['frame', 'lens']) {
      const v = verified[step];
      if (!v || v.review) continue;
      if (v.source === 'manual entry') flags.push({ kind: 'manual', step, rank: 2, at: v.at, title: `${cap(step)} code typed in by hand`,
        detail: `Nobody scanned the ${step} label. The code ${v.code} was typed in Settings at ${hhmm(v.at)}, so the station only checked what was typed.` });
      else if (isPhotoRead(v.source)) flags.push({ kind: 'photo', step, rank: 3, at: v.at, title: `${cap(step)} read from a photo, not a barcode`,
        detail: `${v.source} read ${v.code} at ${Math.round((v.confidence || 0) * 100)}% sure. No person checked it.` });
    }
    for (const r of basis.rows.filter(x => x.verdict === 'fail')) {
      flags.push({ kind: 'swap', step: r.step, rank: 4, at: r.created_at, title: `Wrong ${r.step} caught, then swapped`,
        detail: `At ${hhmm(r.created_at)} the station stopped ${r.scanned_code} (${name(r.scanned_code)}). ${sealed ? 'The right one was scanned after. Check' : 'Check'} the wrong packet did not go into the box as well.` });
    }
    const restarts = attempts.filter(a => a !== basis && !a.rows.some(isPass)).length;
    if (restarts) flags.push({ kind: 'restart', step: null, rank: 5, title: `Order started ${restarts + 1} times`,
      detail: `${restarts} earlier attempt${restarts > 1 ? 's were' : ' was'} abandoned before a pass. Items from an abandoned attempt can end up in the wrong box.` });
    if (passed.length > 1) flags.push({ kind: 'repacked', step: null, rank: 5, title: `Passed ${passed.length} times`,
      detail: 'The same order passed more than once. Two boxes may exist for one order.' });
  }
  flags.sort((a, b) => a.rank - b.rank);

  return {
    orderId, found: history.length > 0, packed: !!sealed,
    packer: passRow?.packer || [...history].reverse().find(r => r.packer)?.packer || null,
    station: passRow?.station || history[0]?.station || null,
    packedAt: passRow ? (passRow.reviewed_at && passRow.review_status === 'approved' ? passRow.reviewed_at : passRow.created_at) : null,
    verified, flags, attempts: attempts.length,
    timeline: history.map(r => ({ id: r.id, at: r.created_at, step: r.step, verdict: r.verdict, code: r.scanned_code,
      expected: r.expected_code, source: r.source, confidence: r.confidence, review: r.review_status, packer: r.packer || null })),
    escapes: escapes.map(r => ({ id: r.id, at: r.created_at, defect: r.scanned_code, cause: r.provisional_verdict, message: r.message, note: r.raw_text, by: r.reviewed_by })),
  };
}

// The single most likely failure point for a reported defect. Prefers a flag on the step the defect is about.
export function likelyCause(trace, defectKey) {
  const d = DEFECTS[defectKey] || DEFECTS.other;
  const onStep = trace.flags.find(f => f.rank === 0 || (d.step && f.step === d.step));
  const pick = onStep || (d.step ? null : trace.flags[0]);
  if (pick) return pick;
  if (d.step && trace.packed) {
    return { kind: 'after_pack', step: d.step, rank: 6, title: `${cap(d.step)} passed a barcode check`,
      detail: `The ${d.step} scanned as ${trace.verified[d.step]?.code} by barcode and matched the slip. The fault is likely after packing (box label, dispatch mix-up) or the packet itself was mislabelled at source.` };
  }
  return { kind: 'after_pack', step: null, rank: 6, title: 'Every check passed',
    detail: 'Frame and lens matched the slip by barcode. Look after packing: box label, dispatch scan, or transit damage.' };
}

function hhmm(iso) {
  if (!iso) return '?';
  return new Date(iso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' });
}
const cap = s => (s ? s[0].toUpperCase() + s.slice(1) : '');
