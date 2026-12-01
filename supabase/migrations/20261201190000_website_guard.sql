-- Website contact form: anyone may write in (the form needs no sign-in), so stop floods and spam.
-- At most 3 enquiries per email per hour and 40 in total per hour; links-heavy messages are refused.
create or replace function public.enquiry_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.created_at := now();
  if (select count(*) from public.enquiries where lower(email) = lower(new.email) and created_at > now() - interval '1 hour') >= 3 then
    raise exception 'Too many messages from this email. Please try again later.';
  end if;
  if (select count(*) from public.enquiries where created_at > now() - interval '1 hour') >= 40 then
    raise exception 'We are receiving a lot of messages. Please try again later.';
  end if;
  if (select count(*) from regexp_matches(new.message, 'https?://', 'g')) > 2 then
    raise exception 'Please remove the links from your message.';
  end if;
  return new;
end;
$$;
revoke execute on function public.enquiry_guard() from public, anon, authenticated;
create trigger enquiries_guard before insert on public.enquiries for each row execute function public.enquiry_guard();

-- Daily self-check also watches the website form.
do $$
declare d text := pg_get_functiondef('public.security_selfcheck()'::regprocedure);
begin
  if position('Website form busy' in d) = 0 then
    d := replace(d, '  select count(*) filter (where e->>''level'' = ''critical'')',
      '  if (select count(*) from public.enquiries where created_at > now() - interval ''24 hours'') > 100 then
    f := f || jsonb_build_object(''level'', ''warning'', ''check'', ''Website form busy (possible spam)'',
      ''detail'', (select count(*)::text from public.enquiries where created_at > now() - interval ''24 hours'') || '' in 24h'');
  end if;
  if not exists (select 1 from pg_trigger where tgname = ''enquiries_guard'') then
    f := f || jsonb_build_object(''level'', ''critical'', ''check'', ''Website form flood guard missing'', ''detail'', ''enquiries'');
  end if;

  select count(*) filter (where e->>''level'' = ''critical'')');
    if position('Website form busy' in d) = 0 then raise exception 'selfcheck patch failed'; end if;
    execute d;
  end if;
end $$;
