// Kafka drain consumer. Vercel functions can't hold a long-lived consumer, so this reads for a few
// seconds, writes what it got to Elasticsearch, commits, and exits. The drift page calls it every 15 s
// while it is open. Offsets are committed only after Elasticsearch accepts the batch, and every
// document id is the row id, so a replay never double counts.
import { client, kafkaEnabled, TOPICS } from './events.js';
import { bulk, ensureIndexes, elasticEnabled, INDEX } from './search.js';

const GROUP = () => process.env.KAFKA_GROUP || 'packing-check-es';
const TOPIC_LIST = Object.values(TOPICS);
const MERGE = "boolean keep = ctx._source.reviewed_at != null && params.doc.reviewed_at == null; " +
  "for (def e : params.doc.entrySet()) { " +
  "if (keep && ['review_status','verdict','reviewed_by','reviewed_at'].contains(e.getKey())) { continue; } " +
  "ctx._source[e.getKey()] = e.getValue(); }";

function toBulkLines(topic, value) {
  let ev;
  try { ev = JSON.parse(value); } catch { return []; }
  if (!ev || ev.id == null) return [];
  const indexed_at = new Date().toISOString();
  if (topic === TOPICS.asks) {
    return [JSON.stringify({ index: { _index: INDEX.asks, _id: String(ev.id) } }), JSON.stringify({ ...ev, indexed_at })];
  }
  // Checks and reviews share one document per check, so a review merges into its check whatever order they arrive in.
  const { v, ...doc } = ev;
  // A plain check event must not undo a review that was indexed first, so review fields only move forward.
  const d = { ...doc, type: 'check', indexed_at };
  return [JSON.stringify({ update: { _index: INDEX.checks, _id: String(ev.id) } }),
    JSON.stringify({ upsert: d, script: { lang: 'painless', params: { doc: d }, source: MERGE } })];
}

let running = null;
export function drain(opts) {
  // One drain at a time per instance; a second caller gets the same result.
  if (!running) running = runDrain(opts).finally(() => { running = null; });
  return running;
}

async function runDrain({ maxMs = 8000, idleMs = 1500 } = {}) {
  if (!kafkaEnabled()) return { ok: false, reason: 'kafka off' };
  if (!elasticEnabled()) return { ok: false, reason: 'elasticsearch off' };
  const t0 = Date.now();
  await ensureIndexes(null);
  const consumer = client().consumer({ groupId: GROUP(), sessionTimeout: 10000, heartbeatInterval: 2000, maxWaitTimeInMs: 400, allowAutoTopicCreation: false });
  let consumed = 0, indexed = 0, joinedAt = null, lastBatchAt = null, error = null;
  consumer.on(consumer.events.GROUP_JOIN, () => { joinedAt = Date.now(); });
  try {
    await consumer.connect();
    await consumer.subscribe({ topics: TOPIC_LIST, fromBeginning: true });
    await consumer.run({
      autoCommit: false,
      eachBatchAutoResolve: false,
      eachBatch: async ({ batch, resolveOffset, heartbeat }) => {
        if (!batch.messages.length) return;
        const lines = batch.messages.flatMap(m => toBulkLines(batch.topic, m.value?.toString()));
        await bulk(lines); // throws on error, so nothing is committed
        const last = batch.messages[batch.messages.length - 1].offset;
        resolveOffset(last);
        await consumer.commitOffsets([{ topic: batch.topic, partition: batch.partition, offset: (BigInt(last) + 1n).toString() }]);
        consumed += batch.messages.length; indexed += lines.length / 2; lastBatchAt = Date.now();
        await heartbeat();
      },
    });
    // Stop at the deadline, or once joined and nothing new has arrived for idleMs.
    while (Date.now() - t0 < maxMs) {
      await new Promise(r => setTimeout(r, 200));
      const quietSince = lastBatchAt || joinedAt;
      if (joinedAt && quietSince && Date.now() - quietSince > idleMs) break;
    }
  } catch (e) {
    error = String(e.message || e).slice(0, 200);
  } finally {
    try { await consumer.disconnect(); } catch {}
  }
  let lag = null;
  try { lag = await consumerLag(); } catch (e) { error = error || String(e.message).slice(0, 200); }
  return { ok: !error, consumed, indexed, lag, ms: Date.now() - t0, joinMs: joinedAt ? joinedAt - t0 : null, error };
}

// Messages on the topics that the consumer group has not committed yet.
export async function consumerLag() {
  const admin = client().admin();
  await admin.connect();
  try {
    const committed = await admin.fetchOffsets({ groupId: GROUP(), topics: TOPIC_LIST });
    let total = 0;
    for (const topic of TOPIC_LIST) {
      const ends = await admin.fetchTopicOffsets(topic);
      const done = committed.find(c => c.topic === topic)?.partitions || [];
      for (const p of ends) {
        const c = done.find(d => d.partition === p.partition);
        const start = c && Number(c.offset) >= 0 ? Number(c.offset) : Number(p.low);
        total += Math.max(0, Number(p.high) - start);
      }
    }
    return total;
  } finally { await admin.disconnect().catch(() => {}); }
}
