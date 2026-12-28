-- Staff see their own and unclaimed clients. Admins and managers see everything.
create or replace function public.ledger_boss() returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and exists (select 1 from employees e
    where lower(e.email) = lower(coalesce(auth.jwt() ->> 'email','')) and e.active and lower(e.role) in ('admin','manager'));
$$;
-- True for an active staff member when nobody owns the row, or they do.
create or replace function public.ledger_mine(p_owner text) returns boolean language sql stable security definer set search_path = public as $$
  select is_staff() and (nullif(btrim(coalesce(p_owner,'')),'') is null or lower(p_owner) = lower(coalesce(auth.jwt() ->> 'email','')));
$$;
create or replace function public.ledger_sees_client(p_id text) returns boolean language sql stable security definer set search_path = public as $$
  select ledger_boss() or exists (select 1 from clients c where c.id = p_id and ledger_mine(c.owner_email));
$$;
create or replace function public.ledger_sees_loan(p_id text) returns boolean language sql stable security definer set search_path = public as $$
  select ledger_boss() or exists (select 1 from loans l where l.id = p_id and ledger_mine(l.owner_email) and (l.client_id is null or ledger_sees_client(l.client_id)));
$$;
create or replace function public.ledger_sees_app(p_id text) returns boolean language sql stable security definer set search_path = public as $$
  select ledger_boss() or exists (select 1 from applications a where a.id = p_id and ledger_mine(a.owner_email) and (a.client_id is null or ledger_sees_client(a.client_id)));
$$;
revoke all on function public.ledger_boss(), public.ledger_mine(text), public.ledger_sees_client(text), public.ledger_sees_loan(text), public.ledger_sees_app(text) from public, anon;
grant execute on function public.ledger_boss(), public.ledger_mine(text), public.ledger_sees_client(text), public.ledger_sees_loan(text), public.ledger_sees_app(text) to authenticated;

alter policy "staff read"   on public.clients using ((select ledger_boss()) or ledger_mine(owner_email));
alter policy "staff insert" on public.clients with check ((select ledger_boss()) or ledger_mine(owner_email));
alter policy "staff update" on public.clients using ((select ledger_boss()) or ledger_mine(owner_email)) with check ((select ledger_boss()) or ledger_mine(owner_email));

alter policy "staff read"   on public.loans using ((select ledger_boss()) or (ledger_mine(owner_email) and (client_id is null or ledger_sees_client(client_id))));
alter policy "staff insert" on public.loans with check ((select ledger_boss()) or (ledger_mine(owner_email) and (client_id is null or ledger_sees_client(client_id))));
alter policy "staff update" on public.loans using ((select ledger_boss()) or (ledger_mine(owner_email) and (client_id is null or ledger_sees_client(client_id))))
  with check ((select ledger_boss()) or (ledger_mine(owner_email) and (client_id is null or ledger_sees_client(client_id))));

alter policy "staff read"   on public.applications using ((select ledger_boss()) or (ledger_mine(owner_email) and (client_id is null or ledger_sees_client(client_id))));
alter policy "staff insert" on public.applications with check ((select ledger_boss()) or (ledger_mine(owner_email) and (client_id is null or ledger_sees_client(client_id))));
alter policy "staff update" on public.applications using ((select ledger_boss()) or (ledger_mine(owner_email) and (client_id is null or ledger_sees_client(client_id))))
  with check ((select ledger_boss()) or (ledger_mine(owner_email) and (client_id is null or ledger_sees_client(client_id))));

-- The logbook: an agent reads what they did, and entries about files they can see. Nobody changes it.
alter policy "staff read" on public.audit_log using ((select ledger_boss()) or ((select is_staff()) and (
  lower(coalesce(updated_by,'')) = lower(coalesce((select auth.jwt()) ->> 'email',''))
  or ref in (select c.ref from public.clients c) or ref in (select l.ref from public.loans l) or ref in (select a.ref from public.applications a))));
drop policy if exists "staff update" on public.audit_log;

