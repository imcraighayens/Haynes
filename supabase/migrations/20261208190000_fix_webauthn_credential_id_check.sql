-- 8 Dec 2026. Face ID could never be saved: the check on q1_webauthn_credentials.id used
-- {16,256}, but Postgres regular expressions allow at most 255 repeats, so every insert failed
-- with 2201B "invalid repetition count(s)" (seen in production at 18:56 SAST). The table is empty.
do $$ begin
  if (select count(*) from public.q1_webauthn_credentials) > 0 then
    raise exception 'q1_webauthn_credentials is not empty; review before changing the check';
  end if;
end $$;
alter table public.q1_webauthn_credentials drop constraint q1_webauthn_credential_id;
alter table public.q1_webauthn_credentials add constraint q1_webauthn_credential_id
  check (char_length(id) between 16 and 256 and id ~ '^[A-Za-z0-9_-]+$');
