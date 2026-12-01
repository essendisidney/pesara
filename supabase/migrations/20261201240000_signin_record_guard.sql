-- A sign-in record added by hand with empty (NULL) token fields makes the sign-in service fail
-- before it sends the code. Fill those fields on insert, and have the daily self-check catch any.
do $outer$
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'auth' and table_name = 'users' and column_name = 'confirmation_token') then
    return;  -- test database without the full auth schema
  end if;

  execute $f$
    create or replace function public.auth_user_blank_tokens()
    returns trigger language plpgsql security definer set search_path = '' as $b$
    begin
      new.confirmation_token := coalesce(new.confirmation_token, '');
      new.recovery_token := coalesce(new.recovery_token, '');
      new.email_change_token_new := coalesce(new.email_change_token_new, '');
      new.email_change_token_current := coalesce(new.email_change_token_current, '');
      new.email_change := coalesce(new.email_change, '');
      new.phone_change := coalesce(new.phone_change, '');
      new.phone_change_token := coalesce(new.phone_change_token, '');
      new.reauthentication_token := coalesce(new.reauthentication_token, '');
      return new;
    end;
    $b$;
  $f$;
  revoke execute on function public.auth_user_blank_tokens() from public, anon, authenticated;
  drop trigger if exists auth_users_blank_tokens on auth.users;
  create trigger auth_users_blank_tokens before insert or update on auth.users for each row execute function public.auth_user_blank_tokens();

  update auth.users set confirmation_token = coalesce(confirmation_token, '') where confirmation_token is null or recovery_token is null
    or email_change_token_new is null or email_change is null or phone_change is null or phone_change_token is null
    or email_change_token_current is null or reauthentication_token is null;
end $outer$;

-- Self-check: anyone whose sign-in record can't receive a code.
do $$
declare d text := pg_get_functiondef('public.security_selfcheck()'::regprocedure);
begin
  if position('Sign-in record cannot receive codes' in d) > 0 then return; end if;
  d := replace(d, $r$  select count(*) filter (where e->>'level' = 'critical'), count(*) filter (where e->>'level' = 'warning')$r$,
$r$  if exists (select 1 from information_schema.columns where table_schema = 'auth' and table_name = 'users' and column_name = 'confirmation_token') then
    for x in execute 'select phone from auth.users where confirmation_token is null or recovery_token is null or phone_change_token is null or reauthentication_token is null' loop
      f := f || jsonb_build_object('level', 'critical', 'check', 'Sign-in record cannot receive codes', 'detail', x.phone);
    end loop;
  end if;

  select count(*) filter (where e->>'level' = 'critical'), count(*) filter (where e->>'level' = 'warning')$r$);
  if position('Sign-in record cannot receive codes' in d) = 0 then raise exception 'selfcheck patch failed'; end if;
  execute d;
end $$;
