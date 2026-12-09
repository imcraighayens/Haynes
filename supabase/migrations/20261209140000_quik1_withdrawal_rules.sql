-- Quik1 withdrawal rules: per-client overrides on clients.quik1_rules, defaults in q1_settings.
-- Rules: paused (bool) + pause_reason, max_request, min_request, min_days_between.
alter table public.clients add column if not exists quik1_rules jsonb;
create table if not exists public.q1_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by text
);
alter table public.q1_settings enable row level security;
alter table public.q1_settings force row level security;
revoke all on table public.q1_settings from public, anon, authenticated;
comment on table public.q1_settings is 'Quik1 server settings (withdrawal rule defaults). Server only.';
