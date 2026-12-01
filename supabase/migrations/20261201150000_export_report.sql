-- Everything Admin needs in one call, as flat rows ready for a spreadsheet download.
create or replace function public.export_report()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_today date := public.nairobi_today();
  v_finance boolean := public.is_admin();
  res jsonb;
begin
  if not public.is_staff() then raise exception 'Admin or operations only'; end if;

  with officer_name as (
    select phone, coalesce((select full_name from public.profiles p where p.phone = op.phone), op.full_name) as name from public.officer_phones op
    union
    select phone, full_name from public.profiles where role::text in ('admin', 'operations', 'officer')
  ), mem as (
    select p.id, p.member_no, p.full_name, p.phone, p.status::text as status, p.member_type, p.created_at,
      coalesce((select h.officer_phone from public.officer_handoffs h where h.member_phone = p.phone and h.done_at is null order by h.created_at desc limit 1),
               (select o.phone from public.profiles o where o.id = public.member_officer(p.id))) as officer_phone
    from public.profiles p where p.role::text = 'member'
  )
  select jsonb_build_object(
    'generated', to_char(now() at time zone 'Africa/Nairobi', 'YYYY-MM-DD HH24:MI'),
    'members', coalesce((select jsonb_agg(x order by x->>'Officer', x->>'Name') from (
      select jsonb_build_object(
        'Member no', m.member_no, 'Name', m.full_name, 'Phone', m.phone, 'On app', 'Yes', 'Status', m.status, 'Type', m.member_type,
        'Officer', coalesce((select name from officer_name o where o.phone = m.officer_phone limit 1), m.officer_phone),
        'Group', (select g.name from public.group_members gm join public.member_groups g on g.id = gm.group_id where gm.member_id = m.id limit 1),
        'Area', coalesce((select g.area from public.group_members gm join public.member_groups g on g.id = gm.group_id where gm.member_id = m.id limit 1),
                         (select d.town from public.dukas d where d.owner_id = m.id limit 1)),
        'Registration', coalesce((select f.status from public.member_fees f where f.member_id = m.id and f.kind = 'registration'), 'not recorded'),
        'Orders', (select count(*) from public.stock_requests r where r.member_id = m.id and r.status::text in ('supplier_paid', 'delivered', 'completed', 'written_off')),
        'Owed (KSh)', (select coalesce(sum(r.sale_price_minor - r.paid_minor), 0) / 100 from public.stock_requests r where r.member_id = m.id and r.status::text in ('supplier_paid', 'delivered')),
        'Overdue (KSh)', (select coalesce(sum(i.amount_minor - i.paid_minor), 0) / 100 from public.stock_instalments i join public.stock_requests r on r.id = i.request_id
                          where r.member_id = m.id and r.status::text in ('supplier_paid', 'delivered') and i.due_date < v_today),
        'Joined', to_char(m.created_at at time zone 'Africa/Nairobi', 'YYYY-MM-DD')) as x
      from mem m
      union all
      select jsonb_build_object('Member no', null, 'Name', q.full_name, 'Phone', q.phone, 'On app', 'No', 'Status', 'not signed in', 'Type', q.member_type,
        'Officer', (select o.full_name from public.profiles o where o.id = q.officer_id), 'Group', null, 'Area', q.town,
        'Registration', case when exists (select 1 from public.remittance_lines l join public.remittances r on r.id = l.remittance_id
                         where l.member_phone = q.phone and l.item = 'registration' and r.status = 'confirmed') then 'paid' else 'not recorded' end,
        'Orders', 0, 'Owed (KSh)', 0, 'Overdue (KSh)', 0, 'Joined', to_char(q.created_at at time zone 'Africa/Nairobi', 'YYYY-MM-DD'))
      from public.quick_registrations q where q.claimed_by is null
      union all
      select jsonb_build_object('Member no', null, 'Name', l.member_name, 'Phone', null, 'On app', 'No', 'Status', 'not signed in', 'Type', null,
        'Officer', coalesce((select name from officer_name o where o.phone = r.officer_phone limit 1), r.officer_phone),
        'Group', null, 'Area', null, 'Registration', case when r.status = 'confirmed' then 'paid' else r.status end,
        'Orders', 0, 'Owed (KSh)', 0, 'Overdue (KSh)', 0, 'Joined', to_char(r.submitted_at at time zone 'Africa/Nairobi', 'YYYY-MM-DD'))
      from public.remittance_lines l join public.remittances r on r.id = l.remittance_id
      where l.item = 'registration' and l.member_id is null and l.member_phone is null and r.status <> 'rejected'
    ) s), '[]'::jsonb),

    'orders', coalesce((select jsonb_agg(jsonb_build_object(
        'Ref', r.ref, 'Member', p.full_name, 'Phone', p.phone, 'Product', r.product_code, 'Plan', r.plan_code, 'Express', case when r.express then 'Yes' else 'No' end,
        'Status', r.status::text, 'Stock cost (KSh)', r.cost_minor / 100, 'Deposit (KSh)', r.deposit_minor / 100, 'Processing fee (KSh)', coalesce(r.processing_fee_minor, 0) / 100,
        'Markup (KSh)', r.markup_minor / 100, 'Price (KSh)', r.sale_price_minor / 100, 'Paid back (KSh)', r.paid_minor / 100,
        'Still owed (KSh)', case when r.status::text in ('supplier_paid', 'delivered') then (r.sale_price_minor - r.paid_minor) / 100 else 0 end,
        'Overdue (KSh)', (select coalesce(sum(i.amount_minor - i.paid_minor), 0) / 100 from public.stock_instalments i where i.request_id = r.id and i.due_date < v_today
                          and r.status::text in ('supplier_paid', 'delivered')),
        'Supplier', r.supplier_name, 'Payout ref', r.supplier_payment_ref,
        'Paid out', to_char(r.supplier_paid_at at time zone 'Africa/Nairobi', 'YYYY-MM-DD'),
        'First due', r.first_due_date, 'Receipt', case when exists (select 1 from public.order_receipts x where x.request_id = r.id) then 'Yes' else 'No' end,
        'Lead', r.eligibility->>'lead', 'Written off (KSh)', coalesce(r.written_off_minor, 0) / 100) order by r.created_at)
      from public.stock_requests r join public.profiles p on p.id = r.member_id), '[]'::jsonb),

    'schedule', coalesce((select jsonb_agg(jsonb_build_object(
        'Ref', r.ref, 'Member', p.full_name, 'Week', i.seq, 'Due', i.due_date, 'Amount (KSh)', i.amount_minor / 100, 'Paid (KSh)', i.paid_minor / 100,
        'State', case when i.paid_minor >= i.amount_minor then 'paid' when i.due_date < v_today then 'late' when i.due_date = v_today then 'due today' else 'upcoming' end)
        order by i.due_date, r.ref, i.seq)
      from public.stock_instalments i join public.stock_requests r on r.id = i.request_id join public.profiles p on p.id = r.member_id
      where r.status::text in ('supplier_paid', 'delivered', 'completed', 'written_off')), '[]'::jsonb),

    'payments', coalesce((select jsonb_agg(x order by x->>'Date') from (
      select jsonb_build_object('Date', to_char(sp.received_at at time zone 'Africa/Nairobi', 'YYYY-MM-DD HH24:MI'), 'Member', p.full_name, 'Phone', p.phone,
        'For', 'Weekly payment ' || r.ref, 'Amount (KSh)', sp.amount_minor / 100, 'Reference', sp.reference, 'Method', sp.method) as x
      from public.stock_payments sp join public.stock_requests r on r.id = sp.request_id join public.profiles p on p.id = r.member_id
      union all
      select jsonb_build_object('Date', to_char(f.paid_at at time zone 'Africa/Nairobi', 'YYYY-MM-DD HH24:MI'), 'Member', p.full_name, 'Phone', p.phone,
        'For', initcap(f.kind) || coalesce(' ' || to_char(f.period, 'Mon YYYY'), ''), 'Amount (KSh)', f.amount_minor / 100, 'Reference', f.reference, 'Method', f.method)
      from public.member_fees f join public.profiles p on p.id = f.member_id where f.status = 'paid'
    ) s), '[]'::jsonb),

    'collections', coalesce((select jsonb_agg(jsonb_build_object(
        'Date', to_char(r.submitted_at at time zone 'Africa/Nairobi', 'YYYY-MM-DD'), 'Officer', coalesce((select name from officer_name o where o.phone = r.officer_phone limit 1), r.officer_phone),
        'M-Pesa ref', r.mpesa_ref, 'Collection total (KSh)', r.amount_minor / 100, 'Status', r.status,
        'Member', coalesce((select full_name from public.profiles where id = l.member_id), l.member_name), 'Item', l.item, 'Amount (KSh)', l.amount_minor / 100)
        order by r.submitted_at, r.mpesa_ref)
      from public.remittances r join public.remittance_lines l on l.remittance_id = r.id), '[]'::jsonb),

    'facilitation', case when v_finance then coalesce((select jsonb_agg(jsonb_build_object(
        'Week of', f.week_start, 'Officer', coalesce((select name from officer_name o where o.phone = f.officer_phone limit 1), f.officer_phone),
        'Amount (KSh)', f.amount_minor / 100, 'Charge (KSh)', coalesce(f.fee_minor, 0) / 100, 'M-Pesa ref', f.mpesa_ref, 'Paid from', f.paid_from) order by f.week_start, f.officer_phone)
      from public.facilitation_payments f), '[]'::jsonb) end
  ) into res;
  return res;
end;
$$;
revoke execute on function public.export_report() from public, anon;
grant execute on function public.export_report() to authenticated;
