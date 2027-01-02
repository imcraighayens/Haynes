-- The assessment advises and never blocks (Craig, 2 Jan 2027). A loan may be made from an
-- application approved with "Approve now, loan later" without a saved assessment. The logbook still
-- says what was and was not on file when the loan was made.
begin;
drop trigger if exists ledger_loan_needs_assessment on public.loans;
drop function if exists public.tg_loan_needs_assessment();
do $do$
declare f text := pg_get_functiondef('public.ledger_approve_later(text,text,boolean)'::regprocedure); a text := 'Approved before the assessment. No loan until the assessment is done. Reason: ';
begin
  if position(a in f) > 0 then
    execute replace(replace(f, a, 'Approved. The loan is made later. Reason: '), 'Only an admin can approve before the assessment.', 'Only an admin can approve for a later loan.');
  end if;
end $do$;
-- A person records the decision without the Assess tool. Marked manual, with their name. The earlier
-- assessment is kept in assessment_old. Only the decision is needed.
create or replace function public.ledger_manual_assessment(p_app text, p_decision text, p_in numeric, p_out numeric, p_note text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare x applications%rowtype; v_by text; mail text := auth.jwt() ->> 'email'; a jsonb; m jsonb; d text := upper(coalesce(p_decision,'')); note text := left(trim(coalesce(p_note,'')),300); i numeric := coalesce(p_in,0); o numeric := coalesce(p_out,0);
begin
  if not coalesce(is_staff(), false) then raise exception 'Only Ledger staff can assess an application.' using errcode = '42501'; end if;
  if d not in ('APPROVE','REFER','DECLINE') then raise exception 'Choose your decision: Approve, Refer or Decline.'; end if;
  if i < 0 or i > 9999999 or o < 0 or o > 9999999 then raise exception 'Check the amounts.'; end if;
  select * into x from applications where id = p_app for update;
  if not found then raise exception 'That application was not found. Refresh and try again.'; end if;
  if x.status not in ('new','reviewing') then raise exception 'This application is already answered.'; end if;
  select e.name into v_by from employees e where lower(e.email) = lower(mail) limit 1; v_by := coalesce(v_by, mail);
  m := coalesce(x.meta,'{}'::jsonb);
  a := jsonb_build_object('at', now(), 'by', v_by, 'email', mail, 'decision', d, 'manual', true, 'netPay', i, 'moneyOut', o, 'notes', note, 'amount', coalesce(x.amount,0), 'term', coalesce(x.term_months,1));
  if jsonb_typeof(m->'assessment') = 'object' then m := m || jsonb_build_object('assessment_old', coalesce(m->'assessment_old','[]'::jsonb) || jsonb_build_array(m->'assessment')); end if;
  update applications set meta = m || jsonb_build_object('assessment', a), updated_at = now(), updated_by = mail where id = p_app;
  insert into audit_log(id, at, type, ref, customer, amount, by, comment, updated_by)
  values ('al_' || replace(gen_random_uuid()::text,'-',''), now(), 'APPLICATION ASSESSED', coalesce(x.ref, x.id), coalesce(x.name,'—'), coalesce(x.amount,0), v_by,
    'Manual assessment: ' || initcap(d) || '. Money in ' || case when i > 0 then 'R' || trunc(i) else 'not filled in' end || ', money out ' || case when o > 0 then 'R' || trunc(o) else 'not filled in' end || '.' || case when note <> '' then ' Note: ' || note else '' end, mail);
  return jsonb_build_object('ok', true, 'assessment', a);
end $$;
revoke all on function public.ledger_manual_assessment(text, text, numeric, numeric, text) from public, anon;
grant execute on function public.ledger_manual_assessment(text, text, numeric, numeric, text) to authenticated;
commit;
