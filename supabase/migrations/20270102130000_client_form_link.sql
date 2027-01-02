-- Links staff send to a client from Ledger. Three uses: correct the affordability form on an
-- application, fill the form for a client already in the book, and sign a loan contract.
-- The link itself is never stored, only its SHA-256. The website API (service role) is the only
-- reader of this table.
create table if not exists public.application_links (
  id uuid primary key default gen_random_uuid(),
  kind text not null default 'form' check (kind in ('form','contract')),
  application_id text references public.applications(id) on delete cascade,
  client_id text references public.clients(id),
  loan_id text references public.loans(id),
  contract_path text,
  snap jsonb,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  created_by text not null,
  expires_at timestamptz not null,
  cancelled_at timestamptz,
  opened_at timestamptz,
  used_at timestamptz,
  wrong_tries int not null default 0,
  uploads int not null default 0,
  constraint application_links_target check (
    (kind = 'form' and loan_id is null and (application_id is null) <> (client_id is null))
    or (kind = 'contract' and loan_id is not null and client_id is not null and application_id is null and contract_path is not null and snap is not null))
);
create index if not exists application_links_app on public.application_links(application_id);
create index if not exists application_links_client on public.application_links(client_id);
create index if not exists application_links_loan on public.application_links(loan_id);
alter table public.application_links enable row level security;
revoke all on public.application_links from anon, authenticated;

-- What Ledger shows about the link (no secret in it).
create or replace function public.app_link_note(p_app text, p_patch jsonb) returns void
language sql security definer set search_path = public as $$
  update applications set meta = jsonb_set(coalesce(meta,'{}'::jsonb), '{link}', coalesce(meta->'link','{}'::jsonb) || p_patch), updated_at = now() where id = p_app;
$$;
revoke all on function public.app_link_note(text, jsonb) from public, anon, authenticated;

