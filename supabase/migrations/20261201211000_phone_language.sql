-- Officers choose the SMS language when they register someone, often before that person has opened
-- the app. Keep it by phone; the member's own choice in the app updates it.
create table public.phone_languages (
  phone text primary key check (phone ~ '^254[17][0-9]{8}$'),
  language text not null check (language in ('en', 'sw')),
  set_by uuid references public.profiles (id),
  updated_at timestamptz not null default now()
);
alter table public.phone_languages enable row level security;
create policy "staff read phone languages" on public.phone_languages for select to authenticated using ((select public.is_staff()) or (select public.is_admin()));

create or replace function public.set_phone_language(p_phone text, p_language text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not (public.is_admin() or public.is_staff()) then raise exception 'Staff only'; end if;
  if p_language not in ('en', 'sw') then raise exception 'Choose English or Kiswahili'; end if;
  if p_phone !~ '^254[17][0-9]{8}$' then raise exception 'Enter a valid Kenyan mobile number'; end if;
  insert into public.phone_languages (phone, language, set_by) values (p_phone, p_language, auth.uid())
  on conflict (phone) do update set language = excluded.language, set_by = excluded.set_by, updated_at = now();
  update public.profiles set language = p_language where phone = p_phone and role::text = 'member';
end;
$$;
revoke execute on function public.set_phone_language(text, text) from public, anon;
grant execute on function public.set_phone_language(text, text) to authenticated;

-- The member's own choice wins and is remembered for their phone too.
create or replace function public.set_my_language(p_language text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_phone text;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if p_language not in ('en', 'sw') then raise exception 'Choose English or Kiswahili'; end if;
  update public.profiles set language = p_language where id = auth.uid() returning phone into v_phone;
  if v_phone is not null then
    insert into public.phone_languages (phone, language, set_by) values (v_phone, p_language, auth.uid())
    on conflict (phone) do update set language = excluded.language, set_by = excluded.set_by, updated_at = now();
  end if;
end;
$$;

-- New accounts start in the language their officer chose.
create or replace function public.profile_language_from_phone()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  select language into new.language from public.phone_languages where phone = new.phone;
  new.language := coalesce(new.language, 'en');
  return new;
end;
$$;
revoke execute on function public.profile_language_from_phone() from public, anon, authenticated;
create trigger profiles_language_from_phone before insert on public.profiles for each row execute function public.profile_language_from_phone();

create or replace function public.sms_language()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if coalesce((select language from public.profiles where phone = new.phone limit 1),
              (select language from public.phone_languages where phone = new.phone)) = 'sw' then
    new.message := left(public.sms_to_swahili(new.message), 480);
  end if;
  return new;
end;
$$;
