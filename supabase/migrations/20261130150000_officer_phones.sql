-- Pre-approved field officers: when one of these numbers signs in for the first time,
-- the account opens straight away as a field officer.
create table public.officer_phones (
  phone text primary key check (phone ~ '^254[17][0-9]{8}$'),
  added_by uuid references public.profiles (id),
  added_at timestamptz not null default now()
);
alter table public.officer_phones enable row level security;
create policy "admins read" on public.officer_phones for select to authenticated using (public.is_admin());
revoke insert, update, delete on public.officer_phones from anon, authenticated;
grant select on public.officer_phones to authenticated;

insert into public.officer_phones (phone) values
  ('254729021759'), ('254723243871'), ('254753051516'), ('254795881657');

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  is_admin_phone boolean;
  is_officer_phone boolean;
begin
  if new.phone is null or new.phone = '' then
    raise exception 'Pesara accounts must sign in with a phone number';
  end if;
  select exists (select 1 from public.admin_phones where phone = new.phone) into is_admin_phone;
  select exists (select 1 from public.officer_phones where phone = new.phone) into is_officer_phone;
  insert into public.profiles (id, phone, role, status)
  values (
    new.id,
    new.phone,
    case when is_admin_phone then 'admin'::public.app_role
         when is_officer_phone then 'officer'::public.app_role
         else 'member'::public.app_role end,
    case when is_admin_phone or is_officer_phone then 'active'::public.member_status else 'pending_kyc'::public.member_status end
  );
  if is_admin_phone or is_officer_phone then
    perform public.open_member_account(new.id);
  end if;
  return new;
end;
$$;
revoke execute on function public.handle_new_user() from public, anon, authenticated;

-- Admins add a field officer by phone: switches on an existing account, or pre-approves the number.
create or replace function public.add_field_officer(p_phone text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not public.is_admin() then raise exception 'Only admins can add field officers'; end if;
  if coalesce(p_phone, '') !~ '^254[17][0-9]{8}$' then raise exception 'Enter a valid Kenyan mobile number'; end if;
  insert into public.officer_phones (phone, added_by) values (p_phone, auth.uid()) on conflict (phone) do nothing;
  select id into v_id from public.profiles where phone = p_phone;
  if v_id is not null then
    perform public.set_member_role(v_id, 'officer');
    return 'switched_on';
  end if;
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'officer.preapproved', 'phone', p_phone, '{}'::jsonb);
  return 'preapproved';
end;
$$;
revoke execute on function public.add_field_officer(text) from public, anon;
grant execute on function public.add_field_officer(text) to authenticated;
