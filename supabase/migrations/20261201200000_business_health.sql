-- Business health: is Pesara covering its costs, how much must it lend to break even, what cash is coming
-- in, where the risk sits, and plain-language signals for decisions. Owner/admin only.

-- Running costs that are not in the books yet (rent, salaries, data, transport...). Entered by the owner.
create table public.business_costs (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 2 and 60),
  monthly_minor bigint not null check (monthly_minor >= 0 and monthly_minor % 100 = 0),
  active boolean not null default true,
  updated_by uuid references public.profiles (id),
  updated_at timestamptz not null default now()
);
alter table public.business_costs enable row level security;
create policy "admins read business costs" on public.business_costs for select to authenticated using ((select public.is_admin()));

create or replace function public.save_business_cost(p_id uuid, p_name text, p_monthly_minor bigint, p_active boolean)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  if not public.is_admin() then raise exception 'Admins only'; end if;
  if p_monthly_minor is null or p_monthly_minor < 0 then raise exception 'Enter a monthly amount'; end if;
  if p_id is null then
    insert into public.business_costs (name, monthly_minor, active, updated_by)
    values (trim(p_name), (p_monthly_minor / 100) * 100, coalesce(p_active, true), auth.uid()) returning id into v;
  else
    update public.business_costs set name = trim(p_name), monthly_minor = (p_monthly_minor / 100) * 100,
      active = coalesce(p_active, active), updated_by = auth.uid(), updated_at = now()
    where id = p_id returning id into v;
    if v is null then raise exception 'Cost not found'; end if;
  end if;
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'business_cost.saved', 'business_cost', v::text, jsonb_build_object('name', p_name, 'monthly_minor', p_monthly_minor, 'active', p_active));
  return v;
end;
$$;
revoke execute on function public.save_business_cost(uuid, text, bigint, boolean) from public, anon;
grant execute on function public.save_business_cost(uuid, text, bigint, boolean) to authenticated;

create or replace function public.business_health()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_today date := public.nairobi_today();
  v_month date := date_trunc('month', v_today)::date;
  v_fixed bigint;
  v_months jsonb;
  v_this jsonb; v_last jsonb;
  v_facil_avg bigint; v_charges_avg bigint; v_sms_avg bigint;
  v_lent bigint; v_margin bigint; v_proc bigint; v_rate numeric; v_avg_order bigint;
  v_monthly_cost bigint; v_breakeven_lend bigint;
  v_lent_this bigint; v_lent_last bigint; v_orders_this int; v_orders_last int;
  v_new_members_this int; v_new_members_last int;
  v_outstanding bigint; v_par7 bigint; v_par30 bigint; v_top5 bigint; v_largest bigint; v_largest_name text;
  v_due_past bigint; v_paid_past bigint; v_collect_rate numeric;
  v_forecast jsonb;
  v_cash bigint; v_owed_staff bigint; v_deferred bigint; v_receivable bigint;
  v_approved int; v_approved_no_order int; v_no_receipt int; v_unsigned int;
  v_signals jsonb := '[]'::jsonb;
  v_income_this bigint; v_cost_this bigint; v_days_in int; v_day int;
