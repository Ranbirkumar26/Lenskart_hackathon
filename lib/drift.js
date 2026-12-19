// Drift dashboard maths, the synthetic baseline and the drift drill.
// One code path for Supabase and memory mode: rows come in, numbers go out.
import { CATALOG } from './catalog.js';

export const DRIFT_THRESHOLD = 0.2;   // same rule as the supervisor page
export const MIN_REVIEWS = 3;
export const SURE = 0.85;             // eval agent threshold: below this a person checks the read
const DAY_MS = 86_400_000;
const IST_MS = 5.5 * 3_600_000;

export const isPhoto = c => (c.source || '').startsWith('AI') || (c.source || '').includes('OCR');
export const isReviewed = c => c.review_status === 'approved' || c.review_status === 'rejected';
export function readerOf(c) {
  const s = c.source || '';
  if (s.includes('bedrock')) return 'Bedrock Claude';
  if (s.includes('claude')) return 'Claude API';
  if (s.includes('openai')) return 'OpenAI';
  if (s.includes('gemini')) return 'Gemini';
  if (s.includes('OCR')) return 'Phone OCR';
  return 'Barcode';
}
const istDay = iso => new Date(new Date(iso).getTime() + IST_MS).toISOString().slice(0, 10);
const median = xs => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2); };
const rate = (n, d) => (d ? n / d : null);

function rejectStats(rows) {
  const photo = rows.filter(isPhoto);
  const reviewed = photo.filter(isReviewed);
  const rejected = reviewed.filter(c => c.review_status === 'rejected').length;
  const sure = photo.filter(c => (c.confidence ?? 0) >= SURE).length;
  return { photoReads: photo.length, reviewed: reviewed.length, rejected, rejectRate: rate(rejected, reviewed.length),
    sureShare: rate(sure, photo.length) };
}

export function computeDrift(checks, asks, now = Date.now()) {
  const since24 = new Date(now - DAY_MS).toISOString();
  const baseline = checks.filter(c => c.station === 'seed');
  const live = checks.filter(c => c.station !== 'seed' && c.created_at >= since24);
  const b = rejectStats(baseline), l = rejectStats(live);

  // Daily AI read rejection rate, IST days, oldest first. Today is the live day.
  const today = istDay(new Date(now).toISOString());
  const days = [];
  for (let i = 14; i >= 0; i--) days.push(istDay(new Date(now - i * DAY_MS).toISOString()));
  const byDay = Object.fromEntries(days.map(d => [d, []]));
  for (const c of checks) { const d = istDay(c.created_at); if (byDay[d]) byDay[d].push(c); }
  // Single days are small samples, so each point also carries a rolling 3-day rate.
  const daily = days.map((d, i) => {
    const win = days.slice(Math.max(0, i - 2), i + 1).flatMap(x => byDay[x].filter(c => c.station === 'seed' || d === today));
    const roll = rejectStats(d === today ? byDay[d] : win);
    return { day: d, today: d === today, ...rejectStats(byDay[d]), rolling3: roll.rejectRate };
  });

  // Readers side by side.
  const readers = ['Bedrock Claude', 'Claude API', 'OpenAI', 'Gemini', 'Phone OCR', 'Barcode'].map(name => {
    const bs = rejectStats(baseline.filter(c => readerOf(c) === name));
    const ls = rejectStats(live.filter(c => readerOf(c) === name));
    const lat = checks.filter(c => readerOf(c) === name && c.latency_ms != null).map(c => c.latency_ms);
    const reads = checks.filter(c => readerOf(c) === name && c.step !== 'slip' && c.step !== 'escape' && c.verdict !== 'restart').length;
    return { name, reads, baselineRejectRate: bs.rejectRate, liveRejectRate: ls.rejectRate, liveReviewed: ls.reviewed,
      medianLatencyMs: median(lat) };
  });

  // Which item gets packed in place of which.
  const pairCount = {};
  for (const c of checks) {
    if (c.verdict !== 'fail' || !c.expected_code || !c.scanned_code) continue;
    const k = `${c.expected_code}>${c.scanned_code}`;
    pairCount[k] = (pairCount[k] || 0) + 1;
  }
  const pairs = Object.entries(pairCount).sort((x, y) => y[1] - x[1]).slice(0, 6).map(([k, n]) => {
    const [expected, scanned] = k.split('>');
    return { expected, scanned, expectedName: CATALOG[expected]?.name || expected, scannedName: CATALOG[scanned]?.name || scanned, count: n };
  });

  // Help bot health by language.
  const bAsks = asks.filter(a => a.station === 'seed'), lAsks = asks.filter(a => a.station !== 'seed' && a.created_at >= since24);
  const bot = ['en', 'hi', 'kn'].map(lang => {
    const bb = bAsks.filter(a => a.lang === lang), ll = lAsks.filter(a => a.lang === lang);
    return { lang, baselineQuestions: bb.length, baselineRefusalRate: rate(bb.filter(a => a.refused).length, bb.length),
      liveQuestions: ll.length, liveRefusalRate: rate(ll.filter(a => a.refused).length, ll.length),
      liveUngrounded: ll.filter(a => !a.grounded && !a.refused).length };
  });

  // Boxes that got past the check and were reported by a customer (all 15 days, real rows only).
  const esc = checks.filter(c => c.verdict === 'escaped' && c.station !== 'seed' && c.station !== 'drill');
  const escCause = {};
  for (const c of esc) escCause[c.provisional_verdict || 'unknown'] = (escCause[c.provisional_verdict || 'unknown'] || 0) + 1;
  const escapes = { count: esc.length, byCause: escCause };

  const alert = l.reviewed >= MIN_REVIEWS && l.rejectRate > DRIFT_THRESHOLD;
  const certaintyShift = b.sureShare != null && l.sureShare != null && l.photoReads >= 5 ? l.sureShare - b.sureShare : null;
  return {
    threshold: DRIFT_THRESHOLD, minReviews: MIN_REVIEWS,
    baseline: { ...b, rows: baseline.length, synthetic: true },
    live: { ...l, rows: live.length, drillRows: live.filter(c => c.station === 'drill').length },
    alert, certaintyShift, certaintyAlert: certaintyShift != null && certaintyShift < -0.15,
    daily, readers, pairs, bot, escapes,
  };
}

