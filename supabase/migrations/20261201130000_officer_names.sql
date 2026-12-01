-- Field officers can be named before they sign in, so reports show names instead of numbers.
alter table public.officer_phones add column if not exists full_name text;

do $$
declare d text := pg_get_functiondef('public.performance_report(int)'::regprocedure);
begin
  d := replace(d, $x$'name', s.full_name, 'phone', s.phone$x$,
    $x$'name', coalesce(s.full_name, (select op.full_name from public.officer_phones op where op.phone = s.phone)), 'phone', s.phone$x$);
  if d not like '%op.full_name from public.officer_phones op%' then raise exception 'performance_report patch failed'; end if;
  execute d;
end $$;

-- When an officer signs in, their name carries over to their profile.
create or replace function public.officer_name_from_list() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.full_name is null then
    new.full_name := (select full_name from public.officer_phones where phone = new.phone);
  end if;
  return new;
end;
$$;
revoke execute on function public.officer_name_from_list() from public, anon, authenticated;
create trigger profiles_officer_name before insert on public.profiles for each row execute function public.officer_name_from_list();
