-- 8 Dec 2026 (Craig: "Go all"). No row is read, changed or removed.
--
-- 1. Private bucket for documents staff upload on a client or loan page in the Ledger
--    (payslips, bank statements, signed agreements). Signed-in staff can read and add files.
--    Nobody can overwrite or delete a file through the API: there is no update or delete policy.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('ledger-docs', 'ledger-docs', false, 10485760,
        array['application/pdf','image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;

drop policy if exists "ledger docs staff read" on storage.objects;
create policy "ledger docs staff read" on storage.objects
  for select to authenticated
  using (bucket_id = 'ledger-docs' and public.is_staff());

drop policy if exists "ledger docs staff add" on storage.objects;
create policy "ledger docs staff add" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'ledger-docs' and public.is_staff()
              and (storage.foldername(name))[1] in ('clients', 'loans'));

-- 2. The two backup tables are for the server and the owner only.
revoke all on table public._principal_fix_backup_20261202 from anon, authenticated;
revoke all on table public._recon_backup_20261130 from anon, authenticated;

-- 3. TRUNCATE empties a table without row security or the no-delete triggers.
--    Neither app uses it (the API has no truncate), so signed-in users lose it everywhere.
--    TRIGGER and REFERENCES are not used by the apps either.
do $$
declare r record;
begin
  for r in
    select n.nspname, c.relname
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname in ('public', 'quik1') and c.relkind in ('r', 'p')
  loop
    execute format('revoke truncate, trigger, references on table %I.%I from anon, authenticated', r.nspname, r.relname);
  end loop;
end $$;
