// Drift dashboard API.
//   GET                      numbers for drift.html, plus the pipeline strip
//   GET ?export=rejected     CSV of photo reads a person rejected (the labelled set for retraining)
//   POST {action}            drain | drill | clear-drill | seed (draws the synthetic baseline again, up to yesterday)
import { checksSince, asksSince, insertMany, deleteByStation, countByStation, dbMode } from '../lib/db.js';
import { computeDrift, syntheticBaseline, drillRows, isPhoto } from '../lib/drift.js';
import { kafkaEnabled, lastPublish } from '../lib/events.js';
import { elasticEnabled, pipelineStats } from '../lib/search.js';
import { drain } from '../lib/consumer.js';
import { body, send } from '../lib/http.js';

export const config = { maxDuration: 20 };
const DAYS = 15;

async function seed({ replace = false } = {}) {
  if (await countByStation('checks', 'seed')) {
    if (!replace) return { seeded: false };
    await deleteByStation('checks', 'seed');
    await deleteByStation('asks', 'seed');
  }
  const { checks, asks } = syntheticBaseline();
  await insertMany('checks', checks);
  await insertMany('asks', asks);
  return { seeded: true, checks: checks.length, asks: asks.length };
}

let lastDrainAt = 0, lastDrain = null;

async function pipeline() {
  const p = { kafka: kafkaEnabled() ? 'on' : 'off', search: elasticEnabled() ? 'elasticsearch' : 'supabase',
    lastPublish: kafkaEnabled() ? lastPublish : null, lastDrain };
  if (elasticEnabled()) {
    try { p.elastic = await pipelineStats(); } catch (e) { p.elasticError = String(e.message).slice(0, 160); }
  }
  return p;
}

const csvCell = v => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

export default async function handler(req, res) {
  try {
    const since = new Date(Date.now() - DAYS * 86_400_000).toISOString();
    if (req.method === 'GET') {
      // Memory mode forgets on restart, so it draws the baseline itself. Supabase is seeded once, on purpose.
      if (dbMode === 'memory' && process.env.DRIFT_AUTO_SEED !== 'false') await seed();
      const checks = await checksSince(since);
      if (req.query?.export === 'rejected') {
        const rows = checks.filter(c => isPhoto(c) && c.review_status === 'rejected');
        const cols = ['id', 'created_at', 'station', 'order_id', 'step', 'source', 'model', 'raw_text', 'scanned_code', 'expected_code', 'confidence', 'reviewed_by'];
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', 'attachment; filename="rejected-reads.csv"');
        return res.status(200).send([cols.join(','), ...rows.map(r => cols.map(c => csvCell(r[c])).join(','))].join('\n'));
      }
      const asks = await asksSince(since);
      return send(res, 200, { dbMode, generatedAt: new Date().toISOString(), ...computeDrift(checks, asks), pipeline: await pipeline() });
    }
    if (req.method === 'POST') {
      const b = await body(req);
      if (b.action === 'drain') {
        if (Date.now() - lastDrainAt < 10_000 && lastDrain) return send(res, 200, { ...lastDrain, cached: true });
        lastDrainAt = Date.now();
        lastDrain = { ...(await drain({ maxMs: 8000 })), at: new Date().toISOString() };
        return send(res, 200, lastDrain);
      }
      if (b.action === 'drill') {
        if (await countByStation('checks', 'drill')) return send(res, 200, { ok: true, already: true });
        return send(res, 200, { ok: true, inserted: await insertMany('checks', drillRows()) });
      }
      if (b.action === 'clear-drill') return send(res, 200, { ok: true, removed: await deleteByStation('checks', 'drill') });
      if (b.action === 'seed') return send(res, 200, { ok: true, ...(await seed({ replace: true })) });
      return send(res, 400, { error: 'action must be drain, drill, clear-drill or seed' });
    }
    send(res, 405, { error: 'GET or POST' });
  } catch (e) {
    console.error(e);
    send(res, 500, { error: 'drift failed', detail: String(e.message || e).slice(0, 200) });
  }
}
