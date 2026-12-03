-- "Came back for a 2nd order" now counts against members who have finished a first order,
-- so it reads "no data yet" instead of red while everyone is still paying their first.
create or replace function public.admin_scorecard() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_today date := public.nairobi_today();
  v_month date := date_trunc('month', public.nairobi_today())::date;
  v_fin boolean := public.is_admin();
  v_gross bigint; v_cost_out bigint; v_active int; v_par1 bigint; v_par7 bigint; v_par30 bigint; v_overdue bigint;
  v_due30 bigint; v_paid30 bigint; v_inst30 int; v_ontime30 int;
  v_members int; v_active_members int; v_funded_members int; v_repeat int; v_new_mtd int; v_finished int;
  v_funded_mtd int; v_funded_mtd_minor bigint; v_funded_all int; v_funded_all_minor bigint; v_pipeline int; v_pipeline_minor bigint;
  v_top5 bigint; v_officers int; v_wo12 bigint;
  v_income bigint; v_costs bigint; v_staff bigint; v_markup30 bigint; v_cash bigint; v_owed bigint;
  v_unsigned int; v_no_receipt int; v_kyc int; v_to_confirm int;
  out jsonb;
begin
  if not (public.is_admin() or public.is_operations()) then raise exception 'Admins and operations only'; end if;

  with live as (
    select s.id, s.member_id, s.cost_minor, s.sale_price_minor - s.paid_minor as owed,
      (select min(i.due_date) from public.stock_instalments i where i.request_id = s.id and i.paid_minor < i.amount_minor and i.due_date < v_today) as oldest_late,
      (select coalesce(sum(i.amount_minor - i.paid_minor), 0) from public.stock_instalments i where i.request_id = s.id and i.paid_minor < i.amount_minor and i.due_date < v_today) as late_amt
    from public.stock_requests s where s.status::text in ('supplier_paid', 'delivered') and s.supplier_paid_at is not null
  )
  select coalesce(sum(owed), 0), coalesce(sum(cost_minor), 0), count(*), count(distinct member_id),
    coalesce(sum(owed) filter (where oldest_late <= v_today - 1), 0), coalesce(sum(owed) filter (where oldest_late <= v_today - 7), 0),
    coalesce(sum(owed) filter (where oldest_late <= v_today - 30), 0), coalesce(sum(late_amt), 0)
  into v_gross, v_cost_out, v_active, v_active_members, v_par1, v_par7, v_par30, v_overdue from live;

  select coalesce(sum(owed), 0) into v_top5 from (
    select sum(s.sale_price_minor - s.paid_minor) owed from public.stock_requests s
    where s.status::text in ('supplier_paid', 'delivered') and s.supplier_paid_at is not null group by s.member_id order by 1 desc limit 5) t;

  select coalesce(sum(i.amount_minor), 0), coalesce(sum(least(i.paid_minor, i.amount_minor)), 0), count(*),
    count(*) filter (where i.paid_minor >= i.amount_minor and (i.paid_at at time zone 'Africa/Nairobi')::date <= i.due_date)
  into v_due30, v_paid30, v_inst30, v_ontime30
  from public.stock_instalments i join public.stock_requests s on s.id = i.request_id
  where i.due_date between v_today - 30 and v_today - 1 and s.status::text <> 'written_off';

  select count(*) filter (where role::text = 'member' and status::text not in ('rejected', 'suspended')),
    count(*) filter (where role::text = 'member' and created_at >= v_month)
  into v_members, v_new_mtd from public.profiles;
  select count(*) into v_officers from public.profiles where role::text = 'officer' and status::text = 'active';

  select count(distinct member_id), count(*), coalesce(sum(cost_minor), 0) into v_funded_members, v_funded_all, v_funded_all_minor
  from public.stock_requests where supplier_paid_at is not null;
  select count(*) into v_repeat from (select member_id from public.stock_requests where supplier_paid_at is not null group by member_id having count(*) >= 2) t;
  select count(distinct member_id) into v_finished from public.stock_requests where completed_at is not null;
  select count(*), coalesce(sum(cost_minor), 0) into v_funded_mtd, v_funded_mtd_minor
  from public.stock_requests where (supplier_paid_at at time zone 'Africa/Nairobi')::date >= v_month;
  select count(*), coalesce(sum(coalesce(cost_minor, requested_total_minor)), 0) into v_pipeline, v_pipeline_minor
  from public.stock_requests where status::text in ('requested', 'offered', 'accepted');
  select coalesce(sum(written_off_minor), 0) into v_wo12 from public.stock_requests where written_off_at >= now() - interval '12 months';

  select count(*) into v_unsigned from public.stock_requests s where s.supplier_paid_at is not null and s.status::text <> 'written_off'
    and not exists (select 1 from public.contracts c where c.request_id = s.id and c.kind = 'murabaha' and c.status::text = 'signed');
  select count(*) into v_no_receipt from public.stock_requests s where s.supplier_paid_at is not null
    and not exists (select 1 from public.order_receipts r where r.request_id = s.id);
  select count(*) into v_kyc from public.profiles p where p.role::text = 'member' and p.status::text not in ('rejected', 'suspended')
    and (p.national_id is null or p.id_front_path is null or p.selfie_path is null or p.consent_at is null);
  select (select count(*) from public.payment_claims where status::text = 'pending') + (select count(*) from public.remittances where status::text = 'pending')
  into v_to_confirm;

  if v_fin then
    select coalesce(sum(l.credit_minor - l.debit_minor) filter (where a.code like '4%'), 0),
      coalesce(sum(l.debit_minor - l.credit_minor) filter (where a.code like '5%'), 0)
    into v_income, v_costs
    from public.journal_lines l join public.journal_entries e on e.id = l.entry_id join public.ledger_accounts a on a.id = l.account_id
    where (e.posted_at at time zone 'Africa/Nairobi')::date >= v_month;
    v_staff := coalesce(public.staff_cost_for_month(v_month), 0);
    select coalesce(sum(l.credit_minor - l.debit_minor), 0) into v_markup30
    from public.journal_lines l join public.journal_entries e on e.id = l.entry_id join public.ledger_accounts a on a.id = l.account_id
    where a.code = '4000' and e.posted_at >= now() - interval '30 days';
    select coalesce(sum(l.debit_minor - l.credit_minor) filter (where a.code in ('1000', '1100', '1250', '1300')), 0),
      -coalesce(sum(l.debit_minor - l.credit_minor) filter (where a.code = '2400'), 0)
    into v_cash, v_owed from public.journal_lines l join public.ledger_accounts a on a.id = l.account_id;
  end if;

  out := jsonb_build_object(
    'as_of', v_today, 'finance', v_fin,
    'portfolio', jsonb_build_object('gross_minor', v_gross, 'cost_out_minor', v_cost_out, 'active_orders', v_active, 'active_members', v_active_members,
      'avg_order_minor', case when v_funded_all > 0 then v_funded_all_minor / v_funded_all end,
      'funded_all', v_funded_all, 'funded_all_minor', v_funded_all_minor),
    'quality', jsonb_build_object('par1_minor', v_par1, 'par7_minor', v_par7, 'par30_minor', v_par30, 'overdue_minor', v_overdue, 'written_off_12m_minor', v_wo12),
    'collections', jsonb_build_object('due_30d_minor', v_due30, 'paid_30d_minor', v_paid30, 'instalments_30d', v_inst30, 'on_time_30d', v_ontime30),
    'growth', jsonb_build_object('members', v_members, 'new_mtd', v_new_mtd, 'funded_mtd', v_funded_mtd, 'funded_mtd_minor', v_funded_mtd_minor,
      'funded_members', v_funded_members, 'repeat_members', v_repeat, 'finished_members', v_finished, 'pipeline', v_pipeline, 'pipeline_minor', v_pipeline_minor),
    'productivity', jsonb_build_object('officers', v_officers, 'top5_minor', v_top5),
    'controls', jsonb_build_object('unsigned', v_unsigned, 'no_receipt', v_no_receipt, 'kyc_incomplete', v_kyc, 'to_confirm', v_to_confirm),
    'money', case when v_fin then jsonb_build_object('income_mtd_minor', v_income, 'costs_mtd_minor', v_costs + v_staff, 'staff_mtd_minor', v_staff,
      'markup_30d_minor', v_markup30, 'cash_minor', v_cash, 'owed_to_staff_minor', v_owed) end
  );
  return out;
end;
$$;
revoke execute on function public.admin_scorecard() from public, anon;
grant execute on function public.admin_scorecard() to authenticated;
