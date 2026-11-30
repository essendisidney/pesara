-- Segregation of duties.
--   Operations (Head of Operations): oversees field officers and members. Reads members, KYC,
--   registrations and collections; approves or rejects members; adds and removes field officers;
--   sees the overview and officer activity; can register members. Cannot move or confirm money,
--   change payment details, make stock offers, pay suppliers, waive fees or read the ledger.
--   Admin (finance): everything money-related, as before.

create table public.operations_phones (
  phone text primary key check (phone ~ '^254[17][0-9]{8}$'),
  added_at timestamptz not null default now()
);
alter table public.operations_phones enable row level security;
revoke all on public.operations_phones from anon, authenticated;

create or replace function public.is_operations()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role::text = 'operations' and status = 'active');
$$;
create or replace function public.is_staff()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role::text in ('admin', 'operations') and status = 'active');
$$;
revoke execute on function public.is_operations() from public, anon;
revoke execute on function public.is_staff() from public, anon;
grant execute on function public.is_operations() to authenticated;
grant execute on function public.is_staff() to authenticated;

-- Operations staff can register members too (collections still need finance to confirm).
do $$
declare d text;
begin
  d := pg_get_functiondef('public.is_officer()'::regprocedure);
  d := replace(d, $q$('officer', 'admin')$q$, $q$('officer', 'admin', 'operations')$q$);
  execute d;
end $$;

-- Oversight functions open to operations as well as admin.
do $$
declare
  f text;
  d text;
begin
  foreach f in array array[
    'public.review_member(uuid,text,text)',
    'public.add_field_officer(text)',
    'public.set_member_role(uuid,text)',
    'public.admin_overview()',
    'public.admin_officers()'
  ] loop
    d := pg_get_functiondef(f::regprocedure);
    d := replace(d, 'public.is_admin()', 'public.is_staff()');
    execute d;
  end loop;
end $$;

-- Operations cannot change the role of admins or other operations staff.
do $$
declare d text;
begin
  d := pg_get_functiondef('public.set_member_role(uuid,text)'::regprocedure);
  d := replace(d, $q$role::text <> 'admin'$q$, $q$role::text not in ('admin', 'operations')$q$);
  execute d;
end $$;

-- Read access for operations (added alongside the existing policies).
create policy "operations read" on public.profiles for select to authenticated using (public.is_operations());
create policy "operations read" on public.dukas for select to authenticated using (public.is_operations());
create policy "operations read" on public.member_reviews for select to authenticated using (public.is_operations());
create policy "operations read" on public.member_work for select to authenticated using (public.is_operations());
create policy "operations read" on public.member_fees for select to authenticated using (public.is_operations());
create policy "operations read" on public.savings_deposits for select to authenticated using (public.is_operations());
create policy "operations read" on public.remittances for select to authenticated using (public.is_operations());
create policy "operations read" on public.remittance_lines for select to authenticated using (public.is_operations());
create policy "operations read" on public.remittance_payments for select to authenticated using (public.is_operations());
create policy "operations read" on public.quick_registrations for select to authenticated using (public.is_operations());
create policy "operations read" on public.officer_phones for select to authenticated using (public.is_operations());
create policy "operations read" on public.enquiries for select to authenticated using (public.is_operations());
create policy "operations read" on public.waitlist for select to authenticated using (public.is_operations());
create policy "operations read" on public.payment_claims for select to authenticated using (public.is_operations());
create policy "operations read" on public.stock_requests for select to authenticated using (public.is_operations());
create policy "operations read kyc" on storage.objects for select to authenticated
  using (bucket_id = 'kyc' and public.is_operations());

-- A number on the operations list opens as active operations staff on first sign-in.
create or replace function public.on_profile_created_link()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  q public.quick_registrations;
begin
  if exists (select 1 from public.operations_phones where phone = new.phone) and new.role::text = 'member' then
    update public.profiles set role = 'operations', status = 'active' where id = new.id;
    return new;
  end if;
  update public.remittances set officer_id = new.id where officer_id is null and officer_phone = new.phone;
  select * into q from public.quick_registrations where phone = new.phone and claimed_by is null;
  if q.id is not null and new.role::text = 'member' then
    update public.profiles set full_name = coalesce(full_name, q.full_name), member_type = coalesce(member_type, q.member_type),
      registered_by = coalesce(registered_by, q.officer_id) where id = new.id;
    update public.quick_registrations set claimed_by = new.id, claimed_at = now() where id = q.id;
  end if;
  perform public.link_collection_lines(new.id);
  return new;
end;
$$;