create or replace function public.ledger_make_link(p_app text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare x applications%rowtype; v_by text; mail text := auth.jwt() ->> 'email'; tok text; ex timestamptz := now() + interval '7 days';
begin
  if not coalesce(is_staff(), false) then raise exception 'Only Ledger staff can send a link.' using errcode = '42501'; end if;
  select * into x from applications where id = p_app for update;
  if not found then raise exception 'That application was not found. Refresh and try again.'; end if;
  if x.status not in ('new','reviewing') then raise exception 'This application is already answered.'; end if;
  if lower(coalesce(x.meta->'raw'->>'loanType','')) = 'business' then raise exception 'Links are for personal loans only for now.'; end if;
  if length(app_phone9(x.phone)) <> 9 then raise exception 'This application has no cell number, so the client could not open a link.'; end if;
  select e.name into v_by from employees e where lower(e.email) = lower(mail) limit 1;
  update application_links set cancelled_at = now() where application_id = p_app and cancelled_at is null and used_at is null;
  tok := translate(encode(gen_random_bytes(24), 'base64'), '+/=', '-_');
  insert into application_links(application_id, token_hash, created_by, expires_at)
  values (p_app, encode(digest(tok, 'sha256'), 'hex'), coalesce(v_by, mail), ex);
  update applications set meta = jsonb_set(coalesce(meta,'{}'::jsonb), '{link}', jsonb_build_object('at', now(), 'by', coalesce(v_by, mail), 'expires', ex)), updated_at = now(), updated_by = mail where id = p_app;
  insert into audit_log(id, at, type, ref, customer, amount, by, comment, updated_by)
  values ('al_' || replace(gen_random_uuid()::text,'-',''), now(), 'CLIENT LINK MADE', coalesce(x.ref, x.id), coalesce(x.name,'—'), 0, coalesce(v_by, mail), 'Link to correct the affordability form. Works for 7 days. Any earlier link stopped working.', mail);
  return jsonb_build_object('token', tok, 'expires', ex);
end $$;

create or replace function public.ledger_cancel_link(p_app text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare x applications%rowtype; v_by text; mail text := auth.jwt() ->> 'email'; n int;
begin
  if not coalesce(is_staff(), false) then raise exception 'Only Ledger staff can cancel a link.' using errcode = '42501'; end if;
  select * into x from applications where id = p_app for update;
  if not found then raise exception 'That application was not found. Refresh and try again.'; end if;
  update application_links set cancelled_at = now() where application_id = p_app and cancelled_at is null and used_at is null;
  get diagnostics n = row_count;
  if n = 0 then return jsonb_build_object('ok', true, 'cancelled', 0); end if;
  select e.name into v_by from employees e where lower(e.email) = lower(mail) limit 1;
  perform app_link_note(p_app, jsonb_build_object('cancelled', now()));
  insert into audit_log(id, at, type, ref, customer, amount, by, comment, updated_by)
  values ('al_' || replace(gen_random_uuid()::text,'-',''), now(), 'CLIENT LINK CANCELLED', coalesce(x.ref, x.id), coalesce(x.name,'—'), 0, coalesce(v_by, mail), 'The link no longer opens.', mail);
  return jsonb_build_object('ok', true, 'cancelled', n);
end $$;
revoke all on function public.ledger_make_link(text), public.ledger_cancel_link(text) from public, anon;
grant execute on function public.ledger_make_link(text), public.ledger_cancel_link(text) to authenticated;

-- ---------- Legal price for a month-to-month loan (National Credit Act, GN R1080 of 6 Nov 2015) ----------
-- First short-term loan in a calendar year 5% a month, later ones 3%. Initiation fee R165 plus 10% of
-- the amount above R1 000, never above R1 050 or 15% of the loan. Service fee R60. VAT not added.
-- Same rule as ledger-src/legal-price.js. Change both together.
create or replace function public.ledger_legal_charge(p numeric, p_first boolean default true) returns numeric
language sql immutable as $$
  select trunc(p * case when p_first then 0.05 else 0.03 end, 2) + trunc(least(165 + 0.10 * greatest(p - 1000, 0), 1050, 0.15 * p), 2) + 60;
$$;
revoke all on function public.ledger_legal_charge(numeric, boolean) from public, anon;
grant execute on function public.ledger_legal_charge(numeric, boolean) to authenticated, service_role;

-- The client's level checks the next loan against what it will cost at the legal price, not 35%.
do $do$
declare f text := pg_get_functiondef('public.ledger_client_level(text)'::regprocedure); a text := 'coalesce(nxt,0)*1.35*1.02234';
begin
  if position(a in f) = 0 then
    if position('ledger_legal_charge' in f) > 0 then return; end if;
    raise exception 'ledger_client_level has changed. Check it before applying this.';
  end if;
  execute replace(f, a, 'coalesce(nxt + ledger_legal_charge(nxt), 0)');
end $do$;

-- Loans taken back to back: how many in a row, counting back from today. A gap of more than 31 days ends the row.
create or replace function public.ledger_loans_in_a_row(p_client text) returns int
language plpgsql stable security definer set search_path = public as $$
declare r record; n int := 0; cur date := (now() at time zone 'Africa/Johannesburg')::date;
begin
  if auth.uid() is not null and not is_staff() then raise exception 'Staff only' using errcode = '42501'; end if;
  for r in
    select coalesce(issued_on, (created_at at time zone 'Africa/Johannesburg')::date) s,
           coalesce((select max(left(d,10))::date from jsonb_array_elements_text(case when jsonb_typeof(schedule)='array' then schedule else '[]'::jsonb end) d), issued_on, (created_at at time zone 'Africa/Johannesburg')::date) e
    from loans where client_id = p_client and deleted_at is null order by 1 desc, 2 desc
  loop
    exit when cur - r.e > 31;
    n := n + 1; cur := least(cur, r.s);
  end loop;
  return n;
end $$;
revoke all on function public.ledger_loans_in_a_row(text) from public, anon;
grant execute on function public.ledger_loans_in_a_row(text) to authenticated, service_role;

create or replace function public.tg_loan_in_a_row() returns trigger
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if auth.uid() is null or new.client_id is null or coalesce(is_admin(), false) then return new; end if;
  n := ledger_loans_in_a_row(new.client_id);
  if n >= 3 then raise exception 'This client has had % loans in a row. An admin must review the client first.', n using errcode = '42501'; end if;
  return new;
end $$;
drop trigger if exists ledger_loan_in_a_row on public.loans;
create trigger ledger_loan_in_a_row before insert on public.loans for each row execute function public.tg_loan_in_a_row();

-- ---------- Affordability figures for every client ----------
-- One row each time the figures change. source 'staff' = edited in Ledger and not signed.
-- source 'client' = signed by the client from a link, with the signed PDF in path.
create table if not exists public.client_affordability (
  id uuid primary key default gen_random_uuid(),
  client_id text not null references public.clients(id),
  at timestamptz not null default now(),
  source text not null check (source in ('staff','client')),
  by text not null,
  reason text,
  figures jsonb not null,
  employer text,
  bank text,
  path text,
  was jsonb
);
create index if not exists client_affordability_client on public.client_affordability(client_id, at desc);
alter table public.client_affordability enable row level security;
revoke all on public.client_affordability from anon, authenticated;

-- Whole rand, known lines only, and the same limits as the client's own form.
create or replace function public.aff_figures(p jsonb) returns jsonb
language plpgsql immutable set search_path = public as $$
declare k text; n numeric; o jsonb := '{}'::jsonb; spend numeric := 0;
begin
  foreach k in array array['gross','net','other','bond','rent','car','water','food','transport','school','family','insurance','clothing','loans','cards','rest'] loop
    begin n := coalesce(nullif(p->>k,'')::numeric, 0); exception when others then raise exception 'Check the amounts. Use numbers only.'; end;
    if n < 0 or n > 9999999 or n <> trunc(n) then raise exception 'Check the amounts. Use whole rand.'; end if;
    o := o || jsonb_build_object(k, n); if k not in ('gross','net','other') then spend := spend + n; end if;
  end loop;
  if (o->>'net')::numeric = 0 then raise exception 'Enter the take-home pay.'; end if;
  if (o->>'gross')::numeric < (o->>'net')::numeric then raise exception 'Gross pay cannot be less than take-home pay.'; end if;
  if spend = 0 then raise exception 'Enter the monthly expenses.'; end if;
  return o;
end $$;
revoke all on function public.aff_figures(jsonb) from public, anon;

-- Writes the figures onto the client's profile, so levels and new loans use them.
create or replace function public.aff_to_client(p_client text, p_source text, p_by text, p_mail text, p_reason text, p_fig jsonb, p_employer text, p_bank text, p_path text) returns void
language plpgsql security definer set search_path = public as $$
declare c clients%rowtype; g jsonb := aff_figures(p_fig);
begin
  select * into c from clients where id = p_client and deleted_at is null for update;
  if not found then raise exception 'That client was not found. Refresh and try again.'; end if;
  insert into client_affordability(client_id, source, by, reason, figures, employer, bank, path, was)
  values (p_client, p_source, p_by, p_reason, g, p_employer, p_bank, p_path,
    jsonb_build_object('gross_salary', c.gross_salary, 'net_salary', c.net_salary, 'other_income', c.other_income, 'expenses', c.expenses, 'employer', c.employer, 'bank', c.bank));
  update clients set gross_salary = (g->>'gross')::numeric, net_salary = (g->>'net')::numeric, other_income = (g->>'other')::numeric,
    expenses = coalesce(case when jsonb_typeof(expenses)='object' then expenses end, '{}'::jsonb) || jsonb_build_object(
      'rent', (g->>'bond')::numeric + (g->>'rent')::numeric, 'groceries', (g->>'food')::numeric, 'transport', (g->>'transport')::numeric,
      'otherDebt', (g->>'car')::numeric + (g->>'clothing')::numeric + (g->>'loans')::numeric + (g->>'cards')::numeric,
      'other', (g->>'water')::numeric + (g->>'school')::numeric + (g->>'family')::numeric + (g->>'insurance')::numeric + (g->>'rest')::numeric),
    employer = coalesce(nullif(trim(p_employer),''), employer), updated_at = now(), updated_by = p_mail where id = p_client;
end $$;
revoke all on function public.aff_to_client(text,text,text,text,text,jsonb,text,text,text) from public, anon, authenticated;

-- Staff edit. The client's signed form is never changed: the edit sits beside it, marked as staff's.
create or replace function public.ledger_save_affordability(p_client text, p_app text, p_figures jsonb, p_employer text, p_bank text, p_reason text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare x applications%rowtype; c clients%rowtype; v_by text; mail text := auth.jwt() ->> 'email'; g jsonb; m jsonb; why text := left(trim(coalesce(p_reason,'')), 300); emp text := left(trim(coalesce(p_employer,'')),120); note jsonb;
begin
  if not coalesce(is_staff(), false) then raise exception 'Only Ledger staff can edit affordability.' using errcode = '42501'; end if;
  if (p_client is null) = (p_app is null) then raise exception 'Choose one client or one application.'; end if;
  if length(why) < 5 then raise exception 'Say why you are changing it. This goes in the logbook.'; end if;
  g := aff_figures(p_figures);
  select e.name into v_by from employees e where lower(e.email) = lower(mail) limit 1; v_by := coalesce(v_by, mail);
  if p_client is not null then
    perform aff_to_client(p_client, 'staff', v_by, mail, why, g, emp, p_bank, null);
    select * into c from clients where id = p_client;
    insert into audit_log(id, at, type, ref, customer, amount, by, comment, updated_by)
    values ('al_' || replace(gen_random_uuid()::text,'-',''), now(), 'AFFORDABILITY EDITED', coalesce(c.ref, c.id), coalesce(c.name,'—'), 0, v_by, 'Edited by staff, not signed by the client. Reason: ' || why, mail);
    return jsonb_build_object('ok', true);
  end if;
  select * into x from applications where id = p_app for update;
  if not found then raise exception 'That application was not found. Refresh and try again.'; end if;
  if x.status not in ('new','reviewing') then raise exception 'This application is already answered. Edit it on the client''s file instead.'; end if;
  m := coalesce(x.meta,'{}'::jsonb);
  note := jsonb_build_object('at', now(), 'via', 'staff', 'by', v_by, 'reason', why, 'figures', g, 'employer', emp, 'bank', p_bank, 'amount', x.amount, 'term', x.term_months,
    'path', coalesce(m->'affordability'->>'path', (select d->>'path' from jsonb_array_elements(case when jsonb_typeof(m->'docs')='array' then m->'docs' else '[]'::jsonb end) with ordinality q(d,i) where jsonb_typeof(d)='object' and d->>'kind'='affordability' order by i desc limit 1)));
  m := m || jsonb_build_object('affordability', note, 'form_history', coalesce(m->'form_history','[]'::jsonb) || jsonb_build_array(jsonb_build_object('at', now(), 'amount', x.amount, 'employer', x.employer, 'bank', x.bank, 'net_income', x.net_income, 'form', m->'affordability')));
  update applications set employer = coalesce(nullif(emp,''), employer), bank = coalesce(nullif(p_bank,''), bank), net_income = (g->>'net')::numeric, meta = m, updated_at = now(), updated_by = mail where id = p_app;
  insert into audit_log(id, at, type, ref, customer, amount, by, comment, updated_by)
  values ('al_' || replace(gen_random_uuid()::text,'-',''), now(), 'AFFORDABILITY EDITED', coalesce(x.ref, x.id), coalesce(x.name,'—'), coalesce(x.amount,0), v_by,
    'Edited by staff, not signed by the client. Reason: ' || why || case when m ? 'assessment' then '. Assess again.' else '' end, mail);
  return jsonb_build_object('ok', true, 'affordability', note);
end $$;

create or replace function public.ledger_client_affordability(p_client text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not coalesce(is_staff(), false) then raise exception 'Staff only' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('at', at, 'source', source, 'by', by, 'reason', reason, 'figures', figures, 'employer', employer, 'bank', bank, 'path', path) order by at desc)
    from (select * from client_affordability where client_id = p_client order by at desc limit 20) q), '[]'::jsonb);
end $$;

-- ---------- Links for a client in the book, and for a contract ----------
create or replace function public.ledger_make_client_link(p_client text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare c clients%rowtype; v_by text; mail text := auth.jwt() ->> 'email'; tok text; ex timestamptz := now() + interval '7 days';
begin
  if not coalesce(is_staff(), false) then raise exception 'Only Ledger staff can send a link.' using errcode = '42501'; end if;
  select * into c from clients where id = p_client and deleted_at is null for update;
  if not found then raise exception 'That client was not found. Refresh and try again.'; end if;
  if length(app_phone9(c.phone)) <> 9 then raise exception 'Add the client''s cell number first. They need it to open the link.'; end if;
  select e.name into v_by from employees e where lower(e.email) = lower(mail) limit 1;
  update application_links set cancelled_at = now() where kind = 'form' and client_id = p_client and cancelled_at is null and used_at is null;
  tok := translate(encode(gen_random_bytes(24), 'base64'), '+/=', '-_');
  insert into application_links(kind, client_id, token_hash, created_by, expires_at) values ('form', p_client, encode(digest(tok, 'sha256'), 'hex'), coalesce(v_by, mail), ex);
  insert into audit_log(id, at, type, ref, customer, amount, by, comment, updated_by)
  values ('al_' || replace(gen_random_uuid()::text,'-',''), now(), 'CLIENT LINK MADE', coalesce(c.ref, c.id), coalesce(c.name,'—'), 0, coalesce(v_by, mail), 'Link to fill in the affordability form. Works for 7 days. Any earlier link stopped working.', mail);
  return jsonb_build_object('token', tok, 'expires', ex);
end $$;

create or replace function public.ledger_make_contract_link(p_loan text, p_path text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare l loans%rowtype; c clients%rowtype; v_by text; mail text := auth.jwt() ->> 'email'; tok text; ex timestamptz := now() + interval '7 days'; n int; tot numeric;
begin
  if not coalesce(is_staff(), false) then raise exception 'Only Ledger staff can send a link.' using errcode = '42501'; end if;
  select * into l from loans where id = p_loan and deleted_at is null for update;
  if not found then raise exception 'That loan was not found. Refresh and try again.'; end if;
  if l.origin = 'quik1' then raise exception 'This loan is signed in Quik1.'; end if;
  if l.status not in ('awaiting_payout','issued') or coalesce(l.instalments_paid,0) > 0 then raise exception 'Only a new loan can be signed from a link.'; end if;
  if exists (select 1 from q1_contracts where loan_id = l.id) then raise exception 'This contract is already signed.'; end if;
  n := case when jsonb_typeof(l.schedule)='array' then jsonb_array_length(l.schedule) else 0 end;
  if n <> 1 then raise exception 'Contract links are for one-month loans with one payment.'; end if;
  tot := l.instalment_amount * n;
  if coalesce(l.principal_derived,false) or l.principal > 8000 or coalesce(l.collection_fee,0) <> 0 or tot - l.principal > ledger_legal_charge(l.principal, true) + 0.01 then
    raise exception 'This loan costs more than the legal limit, so the contract cannot be sent. Price it at the new rates first.';
  end if;
  select * into c from clients where id = l.client_id and deleted_at is null;
  if not found then raise exception 'The client on this loan was not found.'; end if;
  if length(app_phone9(c.phone)) <> 9 then raise exception 'Add the client''s cell number first.'; end if;
  if length(regexp_replace(coalesce(c.id_number,''),'\D','','g')) <> 13 then raise exception 'Add the client''s ID number first. They need it to open the contract.'; end if;
  if p_path !~ ('^loans/' || regexp_replace(l.id,'[^A-Za-z0-9_-]','','g') || '/agreement__\d+__[A-Za-z0-9._-]+-unsigned\.pdf$') then raise exception 'The contract file was not found.'; end if;
  select e.name into v_by from employees e where lower(e.email) = lower(mail) limit 1;
  update application_links set cancelled_at = now() where kind = 'contract' and loan_id = l.id and cancelled_at is null and used_at is null;
  tok := translate(encode(gen_random_bytes(24), 'base64'), '+/=', '-_');
  insert into application_links(kind, client_id, loan_id, contract_path, snap, token_hash, created_by, expires_at)
  values ('contract', c.id, l.id, p_path, jsonb_build_object('principal', l.principal, 'instalment', l.instalment_amount, 'schedule', l.schedule, 'id_number', c.id_number, 'name', c.name), encode(digest(tok, 'sha256'), 'hex'), coalesce(v_by, mail), ex);
  insert into audit_log(id, at, type, ref, customer, amount, by, comment, updated_by)
  values ('al_' || replace(gen_random_uuid()::text,'-',''), now(), 'CONTRACT LINK MADE', l.ref, coalesce(c.name,'—'), l.principal, coalesce(v_by, mail), 'Link to read and sign the loan contract. Works for 7 days. Any earlier link stopped working.', mail);
  return jsonb_build_object('token', tok, 'expires', ex);
end $$;

create or replace function public.ledger_cancel_any_link(p_client text, p_loan text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_by text; mail text := auth.jwt() ->> 'email'; n int; nm text; rf text;
begin
  if not coalesce(is_staff(), false) then raise exception 'Only Ledger staff can cancel a link.' using errcode = '42501'; end if;
  if (p_client is null) = (p_loan is null) then raise exception 'Choose one link.'; end if;
  update application_links set cancelled_at = now() where cancelled_at is null and used_at is null
    and ((p_loan is not null and kind = 'contract' and loan_id = p_loan) or (p_client is not null and kind = 'form' and client_id = p_client));
  get diagnostics n = row_count;
  if n > 0 then
    select e.name into v_by from employees e where lower(e.email) = lower(mail) limit 1;
    if p_loan is not null then select c.name, l.ref into nm, rf from loans l join clients c on c.id = l.client_id where l.id = p_loan; else select name, ref into nm, rf from clients where id = p_client; end if;
    insert into audit_log(id, at, type, ref, customer, amount, by, comment, updated_by)
    values ('al_' || replace(gen_random_uuid()::text,'-',''), now(), case when p_loan is null then 'CLIENT LINK CANCELLED' else 'CONTRACT LINK CANCELLED' end, coalesce(rf,'—'), coalesce(nm,'—'), 0, coalesce(v_by, mail), 'The link no longer opens.', mail);
  end if;
  return jsonb_build_object('ok', true, 'cancelled', n);
end $$;

-- What Ledger shows: the newest link for each client form and each contract, and which loans are signed.
create or replace function public.ledger_links() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not coalesce(is_staff(), false) then raise exception 'Staff only' using errcode = '42501'; end if;
  return jsonb_build_object(
    'links', coalesce((select jsonb_agg(jsonb_build_object('kind', kind, 'client', client_id, 'loan', loan_id, 'at', created_at, 'by', created_by, 'expires', expires_at, 'opened', opened_at, 'used', used_at, 'cancelled', cancelled_at))
      from (select distinct on (kind, coalesce(loan_id, client_id)) * from application_links where application_id is null order by kind, coalesce(loan_id, client_id), created_at desc) q), '[]'::jsonb),
    'signed', coalesce((select jsonb_object_agg(loan_id, accepted_at) from q1_contracts where accepted_at is not null), '{}'::jsonb));
end $$;
revoke all on function public.ledger_save_affordability(text,text,jsonb,text,text,text), public.ledger_client_affordability(text), public.ledger_make_client_link(text), public.ledger_make_contract_link(text,text), public.ledger_cancel_any_link(text,text), public.ledger_links() from public, anon;
grant execute on function public.ledger_save_affordability(text,text,jsonb,text,text,text), public.ledger_client_affordability(text), public.ledger_make_client_link(text), public.ledger_make_contract_link(text,text), public.ledger_cancel_any_link(text,text), public.ledger_links() to authenticated;

-- ---------- The client's side (website API only) ----------
-- Who and what a link is for. ok=false means it may no longer be used.
create or replace function public.app_link_target(l public.application_links) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare x applications%rowtype; c clients%rowtype; n loans%rowtype; f client_affordability%rowtype;
begin
  if l.application_id is not null then
    select * into x from applications where id = l.application_id;
    if not found or x.status not in ('new','reviewing') then return jsonb_build_object('ok', false); end if;
    return jsonb_build_object('ok', true, 'kind', 'form', 'id', x.id, 'ref', x.ref, 'name', x.name, 'phone', x.phone, 'employer', x.employer, 'bank', x.bank,
      'amount', x.amount, 'term', x.term_months, 'hasId', coalesce(x.id_number,'') <> '', 'docs', x.meta->'docs', 'affordability', x.meta->'affordability');
  end if;
  select * into c from clients where id = l.client_id and deleted_at is null;
  if not found then return jsonb_build_object('ok', false); end if;
  if l.kind = 'form' then
    select * into f from client_affordability where client_id = c.id order by at desc limit 1;
    return jsonb_build_object('ok', true, 'kind', 'form', 'client', c.id, 'ref', c.ref, 'name', c.name, 'phone', c.phone, 'employer', c.employer, 'bank', c.bank, 'hasId', coalesce(c.id_number,'') <> '',
      'affordability', jsonb_build_object('figures', coalesce(f.figures, jsonb_build_object('gross', c.gross_salary, 'net', c.net_salary, 'other', c.other_income,
        'rent', c.expenses->'rent', 'food', c.expenses->'groceries', 'transport', c.expenses->'transport', 'loans', c.expenses->'otherDebt', 'rest', c.expenses->'other'))));
  end if;
  select * into n from loans where id = l.loan_id and deleted_at is null;
  if not found or n.status not in ('awaiting_payout','issued') or coalesce(n.instalments_paid,0) > 0 or exists (select 1 from q1_contracts where loan_id = n.id)
     or n.principal is distinct from (l.snap->>'principal')::numeric or n.instalment_amount is distinct from (l.snap->>'instalment')::numeric or n.schedule is distinct from l.snap->'schedule'
     or c.id_number is distinct from l.snap->>'id_number' or c.name is distinct from l.snap->>'name' then return jsonb_build_object('ok', false); end if;
  return jsonb_build_object('ok', true, 'kind', 'contract', 'client', c.id, 'clientRef', c.ref, 'loan', n.id, 'ref', n.ref, 'name', c.name, 'phone', c.phone, 'path', l.contract_path,
    'principal', n.principal, 'total', n.instalment_amount, 'due', n.schedule->>0, 'by', n.issued_by, 'application', n.application_id);
end $$;

-- The client opens the link with their cell number, and for a contract their ID number too.
-- Five wrong answers end the link. The answer never says which of the two was wrong.
create or replace function public.app_link_open(p_hash text, p_phone text, p_id text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare l application_links%rowtype; t jsonb; idn text;
begin
  select * into l from application_links where token_hash = p_hash for update;
  if not found or l.cancelled_at is not null or l.used_at is not null or l.expires_at < now() or l.wrong_tries >= 5 then
    return jsonb_build_object('state', case when l.used_at is not null then 'used' else 'closed' end, 'kind', l.kind);
  end if;
  t := app_link_target(l);
  if not (t->>'ok')::boolean then return jsonb_build_object('state', 'closed'); end if;
  if l.kind = 'contract' and p_id is null then return jsonb_build_object('state', 'need_id'); end if;
  if l.kind = 'contract' then select regexp_replace(coalesce(id_number,''),'\D','','g') into idn from clients where id = l.client_id; end if;
  if app_phone9(p_phone) is distinct from app_phone9(t->>'phone') or (l.kind = 'contract' and regexp_replace(p_id,'\D','','g') is distinct from idn) then
    update application_links set wrong_tries = wrong_tries + 1 where id = l.id returning * into l;
    return jsonb_build_object('state', case when l.wrong_tries >= 5 then 'closed' else 'wrong' end, 'left', greatest(0, 5 - l.wrong_tries), 'kind', l.kind);
  end if;
  update application_links set opened_at = coalesce(opened_at, now()), wrong_tries = 0 where id = l.id;
  if l.opened_at is null and l.application_id is not null then perform app_link_note(l.application_id, jsonb_build_object('opened', now())); end if;
  return jsonb_build_object('state', 'open', 'link', l.id, 'app', t);
end $$;

-- True while the link may still be used; counts one upload when asked to.
create or replace function public.app_link_alive(p_link uuid, p_upload boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare l application_links%rowtype; t jsonb;
begin
  select * into l from application_links where id = p_link for update;
  if not found or l.cancelled_at is not null or l.used_at is not null or l.expires_at < now() then return jsonb_build_object('ok', false); end if;
  t := app_link_target(l);
  if not (t->>'ok')::boolean then return jsonb_build_object('ok', false); end if;
  if p_upload then
    if l.kind <> 'form' then return jsonb_build_object('ok', false); end if;
    if l.uploads >= 15 then return jsonb_build_object('ok', false, 'full', true); end if;
    update application_links set uploads = uploads + 1 where id = l.id;
  end if;
  return t;
end $$;

-- The new form becomes the one on the application. Nothing is thrown away: the earlier form, the
-- documents it replaces and the old details go to history on the same application.
create or replace function public.app_link_submit(p_link uuid, p_form jsonb, p_docs jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare l application_links%rowtype; x applications%rowtype; m jsonb; kinds text[]; old_docs jsonb; keep jsonb; ch text[] := '{}'; was jsonb;
begin
  select * into l from application_links where id = p_link for update;
  if not found or l.kind <> 'form' or l.cancelled_at is not null or l.used_at is not null or l.expires_at < now() then return jsonb_build_object('ok', false); end if;
  if l.client_id is not null then
    perform aff_to_client(l.client_id, 'client', 'Client', 'client link', null, p_form->'figures', p_form->>'employer', p_form->>'bank', p_form->>'path');
    update clients set id_number = nullif(p_form->>'idNumber',''), id_hmac = coalesce(nullif(p_form->>'idHmac',''), id_hmac) where id = l.client_id and coalesce(id_number,'') = '' and coalesce(p_form->>'idNumber','') <> '';
    update application_links set used_at = now() where id = l.id;
    insert into audit_log(id, at, type, ref, customer, amount, by, comment, updated_by)
    select 'al_' || replace(gen_random_uuid()::text,'-',''), now(), 'AFFORDABILITY FORM UPDATED', coalesce(ref, id), coalesce(name,'—'), 0, 'Client', 'New signed form from the client''s link. The profile now shows these figures.' || case when jsonb_array_length(p_docs) > 1 then ' New documents were added too.' else '' end, 'client link' from clients where id = l.client_id;
    return jsonb_build_object('ok', true);
  end if;
  select * into x from applications where id = l.application_id for update;
  if x.status not in ('new','reviewing') then return jsonb_build_object('ok', false); end if;
  m := coalesce(x.meta,'{}'::jsonb);
  select array_agg(distinct d->>'kind') into kinds from jsonb_array_elements(p_docs) d;
  select coalesce(jsonb_agg(d) filter (where jsonb_typeof(d)='object' and d->>'kind' = any(kinds)), '[]'), coalesce(jsonb_agg(d) filter (where not (jsonb_typeof(d)='object' and coalesce(d->>'kind','') = any(kinds))), '[]')
    into old_docs, keep from jsonb_array_elements(case when jsonb_typeof(m->'docs')='array' then m->'docs' else '[]'::jsonb end) d;
  was := jsonb_build_object('at', now(), 'amount', x.amount, 'employer', x.employer, 'bank', x.bank, 'form', m->'affordability');
  if x.amount is distinct from (p_form->>'amount')::numeric then ch := ch || format('amount R%s to R%s', trunc(x.amount), p_form->>'amount'); end if;
  if lower(coalesce(x.employer,'')) <> lower(p_form->>'employer') then ch := ch || 'employer'::text; end if;
  if lower(coalesce(x.bank,'')) <> lower(p_form->>'bank') then ch := ch || 'bank'::text; end if;
  if coalesce(x.id_number,'') = '' and coalesce(p_form->>'idNumber','') <> '' then ch := ch || 'ID number added'::text; end if;
  if array_length(kinds,1) > 1 then ch := ch || ('new documents: ' || (select string_agg(k, ', ' order by k) from unnest(kinds) k where k <> 'affordability')); end if;
  m := m || jsonb_build_object('docs', keep || p_docs, 'docs_old', coalesce(m->'docs_old','[]'::jsonb) || old_docs,
         'affordability', p_form - 'idNumber' - 'idHmac', 'form_history', coalesce(m->'form_history','[]'::jsonb) || jsonb_build_array(was),
         'link', coalesce(m->'link','{}'::jsonb) || jsonb_build_object('used', now()));
  update applications set amount = (p_form->>'amount')::numeric, employer = p_form->>'employer', bank = p_form->>'bank',
    id_number = case when coalesce(id_number,'') = '' then nullif(p_form->>'idNumber','') else id_number end,
    meta = m, updated_at = now(), updated_by = 'client link' where id = x.id;
  update application_links set used_at = now() where id = l.id;
  insert into audit_log(id, at, type, ref, customer, amount, by, comment, updated_by)
  values ('al_' || replace(gen_random_uuid()::text,'-',''), now(), 'AFFORDABILITY FORM UPDATED', coalesce(x.ref, x.id), coalesce(x.name,'—'), (p_form->>'amount')::numeric, 'Client',
          left('New signed form from the client''s link. ' || case when array_length(ch,1) is null then 'Details unchanged.' else 'Changed: ' || array_to_string(ch, '; ') || '.' end || case when m ? 'assessment' then ' Assess again.' else '' end, 300), 'client link');
  return jsonb_build_object('ok', true, 'ref', x.ref);
end $$;
-- The signature. One contract per loan, so two taps cannot sign twice.
create or replace function public.app_link_sign(p_link uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare l application_links%rowtype; t jsonb; n loans%rowtype;
begin
  select * into l from application_links where id = p_link for update;
  if not found or l.kind <> 'contract' or l.cancelled_at is not null or l.used_at is not null or l.expires_at < now() then return jsonb_build_object('ok', false); end if;
  select * into n from loans where id = l.loan_id for update;
  t := app_link_target(l);
  if not (t->>'ok')::boolean then return jsonb_build_object('ok', false); end if;
  insert into q1_contracts(id, ref, loan_id, client_id, application_id, terms, body, body_sha256, created_by, accepted_at, accepted_session, accepted_ip_hash, signed_path)
  values ('qc_' || replace(gen_random_uuid()::text,'-',''), 'LINK-' || n.ref, n.id, n.client_id, n.application_id,
    jsonb_build_object('principal', n.principal, 'collectionFee', coalesce(n.collection_fee,0), 'total', n.instalment_amount, 'charge', n.instalment_amount - n.principal, 'dueDate', n.schedule->>0, 'source', 'link', 'pdfSha256', p->>'sha256'),
    p->>'body', p->>'body_sha256', 'client link', (p->>'at')::timestamptz, l.id::text, p->>'ip_hash', p->>'path');
  update application_links set used_at = now() where id = l.id;
  insert into audit_log(id, at, type, ref, customer, amount, by, comment, updated_by)
  values ('al_' || replace(gen_random_uuid()::text,'-',''), now(), 'CONTRACT SIGNED', n.ref, coalesce(t->>'name','—'), n.principal, 'Client', 'Signed from the contract link.' || case when n.status = 'awaiting_payout' then ' Ready to pay out.' else '' end, 'client link');
  return jsonb_build_object('ok', true, 'ref', n.ref);
end $$;
revoke all on function public.app_link_target(public.application_links), public.app_link_open(text, text, text), public.app_link_alive(uuid, boolean), public.app_link_submit(uuid, jsonb, jsonb), public.app_link_sign(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.app_link_open(text, text, text), public.app_link_alive(uuid, boolean), public.app_link_submit(uuid, jsonb, jsonb), public.app_link_sign(uuid, jsonb) to service_role;

-- Applying again on the website while the first application still waits: the newest answers now
-- become the application's own (amount, term, employer, bank, purpose). The old ones stay in repeats.
create or replace function public.tg_applications_dedupe() returns trigger
language plpgsql security definer set search_path = public as $$
declare same boolean; t public.applications%rowtype; p9 text := public.app_phone9(new.phone); em text := lower(nullif(trim(new.email),''));
begin
  if new.status is distinct from 'new' or new.source is distinct from 'ecoloan_web' then return new; end if;
  select * into t from public.applications a
   where a.id <> new.id and a.status in ('new','reviewing')
     and ((length(p9)=9 and public.app_phone9(a.phone)=p9) or (em is not null and lower(a.email)=em))
   order by a.created_at desc limit 1;
  if not found then return new; end if;
  -- Only a matching cell number may change details; a match on email alone adds documents, as before.
  same := length(p9)=9 and public.app_phone9(t.phone)=p9;
  new.status := 'merged';
  new.meta := coalesce(new.meta,'{}'::jsonb) || jsonb_build_object('merged_into', t.id, 'merged_at', now(), 'merged_by', 'website');
  update public.applications set
    amount = case when same then coalesce(nullif(new.amount,0), amount) else amount end,
    term_months = case when same then coalesce(nullif(new.term_months,0), term_months) else term_months end,
    employer = case when same then coalesce(nullif(trim(new.employer),''), employer) else employer end,
    bank = case when same then coalesce(nullif(trim(new.bank),''), bank) else bank end,
    purpose = case when same then coalesce(nullif(trim(new.purpose),''), purpose) else purpose end,
    meta = jsonb_set(jsonb_set(coalesce(meta,'{}'::jsonb), '{docs}', public.app_docs_union(meta->'docs', new.meta->'docs')),
           '{repeats}', coalesce(meta->'repeats','[]'::jsonb) || jsonb_build_array(jsonb_build_object(
             'id', new.id, 'ref', new.ref, 'at', now(), 'amount', new.amount, 'term_months', new.term_months,
             'purpose', new.purpose, 'bank', new.bank, 'employer', new.employer, 'by', 'website',
             'was', jsonb_build_object('amount', t.amount, 'term_months', t.term_months, 'purpose', t.purpose, 'bank', t.bank, 'employer', t.employer)))),
    updated_at = now(), updated_by = 'website'
  where id = t.id;
  insert into public.audit_log(id, at, type, ref, customer, amount, by, comment, updated_by)
  values ('al_' || replace(gen_random_uuid()::text,'-',''), now(), 'APPLICATION MERGED', coalesce(t.ref,t.id), coalesce(new.name,'—'),
          coalesce(new.amount,0), 'Website', 'Applied again as '||coalesce(new.ref,new.id)||'. Folded into '||coalesce(t.ref,t.id)||case when same then ', which now shows the newest answers.' else '.' end, 'website');
  return new;
end $$;