-- Company money and the full backup: admins and managers only.
alter policy "staff read"   on public.bank_tx    using ((select ledger_boss()));
alter policy "staff insert" on public.bank_tx    with check ((select ledger_boss()));
alter policy "staff update" on public.bank_tx    using ((select ledger_boss())) with check ((select ledger_boss()));
alter policy "staff read"   on public.expenses   using ((select ledger_boss()));
alter policy "staff insert" on public.expenses   with check ((select ledger_boss()));
alter policy "staff update" on public.expenses   using ((select ledger_boss())) with check ((select ledger_boss()));
alter policy "staff read"   on public.petty_cash using ((select ledger_boss()));
alter policy "staff insert" on public.petty_cash with check ((select ledger_boss()));
alter policy "staff update" on public.petty_cash using ((select ledger_boss())) with check ((select ledger_boss()));
alter policy "staff read"   on public.ledger_book using ((select ledger_boss()));
alter policy "staff read"   on public.q1_repayments using ((select ledger_boss()));
alter policy "staff read"   on public.q1_requests   using ((select ledger_boss()));
alter policy "staff read"   on public.q1_signups    using ((select ledger_boss()));
alter policy "staff read notify" on public.notify_events using ((select ledger_boss()) or ((select is_staff()) and audience && (select array[lower(e.role)] from public.ledger_me() e)));
alter policy "staff read"   on public.paid_up_letters using (ledger_sees_loan(loan_id));
alter policy "staff read"   on public.wa_messages     using (ledger_sees_loan(loan_id));

-- Documents follow the client, loan or application they belong to.
create or replace function public.ledger_sees_file(p_name text) returns boolean language sql stable security definer set search_path = public as $$
  select case split_part(p_name,'/',1)
    when 'clients' then case when split_part(p_name,'/',2) = '_photos' then ledger_sees_client(regexp_replace(split_part(p_name,'/',3),'\.[A-Za-z0-9]+$',''))
                             else ledger_sees_client(split_part(p_name,'/',2)) end
    when 'loans' then ledger_sees_loan(split_part(p_name,'/',2))
    when 'applications' then ledger_sees_app(split_part(p_name,'/',2))
    else ledger_boss() end;
$$;
revoke all on function public.ledger_sees_file(text) from public, anon; grant execute on function public.ledger_sees_file(text) to authenticated;
alter policy "ledger docs staff read" on storage.objects using (bucket_id = 'ledger-docs' and is_staff() and ledger_sees_file(name));
alter policy "ledger docs staff add"  on storage.objects with check (bucket_id = 'ledger-docs' and is_staff() and (storage.foldername(name))[1] = any (array['clients','loans']) and ledger_sees_file(name));
alter policy "staff read application docs" on storage.objects using (bucket_id = 'q1-documents' and (storage.foldername(name))[1] = 'applications' and is_staff() and ledger_sees_file(name));

-- Direct edits by an agent cannot move a file to someone else, or take one without the Claim button.
create or replace function public.tg_owner_guard() returns trigger language plpgsql set search_path = public as $$
begin
  if current_user = 'authenticated' and not ledger_boss()
     and (new.owner_email, new.owner_name) is distinct from (old.owner_email, old.owner_name) then
    raise exception 'Use Claim, or ask an admin to move this file' using errcode = '42501';
  end if;
  return new;
end $$;
create or replace trigger ledger_owner_guard before update on public.clients      for each row execute function public.tg_owner_guard();
create or replace trigger ledger_owner_guard before update on public.loans        for each row execute function public.tg_owner_guard();
create or replace trigger ledger_owner_guard before update on public.applications for each row execute function public.tg_owner_guard();

-- An agent can no longer see every client, so the database checks for doubles they cannot see.
create or replace function public.tg_client_double() returns trigger language plpgsql security definer set search_path = public as $$
declare i text := regexp_replace(coalesce(new.id_number,''),'\D','','g'); p text := app_phone9(new.phone);
begin
  if auth.uid() is null or ledger_boss() then return new; end if;
  if length(i) >= 10 and (tg_op = 'INSERT' or new.id_number is distinct from old.id_number)
     and exists (select 1 from clients c where c.id <> new.id and c.deleted_at is null and regexp_replace(coalesce(c.id_number,''),'\D','','g') = i and not ledger_mine(c.owner_email)) then
    raise exception 'Another staff member already has a client with this ID number. Ask an admin.';
  end if;
  if length(p) = 9 and (tg_op = 'INSERT' or new.phone is distinct from old.phone)
     and exists (select 1 from clients c where c.id <> new.id and c.deleted_at is null and app_phone9(c.phone) = p and not ledger_mine(c.owner_email)) then
    raise exception 'Another staff member already has a client with this phone number. Ask an admin.';
  end if;
  return new;
