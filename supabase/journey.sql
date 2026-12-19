-- Optional persistent activity sync. The API uses the server-side service key.
create table if not exists public.journey_events (
  shipment uuid not null,
  id uuid not null,
  kind text not null,
  station text not null,
  step text not null,
  time bigint not null,
  primary key (shipment,id)
);
alter table public.journey_events enable row level security;
revoke all on public.journey_events from anon, authenticated;
