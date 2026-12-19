// Elasticsearch (scale path) over plain fetch, so it works on Elastic Cloud Serverless and a local node alike.
// Indexes:
//   pc-sops    the SOPs, BM25 on title and content plus a 1536-dim vector (same OpenAI embeddings as pgvector)
//   pc-checks  check and review events, written by the Kafka drain consumer (id = check id, so replays are safe)
//   pc-asks    help bot questions, written by the drain consumer
// Off unless SEARCH_BACKEND=elastic and ELASTIC_URL is set. Every caller has a fallback.
import { SOPS } from './sops.js';

export const INDEX = { sops: 'pc-sops', checks: 'pc-checks', asks: 'pc-asks' };
export const elasticEnabled = () => process.env.SEARCH_BACKEND === 'elastic' && !!process.env.ELASTIC_URL;

async function es(path, { method = "GET", body, ndjson, ms = 2500, ok404 = false } = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    const headers = { 'Content-Type': ndjson ? 'application/x-ndjson' : 'application/json' };
    if (process.env.ELASTIC_API_KEY) headers.Authorization = `ApiKey ${process.env.ELASTIC_API_KEY}`;
    const r = await fetch(process.env.ELASTIC_URL.replace(/\/$/, '') + path, {
      method, headers, signal: ctrl.signal, body: ndjson ? ndjson : body ? JSON.stringify(body) : undefined,
    });
    if (ok404 && r.status === 404) return null;
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`elastic ${r.status} ${JSON.stringify(j.error?.reason || j.error || j).slice(0, 200)}`);
    return j;
  } finally { clearTimeout(t); }
}

const MAPPINGS = {
  [INDEX.sops]: { properties: {
    source: { type: 'keyword' }, title: { type: 'text' }, content: { type: 'text' },
    embedding: { type: 'dense_vector', dims: 1536, index: true, similarity: 'cosine' } } },
  [INDEX.checks]: { properties: {
    type: { type: 'keyword' }, created_at: { type: 'date' }, indexed_at: { type: 'date' }, station: { type: 'keyword' },
    order_id: { type: 'keyword' }, step: { type: 'keyword' }, scanned_code: { type: 'keyword' }, expected_code: { type: 'keyword' },
    source: { type: 'keyword' }, model: { type: 'keyword' }, confidence: { type: 'float' }, verdict: { type: 'keyword' },
    review_status: { type: 'keyword' }, latency_ms: { type: 'integer' }, trace_id: { type: 'keyword' } } },
  [INDEX.asks]: { properties: {
    type: { type: 'keyword' }, created_at: { type: 'date' }, indexed_at: { type: 'date' }, station: { type: 'keyword' },
    question_en: { type: 'text' }, lang: { type: 'keyword' }, refused: { type: 'boolean' }, grounded: { type: 'boolean' },
    backend: { type: 'keyword' }, provider: { type: 'keyword' }, latency_ms: { type: 'integer' }, run_id: { type: 'keyword' } } },
};

// Creates missing indexes and loads the SOPs once per warm instance. Zero setup steps for Ranbir.
let ready = null;
export function ensureIndexes(embedFn) {
  if (!ready) ready = (async () => {
    for (const [name, mappings] of Object.entries(MAPPINGS)) {
      const exists = await es(`/${name}`, { ok404: true });
      if (!exists) {
        try { await es(`/${name}`, { method: 'PUT', body: { mappings } }); }
        catch (e) { if (!/already_exists|resource_already_exists/.test(e.message)) throw e; }
      }
    }
    await loadSops(embedFn);
  })().catch(e => { ready = null; throw e; });
  return ready;
}

// SOP docs use their source (SOP-01) as the id. Re-embeds only docs that have no vector yet.
async function loadSops(embedFn) {
  const have = await es(`/${INDEX.sops}/_search`, { method: 'POST', body: { size: 100, _source: ['source'], query: { exists: { field: 'embedding' } } } });
  const withVec = new Set(have.hits.hits.map(h => h._id));
  const count = (await es(`/${INDEX.sops}/_count`)).count;
  const todo = SOPS.filter(d => !withVec.has(d.source));
  if (!todo.length) return;
  if (count >= SOPS.length && !embedFn) return; // text already there, no way to add vectors now
  let embs = null;
  if (embedFn) { try { embs = await embedFn(todo.map(d => `${d.title}\n${d.content}`)); } catch (e) { console.error('sop embed failed', e.message); } }
  const lines = todo.flatMap((d, i) => [
    JSON.stringify({ index: { _index: INDEX.sops, _id: d.source } }),
    JSON.stringify({ source: d.source, title: d.title, content: d.content, ...(embs ? { embedding: embs[i] } : {}) }),
  ]);
  await bulk(lines, { refresh: true });
}

export async function bulk(lines, { refresh = false } = {}) {
  if (!lines.length) return { errors: false, items: [] };
  const j = await es(`/_bulk${refresh ? '?refresh=true' : ''}`, { method: 'POST', ndjson: lines.join('\n') + '\n', ms: 8000 });
  if (j.errors) {
    const first = j.items.map(it => Object.values(it)[0]).find(x => x.error);
    throw new Error('bulk had errors: ' + JSON.stringify(first?.error).slice(0, 200));
  }
  return j;
}

// Hybrid search: BM25 and kNN merged by reciprocal rank fusion (same idea as match_docs in Postgres).
export async function searchSops(queryText, queryVector, k = 4) {
  const lexical = { standard: { query: { multi_match: { query: queryText, fields: ['title^2', 'content'] } } } };
  const body = queryVector
    ? { size: k, _source: { excludes: ['embedding'] }, retriever: { rrf: {
        retrievers: [lexical, { knn: { field: 'embedding', query_vector: queryVector, k: 10, num_candidates: 50 } }],
        rank_window_size: 20, rank_constant: 60 } } }
    : { size: k, _source: { excludes: ['embedding'] }, query: lexical.standard.query };
  const j = await es(`/${INDEX.sops}/_search`, { method: 'POST', body });
  return j.hits.hits.map(h => ({ source: h._source.source, title: h._source.title, content: h._source.content, score: h._score }));
}

// Numbers for the pipeline strip on the drift page.
export async function pipelineStats() {
  const since = new Date(Date.now() - 60_000).toISOString();
  const [total, lastMin, asks] = await Promise.all([
    es(`/${INDEX.checks}/_count`, { ok404: true }),
    es(`/${INDEX.checks}/_count`, { method: 'POST', ok404: true, body: { query: { range: { indexed_at: { gte: since } } } } }),
    es(`/${INDEX.asks}/_count`, { ok404: true }),
  ]);
  return { checksIndexed: total?.count ?? 0, checksIndexedLastMin: lastMin?.count ?? 0, asksIndexed: asks?.count ?? 0 };
}

export async function ping() {
  try { await es('/', { ms: 2500 }); return true; } catch { return false; }
}