// ---------- synthetic baseline ----------
// Deterministic, so a re-seed draws the same history. Every row has station 'seed' and order ids
// ORD-5xxx, so it can never be mistaken for a demo order or reach the help bot.
function prng(seed) {
  return () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const FRAMES = Object.keys(CATALOG).filter(k => CATALOG[k].kind === 'frame');
const LENSES = Object.keys(CATALOG).filter(k => CATALOG[k].kind === 'lens');
// The mix-ups SOP-03 describes, weighted: look-alike Blue Cut powers first.
const CONFUSE = {
  'LNS-BLU-125': [['LNS-BLU-175', 8], ['LNS-AR-075', 1]], 'LNS-BLU-175': [['LNS-BLU-125', 7], ['LNS-PRG-200', 1]],
  'LNS-PRG-200': [['LNS-BLU-175', 2], ['LNS-AR-075', 1]], 'LNS-AR-075': [['LNS-BLU-125', 1]],
  'FRM-E14567-BLK': [['FRM-K0931-BLU', 1]], 'FRM-S2210-GLD': [['FRM-E14567-BLK', 1]], 'FRM-K0931-BLU': [['FRM-E14567-BLK', 1]],
};
// Look-alike Blue Cut packets get swapped most (SOP-03).
const FAIL_RATE = { 'LNS-BLU-125': 0.08, 'LNS-BLU-175': 0.08, 'LNS-PRG-200': 0.03, 'LNS-AR-075': 0.02 };
const READERS = [
  { source: 'AI (openai)', model: 'gpt-6-luna', w: 0.5, exact: 0.72, reject: 0.04, lat: [1400, 3200] },
  { source: 'AI (gemini)', model: 'gemini-flash-latest', w: 0.25, exact: 0.66, reject: 0.06, lat: [1100, 2800] },
  { source: 'phone OCR', model: 'tesseract', w: 0.25, exact: 0.5, reject: 0.13, lat: [40, 160] },
];

export function syntheticBaseline(now = Date.now(), { days = 14, ordersPerDay = 60, asksPerDay = 10 } = {}) {
  const r = prng(20261219);
  const pick = (arr) => arr[Math.floor(r() * arr.length)];
  const weighted = (pairs) => { let x = r() * pairs.reduce((n, p) => n + p[1], 0); for (const [v, w] of pairs) { if ((x -= w) <= 0) return v; } return pairs[0][0]; };
  const between = ([a, b]) => Math.round(a + r() * (b - a));
  const checks = [], asks = [];
  const startToday = Math.floor((now + IST_MS) / DAY_MS) * DAY_MS - IST_MS; // 00:00 IST today
  let ord = 5000;
  for (let d = days; d >= 1; d--) {
    const dayStart = startToday - d * DAY_MS;
    for (let o = 0; o < ordersPerDay; o++) {
      const orderId = `ORD-${++ord}`;
      const want = { frame: pick(FRAMES), lens: pick(LENSES) };
      let t = dayStart + (9 + r() * 10) * 3_600_000; // 9 AM to 7 PM IST
      const at = () => new Date(t += 4000 + r() * 20000).toISOString();
      checks.push({ created_at: at(), station: 'seed', order_id: orderId, step: 'slip', scanned_code: orderId, source: 'barcode',
        confidence: 1, verdict: 'start', message: 'synthetic baseline', latency_ms: between([60, 250]) });
      for (const step of ['frame', 'lens']) {
        let scanned = want[step];
        if (r() < (FAIL_RATE[want[step]] ?? 0.005)) {
          scanned = weighted(CONFUSE[want[step]]);
          checks.push({ created_at: at(), station: 'seed', order_id: orderId, step, scanned_code: scanned, expected_code: want[step],
            source: 'barcode', confidence: 1, verdict: 'fail', message: 'synthetic baseline', latency_ms: between([60, 250]) });
          scanned = want[step]; // swapped and rescanned
        }
        const base = { created_at: at(), station: 'seed', order_id: orderId, step, scanned_code: scanned, expected_code: want[step],
          verdict: step === 'lens' ? 'pass' : 'next', message: 'synthetic baseline' };
        if (step === 'lens' && r() < 0.35) {
          const rd = weighted(READERS.map(x => [x, x.w]));
          const exact = r() < rd.exact;
          const row = { ...base, source: rd.source, model: rd.model, latency_ms: between(rd.lat),
            confidence: rd.source.startsWith('AI') ? (exact ? 0.95 : 0.6) : (exact ? 0.88 : 0.55) };
          if (!exact) {
            const rejected = r() < rd.reject;
            Object.assign(row, { review_status: rejected ? 'rejected' : 'approved', verdict: rejected ? 'rejected_read' : base.verdict,
              provisional_verdict: base.verdict, reviewed_by: 'supervisor', reviewed_at: new Date(t + 30000).toISOString() });
          }
          checks.push(row);
        } else {
          checks.push({ ...base, source: 'barcode', confidence: 1, latency_ms: between([60, 250]) });
        }
      }
    }
    for (let a = 0; a < asksPerDay; a++) {
      const lang = weighted([['en', 5], ['hi', 3], ['kn', 2]]);
      const refused = r() < ({ en: 0.06, hi: 0.08, kn: 0.12 })[lang];
      asks.push({ created_at: new Date(dayStart + (9 + r() * 10) * 3_600_000).toISOString(), station: 'seed',
        question_en: 'synthetic baseline question', lang, refused, grounded: !refused, backend: 'supabase',
        provider: r() < 0.7 ? 'openai' : 'gemini', latency_ms: between([1800, 5200]) });
    }
  }
  return { checks, asks };
}

// The drill makes the alert fire on purpose, on stage: six unsure photo reads, four rejected.
export function drillRows(now = Date.now()) {
  return Array.from({ length: 6 }, (_, i) => {
    const rejected = i % 3 !== 0;
    return { created_at: new Date(now - (6 - i) * 20000).toISOString(), station: 'drill', order_id: `DRILL-${i + 1}`, step: 'lens',
      scanned_code: 'LNS-BLU-125', expected_code: 'LNS-BLU-125', raw_text: 'LNS-BLU-I25', source: i % 2 ? 'AI (gemini)' : 'AI (openai)',
      model: i % 2 ? 'gemini-flash-latest' : 'gpt-6-luna', confidence: 0.6, latency_ms: 2600 + i * 150,
      verdict: rejected ? 'rejected_read' : 'pass', provisional_verdict: 'pass', review_status: rejected ? 'rejected' : 'approved',
      reviewed_by: 'drift drill', reviewed_at: new Date(now - (6 - i) * 20000 + 5000).toISOString(),
      message: 'Drift drill: glare on the lens packet, AI read 1 as I.' };
  });
}
