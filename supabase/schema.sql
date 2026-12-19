-- Applied to Supabase project "packing-check-demo" on 17 Dec 2026. Re-run on a fresh project if needed,
-- then insert the SOPs from lib/sops.js into public.docs (embeddings are filled in automatically on first /api/ask).
create extension if not exists vector;
create table if not exists public.checks (
  id bigint generated always as identity primary key, created_at timestamptz not null default now(),
  station text not null default 'lab-1', order_id text, step text, scanned_code text, expected_code text,
  source text, raw_text text, confidence real, verdict text not null, provisional_verdict text, message text,
  review_status text, reviewed_by text, reviewed_at timestamptz, trace_id text);
create table if not exists public.docs (
  id bigint generated always as identity primary key, source text not null, title text not null, content text not null,
  embedding vector(1536), fts tsvector generated always as (to_tsvector('english', title || ' ' || content)) stored);
create index if not exists docs_fts on public.docs using gin (fts);
alter table public.checks enable row level security;  -- server uses the service role key; no public access
alter table public.docs enable row level security;
create or replace function public.match_docs(query_embedding vector(1536), query_text text, match_count int default 5)
returns table (id bigint, source text, title text, content text, score double precision)
language sql stable set search_path = public, extensions as $$
  with q as (select nullif(replace(plainto_tsquery('english', coalesce(query_text,''))::text, '&', '|'), '')::tsquery as tsq),
  v as (select d.id, row_number() over (order by d.embedding <=> query_embedding) as r from docs d
        where query_embedding is not null and d.embedding is not null order by d.embedding <=> query_embedding limit 20),
  k as (select d.id, row_number() over (order by ts_rank(d.fts, q.tsq) desc) as r from docs d, q
        where q.tsq is not null and d.fts @@ q.tsq order by ts_rank(d.fts, q.tsq) desc limit 20),
  f as (select coalesce(v.id, k.id) as id, coalesce(1.0/(60+v.r),0) + coalesce(1.0/(60+k.r),0) as score
        from v full outer join k on v.id = k.id)
  select d.id, d.source, d.title, d.content, f.score from f join docs d on d.id = f.id order by f.score desc limit match_count; $$;
revoke execute on function public.match_docs from anon, authenticated;
