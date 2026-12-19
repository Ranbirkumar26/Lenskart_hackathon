-- Escaped-box tracing (19 Dec 2026). Additive only: old code keeps working against this schema,
-- and new code keeps logging (without the packer) if this has not been applied yet.
alter table public.checks add column if not exists packer text;
create index if not exists checks_order_id on public.checks (order_id);
create index if not exists checks_verdict on public.checks (verdict);
