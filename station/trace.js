// Trace a box after it has shipped.
//   GET  ?order=ORD-1042                 who packed it, when, what was verified, risk flags, past reports
//   GET  (no order)                      escaped-defect count and causes, for the supervisor tally
//   POST {action:'report', orderId, defect, note, reporter}   log an escaped defect with its likely cause
//   POST {action:'restart', orderId, step, packer, station}   station logs a packer restarting an order
import { listChecks, insertCheck, dbMode } from '../lib/db.js';
import { buildTrace, likelyCause, DEFECTS } from '../lib/trace.js';
import { body, send, background } from '../lib/http.js';
import { publish, checkEvent, TOPICS } from '../lib/events.js';

const EXCLUDE = ['seed', 'drill'];
const clean = (v, n = 40) => (v == null ? '' : String(v).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n));

export function normOrder(v) {
  const s = clean(v, 20).toUpperCase().replace(/\s+/g, '');
  if (/^\d{3,6}$/.test(s)) return 'ORD-' + s;
  if (/^ORD-?\d{3,6}$/.test(s)) return s.replace(/^ORD-?/, 'ORD-');
  return null;
}

async function traceOf(orderId) {
  const rows = await listChecks({ orderIds: [orderId], limit: 300, excludeStations: EXCLUDE });
  return buildTrace(orderId, rows);
}

async function escapeSummary() {
  const rows = await listChecks({ verdict: 'escaped', limit: 200, excludeStations: EXCLUDE });
  const byCause = {};
  for (const r of rows) byCause[r.provisional_verdict || 'unknown'] = (byCause[r.provisional_verdict || 'unknown'] || 0) + 1;
  return { escaped: rows.length, orders: new Set(rows.map(r => r.order_id)).size, byCause,
    recent: rows.slice(0, 5).map(r => ({ orderId: r.order_id, at: r.created_at, defect: r.scanned_code, cause: r.provisional_verdict, packer: r.packer || null })) };
}

export default async function handler(req, res) {
  try {
    if (req.method === 'GET') {
      if (!req.query?.order) return send(res, 200, { dbMode, defects: DEFECTS, ...(await escapeSummary()) });
      const orderId = normOrder(req.query.order);
      if (!orderId) return send(res, 400, { error: 'Order ids look like ORD-1042' });
      return send(res, 200, { dbMode, ...(await traceOf(orderId)) });
    }
    if (req.method === 'POST') {
      const b = await body(req);
      const orderId = normOrder(b.orderId);
      if (!orderId) return send(res, 400, { error: 'Order ids look like ORD-1042' });

      if (b.action === 'restart') {
        const step = ['frame', 'lens'].includes(b.step) ? b.step : null;
        if (!step) return send(res, 400, { error: 'restart only counts mid-order (frame or lens step)' });
        const row = await insertCheck({ station: clean(b.station) || 'lab-1', order_id: orderId, step, verdict: 'restart',
          source: 'packer', message: `Packer restarted the order at the ${step} step.`, ...(b.packer ? { packer: clean(b.packer) } : {}) });
        background(publish(TOPICS.checks, checkEvent(row)));
        return send(res, 200, { ok: true, id: row.id });
      }

      if (b.action === 'report') {
        const defect = DEFECTS[b.defect] ? b.defect : 'other';
        const trace = await traceOf(orderId);
        const cause = likelyCause(trace, defect);
        const row = await insertCheck({
          station: trace.station || 'lab-1', order_id: orderId, step: 'escape', verdict: 'escaped',
          scanned_code: defect, provisional_verdict: cause.kind, source: 'customer report',
          message: `${DEFECTS[defect].label}. Likely cause: ${cause.title}.`, raw_text: clean(b.note, 300) || null,
          reviewed_by: clean(b.reporter) || 'supervisor', reviewed_at: new Date().toISOString(),
          ...(trace.packer ? { packer: trace.packer } : {}),
        });
        background(publish(TOPICS.reviews, checkEvent(row, { type: 'escape' })));
        return send(res, 200, { report: { id: row.id, defect, defectLabel: DEFECTS[defect].label, cause },
          trace: await traceOf(orderId), summary: await escapeSummary() });
      }
      return send(res, 400, { error: 'action must be report or restart' });
    }
    send(res, 405, { error: 'GET or POST' });
  } catch (e) { console.error(e); send(res, 500, { error: 'trace failed', detail: String(e.message || e).slice(0, 200) }); }
}
