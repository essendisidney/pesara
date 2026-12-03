-- Fatma Mohammed heads Growth. Operations access (leads, members, performance; never money), Growth desk.
-- Her phone signs in with an SMS code; the profile becomes operations on first sign-in.
alter table public.operations_phones add column if not exists desk text check (desk in ('ceo', 'finance', 'operations', 'growth', 'it'));
alter table public.operations_phones add column if not exists full_name text;
insert into public.operations_phones (phone, desk, full_name) values ('254799334221', 'growth', 'Fatma Mohammed')
on conflict (phone) do update set desk = excluded.desk, full_name = excluded.full_name;

-- When a staff profile is created or promoted, take its department and name from the list.
create or replace function public.apply_staff_desk() returns trigger
language plpgsql security definer set search_path to '' as $$
declare o public.operations_phones;
begin
  if new.role::text in ('admin', 'operations') and new.desk is null then
    select * into o from public.operations_phones where phone = new.phone;
    if o.phone is not null then
      new.desk := o.desk;
      new.full_name := coalesce(new.full_name, o.full_name);
    end if;
  end if;
  return new;
end $$;
drop trigger if exists profiles_apply_staff_desk on public.profiles;
create trigger profiles_apply_staff_desk before insert or update of role on public.profiles
  for each row execute function public.apply_staff_desk();
revoke all on function public.apply_staff_desk() from public, anon, authenticated;
