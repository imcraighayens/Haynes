-- Quik1 client push notifications. Additive only: two new tables, six functions,
-- three triggers and one daily job. Nothing in clients, loans or applications is
-- changed. Every trigger swallows its own errors, so a failed notification can
-- never block the save that caused it.
--
-- The sender is the edge function quik1-push. It reuses the web-push keys and the
-- hook secret already in the vault for ledger-push, so no new secret is created.

-- 1. One row per phone that asked for alerts. Server only (service role).
create table if not exists public.q1_push_subscriptions (
  id text primary key,  -- 'ps_' + SHA-256 of the endpoint, so one phone is one row
  borrower_id text not null references public.q1_borrowers(id) on delete cascade,
  client_id text not null,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  device text,
  created_at timestamptz not null default now(),
  last_ok_at timestamptz,
  disabled_at timestamptz
);
comment on table public.q1_push_subscriptions is
  'Quik1 phone that asked for alerts. One live row per borrower. Server only. Holds no name, ID number or amount.';
create index if not exists q1_push_subscriptions_client_live
  on public.q1_push_subscriptions (client_id) where disabled_at is null;
create index if not exists q1_push_subscriptions_borrower
  on public.q1_push_subscriptions (borrower_id);
alter table public.q1_push_subscriptions enable row level security;
revoke all on public.q1_push_subscriptions from anon, authenticated;

-- 2. What was sent to whom. The kind is a fixed word; the wording lives in the sender.
create table if not exists public.q1_push_events (
  id bigint generated always as identity primary key,
  client_id text not null,
  kind text not null check (kind in ('request','payout','payment','message','access','reminder','welcome')),
  at timestamptz not null default now(),
  held boolean not null default false,
  pushed_at timestamptz,
  sent integer
);
comment on table public.q1_push_events is
  'Quik1 client alerts queued for a phone. kind only, never the message text. Server only.';
create index if not exists q1_push_events_client_kind_at
  on public.q1_push_events (client_id, kind, at desc);
create index if not exists q1_push_events_held
  on public.q1_push_events (at) where held and pushed_at is null;
alter table public.q1_push_events enable row level security;
revoke all on public.q1_push_events from anon, authenticated;

-- 3. Calls the sender. Same shape as ledger_push_fire.
create or replace function public.q1_push_fire(p jsonb)
returns void
language plpgsql
security definer
set search_path = public, vault, net
as $$
declare s text;
begin
  select decrypted_secret into s from vault.decrypted_secrets where name = 'ledger_push_hook';
  perform net.http_post(
    url := 'https://rcektqecduuzqqmcsgat.supabase.co/functions/v1/quik1-push',
    body := p,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-hook-secret', s),
    timeout_milliseconds := 8000);
exception when others then null;
end $$;

-- 4. Queue one alert for one client. Does nothing when that client has no phone
--    signed up, and collapses a repeat of the same kind inside two minutes.
create or replace function public.q1_client_notify(p_client text, p_kind text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare new_id bigint;
begin
  if p_client is null or p_kind is null then return; end if;
  if not exists (select 1 from q1_push_subscriptions where client_id = p_client and disabled_at is null) then return; end if;
  if p_kind <> 'welcome' and exists (
    select 1 from q1_push_events where client_id = p_client and kind = p_kind and at > now() - interval '2 minutes'
  ) then return; end if;
  insert into q1_push_events (client_id, kind) values (p_client, p_kind) returning id into new_id;
  perform q1_push_fire(jsonb_build_object('mode', 'event', 'id', new_id));
exception when others then null;
end $$;

-- 5. The public half of the web-push key, for the phone to subscribe with.
create or replace function public.q1_push_public_key()
returns text
language sql
security definer
set search_path = public, vault
as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'ledger_vapid_public';
$$;

-- 6. Triggers. Every message Ecoloans writes into a client's Quik1 inbox (a decision,
--    a pay-out, a payout-account check, a reply) raises one alert.
create or replace function public.tg_q1_push_message()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.author = 'staff' then
    perform q1_client_notify(new.client_id,
      case when new.body ~ '^(Approved|Declined):' then 'request'
           when new.body ~ '^Paid out:' then 'payout'
           else 'message' end);
  end if;
  return null;
exception when others then return null;
end $$;

create or replace function public.tg_q1_push_payment()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.deleted_at is null and coalesce(new.instalments_paid, 0) > coalesce(old.instalments_paid, 0) then
    perform q1_client_notify(new.client_id, 'payment');
  end if;
  return null;
exception when others then return null;
end $$;

create or replace function public.tg_q1_push_access()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform q1_client_notify(new.client_id, 'access');
  return null;
exception when others then return null;
end $$;

drop trigger if exists q1_push_message on public.q1_messages;
create trigger q1_push_message after insert on public.q1_messages
  for each row execute function public.tg_q1_push_message();

drop trigger if exists q1_push_payment on public.loans;
create trigger q1_push_payment after update of instalments_paid on public.loans
  for each row execute function public.tg_q1_push_payment();

drop trigger if exists q1_push_access on public.q1_temp_pin_sets;
create trigger q1_push_access after insert on public.q1_temp_pin_sets
  for each row execute function public.tg_q1_push_access();

-- 7. 08:00 SAST every day: a reminder for each client whose next instalment falls
--    tomorrow, then anything held overnight is released.
create or replace function public.q1_push_morning()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
  tomorrow date := (now() at time zone 'Africa/Johannesburg')::date + 1;
  due text;
begin
  for r in
    select l.client_id, l.schedule, coalesce(l.instalments_paid, 0) as paid
    from loans l
    where l.deleted_at is null and l.status = 'issued' and jsonb_typeof(l.schedule) = 'array'
      and exists (select 1 from q1_push_subscriptions s where s.client_id = l.client_id and s.disabled_at is null)
  loop
    begin
      due := r.schedule ->> greatest(r.paid, 0);
      if due ~ '^\d{4}-\d{2}-\d{2}' and left(due, 10)::date = tomorrow then
        perform q1_client_notify(r.client_id, 'reminder');
      end if;
    exception when others then null;
    end;
  end loop;
  perform q1_push_fire('{"mode":"release"}'::jsonb);
exception when others then null;
end $$;

revoke all on function public.q1_push_fire(jsonb) from public, anon, authenticated;
revoke all on function public.q1_client_notify(text, text) from public, anon, authenticated;
revoke all on function public.q1_push_public_key() from public, anon, authenticated;
revoke all on function public.q1_push_morning() from public, anon, authenticated;
revoke all on function public.tg_q1_push_message() from public, anon, authenticated;
revoke all on function public.tg_q1_push_payment() from public, anon, authenticated;
revoke all on function public.tg_q1_push_access() from public, anon, authenticated;
grant execute on function public.q1_push_fire(jsonb) to service_role;
grant execute on function public.q1_client_notify(text, text) to service_role;
grant execute on function public.q1_push_public_key() to service_role;
grant execute on function public.q1_push_morning() to service_role;

select cron.unschedule(jobid) from cron.job where jobname = 'quik1-push-morning';
select cron.schedule('quik1-push-morning', '0 6 * * *', $$select public.q1_push_morning()$$);
