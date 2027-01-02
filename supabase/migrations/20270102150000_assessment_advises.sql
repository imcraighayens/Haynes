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
commit;
