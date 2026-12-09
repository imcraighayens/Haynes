-- 9 Dec 2026 (Craig: "go"). Approved Quik1 withdrawals become loans under the client,
-- marked as from Quik1, waiting for payout until staff mark them paid out at FNB, with a
-- contract the client accepts in Quik1. Additive: no existing row is changed.

-- 1. A loan can wait for payout. Every existing status stays allowed.
alter table public.loans drop constraint if exists loans_status_check;
alter table public.loans add constraint loans_status_check
  check (status = any (array['awaiting_payout','issued','overdue','paid','settled_early','written_off']));

-- 2. Where a loan came from (null = captured in the Ledger, 'quik1' = approved Quik1 withdrawal).
alter table public.loans add column if not exists origin text;
alter table public.loans drop constraint if exists loans_origin_check;
alter table public.loans add constraint loans_origin_check check (origin is null or origin in ('quik1'));

-- 3. One contract per Quik1 loan. The client accepts it in Quik1 after a PIN or Face ID check.
create table if not exists public.q1_contracts (
  id text primary key,
  ref text not null unique,
  loan_id text not null unique references public.loans (id),
  client_id text not null references public.clients (id),
  application_id text,
  terms jsonb not null,
  body text not null,
  body_sha256 text not null,
  created_at timestamptz not null default now(),
  created_by text,
  accepted_at timestamptz,
  accepted_session text,
  accepted_ip_hash text,
  signed_path text,
  constraint q1_contracts_sha_hex check (body_sha256 ~ '^[0-9a-f]{64}$')
);
create index if not exists q1_contracts_client_idx on public.q1_contracts (client_id);
alter table public.q1_contracts enable row level security;
alter table public.q1_contracts force row level security;
revoke all on table public.q1_contracts from public, anon, authenticated;
comment on table public.q1_contracts is
  'Quik1 loan contracts. body is the exact text the client accepted; body_sha256 proves it. Server only.';
