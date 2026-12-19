-- Drift dashboard (18 Dec 2026). Additive only: old code keeps working against this schema.
alter table public.checks add column if not exists model text;
alter table public.checks add column if not exists latency_ms integer;
create index if not exists checks_created_at on public.checks (created_at desc);
create index if not exists checks_station on public.checks (station);

create table if not exists public.asks (
  id bigint generated always as identity primary key, created_at timestamptz not null default now(),
  station text not null default 'lab-1', question_en text, lang text, refused boolean, grounded boolean,
  backend text, provider text, latency_ms integer, run_id text);
create index if not exists asks_created_at on public.asks (created_at desc);
alter table public.asks enable row level security;  -- server uses the service role key; no public access