begin
  if not public.is_admin() then raise exception 'Admins only'; end if;

  select coalesce(sum(monthly_minor), 0) into v_fixed from public.business_costs where active;

  -- Month by month from the books (last 6 months, Nairobi time). Fixed running costs added on top.
  with acct as (
    select a.id, a.code from public.ledger_accounts a where a.owner_id is null and (a.code like '4%' or a.code like '5%')
  ), lines as (
    select date_trunc('month', e.posted_at at time zone 'Africa/Nairobi')::date as m, a.code,
           sum(l.credit_minor - l.debit_minor) as amt
    from public.journal_lines l join public.journal_entries e on e.id = l.entry_id join acct a on a.id = l.account_id
    where e.posted_at >= (v_month - interval '5 months')
    group by 1, 2
  ), months as (
    select gs::date as m from generate_series(v_month - interval '5 months', v_month, interval '1 month') gs
  ), lent as (
    select date_trunc('month', supplier_paid_at at time zone 'Africa/Nairobi')::date as m, sum(cost_minor) as lent, count(*) as orders
    from public.stock_requests where supplier_paid_at is not null group by 1
  ), collected as (
    select date_trunc('month', received_at at time zone 'Africa/Nairobi')::date as m, sum(amount_minor) as got
    from public.stock_payments group by 1
  ), sms as (
    select date_trunc('month', created_at at time zone 'Africa/Nairobi')::date as m, count(*) as n
    from public.sms_outbox where status = 'sent' group by 1
  )
  select jsonb_agg(jsonb_build_object(
      'month', mo.m,
      'markup_minor', coalesce((select amt from lines where m = mo.m and code = '4000'), 0),
      'fees_minor', coalesce((select sum(amt) from lines where m = mo.m and code like '41%'), 0),
      'income_minor', coalesce((select sum(amt) from lines where m = mo.m and code like '4%'), 0),
      'facilitation_minor', -coalesce((select amt from lines where m = mo.m and code = '5100'), 0),
      'charges_minor', -coalesce((select amt from lines where m = mo.m and code = '5110'), 0),
      'written_off_minor', -coalesce((select amt from lines where m = mo.m and code = '5200'), 0),
      'other_costs_minor', -coalesce((select sum(amt) from lines where m = mo.m and code like '5%' and code not in ('5000', '5100', '5110', '5200')), 0),
      -- SMS: the booked cost if any, otherwise sent messages at about KSh 0.80 each.
      'sms_minor', greatest(-coalesce((select amt from lines where m = mo.m and code = '5000'), 0), coalesce((select n from sms where m = mo.m), 0) * 80),
      'fixed_minor', v_fixed,
      'lent_minor', coalesce((select lent from lent where m = mo.m), 0),
      'orders', coalesce((select orders from lent where m = mo.m), 0),
      'collected_minor', coalesce((select got from collected where m = mo.m), 0)
    ) order by mo.m) into v_months from months mo;

  -- Each month's result = income − book costs − SMS − fixed running costs.
  select jsonb_agg(x || jsonb_build_object('result_minor',
      (x->>'income_minor')::bigint - (x->>'facilitation_minor')::bigint - (x->>'charges_minor')::bigint
      - (x->>'written_off_minor')::bigint - (x->>'other_costs_minor')::bigint - (x->>'sms_minor')::bigint - (x->>'fixed_minor')::bigint)
    order by x->>'month') into v_months from jsonb_array_elements(v_months) x;
  v_this := v_months -> (jsonb_array_length(v_months) - 1);
  v_last := v_months -> (jsonb_array_length(v_months) - 2);

  -- Average monthly variable costs over the last 3 full months (or this month if the business is younger).
  select coalesce(round(avg((x->>'facilitation_minor')::bigint)), 0), coalesce(round(avg((x->>'charges_minor')::bigint)), 0),
         coalesce(round(avg((x->>'sms_minor')::bigint)), 0)
    into v_facil_avg, v_charges_avg, v_sms_avg
  from jsonb_array_elements(v_months) x
  where (x->>'month')::date >= v_month - interval '3 months'
    and ((x->>'income_minor')::bigint <> 0 or (x->>'facilitation_minor')::bigint <> 0 or (x->>'lent_minor')::bigint <> 0);

  -- What Pesara earns per shilling lent: markup on every funded order plus processing fees.
  select coalesce(sum(cost_minor), 0), coalesce(sum(markup_minor), 0), count(*)
    into v_lent, v_margin, v_orders_this
  from public.stock_requests where supplier_paid_at is not null;
  v_avg_order := case when v_orders_this > 0 then v_lent / v_orders_this end;
  select coalesce(sum(l.credit_minor - l.debit_minor), 0) into v_proc
  from public.journal_lines l join public.ledger_accounts a on a.id = l.account_id where a.owner_id is null and a.code = '4100';
  v_rate := case when v_lent > 0 then (v_margin + v_proc)::numeric / v_lent end;
  v_monthly_cost := v_fixed + v_facil_avg + v_charges_avg + v_sms_avg;
  v_breakeven_lend := case when v_rate > 0 then ceil(v_monthly_cost / v_rate / 100) * 100 end;

  -- Growth: this month against last month.
  select coalesce(sum(cost_minor) filter (where supplier_paid_at >= v_month), 0),
         coalesce(sum(cost_minor) filter (where supplier_paid_at >= v_month - interval '1 month' and supplier_paid_at < v_month), 0),
         count(*) filter (where supplier_paid_at >= v_month),
         count(*) filter (where supplier_paid_at >= v_month - interval '1 month' and supplier_paid_at < v_month)
    into v_lent_this, v_lent_last, v_orders_this, v_orders_last
  from public.stock_requests where supplier_paid_at is not null;
  select count(*) filter (where created_at >= v_month), count(*) filter (where created_at >= v_month - interval '1 month' and created_at < v_month)
    into v_new_members_this, v_new_members_last
  from public.profiles where role::text = 'member';

  -- Risk: what is still owed, how much is late, and how concentrated it is.
  with open_orders as (
    select r.id, r.member_id, r.sale_price_minor - r.paid_minor as owed,
      (select min(i.due_date) from public.stock_instalments i where i.request_id = r.id and i.paid_minor < i.amount_minor) as oldest_unpaid
    from public.stock_requests r where r.status::text in ('supplier_paid', 'delivered')
  ), per_member as (
    select member_id, sum(owed) as owed from open_orders group by member_id
  )
  select coalesce(sum(owed), 0),
         coalesce(sum(owed) filter (where oldest_unpaid < v_today - 7), 0),
         coalesce(sum(owed) filter (where oldest_unpaid < v_today - 30), 0),
         coalesce((select sum(owed) from (select owed from per_member order by owed desc limit 5) t), 0),
         coalesce((select max(owed) from per_member), 0),
         (select p.full_name from per_member pm join public.profiles p on p.id = pm.member_id order by pm.owed desc limit 1)
    into v_outstanding, v_par7, v_par30, v_top5, v_largest, v_largest_name
  from open_orders;

  -- Collection rate on everything that has fallen due so far.
  select coalesce(sum(i.amount_minor), 0), coalesce(sum(i.paid_minor), 0) into v_due_past, v_paid_past
  from public.stock_instalments i join public.stock_requests r on r.id = i.request_id
  where i.due_date <= v_today and r.status::text in ('supplier_paid', 'delivered', 'completed', 'written_off');
  v_collect_rate := case when v_due_past > 0 then v_paid_past::numeric / v_due_past end;

  -- Expected cash in over the next 4 weeks, at the collection rate seen so far (95% if nothing has fallen due yet).
  select jsonb_agg(jsonb_build_object('week_start', w.ws, 'scheduled_minor', w.sched,
           'expected_minor', round(w.sched * coalesce(least(v_collect_rate, 1), 0.95) / 100) * 100) order by w.ws)
    into v_forecast
  from (
    select ws::date,
      coalesce((select sum(i.amount_minor - i.paid_minor) from public.stock_instalments i join public.stock_requests r on r.id = i.request_id
        where r.status::text in ('supplier_paid', 'delivered') and i.due_date >= ws::date and i.due_date < ws::date + 7), 0) as sched
    from generate_series(v_today, v_today + 21, interval '7 days') ws
  ) w;

  -- Money position from the books.
  select
    coalesce(sum(l.debit_minor - l.credit_minor) filter (where a.code in ('1000', '1100', '1300')), 0),
    -coalesce(sum(l.debit_minor - l.credit_minor) filter (where a.code = '2400'), 0),
    -coalesce(sum(l.debit_minor - l.credit_minor) filter (where a.code = '2100'), 0)
    into v_cash, v_owed_staff, v_deferred
  from public.journal_lines l join public.ledger_accounts a on a.id = l.account_id where a.owner_id is null;
  select coalesce(sum(l.debit_minor - l.credit_minor), 0) into v_receivable
  from public.journal_lines l join public.ledger_accounts a on a.id = l.account_id where a.owner_id is not null;

  select count(*) filter (where p.status = 'active'),
         count(*) filter (where p.status = 'active' and not exists (select 1 from public.stock_requests r where r.member_id = p.id and r.supplier_paid_at is not null))
    into v_approved, v_approved_no_order
  from public.profiles p where p.role::text = 'member';
  select count(*) into v_no_receipt from public.stock_requests r
  where r.supplier_paid_at is not null and not exists (select 1 from public.order_receipts o where o.request_id = r.id);
  select count(*) into v_unsigned from public.stock_requests r
  where r.status::text in ('supplier_paid', 'delivered')
    and not exists (select 1 from public.contracts c where c.request_id = r.id and c.kind = 'murabaha' and c.status = 'signed');

  -- Decision signals: red = act now, amber = watch, green = fine.
  v_income_this := (v_this->>'income_minor')::bigint;
  v_cost_this := (v_this->>'income_minor')::bigint - (v_this->>'result_minor')::bigint;
  v_day := extract(day from v_today)::int;
  v_days_in := extract(day from (v_month + interval '1 month' - interval '1 day'))::int;

  if v_fixed = 0 then
    v_signals := v_signals || jsonb_build_object('tone', 'warn', 'title', 'Running costs not entered',
      'detail', 'Add rent, salaries, data and transport below so profit and break-even are real.');
  end if;
  if v_breakeven_lend is not null then
    if v_lent_this >= v_breakeven_lend then
      v_signals := v_signals || jsonb_build_object('tone', 'good', 'title', 'Lending is above break-even this month',
        'detail', 'Lent ' || public.ksh(v_lent_this) || ' against ' || public.ksh(v_breakeven_lend) || ' needed to cover monthly costs.');
    else
      v_signals := v_signals || jsonb_build_object('tone', case when v_day > 20 then 'bad' else 'warn' end, 'title', 'Below break-even this month',
        'detail', 'Need ' || public.ksh(v_breakeven_lend - v_lent_this) || ' more lending this month (about '
          || greatest(1, ceil((v_breakeven_lend - v_lent_this)::numeric / nullif(v_avg_order, 0)))::int || ' more orders at the average size) to cover costs.');
    end if;
  end if;
  if v_outstanding > 0 and v_par30::numeric / v_outstanding > 0.05 then
    v_signals := v_signals || jsonb_build_object('tone', 'bad', 'title', 'Too much owed on orders 30+ days late',
      'detail', round(100 * v_par30::numeric / v_outstanding) || '% of what is owed. Hold new orders for those members and their officers until it falls under 5%.');
  elsif v_outstanding > 0 and v_par7::numeric / v_outstanding > 0.10 then
    v_signals := v_signals || jsonb_build_object('tone', 'warn', 'title', 'Late payments building up',
      'detail', round(100 * v_par7::numeric / v_outstanding) || '% of what is owed is 7+ days late. Chase this week before it reaches 30 days.');
  elsif v_outstanding > 0 then
    v_signals := v_signals || jsonb_build_object('tone', 'good', 'title', 'Repayments healthy',
      'detail', 'Under 10% of what is owed is more than 7 days late.');
  end if;
  if v_collect_rate is not null and v_collect_rate < 0.9 then
    v_signals := v_signals || jsonb_build_object('tone', case when v_collect_rate < 0.8 then 'bad' else 'warn' end, 'title', 'Collections behind schedule',
      'detail', 'Collected ' || round(100 * v_collect_rate) || '% of what has fallen due. Aim for 95%+.');
  end if;
  if v_outstanding > 0 and v_top5::numeric / v_outstanding > 0.5 and v_outstanding > 5000000 then
    v_signals := v_signals || jsonb_build_object('tone', 'warn', 'title', 'Risk sits with a few members',
      'detail', 'The 5 biggest members owe ' || round(100 * v_top5::numeric / v_outstanding) || '% of the book. Grow with smaller orders across more members.');
  end if;
  if v_owed_staff > 0 and v_owed_staff > v_cash then
    v_signals := v_signals || jsonb_build_object('tone', 'warn', 'title', 'Lending runs on personal money',
      'detail', 'Pesara owes staff ' || public.ksh(v_owed_staff) || ' and holds ' || public.ksh(v_cash) || '. Repay from collections or bring in capital before growing faster.');
  end if;
  if v_approved > 0 and v_approved_no_order::numeric / v_approved > 0.5 then
    v_signals := v_signals || jsonb_build_object('tone', 'warn', 'title', 'Approved members not ordering',
      'detail', v_approved_no_order || ' of ' || v_approved || ' approved members have never ordered. Officers should visit them this week.');
  end if;
  if v_unsigned > 0 then
    v_signals := v_signals || jsonb_build_object('tone', 'warn', 'title', 'Agreements not signed',
      'detail', v_unsigned || ' open order(s) have no signed agreement. Send the signing link.');
  end if;
  if v_no_receipt > 0 then
    v_signals := v_signals || jsonb_build_object('tone', 'warn', 'title', 'Stock sale proof missing',
      'detail', v_no_receipt || ' funded order(s) have no wholesaler receipt. Needed for Shariah audit.');
  end if;

  return jsonb_build_object(
    'as_of', v_today,
    'signals', v_signals,
    'this_month', v_this,
    'last_month', v_last,
    'months', v_months,
    'projected_month_end_minor', case when v_day > 0 then round((v_this->>'income_minor')::bigint::numeric * v_days_in / v_day) - v_cost_this end,
    'breakeven', jsonb_build_object(
      'fixed_minor', v_fixed, 'facilitation_avg_minor', v_facil_avg, 'charges_avg_minor', v_charges_avg, 'sms_avg_minor', v_sms_avg,
      'monthly_cost_minor', v_monthly_cost,
      'earn_per_1000_minor', case when v_rate is not null then round(v_rate * 100000) end,
      'lend_needed_minor', v_breakeven_lend,
      'orders_needed', case when v_breakeven_lend is not null and v_avg_order > 0 then ceil(v_breakeven_lend::numeric / v_avg_order)::int end,
      'avg_order_minor', v_avg_order),
    'growth', jsonb_build_object('lent_this_minor', v_lent_this, 'lent_last_minor', v_lent_last,
      'orders_this', v_orders_this, 'orders_last', v_orders_last,
      'new_members_this', v_new_members_this, 'new_members_last', v_new_members_last),
    'risk', jsonb_build_object('outstanding_minor', v_outstanding, 'par7_minor', v_par7, 'par30_minor', v_par30,
      'top5_minor', v_top5, 'largest_minor', v_largest, 'largest_name', v_largest_name,
      'collect_rate', round(coalesce(v_collect_rate, 1) * 1000) / 10.0, 'due_so_far_minor', v_due_past, 'paid_so_far_minor', v_paid_past),
    'cash', jsonb_build_object('cash_minor', v_cash, 'owed_to_staff_minor', v_owed_staff, 'receivable_minor', v_receivable,
      'markup_to_earn_minor', v_deferred, 'forecast', v_forecast),
    'costs', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'monthly_minor', monthly_minor, 'active', active) order by active desc, monthly_minor desc), '[]'::jsonb) from public.business_costs)
  );
end;
$$;
revoke execute on function public.business_health() from public, anon;
grant execute on function public.business_health() to authenticated;
