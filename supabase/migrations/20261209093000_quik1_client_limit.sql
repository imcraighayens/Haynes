-- Quik1 withdraw limit an admin sets per client. Empty (null) keeps the earned
-- limit: R1,000 to start, then the largest principal the client has fully repaid.
-- Additive only: no existing row is changed.
alter table public.clients
  add column if not exists quik1_limit numeric(12,2);

alter table public.clients
  drop constraint if exists clients_quik1_limit_range;
alter table public.clients
  add constraint clients_quik1_limit_range check (quik1_limit is null or (quik1_limit >= 0 and quik1_limit <= 1000000));

comment on column public.clients.quik1_limit is
  'Quik1 credit limit set by a Ledger admin. Null = earned limit. Available = limit - principal still out.';
