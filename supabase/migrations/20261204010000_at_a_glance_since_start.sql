-- At a glance, now with totals since we started (officer table is all-time too).
-- At a glance: every key number of the business on one screen, live. Staff only.
-- Money figures are shown to the finance role (admins) only; operations sees the counts.
create or replace function public.at_a_glance() returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare
  v_today date := public.nairobi_today();
  v_month timestamptz := (date_trunc('month', v_today)::timestamp at time zone 'Africa/Nairobi');
  v_week timestamptz := (date_trunc('week', v_today)::timestamp at time zone 'Africa/Nairobi');
  money boolean := public.is_admin();
  ft jsonb;
  m_orders int; m_paid bigint; m_earned bigint; w_orders int; n_open int; n_unsigned int; n_waiting int;
  due7 bigint; due_n int; ontime_n int;
  mem_total int; mem_active int; mem_month int; mem_week int; reg_due int; n_kyc int;
  fees_month bigint; col_month bigint;
  l_total int; l_called_day int; l_joined int; n_officers int;
  officers jsonb;
  a_orders int; a_paid bigint; a_earned bigint; a_repaid bigint; a_fees bigint; a_col bigint; a_since date;
  sections jsonb;
begin
  if not public.is_staff() then raise exception 'Staff only'; end if;
  ft := public.finance_today();

  select count(*), coalesce(sum(r.cost_minor), 0), coalesce(sum(r.markup_minor + coalesce(r.processing_fee_minor, 0)), 0)
    into m_orders, m_paid, m_earned from public.stock_requests r where r.supplier_paid_at >= v_month;
  select count(*) into w_orders from public.stock_requests r where r.supplier_paid_at >= v_week;
  select count(*) into n_open from public.stock_requests r where r.status::text in ('supplier_paid', 'delivered');
  select count(*) into n_waiting from public.stock_requests r where r.status::text in ('requested', 'offered');
  select count(*) into n_unsigned from public.stock_requests r
   where r.status::text in ('accepted', 'supplier_paid', 'delivered')
     and exists (select 1 from public.contracts c where c.request_id = r.id and c.kind = 'murabaha' and c.status = 'pending');

  select coalesce(sum(greatest(i.amount_minor - i.paid_minor, 0)), 0) into due7
    from public.stock_instalments i join public.stock_requests r on r.id = i.request_id
   where r.status::text in ('supplier_paid', 'delivered') and i.due_date between v_today and v_today + 6;
  select count(*), count(*) filter (where i.paid_minor >= i.amount_minor and i.paid_at is not null
                                      and (i.paid_at at time zone 'Africa/Nairobi')::date <= i.due_date)
    into due_n, ontime_n
    from public.stock_instalments i join public.stock_requests r on r.id = i.request_id
   where i.due_date between v_today - 30 and v_today - 1 and r.written_off_at is null;

  select count(*), count(*) filter (where p.status::text = 'active'),
         count(*) filter (where p.created_at >= v_month), count(*) filter (where p.created_at >= v_week),
         count(*) filter (where p.status::text in ('active', 'under_review') and (p.national_id is null or p.id_front_path is null or p.selfie_path is null or p.consent_at is null))
    into mem_total, mem_active, mem_month, mem_week, n_kyc
    from public.profiles p where p.role::text = 'member';
  select count(*) into reg_due from public.member_fees f where f.kind = 'registration' and f.status::text = 'due';
  select coalesce(sum(f.amount_minor), 0) into fees_month from public.member_fees f
   where f.status::text = 'paid' and f.kind in ('registration', 'maintenance', 'passbook') and f.paid_at >= v_month;
  select coalesce(sum(x.amount_minor), 0) into col_month from public.remittances x where x.status::text = 'confirmed' and x.reviewed_at >= v_month;

  select count(*), count(*) filter (where w.called_at is not null and (w.called_at at time zone 'Africa/Nairobi')::date = (w.created_at at time zone 'Africa/Nairobi')::date),
         count(*) filter (where w.status = 'registered')
    into l_total, l_called_day, l_joined from public.web_leads w where w.created_at >= v_month;
  select count(*) into n_officers from public.profiles p where p.role::text = 'officer';

  select count(*) filter (where r.supplier_paid_at is not null),
         coalesce(sum(r.cost_minor) filter (where r.supplier_paid_at is not null), 0),
         coalesce(sum(r.markup_minor + coalesce(r.processing_fee_minor, 0)) filter (where r.supplier_paid_at is not null), 0),
         coalesce(sum(r.paid_minor) filter (where r.supplier_paid_at is not null), 0)
    into a_orders, a_paid, a_earned, a_repaid from public.stock_requests r;
  select coalesce(sum(f.amount_minor), 0) into a_fees from public.member_fees f
   where f.status::text = 'paid' and f.kind in ('registration', 'maintenance', 'passbook');
  select coalesce(sum(x.amount_minor), 0) into a_col from public.remittances x where x.status::text = 'confirmed';
  select (min(p.created_at) at time zone 'Africa/Nairobi')::date into a_since from public.profiles p where p.role::text = 'member';

  select coalesce(jsonb_agg(jsonb_build_object(
           'name', coalesce(split_part(o.full_name, ' ', 1), o.phone),
           'members', (select count(*) from public.profiles m where m.registered_by = o.id and m.role::text = 'member'),
           'orders', (select count(*) from public.stock_requests r join public.profiles m on m.id = r.member_id where m.registered_by = o.id and r.supplier_paid_at is not null),
           'collected_minor', case when money then (select coalesce(sum(x.amount_minor), 0) from public.remittances x where x.officer_id = o.id and x.status::text = 'confirmed') end
         ) order by o.full_name), '[]'::jsonb)
    into officers from public.profiles o where o.role::text = 'officer';

  -- Each item: {label, value, money?, of?, pct?, tone?}. Money items are dropped for non-admins.
  sections := jsonb_build_array(
    jsonb_build_object('title', 'Since we started', 'since', a_since, 'items', jsonb_build_array(
      jsonb_build_object('label', 'Orders', 'value', a_orders),
      jsonb_build_object('label', 'Members', 'value', mem_total),
      jsonb_build_object('label', 'Paid out', 'value', a_paid, 'money', true),
      jsonb_build_object('label', 'Repaid', 'value', a_repaid, 'money', true),
      jsonb_build_object('label', 'Markup and processing fees', 'value', a_earned, 'money', true),
      jsonb_build_object('label', 'Registration and monthly fees', 'value', a_fees, 'money', true),
      jsonb_build_object('label', 'Collections confirmed', 'value', a_col, 'money', true))),
    jsonb_build_object('title', 'Today', 'items', jsonb_build_array(
      jsonb_build_object('label', 'Into KCB', 'value', (ft->>'in_minor')::bigint, 'money', true),
      jsonb_build_object('label', 'Out of KCB', 'value', (ft->>'out_minor')::bigint, 'money', true),
      jsonb_build_object('label', 'Payments to confirm', 'value', (ft->>'claims')::int + (ft->>'remits')::int, 'tone', case when (ft->>'claims')::int + (ft->>'remits')::int > 0 then 'warn' end),
      jsonb_build_object('label', 'Orders to approve', 'value', n_waiting, 'tone', case when n_waiting > 0 then 'warn' end))),
    jsonb_build_object('title', 'Orders', 'items', jsonb_build_array(
      jsonb_build_object('label', 'This month', 'value', m_orders, 'of', 135),
      jsonb_build_object('label', 'This week', 'value', w_orders, 'of', 35),
      jsonb_build_object('label', 'Being repaid', 'value', n_open),
      jsonb_build_object('label', 'Not signed', 'value', n_unsigned, 'tone', case when n_unsigned > 0 then 'bad' end),
      jsonb_build_object('label', 'Paid out this month', 'value', m_paid, 'money', true))),
    jsonb_build_object('title', 'Repayments', 'items', jsonb_build_array(
      jsonb_build_object('label', 'Owed to Pesara', 'value', (ft->>'book_minor')::bigint, 'money', true),
      jsonb_build_object('label', 'Due next 7 days', 'value', due7, 'money', true),
      jsonb_build_object('label', 'Late', 'value', (ft->>'late_minor')::bigint, 'money', true, 'tone', case when (ft->>'late_minor')::bigint > 0 then 'bad' end),
      jsonb_build_object('label', 'Clients late', 'value', (ft->>'late_clients')::int, 'tone', case when (ft->>'late_clients')::int > 0 then 'bad' end),
      jsonb_build_object('label', 'On time, last 30 days', 'value', case when due_n > 0 then round(100.0 * ontime_n / due_n) end, 'pct', true))),
    jsonb_build_object('title', 'Members', 'items', jsonb_build_array(
      jsonb_build_object('label', 'Members', 'value', mem_total),
      jsonb_build_object('label', 'Active', 'value', mem_active),
      jsonb_build_object('label', 'New this week', 'value', mem_week),
      jsonb_build_object('label', 'New this month', 'value', mem_month),
      jsonb_build_object('label', 'Registration not paid', 'value', reg_due, 'tone', case when reg_due > 0 then 'warn' end),
      jsonb_build_object('label', 'Missing ID', 'value', n_kyc, 'tone', case when n_kyc > 0 then 'warn' end))),
    jsonb_build_object('title', 'Income this month', 'items', jsonb_build_array(
      jsonb_build_object('label', 'Markup and processing fees', 'value', m_earned, 'money', true),
      jsonb_build_object('label', 'Registration and monthly fees', 'value', fees_month, 'money', true),
      jsonb_build_object('label', 'Collections confirmed', 'value', col_month, 'money', true))),
    jsonb_build_object('title', 'Growth this month', 'items', jsonb_build_array(
      jsonb_build_object('label', 'Website leads', 'value', l_total),
      jsonb_build_object('label', 'Called same day', 'value', l_called_day),
      jsonb_build_object('label', 'Joined', 'value', l_joined),
      jsonb_build_object('label', 'Field officers', 'value', n_officers)))
  );
  if not money then
    sections := (select jsonb_agg(jsonb_set(s, '{items}', coalesce((select jsonb_agg(i) from jsonb_array_elements(s->'items') i where not coalesce((i->>'money')::boolean, false)), '[]'::jsonb)))
                   from jsonb_array_elements(sections) s);
    sections := (select jsonb_agg(s) from jsonb_array_elements(sections) s where jsonb_array_length(s->'items') > 0);
  end if;
  return jsonb_build_object('as_of', now(), 'money', money, 'sections', sections, 'officers', officers);
end $$;
revoke all on function public.at_a_glance() from public, anon;
grant execute on function public.at_a_glance() to authenticated;
