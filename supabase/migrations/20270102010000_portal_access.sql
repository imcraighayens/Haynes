-- EcoLoans website client portal: who staff have let in. Craig's go, 2 Jan 2027.
-- Additive. No client, loan, PIN or session row is changed.
--   enabled    the portal is on for this client. No row means off.
--   quik1_off  the client's PIN is for the portal only, so Quik1 refuses it. False for everyone
--              already on Quik1.
begin;
set local lock_timeout = '5s';
create table if not exists public.portal_access (
  client_id text primary key references public.clients (id),
  enabled boolean not null default false,
  quik1_off boolean not null default false,
  changed_at timestamptz not null default now(),
  changed_by text
);
alter table public.portal_access enable row level security;
alter table public.portal_access force row level security;
revoke all on table public.portal_access from public, anon, authenticated;
grant select, insert, update on table public.portal_access to service_role;
comment on table public.portal_access is 'Client portal switch per client. Written only by the server after a staff check.';
commit;
