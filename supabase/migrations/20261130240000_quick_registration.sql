-- One-minute registration: a field officer records name, phone, member type and town.
-- The member finishes their own details (ID, photos) when they first sign in with that number.

create table public.quick_registrations (
  id uuid primary key default gen_random_uuid(),
  officer_id uuid not null references public.profiles (id),
  phone text not null unique check (phone ~ '^254[17][0-9]{8}$'),
  full_name text not null check (length(full_name) between 2 and 80),
  member_type text not null check (member_type in ('duka', 'rider', 'trader', 'chama')),
  town text check (town is null or length(town) <= 60),
  created_at timestamptz not null default now(),
  claimed_by uuid references public.profiles (id),
  claimed_at timestamptz
);
alter table public.quick_registrations enable row level security;
create policy "officer or admin" on public.quick_registrations for select to authenticated
  using (officer_id = auth.uid() or public.is_admin());
revoke insert, update, delete on public.quick_registrations from anon, authenticated;
grant select on public.quick_registrations to authenticated;

create or replace function public.quick_register(p_phone text, p_name text, p_type text, p_town text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := regexp_replace(trim(coalesce(p_name, '')), '\s+', ' ', 'g');
  v_town text := nullif(trim(coalesce(p_town, '')), '');
  q public.quick_registrations;
  pr public.profiles;
begin
  if not public.is_officer() then raise exception 'Only field officers can register members'; end if;
  if p_phone !~ '^254[17][0-9]{8}$' then raise exception 'Enter the member''s Kenyan mobile number'; end if;
  if p_phone = (select phone from public.profiles where id = auth.uid()) then raise exception 'You cannot register your own number'; end if;
  if length(v_name) < 2 then raise exception 'Enter the member''s name'; end if;
  if p_type not in ('duka', 'rider', 'trader', 'chama') then raise exception 'Choose what the member does'; end if;

  select * into pr from public.profiles where phone = p_phone;
  if pr.id is not null then
    if pr.registered_by is not null and pr.registered_by <> auth.uid() then
      raise exception 'Another field officer already registered this number';
    end if;
    if pr.role::text <> 'member' then raise exception 'This number belongs to a Pesara staff account'; end if;
    update public.profiles set registered_by = coalesce(registered_by, auth.uid()), full_name = coalesce(full_name, v_name),
      member_type = coalesce(member_type, p_type) where id = pr.id;
    return 'existing';
  end if;

  select * into q from public.quick_registrations where phone = p_phone;
  if q.id is not null and q.officer_id <> auth.uid() then raise exception 'Another field officer already registered this number'; end if;
  insert into public.quick_registrations (officer_id, phone, full_name, member_type, town)
  values (auth.uid(), p_phone, v_name, p_type, v_town)
  on conflict (phone) do update set full_name = excluded.full_name, member_type = excluded.member_type, town = excluded.town;

  -- Collections an admin recorded for this officer by name only now get this member's phone.
  update public.remittance_lines l set member_phone = p_phone
  from public.remittances r
  where r.id = l.remittance_id and l.member_id is null and l.member_phone is null
    and (r.officer_id = auth.uid() or r.officer_phone = (select phone from public.profiles where id = auth.uid()))
    and lower(l.member_name) = lower(v_name);
  return 'new';
end;
$$;
revoke execute on function public.quick_register(text, text, text, text) from public, anon;
grant execute on function public.quick_register(text, text, text, text) to authenticated;

-- When the member first signs in, their account starts with what the officer recorded.
create or replace function public.on_profile_created_link()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  q public.quick_registrations;
begin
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

-- Officers send money for quick-registered members by phone, before those members are on the app.
create or replace function public.submit_collection(p_payments jsonb, p_lines jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_total bigint := 0;
  v_paid bigint := 0;
  v_first text;
  p jsonb;
  l jsonb;
  v_ref text;
  v_amt bigint;
  v_to text;
  v_refs text[] := '{}';
  v_member uuid;
  v_phone text;
  v_name text;
  v_sav bigint;
begin
  if not public.is_officer() then raise exception 'Only field officers can send collections'; end if;
  if jsonb_typeof(coalesce(p_payments, 'null'::jsonb)) <> 'array' or jsonb_array_length(p_payments) = 0 then
    raise exception 'Add the M-Pesa payment for this collection';
  end if;
  if jsonb_typeof(coalesce(p_lines, 'null'::jsonb)) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'Add the members you collected from';
  end if;

  for p in select * from jsonb_array_elements(p_payments) loop
    v_ref := upper(regexp_replace(coalesce(p->>'mpesa_ref', ''), '\s', '', 'g'));
    v_amt := nullif(p->>'amount_minor', '')::bigint;
    v_to := coalesce(nullif(p->>'paid_to', ''), 'kcb');
    if v_ref !~ '^[A-Z0-9]{10}$' then raise exception 'Each M-Pesa reference has 10 letters and numbers, e.g. UKU754JAHB'; end if;
    if v_amt is null or v_amt <= 0 or v_amt % 100 <> 0 then raise exception 'Enter each payment in whole shillings'; end if;
    if v_to not in ('kcb', 'gab') then raise exception 'Choose where the money was paid'; end if;
    if v_ref = any (v_refs)
       or exists (select 1 from public.remittance_payments where mpesa_ref = v_ref)
       or exists (select 1 from public.remittances where mpesa_ref = v_ref)
       or exists (select 1 from public.payment_claims where mpesa_ref = v_ref)
       or exists (select 1 from public.member_fees where reference = v_ref or reference like v_ref || '-%')
       or exists (select 1 from public.stock_payments where reference = v_ref) then
      raise exception 'The M-Pesa reference % has already been used', v_ref;
    end if;
    v_refs := v_refs || v_ref;
    v_paid := v_paid + v_amt;
    if v_first is null then v_first := v_ref; end if;
  end loop;

  insert into public.remittances (officer_id, mpesa_ref, amount_minor) values (auth.uid(), v_first, v_paid)
  returning id into v_id;

  for p in select * from jsonb_array_elements(p_payments) loop
    insert into public.remittance_payments (remittance_id, mpesa_ref, amount_minor, paid_to)
    values (v_id, upper(regexp_replace(p->>'mpesa_ref', '\s', '', 'g')), (p->>'amount_minor')::bigint, coalesce(nullif(p->>'paid_to', ''), 'kcb'));
  end loop;

  for l in select * from jsonb_array_elements(p_lines) loop
    v_member := nullif(l->>'member_id', '')::uuid;
    v_phone := null;
    v_name := null;
    if v_member is not null then
      if not exists (select 1 from public.profiles where id = v_member and (registered_by = auth.uid() or public.is_admin())) then
        raise exception 'You can only send money for members you registered';
      end if;
    else
      select phone, full_name into v_phone, v_name from public.quick_registrations
      where phone = l->>'phone' and claimed_by is null and (officer_id = auth.uid() or public.is_admin());
      if v_phone is null then raise exception 'You can only send money for members you registered'; end if;
    end if;

    if coalesce((l->>'registration')::boolean, false) then
      if (v_member is not null and exists (select 1 from public.member_fees where member_id = v_member and kind = 'registration' and status <> 'due'))
         or exists (select 1 from public.remittance_lines x join public.remittances r on r.id = x.remittance_id
                    where x.item = 'registration' and r.status in ('pending', 'confirmed') and r.id <> v_id
                      and (x.member_id = v_member or (v_phone is not null and x.member_phone = v_phone))) then
        raise exception 'Registration for one of these members is already paid or waiting to be checked';
      end if;
      insert into public.remittance_lines (remittance_id, member_id, member_name, member_phone, item, amount_minor)
      values (v_id, v_member, v_name, v_phone, 'registration', 60000);
      v_total := v_total + 60000;
    end if;
    if coalesce((l->>'passbook')::boolean, false) then
      if (v_member is not null and exists (select 1 from public.member_fees where member_id = v_member and kind = 'passbook'))
         or exists (select 1 from public.remittance_lines x join public.remittances r on r.id = x.remittance_id
                    where x.item = 'passbook' and r.status in ('pending', 'confirmed') and r.id <> v_id
                      and (x.member_id = v_member or (v_phone is not null and x.member_phone = v_phone))) then
        raise exception 'One of these members already has a Passbook';
      end if;
      insert into public.remittance_lines (remittance_id, member_id, member_name, member_phone, item, amount_minor)
      values (v_id, v_member, v_name, v_phone, 'passbook', 10000);
      v_total := v_total + 10000;
    end if;
    v_sav := coalesce(nullif(l->>'savings_minor', '')::bigint, 0);
    if v_sav < 0 or v_sav % 100 <> 0 then raise exception 'Savings must be whole shillings'; end if;
    if v_sav > 0 then
      insert into public.remittance_lines (remittance_id, member_id, member_name, member_phone, item, amount_minor)
      values (v_id, v_member, v_name, v_phone, 'savings', v_sav);
      v_total := v_total + v_sav;
    end if;
  end loop;

  if v_total = 0 then raise exception 'Nothing to send: tick registration or Passbook, or enter savings'; end if;
  if v_paid <> v_total then
    raise exception 'The members add up to KSh % but the M-Pesa payments add up to KSh %. Check who paid what.',
      to_char(v_total / 100, 'FM999,999,999'), to_char(v_paid / 100, 'FM999,999,999');
  end if;
  return v_id;
end;
$$;

-- The officer's list includes people they registered who are not on the app yet.
drop function public.my_registrations();
create or replace function public.my_registrations()
returns table (member_id uuid, full_name text, phone text, status text, member_type text, starter_pack text,
               has_passbook boolean, savings_minor bigint, registered_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  with mine as (
    select p.id, p.full_name, p.phone, p.status::text as status, p.member_type, p.created_at
    from public.profiles p where p.registered_by = auth.uid() and public.is_officer()
    union all
    select null, q.full_name, q.phone, 'not_signed_up', q.member_type, q.created_at
    from public.quick_registrations q where q.officer_id = auth.uid() and q.claimed_by is null and public.is_officer()
  ),
  lines as (
    select x.member_phone as phone, x.item, x.amount_minor, r.status
    from public.remittance_lines x join public.remittances r on r.id = x.remittance_id
    where x.member_id is null and x.member_phone is not null and r.status in ('pending', 'confirmed')
  )
  select m.id, m.full_name, m.phone, m.status, m.member_type,
         case when m.id is not null then
           coalesce((select f.status from public.member_fees f where f.member_id = m.id and f.kind = 'registration'), 'not yet')
         else coalesce((select case when bool_or(l.status = 'confirmed') then 'paid' else 'checking' end
                        from lines l where l.phone = m.phone and l.item = 'registration'), 'not yet') end,
         case when m.id is not null then exists (select 1 from public.member_fees f where f.member_id = m.id and f.kind = 'passbook')
         else exists (select 1 from lines l where l.phone = m.phone and l.item = 'passbook') end,
         case when m.id is not null then coalesce((select sum(s.amount_minor) from public.savings_deposits s where s.member_id = m.id), 0)
         else coalesce((select sum(l.amount_minor) from lines l where l.phone = m.phone and l.item = 'savings' and l.status = 'confirmed'), 0) end::bigint,
         m.created_at
  from mine m
  order by m.created_at desc
  limit 300;
$$;
revoke execute on function public.my_registrations() from public, anon;
grant execute on function public.my_registrations() to authenticated;

-- Officers' counts include people not yet on the app.
create or replace function public.admin_officers()
returns table (
  officer_id uuid, full_name text, phone text, signed_up boolean,
  registered bigint, registered_week bigint, approved bigint,
  unpaid_registrations bigint, unpaid_minor bigint,
  sent_minor bigint, sent_week_minor bigint, pending_minor bigint, rejected bigint,
  last_sent_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_week timestamptz := date_trunc('week', now() at time zone 'Africa/Nairobi') at time zone 'Africa/Nairobi';
begin
  if not public.is_admin() then raise exception 'Admins only'; end if;
  return query
  with o as (
    select p.id, p.full_name, p.phone, true as signed_up from public.profiles p where p.role = 'officer'
    union all
    select null::uuid, null::text, op.phone, false from public.officer_phones op
    where not exists (select 1 from public.profiles p where p.phone = op.phone)
  )
  select o.id, o.full_name, o.phone, o.signed_up,
    (select count(*) from public.profiles m where m.registered_by = o.id)
      + (select count(*) from public.quick_registrations q where q.officer_id = o.id and q.claimed_by is null),
    (select count(*) from public.profiles m where m.registered_by = o.id and m.created_at >= v_week)
      + (select count(*) from public.quick_registrations q where q.officer_id = o.id and q.claimed_by is null and q.created_at >= v_week),
    (select count(*) from public.profiles m where m.registered_by = o.id and m.status = 'active'),
    (select count(*) from public.member_fees f join public.profiles m on m.id = f.member_id
       where m.registered_by = o.id and f.kind = 'registration' and f.status = 'due'),
    coalesce((select sum(f.amount_minor) from public.member_fees f join public.profiles m on m.id = f.member_id
       where m.registered_by = o.id and f.kind = 'registration' and f.status = 'due'), 0)::bigint,
    coalesce((select sum(r.amount_minor) from public.remittances r where (r.officer_id = o.id or r.officer_phone = o.phone) and r.status = 'confirmed'), 0)::bigint,
    coalesce((select sum(r.amount_minor) from public.remittances r where (r.officer_id = o.id or r.officer_phone = o.phone) and r.status = 'confirmed' and r.submitted_at >= v_week), 0)::bigint,
    coalesce((select sum(r.amount_minor) from public.remittances r where (r.officer_id = o.id or r.officer_phone = o.phone) and r.status = 'pending'), 0)::bigint,
    (select count(*) from public.remittances r where (r.officer_id = o.id or r.officer_phone = o.phone) and r.status = 'rejected'),
    (select max(r.submitted_at) from public.remittances r where (r.officer_id = o.id or r.officer_phone = o.phone))
  from o
  order by o.signed_up desc, 5 desc, o.phone;
end;
$$;
