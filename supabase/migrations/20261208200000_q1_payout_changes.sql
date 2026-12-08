-- 8 Dec 2026. Payout account a client adds or changes in Quik1. It is held here as a
-- request and never touches clients.* until a staff member verifies it in the Ledger
-- (own name, bank letter or account check). Service role only: no client or anon access.
create table if not exists public.q1_payout_changes (
  id            text primary key,
  client_id     text not null references public.clients(id),
  bank          text not null check (char_length(bank) between 2 and 60),
  account_no    text not null check (account_no ~ '^[0-9]{6,13}$'),
  account_type  text not null check (account_type in ('cheque','savings','transmission')),
  branch_code   text check (branch_code is null or branch_code ~ '^[0-9]{6}$'),
  holder        text not null check (char_length(holder) between 2 and 120),
  status        text not null default 'pending' check (status in ('pending','verified','rejected')),
  note          text,
  created_at    timestamptz not null default now(),
  decided_at    timestamptz,
  decided_by    text
);
create index if not exists q1_payout_changes_client on public.q1_payout_changes (client_id, created_at desc);
-- One open request per client at a time.
create unique index if not exists q1_payout_changes_one_pending on public.q1_payout_changes (client_id) where status = 'pending';
alter table public.q1_payout_changes enable row level security;
revoke all on public.q1_payout_changes from anon, authenticated;
