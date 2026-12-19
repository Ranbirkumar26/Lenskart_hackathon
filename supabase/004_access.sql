-- Server-only Data API permissions for a fresh Packing Check demo project.
-- Run after schema.sql, 002_drift.sql, 003_trace.sql and journey.sql.
revoke all on public.checks, public.docs, public.asks, public.journey_events from anon, authenticated, public;
grant select, insert, update, delete on public.checks, public.asks to service_role;
grant select, update on public.docs to service_role;
grant select, insert on public.journey_events to service_role;
grant usage, select on sequence public.checks_id_seq, public.asks_id_seq to service_role;
revoke execute on function public.match_docs from public, anon, authenticated;
grant execute on function public.match_docs to service_role;