end $$;
create or replace trigger ledger_client_double before insert or update of id_number, phone on public.clients for each row execute function public.tg_client_double();

-- Loan numbers: an agent asks for the next one, and a number can never be used twice.
create or replace function public.ledger_next_ref() returns text language plpgsql stable security definer set search_path = public as $$
begin
  if not coalesce(is_staff(), false) then raise exception 'Staff only' using errcode = '42501'; end if;
  return 'ECL-' || lpad(((select coalesce(max(substring(ref from '^ECL-(\d+)$')::int),0) from loans where ref ~ '^ECL-\d{1,8}$') + 1)::text, 3, '0');
end $$;
revoke all on function public.ledger_next_ref() from public, anon; grant execute on function public.ledger_next_ref() to authenticated;
create or replace function public.tg_loan_ref_once() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.ref ~ '^ECL-\d+$' and exists (select 1 from loans where ref = new.ref and id <> new.id) then
    raise exception 'Loan number % was just used. Press save again.', new.ref using errcode = '23505';
  end if;
  return new;
end $$;
create or replace trigger ledger_loan_ref_once before insert on public.loans for each row execute function public.tg_loan_ref_once();

-- Helper functions that skip the row rules now check the file first.
do $$
declare r record; d text; n text;
begin
  for r in select * from (values
    ('wa_loan(text)',                         $a$if not is_staff() then raise exception 'Staff only' using errcode='42501'; end if;$a$, 'if not ledger_sees_loan(p_loan)'),
    ('wa_consent(text,boolean)',              $a$if not is_staff() then raise exception 'Staff only' using errcode='42501'; end if;$a$, 'if not ledger_sees_loan(p_loan)'),
    ('wa_manual(text)',                       $a$if not is_staff() then raise exception 'Staff only' using errcode='42501'; end if;$a$, 'if not ledger_sees_loan(p_loan)'),
    ('ledger_request_paid_up_letter(text)',   $a$if not coalesce(is_staff(), false) then raise exception 'Staff only' using errcode = '42501'; end if;$a$, 'if not ledger_sees_loan(p_loan_id)'),
    ('ledger_client_level(text)',             $a$if auth.uid() is not null and not is_staff() then raise exception 'Staff only' using errcode='42501'; end if;$a$, 'if auth.uid() is not null and not ledger_sees_client(p_client)'),
    ('ledger_merge_applications(text,text[])',$a$if not found then raise exception 'Only Ledger staff can merge applications.' using errcode='42501'; end if;$a$, 'if exists (select 1 from unnest(array_append(coalesce(p_drop,''{}''),p_keep)) x where not ledger_sees_app(x))')
  ) v(f,find,guard) loop
    d := pg_get_functiondef(('public.'||r.f)::regprocedure);
    if d like '%another staff member%' then continue; end if;
    if (length(d) - length(replace(d, r.find, ''))) <> length(r.find) then raise exception 'Unexpected text in %', r.f; end if;
    n := replace(d, r.find, r.find || E'\n  ' || r.guard || $b$ then raise exception 'This file belongs to another staff member. Ask an admin.' using errcode='42501'; end if;$b$);
    execute n;
  end loop;
  for r in select unnest(array['quik1_staff_applications(text,integer)','quik1_staff_decide(uuid,text,numeric,text,text)']) f loop
    d := pg_get_functiondef(('public.'||r.f)::regprocedure);
    if d like '%ledger_boss()%' then continue; end if;
    if position('if not public.is_staff() then' in d) = 0 then raise exception 'Unexpected text in %', r.f; end if;
    execute replace(d, 'if not public.is_staff() then', 'if not public.ledger_boss() then');
  end loop;
end $$;
