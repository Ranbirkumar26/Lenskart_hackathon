// Supabase (Postgres + pgvector) access. Falls back to in-memory if env vars are missing,
// so the demo still runs (but forgets on every cold start).
import { createClient } from '@supabase/supabase-js';

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY;
export const sb = url && key ? createClient(url, key, { auth: { persistSession: false } }) : null;
export const dbMode = sb ? 'supabase' : 'memory';

const mem = { checks: [], asks: [], id: 0, askId: 0 };

// Rows from the synthetic drift baseline and the drift drill never show up as real work.
export const NOT_LIVE = ['seed', 'drill'];

export async function insertCheck(row) {
  if (!sb) { const r = { id: ++mem.id, created_at: new Date().toISOString(), ...row }; mem.checks.unshift(r); return r; }
  let { data, error } = await sb.from('checks').insert(row).select().single();
  // Database without migration 003 (no packer column): keep logging, drop the packer.
  if (error && 'packer' in row && /packer/.test(error.message || '')) {
    const { packer, ...rest } = row;
    ({ data, error } = await sb.from('checks').insert(rest).select().single());
  }
  if (error) throw error;
  return data;
}

export async function getCheck(id) {
  if (!sb) return mem.checks.find(c => c.id === Number(id)) || null;
  const { data, error } = await sb.from('checks').select('*').eq('id', id).maybeSingle();
  if (error) throw error;
  return data;
}

export async function updateCheck(id, patch) {
  if (!sb) { const c = mem.checks.find(c => c.id === Number(id)); if (c) Object.assign(c, patch); return c; }
  const { data, error } = await sb.from('checks').update(patch).eq('id', id).select().single();
  if (error) throw error;
  return data;
}

export async function listChecks({ orderIds, limit = 20, pendingOnly = false, verdict, excludeStations = ['seed'] } = {}) {
  if (!sb) {
    let r = mem.checks.filter(c => !excludeStations.includes(c.station));
    if (orderIds?.length) r = r.filter(c => orderIds.includes(c.order_id));
    if (pendingOnly) r = r.filter(c => c.review_status === 'pending');
    if (verdict) r = r.filter(c => c.verdict === verdict);
    return r.slice(0, limit);
  }
  let q = sb.from('checks').select('*').order('created_at', { ascending: false }).limit(limit);
  if (excludeStations.length) q = q.not('station', 'in', `(${excludeStations.join(',')})`);
  if (orderIds?.length) q = q.in('order_id', orderIds);
  if (pendingOnly) q = q.eq('review_status', 'pending');
  if (verdict) q = q.eq('verdict', verdict);
  const { data, error } = await q;
  if (error) throw error;
  return data;
}

// ---------- drift dashboard ----------
const byTimeDesc = (a, b) => (a.created_at < b.created_at ? 1 : -1);

// All rows since a time, paged (Supabase returns at most 1000 per request).
async function allSince(table, sinceIso, cap = 6000) {
  if (!sb) return mem[table].filter(r => r.created_at >= sinceIso);
  const out = [];
  for (let from = 0; from < cap; from += 1000) {
    const { data, error } = await sb.from(table).select('*').gte('created_at', sinceIso)
      .order('created_at', { ascending: false }).range(from, from + 999);
    if (error) throw error;
    out.push(...data);
    if (data.length < 1000) break;
  }
  return out;
}
export const checksSince = since => allSince('checks', since);
export const asksSince = since => allSince('asks', since);

export async function insertAsk(row) {
  if (!sb) { const r = { id: ++mem.askId, created_at: new Date().toISOString(), station: 'lab-1', ...row }; mem.asks.unshift(r); return r; }
  const { data, error } = await sb.from('asks').insert(row).select().single();
  if (error) throw error;
  return data;
}

export async function insertMany(table, rows) {
  if (!rows.length) return 0;
  if (!sb) {
    for (const r of rows) mem[table].push({ id: table === 'checks' ? ++mem.id : ++mem.askId, ...r });
    mem[table].sort(byTimeDesc);
    return rows.length;
  }
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await sb.from(table).insert(rows.slice(i, i + 500));
    if (error) throw error;
  }
  return rows.length;
}

export async function deleteByStation(table, station) {
  if (!sb) { const n = mem[table].length; mem[table] = mem[table].filter(r => r.station !== station); return n - mem[table].length; }
  const { error, count } = await sb.from(table).delete({ count: 'exact' }).eq('station', station);
  if (error) throw error;
  return count || 0;
}

export async function countByStation(table, station) {
  if (!sb) return mem[table].filter(r => r.station === station).length;
  const { count, error } = await sb.from(table).select('id', { count: 'exact', head: true }).eq('station', station);
  if (error) throw error;
  return count || 0;
}

// Docs for RAG (SOPs). Hybrid search in SQL (see migration: match_docs).
export async function searchDocs(queryEmbedding, queryText, k = 5) {
  if (!sb) return [];
  const { data, error } = await sb.rpc('match_docs', {
    query_embedding: queryEmbedding ? JSON.stringify(queryEmbedding) : null, query_text: queryText, match_count: k,
  });
  if (error) throw error;
  return data;
}

export async function docsMissingEmbeddings() {
  if (!sb) return [];
  const { data, error } = await sb.from('docs').select('id,title,content').is('embedding', null).limit(100);
  if (error) throw error;
  return data;
}
export async function setDocEmbedding(id, emb) {
  const { error } = await sb.from('docs').update({ embedding: JSON.stringify(emb) }).eq('id', id);
  if (error) throw error;
}
