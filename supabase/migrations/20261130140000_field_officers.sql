-- Field officers register members in person.
-- 1. The officer starts a registration for the member's phone and gets a one-time token.
-- 2. The member receives an SMS code and reads it to the officer: that proves the phone is theirs
--    and is their consent. The officer's app signs in as the member (in a separate session).
-- 3. That member session claims the token, which tags the member to the officer.
-- 4. The officer fills in the member's details and photos; the member submits as usual.

alter type public.app_role add value if not exists 'officer';

alter table public.profiles add column registered_by uuid references public.profiles (id);
create index on public.profiles (registered_by);

create table public.officer_registrations (
  id uuid primary key default gen_random_uuid(),
  token text not null unique default replace(gen_random_uuid()::text, '-', ''),
  officer_id uuid not null references public.profiles (id),
  phone text not null check (phone ~ '^254[17][0-9]{8}$'),
  created_at timestamptz not null default now(),
  claimed_by uuid references public.profiles (id),
  claimed_at timestamptz
);
create index on public.officer_registrations (officer_id);
alter table public.officer_registrations enable row level security;
create policy "officer reads own" on public.officer_registrations for select to authenticated
  using (officer_id = auth.uid() or public.is_admin());
revoke insert, update, delete on public.officer_registrations from anon, authenticated;
grant select on public.officer_registrations to authenticated;

create or replace function public.is_officer()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.profiles
                 where id = auth.uid() and role::text in ('officer', 'admin') and status = 'active');
$$;
revoke execute on function public.is_officer() from public, anon;
grant execute on function public.is_officer() to authenticated;

create or replace function public.start_registration(p_phone text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_token text;
begin
  if not public.is_officer() then raise exception 'Only field officers can register members'; end if;
  if coalesce(p_phone, '') !~ '^254[17][0-9]{8}$' then raise exception 'Enter a valid Kenyan mobile number'; end if;
  if exists (select 1 from public.profiles where id = auth.uid() and phone = p_phone) then
    raise exception 'That is your own number';
  end if;
  if exists (select 1 from public.profiles where phone = p_phone and status <> 'pending_kyc') then
    raise exception 'This number already has a Pesara account';
  end if;
  insert into public.officer_registrations (officer_id, phone) values (auth.uid(), p_phone) returning token into v_token;
  return v_token;
end;
$$;
revoke execute on function public.start_registration(text) from public, anon;
grant execute on function public.start_registration(text) to authenticated;

-- Called from the member's own session, right after they confirm the SMS code.
create or replace function public.claim_registration(p_token text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.officer_registrations;
  v_phone text;
begin
  select phone into v_phone from public.profiles where id = auth.uid() and status = 'pending_kyc';
  if v_phone is null then raise exception 'This account is not waiting for registration'; end if;
  select * into r from public.officer_registrations
  where token = p_token and claimed_by is null and created_at > now() - interval '2 hours' for update;
  if r.id is null or r.phone <> v_phone then raise exception 'This registration link is not valid. Start again.'; end if;
  update public.officer_registrations set claimed_by = auth.uid(), claimed_at = now() where id = r.id;
  update public.profiles set registered_by = r.officer_id where id = auth.uid() and registered_by is null;
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'member.registered_by_officer', 'profile', auth.uid()::text, jsonb_build_object('officer_id', r.officer_id));
end;
$$;
revoke execute on function public.claim_registration(text) from public, anon;
grant execute on function public.claim_registration(text) to authenticated;

-- The officer's list of the people they registered, newest first.
create or replace function public.my_registrations()
returns table (member_id uuid, full_name text, phone text, status text, starter_pack text, registered_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.full_name, p.phone, p.status::text,
         coalesce((select f.status from public.member_fees f where f.member_id = p.id and f.kind = 'registration'), 'not yet'),
         p.created_at
  from public.profiles p
  where p.registered_by = auth.uid() and public.is_officer()
  order by p.created_at desc
  limit 200;
$$;
revoke execute on function public.my_registrations() from public, anon;
grant execute on function public.my_registrations() to authenticated;

-- Admins make someone a field officer (or take it away). Officers are staff: their account is opened at once.
create or replace function public.set_member_role(p_member uuid, p_role text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'Only admins can change roles'; end if;
  if p_role not in ('member', 'officer') then raise exception 'Role must be member or officer'; end if;
  if p_member = auth.uid() then raise exception 'You cannot change your own role'; end if;
  update public.profiles set role = p_role::public.app_role,
    status = case when p_role = 'officer' then 'active'::public.member_status else status end
  where id = p_member and role::text <> 'admin';
  if not found then raise exception 'Member not found'; end if;
  if p_role = 'officer' and not exists (select 1 from public.profiles where id = p_member and member_no is not null) then
    perform public.open_member_account(p_member);
  end if;
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'member.role_changed', 'profile', p_member::text, jsonb_build_object('role', p_role));
end;
$$;
revoke execute on function public.set_member_role(uuid, text) from public, anon;
grant execute on function public.set_member_role(uuid, text) to authenticated;
