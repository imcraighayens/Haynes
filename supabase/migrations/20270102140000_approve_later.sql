-- "Approve now, loan later" in Ledger. An admin may approve an application before the assessment is
-- done, with a reason for the logbook. The application keeps its open status, so the assessment, the
-- affordability form and the client link still work. No loan may be made from it until the
-- affordability assessment is done (National Credit Act, section 81).
create or replace function public.ledger_approve_later(p_app text, p_reason text, p_undo boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare x applications%rowtype; v_by text; mail text := auth.jwt() ->> 'email'; why text := left(trim(coalesce(p_reason,'')),300); note jsonb;
begin
  if not coalesce(is_admin(), false) then raise exception 'Only an admin can approve before the assessment.' using errcode = '42501'; end if;
  select * into x from applications where id = p_app for update;
  if not found then raise exception 'That application was not found. Refresh and try again.'; end if;
  if x.status not in ('new','reviewing') then raise exception 'This application is already answered.'; end if;
  select e.name into v_by from employees e where lower(e.email) = lower(mail) limit 1; v_by := coalesce(v_by, mail);
  if p_undo then
    if not coalesce(x.meta,'{}'::jsonb) ? 'later' then return jsonb_build_object('ok', true); end if;
    update applications set meta = meta - 'later', updated_at = now(), updated_by = mail where id = p_app;
  else
    if length(why) < 5 then raise exception 'Give a short reason. It goes in the logbook.'; end if;
    if coalesce(x.meta,'{}'::jsonb) ? 'later' then raise exception 'This application is already approved for a later loan.'; end if;
    if x.fraud_flag then raise exception 'This application is marked suspected fraud, so it cannot be approved this way.'; end if;
    note := jsonb_build_object('at', now(), 'by', v_by, 'reason', why);
    update applications set meta = coalesce(meta,'{}'::jsonb) || jsonb_build_object('later', note), updated_at = now(), updated_by = mail where id = p_app;
  end if;
  insert into audit_log(id, at, type, ref, customer, amount, by, comment, updated_by)
  values ('al_' || replace(gen_random_uuid()::text,'-',''), now(), case when p_undo then 'APPROVAL TAKEN BACK' else 'APPROVED, LOAN LATER' end, coalesce(x.ref, x.id), coalesce(x.name,'—'), coalesce(x.amount,0), v_by,
    case when p_undo then 'Moved back to waiting.' else 'Approved before the assessment. No loan until the assessment is done. Reason: ' || why end, mail);
  return jsonb_build_object('ok', true, 'later', note);
end $$;
revoke all on function public.ledger_approve_later(text, text, boolean) from public, anon;
grant execute on function public.ledger_approve_later(text, text, boolean) to authenticated;

create or replace function public.tg_loan_needs_assessment() returns trigger
language plpgsql security definer set search_path = public as $$
declare m jsonb;
begin
  if new.application_id is null then return new; end if;
  select coalesce(meta,'{}'::jsonb) into m from applications where id = new.application_id;
  if m ? 'later' and jsonb_typeof(m->'assessment') is distinct from 'object' and jsonb_typeof(m->'override') is distinct from 'object' then
    raise exception 'The assessment is needed before this loan can be made.' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists ledger_loan_needs_assessment on public.loans;
create trigger ledger_loan_needs_assessment before insert on public.loans for each row execute function public.tg_loan_needs_assessment();
