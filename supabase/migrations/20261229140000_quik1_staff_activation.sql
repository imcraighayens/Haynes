-- apply only after Craig's go
-- Quik1 staff activation: staff register a client's cellphone number and switch the account
-- on, with no step for the client. Additive and safe to run twice. No client, loan, balance
-- or PIN row is changed.
--
-- phone_activated_at / phone_activated_by  who switched it on, and when. "Activated by staff",
--                                          not "verified": nobody proved who holds the number.
-- own_pin_required                         staff know this PIN, so the client must choose their
--                                          own before the first withdrawal. False for everyone
--                                          already on Quik1.

begin;

set local lock_timeout = '5s';

alter table public.q1_borrowers
  add column if not exists phone_activated_at timestamptz,
  add column if not exists phone_activated_by text,
  add column if not exists own_pin_required boolean not null default false;

comment on column public.q1_borrowers.phone_activated_at is
  'When staff activated the client''s number for Quik1. Null when they joined another way or access was revoked.';
comment on column public.q1_borrowers.phone_activated_by is
  'Staff email that activated the number.';
comment on column public.q1_borrowers.own_pin_required is
  'True while the login PIN is one staff chose at activation. Withdrawals wait until the client changes it.';

-- Same pattern as tg_client_limit_guard. The Ledger page writes clients directly, so the
-- admin-only rule for an active number has to hold here as well as in the API.
create or replace function public.tg_client_active_phone_guard()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if auth.uid() is not null
     and new.phone is distinct from old.phone
     and not coalesce(is_admin(), false)
     and exists (select 1 from q1_borrowers b
                 where b.client_id = new.id and b.phone_activated_at is not null) then
    raise exception 'This number is active on Quik1. Only a Ledger admin can change it.' using errcode = '42501';
  end if;
  return new;
end $function$;

revoke all on function public.tg_client_active_phone_guard() from public, anon, authenticated;

drop trigger if exists ledger_active_phone_guard on public.clients;
create trigger ledger_active_phone_guard
  before update of phone on public.clients
  for each row execute function public.tg_client_active_phone_guard();

commit;
