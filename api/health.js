import {recognition, synthesis} from '../lib/speech.js';
import { plan } from '../lib/providers.js';
import { has } from '../lib/llm.js';
import { dbMode } from '../lib/db.js';
import { tracing } from '../lib/http.js';
import { kafkaEnabled, client } from '../lib/events.js';
import { elasticEnabled, ping } from '../lib/search.js';

// GET /api/health          switches only, instant
// GET /api/health?deep=1   also connects to Kafka and pings Elasticsearch
export default async function handler(req, res) {
  const out = { ok: true, speech: {recognition:recognition?'amazon-transcribe':has.openai()||has.gemini()?'legacy':null,
    synthesis:synthesis?'amazon-polly':has.openai()||has.gemini()?'legacy':null}, db: dbMode, routes: plan(), vision: plan('auto',true), openai: has.openai(), gemini: has.gemini(), langsmith: tracing().on,
    kafka: kafkaEnabled() ? 'on' : 'off', search: elasticEnabled() ? 'elasticsearch' : dbMode === 'supabase' ? 'supabase' : 'keyword' };
  if (req.query?.deep) {
    if (elasticEnabled()) out.elasticReachable = await ping();
    if (kafkaEnabled()) {
      const admin = client().admin();
      try {
        await Promise.race([admin.connect(), new Promise((_, r) => setTimeout(() => r(new Error('timeout')), 4000))]);
        out.kafkaTopics = (await admin.listTopics()).filter(t => t.startsWith('packing.'));
      } catch (e) { out.kafkaError = String(e.message).slice(0, 160); }
      finally { admin.disconnect().catch(() => {}); }
    }
  }
  res.status(200).json(out);
}
