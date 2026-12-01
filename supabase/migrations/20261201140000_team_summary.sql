-- One view of the whole team: every member (on the app or only registered by an officer),
-- every field officer, and how many members each officer has.
create or replace function public.team_summary()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  res jsonb;
begin
  if not public.is_staff() then raise exception 'Admin or operations only'; end if;

  with off as (
    select p.phone, coalesce(p.full_name, op.full_name) as name, true as signed_up
    from public.profiles p left join public.officer_phones op on op.phone = p.phone
    where p.role::text = 'officer'
    union all
    select op.phone, op.full_name, false from public.officer_phones op
    where not exists (select 1 from public.profiles p where p.phone = op.phone)
  ), people as (
    -- Members with an account
    select p.full_name as name, true as on_app, p.status::text = 'active' as approved,
      coalesce((select h.officer_phone from public.officer_handoffs h where h.member_phone = p.phone and h.done_at is null order by h.created_at desc limit 1),
               (select o.phone from public.profiles o where o.id = public.member_officer(p.id))) as officer_phone,
      exists (select 1 from public.member_fees f where f.member_id = p.id and f.kind = 'registration' and f.status in ('paid', 'waived')) as reg_paid,
      exists (select 1 from public.stock_requests r where r.member_id = p.id and r.status::text in ('supplier_paid', 'delivered')) as open_order
    from public.profiles p where p.role::text = 'member'
    union all
    -- Registered by an officer, not signed in yet
    select q.full_name, false, false, (select o.phone from public.profiles o where o.id = q.officer_id),
      exists (select 1 from public.remittance_lines l join public.remittances r on r.id = l.remittance_id
              where l.member_phone = q.phone and l.item = 'registration' and r.status = 'confirmed'), false
    from public.quick_registrations q where q.claimed_by is null
    union all
    -- Paid registration through a collection, no phone number yet
    select l.member_name, false, false, coalesce(r.officer_phone, (select o.phone from public.profiles o where o.id = r.officer_id)),
      r.status = 'confirmed', false
    from public.remittance_lines l join public.remittances r on r.id = l.remittance_id
    where l.item = 'registration' and l.member_id is null and l.member_phone is null and r.status <> 'rejected'
  ), per as (
    select off.phone, off.name, off.signed_up,
      count(pe.*) as members, count(pe.*) filter (where pe.on_app) as on_app,
      count(pe.*) filter (where pe.reg_paid) as reg_paid, count(pe.*) filter (where pe.approved) as approved,
      count(pe.*) filter (where pe.open_order) as open_orders
    from off left join people pe on pe.officer_phone = off.phone
    group by off.phone, off.name, off.signed_up
  )
  select jsonb_build_object(
    'members', (select count(*) from people),
    'on_app', (select count(*) from people where on_app),
    'not_on_app', (select count(*) from people where not on_app),
    'reg_paid', (select count(*) from people where reg_paid),
    'approved', (select count(*) from people where approved),
    'open_orders', (select count(*) from people where open_order),
    'officers', (select count(*) from off),
    'officers_signed_up', (select count(*) from off where signed_up),
    'no_officer', (select count(*) from people pe where pe.officer_phone is null or not exists (select 1 from off where off.phone = pe.officer_phone)),
    'by_officer', coalesce((select jsonb_agg(jsonb_build_object('name', name, 'phone', phone, 'signed_up', signed_up, 'members', members,
        'on_app', on_app, 'reg_paid', reg_paid, 'approved', approved, 'open_orders', open_orders) order by members desc, name) from per), '[]'::jsonb)
  ) into res;
  return res;
end;
$$;
revoke execute on function public.team_summary() from public, anon;
grant execute on function public.team_summary() to authenticated;
