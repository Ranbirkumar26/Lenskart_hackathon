// Kafka event stream (scale path). Supabase stays the source of truth; this is a copy of each event.
// Rules: publishing never throws, never blocks the reply to the phone, and gives up after 1.5 s.
// Off unless KAFKA_ENABLED=true and KAFKA_BROKERS is set.
import { Kafka, logLevel } from 'kafkajs';

export const TOPICS = { checks: 'packing.checks', reviews: 'packing.reviews', asks: 'packing.asks' };
const PUBLISH_TIMEOUT_MS = 1500;

export const kafkaEnabled = () => process.env.KAFKA_ENABLED === 'true' && !!process.env.KAFKA_BROKERS;

// Env values for certificates may be PEM text or base64 of the PEM (easier to paste into Vercel).
function pem(v) {
  if (!v) return undefined;
  const t = v.trim();
  return t.includes('-----BEGIN') ? t.replace(/\\n/g, '\n') : Buffer.from(t, 'base64').toString('utf8');
}

let kafka;
export function client() {
  if (kafka) return kafka;
  const e = process.env;
  const ssl = e.KAFKA_SSL === 'false' ? false : {
    rejectUnauthorized: true,
    ca: e.KAFKA_CA_CERT ? [pem(e.KAFKA_CA_CERT)] : undefined,
    cert: pem(e.KAFKA_CLIENT_CERT), key: pem(e.KAFKA_CLIENT_KEY), // Aiven client certificate auth, if not using SASL
  };
  kafka = new Kafka({
    clientId: 'packing-check',
    brokers: e.KAFKA_BROKERS.split(',').map(s => s.trim()).filter(Boolean),
    ssl,
    sasl: e.KAFKA_USERNAME ? { mechanism: e.KAFKA_SASL_MECHANISM || 'scram-sha-256', username: e.KAFKA_USERNAME, password: e.KAFKA_PASSWORD } : undefined,
    connectionTimeout: 3000, requestTimeout: 5000,
    retry: { retries: 1, initialRetryTime: 200 },
    logLevel: logLevel.NOTHING,
  });
  return kafka;
}

// One producer per warm function instance.
let producerP = null;
function producer() {
  if (!producerP) {
    const p = client().producer({ allowAutoTopicCreation: false });
    producerP = p.connect().then(() => p).catch(e => { producerP = null; throw e; });
  }
  return producerP;
}

const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(`timeout after ${ms} ms`)), ms))]);

export const lastPublish = { ok: null, at: null, error: null };

// Returns true or false. Never throws.
export async function publish(topic, event) {
  if (!kafkaEnabled()) return false;
  try {
    const p = await withTimeout(producer(), PUBLISH_TIMEOUT_MS);
    await withTimeout(p.send({
      topic,
      messages: [{ key: String(event.order_id || event.id || ''), value: JSON.stringify({ v: 1, ...event }) }],
    }), PUBLISH_TIMEOUT_MS);
    Object.assign(lastPublish, { ok: true, at: new Date().toISOString(), error: null });
    return true;
  } catch (e) {
    console.error('kafka publish failed', topic, e.message);
    Object.assign(lastPublish, { ok: false, at: new Date().toISOString(), error: String(e.message).slice(0, 160) });
    producerP = null; // reconnect next time
    return false;
  }
}

// Turns a checks row into the event that goes on the stream.
export function checkEvent(row, extra = {}) {
  if (!row) return null;
  const pick = ['id', 'created_at', 'station', 'order_id', 'step', 'scanned_code', 'expected_code', 'source', 'model',
    'confidence', 'verdict', 'provisional_verdict', 'review_status', 'reviewed_by', 'reviewed_at', 'latency_ms', 'trace_id', 'packer'];
  const ev = { type: 'check' };
  for (const k of pick) if (row[k] !== undefined) ev[k] = row[k];
  return { ...ev, ...extra };
}
