-- Month by month: one scorecard per month (growth, repayments, money, risk at month end) and the same
-- figures per field officer, so each month can be set against the one before it.
-- Money comes from the ledger (posted_at, Nairobi time) and is shown to admins only.
create or replace function public.monthly_report(p_months int default 6)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_today date := public.nairobi_today();
  v_n int := least(greatest(coalesce(p_months, 6), 2), 24);
  v_first date;
  v_finance boolean := public.is_admin();
  v_months jsonb; v_officers jsonb;
begin
  if not public.is_staff() then raise exception 'Admin or operations only'; end if;
  v_first := (date_trunc('month', v_today) - make_interval(months => v_n - 1))::date;

  drop table if exists t_mm, t_mi, t_mo, t_mp, t_mpay;
  -- due_cut: instalments due before this day count as due in the month (due today is not late yet)
  -- end_cut: the day after the month ends, or tomorrow for the running month
  create temp table t_mm on commit drop as
    select gs::date as m_start, (gs + interval '1 month')::date as m_next,
      least((gs + interval '1 month')::date, v_today) as due_cut,
      least((gs + interval '1 month')::date, v_today + 1) as end_cut
    from generate_series(v_first, date_trunc('month', v_today)::date, interval '1 month') gs;
  create temp table t_mi on commit drop as
    select t.*, (t.paid_at at time zone 'Africa/Nairobi')::date as paid_day from public.instalment_timing() t;
  create temp table t_mo on commit drop as
    select r.id, r.member_id, r.cost_minor, r.sale_price_minor, r.markup_minor, coalesce(r.processing_fee_minor, 0) as fee_minor,
      (r.supplier_paid_at at time zone 'Africa/Nairobi')::date as paid_day, r.status::text as status,
      row_number() over (partition by r.member_id order by r.supplier_paid_at) as n
    from public.stock_requests r
    where r.supplier_paid_at is not null and r.status::text in ('supplier_paid', 'delivered', 'completed', 'written_off');
  create temp table t_mp on commit drop as
    select p.id, p.status::text as status, (p.created_at at time zone 'Africa/Nairobi')::date as joined, public.member_officer(p.id) as officer_id
    from public.profiles p where p.role::text = 'member';
  create temp table t_mpay on commit drop as
    select s.request_id, s.amount_minor, (s.received_at at time zone 'Africa/Nairobi')::date as day from public.stock_payments s;

  select coalesce(jsonb_agg(x order by x->>'month'), '[]'::jsonb) into v_months from (
    select jsonb_build_object(
      'month', to_char(m.m_start, 'YYYY-MM'),
      'running', m.m_next > v_today,
      'days', m.end_cut - m.m_start,
      -- growth
      'members_joined', (select count(*) from t_mp p where p.joined >= m.m_start and p.joined < m.m_next),
      'members_end', (select count(*) from t_mp p where p.joined < m.end_cut),
      'paid_registration', (select count(*) from public.member_fees f where f.kind = 'registration' and f.status = 'paid'
          and (f.paid_at at time zone 'Africa/Nairobi')::date >= m.m_start and (f.paid_at at time zone 'Africa/Nairobi')::date < m.m_next)
        + (select count(*) from public.remittance_lines l join public.remittances r on r.id = l.remittance_id
          where l.item = 'registration' and l.member_id is null and l.member_phone is null and r.status = 'confirmed'
            and (r.submitted_at at time zone 'Africa/Nairobi')::date >= m.m_start and (r.submitted_at at time zone 'Africa/Nairobi')::date < m.m_next),
      'orders', (select count(*) from t_mo o where o.paid_day >= m.m_start and o.paid_day < m.m_next),
      'repeat_orders', (select count(*) from t_mo o where o.paid_day >= m.m_start and o.paid_day < m.m_next and o.n > 1),
      'borrowers', (select count(distinct o.member_id) from t_mo o where o.paid_day >= m.m_start and o.paid_day < m.m_next),
      'lent_minor', (select coalesce(sum(o.cost_minor), 0) from t_mo o where o.paid_day >= m.m_start and o.paid_day < m.m_next),
      'sales_minor', (select coalesce(sum(o.sale_price_minor), 0) from t_mo o where o.paid_day >= m.m_start and o.paid_day < m.m_next),
      'profit_agreed_minor', (select coalesce(sum(o.markup_minor), 0) from t_mo o where o.paid_day >= m.m_start and o.paid_day < m.m_next),
      -- repayments falling due in the month, and how they were paid
      'due_n', (select count(*) from t_mi i where i.due_date >= m.m_start and i.due_date < m.due_cut),
      'on_time_n', (select count(*) from t_mi i where i.due_date >= m.m_start and i.due_date < m.due_cut and i.paid_day <= i.due_date),
      'due_minor', (select coalesce(sum(i.amount_minor), 0) from t_mi i where i.due_date >= m.m_start and i.due_date < m.due_cut),
      'paid_of_due_minor', (select coalesce(sum(least(i.paid_minor, i.amount_minor)), 0) from t_mi i where i.due_date >= m.m_start and i.due_date < m.due_cut),
      'collected_minor', (select coalesce(sum(p.amount_minor), 0) from t_mpay p where p.day >= m.m_start and p.day < m.m_next),
      -- position at the end of the month (today for the running month)
      'outstanding_end_minor', (select coalesce(sum(o.sale_price_minor), 0) from t_mo o where o.paid_day < m.end_cut and o.status <> 'written_off')
        - (select coalesce(sum(p.amount_minor), 0) from t_mpay p join t_mo o on o.id = p.request_id where p.day < m.end_cut and o.status <> 'written_off'),
      'overdue_end_minor', (select coalesce(sum(case when i.paid_day is null then i.amount_minor - i.paid_minor else i.amount_minor end), 0)
        from t_mi i where i.due_date < m.due_cut and (i.paid_day is null or i.paid_day >= m.end_cut)),
      'late_borrowers_end', (select count(distinct i.member_id) from t_mi i where i.due_date < m.due_cut and (i.paid_day is null or i.paid_day >= m.end_cut)),
      'money', case when v_finance then (
        select jsonb_build_object(
          'profit_earned_minor', coalesce(sum(case when a.code = '4000' then l.credit_minor - l.debit_minor end), 0),
          'processing_minor', coalesce(sum(case when a.code = '4100' then l.credit_minor - l.debit_minor end), 0),
          'joining_minor', coalesce(sum(case when a.code in ('4110', '4120') then l.credit_minor - l.debit_minor end), 0),
          'maintenance_minor', coalesce(sum(case when a.code = '4130' then l.credit_minor - l.debit_minor end), 0),
          'income_minor', coalesce(sum(case when a.type::text = 'income' then l.credit_minor - l.debit_minor end), 0),
          'staff_minor', coalesce(sum(case when a.code in ('5300', '5310') then l.debit_minor - l.credit_minor end), 0),
          'facilitation_minor', coalesce(sum(case when a.code = '5100' then l.debit_minor - l.credit_minor end), 0),
          'charges_minor', coalesce(sum(case when a.code in ('5000', '5110') then l.debit_minor - l.credit_minor end), 0),
          'written_off_minor', coalesce(sum(case when a.code = '5200' then l.debit_minor - l.credit_minor end), 0),
          'costs_minor', coalesce(sum(case when a.type::text = 'expense' then l.debit_minor - l.credit_minor end), 0))
        from public.journal_lines l join public.journal_entries e on e.id = l.entry_id join public.ledger_accounts a on a.id = l.account_id
        where (e.posted_at at time zone 'Africa/Nairobi')::date >= m.m_start and (e.posted_at at time zone 'Africa/Nairobi')::date < m.m_next
      ) || jsonb_build_object(
        'owed_to_staff_end_minor', (select coalesce(sum(l.credit_minor - l.debit_minor), 0)
          from public.journal_lines l join public.journal_entries e on e.id = l.entry_id join public.ledger_accounts a on a.id = l.account_id
          where a.code = '2400' and (e.posted_at at time zone 'Africa/Nairobi')::date < m.end_cut),
        'kcb_end_minor', (select coalesce(sum(l.debit_minor - l.credit_minor), 0)
          from public.journal_lines l join public.journal_entries e on e.id = l.entry_id join public.ledger_accounts a on a.id = l.account_id
          where a.code = '1100' and (e.posted_at at time zone 'Africa/Nairobi')::date < m.end_cut))
      end
    ) as x from t_mm m
  ) s;

  with staff as (
    select p.id, p.full_name, p.phone from public.profiles p where p.role::text in ('officer', 'admin', 'operations')
  ), per as (
    select s.id, s.full_name, s.phone, m.m_start, jsonb_build_object(
      'month', to_char(m.m_start, 'YYYY-MM'),
      'registered', (select count(*) from t_mp p where p.officer_id = s.id and p.joined >= m.m_start and p.joined < m.m_next),
      'orders', (select count(*) from t_mo o join t_mp p on p.id = o.member_id where p.officer_id = s.id and o.paid_day >= m.m_start and o.paid_day < m.m_next),
      'lent_minor', (select coalesce(sum(o.cost_minor), 0) from t_mo o join t_mp p on p.id = o.member_id where p.officer_id = s.id and o.paid_day >= m.m_start and o.paid_day < m.m_next),
      'due_minor', (select coalesce(sum(i.amount_minor), 0) from t_mi i join t_mp p on p.id = i.member_id where p.officer_id = s.id and i.due_date >= m.m_start and i.due_date < m.due_cut),
      'paid_of_due_minor', (select coalesce(sum(least(i.paid_minor, i.amount_minor)), 0) from t_mi i join t_mp p on p.id = i.member_id where p.officer_id = s.id and i.due_date >= m.m_start and i.due_date < m.due_cut),
      'collected_minor', (select coalesce(sum(y.amount_minor), 0) from t_mpay y join t_mo o on o.id = y.request_id join t_mp p on p.id = o.member_id where p.officer_id = s.id and y.day >= m.m_start and y.day < m.m_next),
      'overdue_end_minor', (select coalesce(sum(case when i.paid_day is null then i.amount_minor - i.paid_minor else i.amount_minor end), 0)
        from t_mi i join t_mp p on p.id = i.member_id where p.officer_id = s.id and i.due_date < m.due_cut and (i.paid_day is null or i.paid_day >= m.end_cut))
    ) as x
    from staff s cross join t_mm m
  )
  select coalesce(jsonb_agg(o order by (o->>'lent_minor')::bigint desc, o->>'name'), '[]'::jsonb) into v_officers from (
    select jsonb_build_object('name', full_name, 'phone', phone,
      'lent_minor', sum((x->>'lent_minor')::bigint),
      'months', jsonb_agg(x order by m_start)) as o
    from per group by id, full_name, phone
    having sum((x->>'registered')::int + (x->>'orders')::int + (x->>'due_minor')::bigint + (x->>'collected_minor')::bigint) > 0
  ) z;

  return jsonb_build_object('as_of', v_today, 'finance', v_finance, 'months', v_months, 'officers', v_officers);
end;
$$;

revoke all on function public.monthly_report(int) from public, anon;
grant execute on function public.monthly_report(int) to authenticated;
