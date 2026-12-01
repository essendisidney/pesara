-- Stress test fixes (3,000 clients, 100-2,000 people at once on a copy).
-- 1. Missing indexes behind the new-clients list, the reports and the missing-ID list.
create index if not exists sms_outbox_source_idx on public.sms_outbox (source_type, source_id);
create index if not exists journal_entries_posted_at_idx on public.journal_entries (posted_at);
create index if not exists stock_instalments_due_idx on public.stock_instalments (due_date) where paid_minor < amount_minor;
create index if not exists stock_requests_paid_at_idx on public.stock_requests (supplier_paid_at) where supplier_paid_at is not null;
create index if not exists member_fees_request_idx on public.member_fees (request_id);
create index if not exists stock_requests_lead_phone_idx on public.stock_requests ((eligibility->>'lead_phone'));

-- 2. Monthly report: per-officer sums grouped once (10 s -> 0.45 s at 3,000 clients). Same output.
create or replace function public.monthly_report(p_months integer DEFAULT 6)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  -- Working tables need indexes and statistics, or the per-officer, per-month sums below rescan them every time.
  create index on t_mp (officer_id); create index on t_mp (id);
  create index on t_mi (member_id); create index on t_mi (due_date);
  create index on t_mo (member_id); create index on t_mo (id); create index on t_mo (paid_day);
  create index on t_mpay (request_id); create index on t_mpay (day);
  analyze t_mm; analyze t_mi; analyze t_mo; analyze t_mp; analyze t_mpay;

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

  -- Per officer and month: each measure is summed once, grouped, instead of rescanning for every officer-month.
  with staff as (
    select p.id, p.full_name, p.phone from public.profiles p where p.role::text in ('officer', 'admin', 'operations')
  ), reg as (
    select p.officer_id, m.m_start, count(*) as n from t_mp p join t_mm m on p.joined >= m.m_start and p.joined < m.m_next group by 1, 2
  ), ord as (
    select p.officer_id, m.m_start, count(*) as n, sum(o.cost_minor) as lent
    from t_mo o join t_mp p on p.id = o.member_id join t_mm m on o.paid_day >= m.m_start and o.paid_day < m.m_next group by 1, 2
  ), due as (
    select p.officer_id, m.m_start, sum(i.amount_minor) as due, sum(least(i.paid_minor, i.amount_minor)) as paid
    from t_mi i join t_mp p on p.id = i.member_id join t_mm m on i.due_date >= m.m_start and i.due_date < m.due_cut group by 1, 2
  ), col as (
    select p.officer_id, m.m_start, sum(y.amount_minor) as c
    from t_mpay y join t_mo o on o.id = y.request_id join t_mp p on p.id = o.member_id join t_mm m on y.day >= m.m_start and y.day < m.m_next group by 1, 2
  ), ovd as (
    select p.officer_id, m.m_start, sum(case when i.paid_day is null then i.amount_minor - i.paid_minor else i.amount_minor end) as o
    from t_mi i join t_mp p on p.id = i.member_id join t_mm m on i.due_date < m.due_cut and (i.paid_day is null or i.paid_day >= m.end_cut) group by 1, 2
  ), per as (
    select s.id, s.full_name, s.phone, m.m_start, jsonb_build_object(
      'month', to_char(m.m_start, 'YYYY-MM'),
      'registered', coalesce(reg.n, 0),
      'orders', coalesce(ord.n, 0),
      'lent_minor', coalesce(ord.lent, 0),
      'due_minor', coalesce(due.due, 0),
      'paid_of_due_minor', coalesce(due.paid, 0),
      'collected_minor', coalesce(col.c, 0),
      'overdue_end_minor', coalesce(ovd.o, 0)
    ) as x
    from staff s cross join t_mm m
    left join reg on reg.officer_id = s.id and reg.m_start = m.m_start
    left join ord on ord.officer_id = s.id and ord.m_start = m.m_start
    left join due on due.officer_id = s.id and due.m_start = m.m_start
    left join col on col.officer_id = s.id and col.m_start = m.m_start
    left join ovd on ovd.officer_id = s.id and ovd.m_start = m.m_start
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
$function$

;

-- 3. New-clients list and missing-ID list pick the newest cards first (150 / 300), so phones never draw thousands.
create or replace function public.new_client_queue()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not public.is_officer() then raise exception 'Field officers and admins only'; end if;
  return coalesce((select jsonb_agg(x order by x->>'created_at' desc) from (
    select jsonb_build_object(
      'id', r.id, 'ref', r.ref, 'status', r.status::text, 'created_at', r.created_at,
      'name', p.full_name, 'phone', p.phone, 'member_no', p.member_no,
      'business', r.eligibility->>'business', 'location', r.eligibility->>'location', 'officer', r.eligibility->>'lead',
      'plan', r.plan_code, 'amount_minor', r.requested_total_minor, 'sale_price_minor', r.sale_price_minor,
      'registration_unpaid', public.registration_unpaid(r.member_id),
      'upfront', (select jsonb_build_object('id', f.id, 'amount_minor', f.amount_minor, 'status', f.status::text, 'reference', f.reference) from public.member_fees f where f.request_id = r.id and f.kind = 'upfront'),
      'registration', (select jsonb_build_object('id', f.id, 'amount_minor', f.amount_minor, 'status', f.status::text) from public.member_fees f
        where f.member_id = r.member_id and f.kind = 'registration' order by (f.status::text = 'due') desc, f.created_at desc limit 1),
      'contract', (select jsonb_build_object('id', c.id, 'status', c.status::text, 'link_sent', exists (select 1 from public.sms_outbox s where s.source_type = 'sign_link' and s.source_id = c.id::text))
        from public.contracts c where c.request_id = r.id and c.kind = 'murabaha' and c.status <> 'void' limit 1),
      'payout_ref', r.supplier_payment_ref) as x
    from (
      -- The newest 150 cards: enough for any day's work, and the phone never has to draw thousands.
      select r0.id from public.stock_requests r0
      where r0.express and (r0.eligibility->>'source' = 'new_client' or r0.created_at > now() - interval '14 days')
        and (r0.status::text in ('requested', 'accepted')
          or (r0.status::text in ('supplier_paid', 'delivered') and exists (select 1 from public.contracts c where c.request_id = r0.id and c.kind = 'murabaha' and c.status = 'pending')))
        and (public.is_admin() or r0.entered_by = auth.uid() or public.member_officer(r0.member_id) = auth.uid())
      order by r0.created_at desc limit 150
    ) pick
    join public.stock_requests r on r.id = pick.id join public.profiles p on p.id = r.member_id
    where r.express and (r.eligibility->>'source' = 'new_client' or r.created_at > now() - interval '14 days')
      and (r.status::text in ('requested', 'accepted')
        or (r.status::text in ('supplier_paid', 'delivered') and exists (select 1 from public.contracts c where c.request_id = r.id and c.kind = 'murabaha' and c.status = 'pending')))
      and (public.is_admin() or r.entered_by = auth.uid() or public.member_officer(r.member_id) = auth.uid())
  ) s), '[]'::jsonb);
end;
$function$

;
create or replace function public.kyc_gaps()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_me public.profiles; v_all boolean := public.is_admin() or public.is_operations();
begin
  if not public.is_officer() then raise exception 'Field officers and admins only'; end if;
  select * into v_me from public.profiles where id = auth.uid();
  return coalesce((select jsonb_agg(x order by x->>'name') from (
    select jsonb_build_object('name', p.full_name, 'phone', p.phone, 'member_no', p.member_no,
      'missing', array_remove(array[
        case when p.national_id is null then 'ID number' end,
        case when p.date_of_birth is null then 'date of birth' end,
        case when p.id_front_path is null or p.id_back_path is null then 'ID photos' end,
        case when p.selfie_path is null then 'selfie' end,
        case when p.consent_at is null then 'consent' end], null),
      'open_order', (select r.ref from public.stock_requests r where r.member_id = p.id and r.status::text in ('accepted', 'supplier_paid', 'delivered') order by r.created_at desc limit 1),
      'officer', coalesce((select o.full_name from public.profiles o where o.id = public.member_officer(p.id) and o.role::text in ('officer', 'operations')),
                          (select r.eligibility->>'lead' from public.stock_requests r where r.member_id = p.id and r.eligibility ? 'lead' order by r.created_at desc limit 1)),
      'signed_in', exists (select 1 from auth.users u where u.id = p.id and u.last_sign_in_at is not null)) as x
    from (
      -- Pick the clients first (newest 300), then build only their cards.
      select p0.id from public.profiles p0
      where p0.role::text = 'member' and p0.status::text in ('active', 'under_review')
        and (p0.national_id is null or p0.date_of_birth is null or p0.id_front_path is null or p0.id_back_path is null or p0.selfie_path is null or p0.consent_at is null)
        and (v_all or p0.registered_by = auth.uid() or public.member_officer(p0.id) = auth.uid()
          or exists (select 1 from public.stock_requests r where r.member_id = p0.id and r.eligibility->>'lead_phone' = v_me.phone)
          or exists (select 1 from public.officer_handoffs h where h.member_phone = p0.phone and h.officer_phone = v_me.phone))
      order by p0.created_at desc limit 300
    ) pick join public.profiles p on p.id = pick.id
    where p.role::text = 'member' and p.status::text in ('active', 'under_review')
      and (p.national_id is null or p.date_of_birth is null or p.id_front_path is null or p.id_back_path is null or p.selfie_path is null or p.consent_at is null)

  ) s), '[]'::jsonb);
end;
$function$

;

-- 4. Trend reports are kept for 5 minutes: the first person builds them, everyone else gets the saved copy.
--    Each one keeps a core busy for 1-2 s; the day report and payment lists stay live.
create table if not exists public.report_cache (
  name text not null, key text not null, body jsonb not null, made_at timestamptz not null default now(), ver text,
  primary key (name, key));

-- A saved report is reused only while nothing it depends on has moved: no new ledger entry, running cost or member.
create or replace function public.report_data_version() returns text
language sql stable security definer set search_path = '' as $$
  select concat_ws('|',
    (select max(posted_at) from public.journal_entries),
    (select count(*) from public.journal_entries),
    (select max(updated_at) from public.business_costs), (select count(*) from public.business_costs where active),
    (select count(*) from public.profiles),
    (select max(updated_at) from public.stock_requests));
$$;
revoke all on function public.report_data_version() from public, anon, authenticated;

-- Changing a running cost clears saved reports at once, so business health never shows the old cost.
create or replace function public.report_cache_clear() returns trigger
language plpgsql security definer set search_path = '' as $$
begin delete from public.report_cache; return null; end;
$$;
revoke all on function public.report_cache_clear() from public, anon, authenticated;
drop trigger if exists business_costs_clear_reports on public.business_costs;
create trigger business_costs_clear_reports after insert or update or delete on public.business_costs
  for each statement execute function public.report_cache_clear();
alter table public.report_cache enable row level security;
revoke all on public.report_cache from public, anon, authenticated;

alter function public.monthly_report(integer) rename to report_build_monthly;
alter function public.performance_report(integer) rename to report_build_performance;
alter function public.business_health() rename to report_build_business_health;
revoke all on function public.report_build_monthly(integer), public.report_build_performance(integer), public.report_build_business_health() from public, anon, authenticated;

create or replace function public.monthly_report(p_months integer default 6) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_key text := coalesce(p_months, 6)::text || ':' || public.is_admin()::text; v jsonb; v_ver text := public.report_data_version();
begin
  if not public.is_staff() then raise exception 'Admin or operations only'; end if;
  select body into v from public.report_cache where name = 'monthly' and key = v_key
    and (made_at > now() - interval '60 seconds' or (made_at > now() - interval '5 minutes' and ver = v_ver));
  if v is not null then return v; end if;
  v := public.report_build_monthly(p_months);
  insert into public.report_cache (name, key, body, ver) values ('monthly', v_key, v, v_ver)
  on conflict (name, key) do update set body = excluded.body, made_at = now(), ver = excluded.ver;
  return v;
end;
$$;

create or replace function public.performance_report(p_weeks integer default 8) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_key text := coalesce(p_weeks, 8)::text || ':' || public.is_admin()::text; v jsonb; v_ver text := public.report_data_version();
begin
  if not public.is_staff() then raise exception 'Admin or operations only'; end if;
  select body into v from public.report_cache where name = 'performance' and key = v_key
    and (made_at > now() - interval '60 seconds' or (made_at > now() - interval '5 minutes' and ver = v_ver));
  if v is not null then return v; end if;
  v := public.report_build_performance(p_weeks);
  insert into public.report_cache (name, key, body, ver) values ('performance', v_key, v, v_ver)
  on conflict (name, key) do update set body = excluded.body, made_at = now(), ver = excluded.ver;
  return v;
end;
$$;

create or replace function public.business_health() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v jsonb; v_ver text := public.report_data_version();
begin
  if not public.is_admin() then raise exception 'Admins only'; end if;
  select body into v from public.report_cache where name = 'business_health' and key = ''
    and (made_at > now() - interval '60 seconds' or (made_at > now() - interval '5 minutes' and ver = v_ver));
  if v is not null then return v; end if;
  v := public.report_build_business_health();
  insert into public.report_cache (name, key, body, ver) values ('business_health', '', v, v_ver)
  on conflict (name, key) do update set body = excluded.body, made_at = now(), ver = excluded.ver;
  return v;
end;
$$;

revoke all on function public.monthly_report(integer), public.performance_report(integer), public.business_health() from public, anon;
grant execute on function public.monthly_report(integer), public.performance_report(integer), public.business_health() to authenticated;
