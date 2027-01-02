-- One link per application that lets the client correct their affordability form, add their ID
-- number and replace documents. Staff make and cancel links in Ledger. The link itself is never
-- stored, only its SHA-256. The website API (service role) is the only reader of this table.
create table if not exists public.application_links (
  id uuid primary key default gen_random_uuid(),
  application_id text not null references public.applications(id) on delete cascade,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  created_by text not null,
  expires_at timestamptz not null,
  cancelled_at timestamptz,
  opened_at timestamptz,
  used_at timestamptz,
  wrong_tries int not null default 0,
  uploads int not null default 0
);
create index if not exists application_links_app on public.application_links(application_id);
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

-- The client opens the link with the cell number they applied with. Five wrong numbers end the link.
create or replace function public.app_link_open(p_hash text, p_phone text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare l application_links%rowtype; x applications%rowtype;
begin
  select * into l from application_links where token_hash = p_hash for update;
  if not found or l.cancelled_at is not null or l.used_at is not null or l.expires_at < now() or l.wrong_tries >= 5 then
    return jsonb_build_object('state', case when l.used_at is not null then 'used' else 'closed' end);
  end if;
  select * into x from applications where id = l.application_id;
  if not found or x.status not in ('new','reviewing') then return jsonb_build_object('state', 'closed'); end if;
  if app_phone9(p_phone) is distinct from app_phone9(x.phone) then
    update application_links set wrong_tries = wrong_tries + 1 where id = l.id returning * into l;
    return jsonb_build_object('state', case when l.wrong_tries >= 5 then 'closed' else 'wrong' end, 'left', greatest(0, 5 - l.wrong_tries));
  end if;
  update application_links set opened_at = coalesce(opened_at, now()), wrong_tries = 0 where id = l.id;
  if l.opened_at is null then perform app_link_note(x.id, jsonb_build_object('opened', now())); end if;
  return jsonb_build_object('state', 'open', 'link', l.id, 'app', jsonb_build_object('id', x.id, 'ref', x.ref, 'name', x.name, 'phone', x.phone,
    'employer', x.employer, 'bank', x.bank, 'amount', x.amount, 'term', x.term_months, 'hasId', coalesce(x.id_number,'') <> '', 'docs', x.meta->'docs', 'affordability', x.meta->'affordability'));
end $$;

-- True while the link may still be used; counts one upload when asked to.
create or replace function public.app_link_alive(p_link uuid, p_upload boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare l application_links%rowtype; x applications%rowtype;
begin
  select * into l from application_links where id = p_link for update;
  if not found or l.cancelled_at is not null or l.used_at is not null or l.expires_at < now() then return jsonb_build_object('ok', false); end if;
  select * into x from applications where id = l.application_id;
  if x.status not in ('new','reviewing') then return jsonb_build_object('ok', false); end if;
  if p_upload then
    if l.uploads >= 15 then return jsonb_build_object('ok', false, 'full', true); end if;
    update application_links set uploads = uploads + 1 where id = l.id;
  end if;
  return jsonb_build_object('ok', true, 'id', x.id, 'ref', x.ref, 'name', x.name, 'phone', x.phone, 'amount', x.amount, 'term', x.term_months, 'hasId', coalesce(x.id_number,'') <> '');
end $$;

-- The new form becomes the one on the application. Nothing is thrown away: the earlier form, the
-- documents it replaces and the old details go to history on the same application.
create or replace function public.app_link_submit(p_link uuid, p_form jsonb, p_docs jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare l application_links%rowtype; x applications%rowtype; m jsonb; kinds text[]; old_docs jsonb; keep jsonb; ch text[] := '{}'; was jsonb;
begin
  select * into l from application_links where id = p_link for update;
  if not found or l.cancelled_at is not null or l.used_at is not null or l.expires_at < now() then return jsonb_build_object('ok', false); end if;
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
         'affordability', p_form - 'idNumber', 'form_history', coalesce(m->'form_history','[]'::jsonb) || jsonb_build_array(was),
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
revoke all on function public.app_link_open(text, text), public.app_link_alive(uuid, boolean), public.app_link_submit(uuid, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.app_link_open(text, text), public.app_link_alive(uuid, boolean), public.app_link_submit(uuid, jsonb, jsonb) to service_role;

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
