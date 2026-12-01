-- Pay set as take-home (the gross is worked out), stipends, a chosen pay day, unpaid leave in payroll,
-- and leave asked for and approved in the app.

-- ---------------------------------------------------------------- pay basis and pay day
alter table public.employees add column pay_basis text not null default 'gross' check (pay_basis in ('gross', 'net', 'stipend'));
comment on column public.employees.pay_basis is 'gross: basic_salary_minor is gross pay. net: basic_salary_minor is the take-home; payroll works out the gross. stipend: a flat amount with no statutory deductions.';
alter table public.payroll_settings add column pay_day int not null default 5 check (pay_day between 1 and 28);
alter table public.payslips add column pay_basis text not null default 'gross', add column unpaid_leave_days int not null default 0;

create or replace function public.payroll_pay_date(p_period date)
returns date language sql stable security definer set search_path = '' as $$
  select (date_trunc('month', p_period) + interval '1 month')::date + ((select pay_day from public.payroll_settings where id = 1) - 1);
$$;
revoke execute on function public.payroll_pay_date(date) from public, anon;
grant execute on function public.payroll_pay_date(date) to authenticated;

create or replace function public.set_pay_day(p_day int)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Admins only'; end if;
  if p_day is null or p_day not between 1 and 28 then raise exception 'Pick a day from 1 to 28'; end if;
  update public.payroll_settings set pay_day = p_day, updated_by = auth.uid(), updated_at = now() where id = 1;
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'payroll.pay_day', 'payroll_settings', '1', jsonb_build_object('pay_day', p_day));
end;
$$;
revoke execute on function public.set_pay_day(int) from public, anon;
grant execute on function public.set_pay_day(int) to authenticated;

-- The smallest gross pay whose take-home is at least p_net (to the cent).
create or replace function public.gross_for_net(p_net bigint)
returns bigint language plpgsql stable security definer set search_path = '' as $$
declare lo bigint := greatest(p_net, 0); hi bigint := greatest(p_net, 0) * 2 + 2000000; mid bigint;
begin
  if p_net <= 0 then return 0; end if;
  while lo < hi loop
    mid := (lo + hi) / 2;
    if (public.payroll_calc(mid)->>'net_minor')::bigint >= p_net then hi := mid; else lo := mid + 1; end if;
  end loop;
  return lo;
end;
$$;
revoke execute on function public.gross_for_net(bigint) from public, anon;
grant execute on function public.gross_for_net(bigint) to authenticated;

-- One month's pay for any basis, before staff deductions.
create or replace function public.pay_calc(p_basis text, p_amount bigint, p_allowance bigint default 0)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if p_basis = 'stipend' then
    return jsonb_build_object('gross_minor', p_amount + p_allowance, 'nssf_minor', 0, 'shif_minor', 0, 'ahl_minor', 0, 'taxable_minor', 0, 'tax_minor', 0,
      'relief_minor', 0, 'paye_minor', 0, 'net_minor', p_amount + p_allowance, 'employer_nssf_minor', 0, 'employer_ahl_minor', 0, 'nita_minor', 0);
  elsif p_basis = 'net' then
    return public.payroll_calc(public.gross_for_net(p_amount) + p_allowance);
  end if;
  return public.payroll_calc(p_amount + p_allowance);
end;
$$;
revoke execute on function public.pay_calc(text, bigint, bigint) from public, anon;
grant execute on function public.pay_calc(text, bigint, bigint) to authenticated;

-- save_employee: accept pay_basis.
do $$
declare d text := pg_get_functiondef('public.save_employee(uuid, jsonb)'::regprocedure);
begin
  if position('pay_basis' in d) > 0 then return; end if;
  d := replace(d, 'basic_salary_minor, allowance_minor, pay_method, pay_account, annual_leave_days, created_by)',
                  'basic_salary_minor, allowance_minor, pay_method, pay_account, annual_leave_days, created_by, pay_basis)');
  d := replace(d, 'coalesce((p->>''annual_leave_days'')::int, 21), auth.uid())',
                  'coalesce((p->>''annual_leave_days'')::int, 21), auth.uid(), coalesce(p->>''pay_basis'', ''gross''))');
  d := replace(d, 'profile_id = coalesce(profile_id, (select id from public.profiles where phone = v_phone)), updated_at = now()',
                  'profile_id = coalesce(profile_id, (select id from public.profiles where phone = v_phone)), pay_basis = coalesce(p->>''pay_basis'', pay_basis), updated_at = now()');
  d := replace(d, '''basic_minor'', p->>''basic_salary_minor'',', '''basis'', p->>''pay_basis'', ''basic_minor'', p->>''basic_salary_minor'',');
  if (length(d) - length(replace(d, 'pay_basis', ''))) / 9 < 4 then raise exception 'save_employee patch failed'; end if;
  execute d;
end $$;

-- ---------------------------------------------------------------- contract pay wording
create or replace function public.employment_pay_clause(p_employee uuid)
returns text language plpgsql stable security definer set search_path = '' as $$
declare e public.employees; d int := (select pay_day from public.payroll_settings where id = 1); v text; m text;
  k text := 'KSh '; nth text;
begin
  select * into e from public.employees where id = p_employee;
  m := to_char(e.basic_salary_minor / 100, 'FM999,999,990');
  nth := d || case when d in (11, 12, 13) then 'th' when d % 10 = 1 then 'st' when d % 10 = 2 then 'nd' when d % 10 = 3 then 'rd' else 'th' end;
  v := case e.pay_basis
    when 'net' then 'Take-home pay: ' || k || m || ' a month, after PAYE, NSSF, SHIF and the Housing Levy. Pesara works out the gross pay that gives this take-home and pays those deductions to the government as the law requires, so the gross on the payslip may change when government rates change but the take-home stays the same.'
    when 'stipend' then 'Stipend: ' || k || m || ' a month, paid in full. Pesara does not deduct PAYE, NSSF, SHIF or the Housing Levy from it.'
    else 'Basic pay: ' || k || m || ' a month. Pesara deducts PAYE, NSSF, SHIF and the Housing Levy as the law requires.' end;
  if e.allowance_minor > 0 then v := v || ' Allowance (transport and airtime): ' || k || to_char(e.allowance_minor / 100, 'FM999,999,990') || ' a month.'; end if;
  return v || E'\n' || 'Each month is paid by the ' || nth || ' of the following month by ' || case e.pay_method when 'bank' then 'bank transfer' else 'M-Pesa' end
    || '. A month started or ended part-way, or with unpaid leave, is paid for the days worked. A payslip is given every month in the app.';
end;
$$;
revoke execute on function public.employment_pay_clause(uuid) from public, anon, authenticated;

create or replace function public.employment_pay_sw(p_employee uuid)
returns text language plpgsql stable security definer set search_path = '' as $$
declare e public.employees; m text;
begin
  select * into e from public.employees where id = p_employee;
  m := 'KSh ' || to_char(e.basic_salary_minor / 100, 'FM999,999,990');
  return case e.pay_basis
    when 'net' then 'Mshahara halisi (baada ya makato ya serikali) ni ' || m || ' kwa mwezi.'
    when 'stipend' then 'Posho ya kujikimu ni ' || m || ' kwa mwezi, bila makato.'
    else 'Mshahara ni ' || m || ' kwa mwezi kabla ya makato ya serikali.' end
    || ' Unalipwa kufikia tarehe ' || (select pay_day from public.payroll_settings where id = 1) || ' ya mwezi unaofuata.';
end;
$$;
revoke execute on function public.employment_pay_sw(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------- leave
create table public.leave_requests (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees (id),
  kind text not null check (kind in ('annual', 'sick', 'maternity', 'paternity', 'compassionate', 'unpaid')),
  start_date date not null,
  end_date date not null check (end_date >= start_date),
  days int not null check (days > 0),
  reason text check (reason is null or length(reason) <= 300),
  status text not null default 'pending' check (status in ('pending', 'approved', 'declined', 'cancelled')),
  requested_by uuid references public.profiles (id),
  decided_by uuid references public.profiles (id),
  decided_at timestamptz,
  decision_note text check (decision_note is null or length(decision_note) <= 300),
  created_at timestamptz not null default now()
);
create index leave_requests_employee on public.leave_requests (employee_id, start_date);
alter table public.leave_requests enable row level security;
create policy "admins and the employee read leave" on public.leave_requests for select to authenticated
  using ((select public.is_admin()) or employee_id in (select id from public.employees where profile_id = (select auth.uid())));

-- Leave days: Monday to Saturday count, Sundays don't (maternity and paternity count every day).
create or replace function public.leave_days(p_kind text, p_start date, p_end date)
returns int language sql immutable set search_path = '' as $$
  select case when p_kind in ('maternity', 'paternity') then (p_end - p_start) + 1
    else (select count(*)::int from generate_series(p_start, p_end, interval '1 day') g where extract(isodow from g) <> 7) end;
$$;
revoke execute on function public.leave_days(text, date, date) from public, anon;
grant execute on function public.leave_days(text, date, date) to authenticated;

create or replace function public.leave_balance(p_employee uuid default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  e public.employees;
  v_today date := public.nairobi_today();
  v_from date; v_months int; v_accrued numeric; v_used int; v_pending int; v_sick int;
begin
  if p_employee is null then select * into e from public.employees where profile_id = auth.uid();
  else select * into e from public.employees where id = p_employee; end if;
  if e.id is null then raise exception 'No staff record'; end if;
  if not public.is_admin() and e.profile_id is distinct from auth.uid() then raise exception 'Not allowed'; end if;
  v_from := greatest(e.start_date, date_trunc('year', v_today)::date);
  v_months := case when v_today < v_from then 0 else extract(year from age(v_today + 1, v_from))::int * 12 + extract(month from age(v_today + 1, v_from))::int end;
  v_accrued := round(e.annual_leave_days * least(v_months, 12) / 12.0, 1);
  select coalesce(sum(days) filter (where status = 'approved' and kind = 'annual'), 0), coalesce(sum(days) filter (where status = 'pending' and kind = 'annual'), 0),
         coalesce(sum(days) filter (where status = 'approved' and kind = 'sick'), 0)
    into v_used, v_pending, v_sick
    from public.leave_requests where employee_id = e.id and start_date >= date_trunc('year', v_today)::date;
  return jsonb_build_object('employee_id', e.id, 'entitled', e.annual_leave_days, 'months', v_months, 'accrued', v_accrued, 'used', v_used,
    'pending', v_pending, 'left', v_accrued - v_used, 'sick_used', v_sick);
end;
$$;
revoke execute on function public.leave_balance(uuid) from public, anon;
grant execute on function public.leave_balance(uuid) to authenticated;

-- Staff ask for leave; an admin can also record leave for someone, which is approved at once.
create or replace function public.request_leave(p_kind text, p_start date, p_end date, p_reason text, p_employee uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  e public.employees;
  v uuid; v_days int; v_admin boolean := p_employee is not null; b jsonb;
  label text := case p_kind when 'annual' then 'annual leave' when 'sick' then 'sick leave' when 'maternity' then 'maternity leave'
    when 'paternity' then 'paternity leave' when 'compassionate' then 'compassionate leave' else 'unpaid leave' end;
begin
  if v_admin then
    if not public.is_admin() then raise exception 'Admins only'; end if;
    select * into e from public.employees where id = p_employee;
  else
    select * into e from public.employees where profile_id = auth.uid();
  end if;
  if e.id is null then raise exception 'No staff record'; end if;
  if e.status <> 'active' then raise exception 'This staff member has left'; end if;
  if p_kind not in ('annual', 'sick', 'maternity', 'paternity', 'compassionate', 'unpaid') then raise exception 'Pick a type of leave'; end if;
  if p_start is null or p_end is null or p_end < p_start then raise exception 'The last day must be on or after the first day'; end if;
  if p_start < e.start_date then raise exception 'Leave cannot start before their first day at work'; end if;
  if p_end - p_start > 120 then raise exception 'Leave can be at most 120 days at a time'; end if;
  if not v_admin and p_start < public.nairobi_today() - 7 then raise exception 'Ask Pesara to record leave that is already past'; end if;
  v_days := public.leave_days(p_kind, p_start, p_end);
  if v_days = 0 then raise exception 'Those days are all Sundays'; end if;
  if exists (select 1 from public.leave_requests where employee_id = e.id and status in ('pending', 'approved')
             and daterange(start_date, end_date, '[]') && daterange(p_start, p_end, '[]')) then
    raise exception 'There is already leave on some of those days';
  end if;
  if p_kind = 'annual' and not v_admin then
    b := public.leave_balance(e.id);
    if v_days > (b->>'left')::numeric - (b->>'pending')::numeric then
      raise exception 'You have % days of annual leave left. Ask Pesara if you need more', greatest((b->>'left')::numeric - (b->>'pending')::numeric, 0);
    end if;
  end if;
  insert into public.leave_requests (employee_id, kind, start_date, end_date, days, reason, status, requested_by, decided_by, decided_at)
  values (e.id, p_kind, p_start, p_end, v_days, nullif(trim(p_reason), ''), case when v_admin then 'approved' else 'pending' end, auth.uid(),
    case when v_admin then auth.uid() end, case when v_admin then now() end)
  returning id into v;
  if v_admin then
    insert into public.sms_outbox (phone, message, source_type, source_id)
    values (e.phone, 'Pesara: your ' || label || ' from ' || to_char(p_start, 'DD Mon') || ' to ' || to_char(p_end, 'DD Mon YYYY') || ' is approved.', 'leave', v::text);
  else
    insert into public.sms_outbox (phone, message, source_type, source_id)
    select o.phone, 'Pesara: ' || e.full_name || ' asked for ' || v_days || ' days ' || label || ' from ' || to_char(p_start, 'DD Mon') || ' to '
      || to_char(p_end, 'DD Mon YYYY') || '. Approve or decline in Admin, Staff and pay.', 'leave_request', v::text || ':' || o.phone
    from public.owner_phones o;
  end if;
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (auth.uid(), case when v_admin then 'leave.recorded' else 'leave.requested' end, 'employee', e.id::text,
    jsonb_build_object('leave', v, 'kind', p_kind, 'from', p_start, 'to', p_end, 'days', v_days));
  return v;
end;
$$;
revoke execute on function public.request_leave(text, date, date, text, uuid) from public, anon;
grant execute on function public.request_leave(text, date, date, text, uuid) to authenticated;

create or replace function public.decide_leave(p_id uuid, p_approve boolean, p_note text)
returns void language plpgsql security definer set search_path = '' as $$
declare l public.leave_requests; e public.employees;
  label text;
begin
  if not public.is_admin() then raise exception 'Admins only'; end if;
  select * into l from public.leave_requests where id = p_id for update;
  if l.id is null or l.status <> 'pending' then raise exception 'This request is no longer waiting'; end if;
  select * into e from public.employees where id = l.employee_id;
  label := case l.kind when 'annual' then 'annual leave' when 'sick' then 'sick leave' when 'maternity' then 'maternity leave'
    when 'paternity' then 'paternity leave' when 'compassionate' then 'compassionate leave' else 'unpaid leave' end;
  update public.leave_requests set status = case when p_approve then 'approved' else 'declined' end, decided_by = auth.uid(), decided_at = now(),
    decision_note = nullif(trim(p_note), '') where id = p_id;
  insert into public.sms_outbox (phone, message, source_type, source_id)
  values (e.phone, 'Pesara: your ' || label || ' from ' || to_char(l.start_date, 'DD Mon') || ' to ' || to_char(l.end_date, 'DD Mon YYYY')
    || case when p_approve then ' is approved.' else ' was not approved.' end
    || coalesce(' ' || nullif(trim(p_note), ''), ''), 'leave', p_id::text);
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (auth.uid(), case when p_approve then 'leave.approved' else 'leave.declined' end, 'employee', e.id::text, jsonb_build_object('leave', p_id, 'note', p_note));
end;
$$;
revoke execute on function public.decide_leave(uuid, boolean, text) from public, anon;
grant execute on function public.decide_leave(uuid, boolean, text) to authenticated;

-- Staff can withdraw a request, or approved leave that hasn't started; admins can cancel any.
create or replace function public.cancel_leave(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare l public.leave_requests; v_own boolean;
begin
  select * into l from public.leave_requests where id = p_id for update;
  if l.id is null or l.status not in ('pending', 'approved') then raise exception 'Nothing to cancel'; end if;
  v_own := exists (select 1 from public.employees where id = l.employee_id and profile_id = auth.uid());
  if not public.is_admin() then
    if not v_own then raise exception 'Not allowed'; end if;
    if l.status = 'approved' and l.start_date <= public.nairobi_today() then raise exception 'This leave has started. Ask Pesara to change it'; end if;
  end if;
  update public.leave_requests set status = 'cancelled', decided_by = auth.uid(), decided_at = now() where id = p_id;
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'leave.cancelled', 'employee', l.employee_id::text, jsonb_build_object('leave', p_id));
end;
$$;
revoke execute on function public.cancel_leave(uuid) from public, anon;
grant execute on function public.cancel_leave(uuid) to authenticated;

-- ---------------------------------------------------------------- payroll with pay basis and unpaid leave
create or replace function public.prepare_payroll(p_period date)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_run uuid;
  v_start date := date_trunc('month', p_period)::date;
  v_end date := (date_trunc('month', p_period) + interval '1 month - 1 day')::date;
  v_days int := extract(day from (date_trunc('month', p_period) + interval '1 month - 1 day'))::int;
  e public.employees;
  v_from date; v_to date; v_unpaid int; v_worked int; v_basic bigint; v_allow bigint; c jsonb; v_room bigint; v_ded jsonb; v_ded_total bigint; o record; v_take bigint;
begin
  if not public.is_admin() then raise exception 'Admins only'; end if;
  select id into v_run from public.payroll_runs where period = v_start;
  if v_run is not null and (select status from public.payroll_runs where id = v_run) <> 'draft' then
    raise exception 'This month''s payroll is already approved';
  end if;
  if v_run is null then
    insert into public.payroll_runs (period, created_by) values (v_start, auth.uid()) returning id into v_run;
  end if;
  delete from public.payslips where run_id = v_run;

  for e in select * from public.employees where start_date <= v_end and (end_date is null or end_date >= v_start)
           and (basic_salary_minor + allowance_minor) > 0 loop
    v_from := greatest(e.start_date, v_start);
    v_to := least(coalesce(e.end_date, v_end), v_end);
    -- Unpaid leave: calendar days inside the days they were employed this month.
    select coalesce(sum(greatest(least(l.end_date, v_to) - greatest(l.start_date, v_from) + 1, 0)), 0)::int into v_unpaid
      from public.leave_requests l where l.employee_id = e.id and l.kind = 'unpaid' and l.status = 'approved'
      and l.start_date <= v_to and l.end_date >= v_from;
    v_worked := greatest((v_to - v_from) + 1 - v_unpaid, 0);
    continue when v_worked = 0;
    v_basic := round(e.basic_salary_minor * v_worked::numeric / v_days / 100) * 100;
    v_allow := round(e.allowance_minor * v_worked::numeric / v_days / 100) * 100;
    c := public.pay_calc(e.pay_basis, v_basic, v_allow);
    if e.pay_basis = 'net' then v_basic := (c->>'gross_minor')::bigint - v_allow; end if;
    v_room := greatest((c->>'net_minor')::bigint - ceil((c->>'gross_minor')::bigint / 3.0)::bigint, 0);
    v_ded := '[]'::jsonb; v_ded_total := 0;
    if e.profile_id is not null then
      for o in select r.id, r.ref, coalesce(sum(i.amount_minor - i.paid_minor), 0) as due
               from public.stock_requests r join public.stock_instalments i on i.request_id = r.id
               where r.member_id = e.profile_id and r.status::text in ('supplier_paid', 'delivered') and i.due_date <= v_end and i.paid_minor < i.amount_minor
               group by r.id, r.ref loop
        v_take := least(o.due, v_room - v_ded_total);
        continue when v_take <= 0;
        v_ded := v_ded || jsonb_build_object('label', 'Staff Duka Stock ' || o.ref, 'request_id', o.id, 'amount_minor', v_take);
        v_ded_total := v_ded_total + v_take;
      end loop;
    end if;
    insert into public.payslips (run_id, employee_id, period, days_worked, days_in_month, basic_minor, allowance_minor, gross_minor, nssf_minor, shif_minor,
      ahl_minor, taxable_minor, tax_minor, relief_minor, paye_minor, deductions, deductions_minor, net_minor, employer_nssf_minor, employer_ahl_minor, nita_minor,
      pay_basis, unpaid_leave_days)
    values (v_run, e.id, v_start, v_worked, v_days, v_basic, v_allow, (c->>'gross_minor')::bigint, (c->>'nssf_minor')::bigint, (c->>'shif_minor')::bigint,
      (c->>'ahl_minor')::bigint, (c->>'taxable_minor')::bigint, (c->>'tax_minor')::bigint, (c->>'relief_minor')::bigint, (c->>'paye_minor')::bigint,
      v_ded, v_ded_total, (c->>'net_minor')::bigint - v_ded_total, (c->>'employer_nssf_minor')::bigint, (c->>'employer_ahl_minor')::bigint,
      (c->>'nita_minor')::bigint, e.pay_basis, v_unpaid);
  end loop;
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'payroll.prepared', 'payroll_run', v_run::text, jsonb_build_object('period', v_start));
  return v_run;
end;
$$;
revoke execute on function public.prepare_payroll(date) from public, anon;
grant execute on function public.prepare_payroll(date) to authenticated;

-- ---------------------------------------------------------------- pay day reminder to the owner
create or replace function public.payroll_reminder(p_today date default null)
returns int language plpgsql security definer set search_path = '' as $$
declare
  v_today date := coalesce(p_today, public.nairobi_today());
  v_period date := (date_trunc('month', v_today) - interval '1 month')::date;
  v_pay date := public.payroll_pay_date(v_period);
  r public.payroll_runs; v_msg text; n int := 0;
begin
  if auth.uid() is not null and not public.is_admin() then raise exception 'Admins only'; end if;
  if not exists (select 1 from public.employees where start_date <= v_period + interval '1 month - 1 day' and (end_date is null or end_date >= v_period)
                 and basic_salary_minor + allowance_minor > 0) then return 0; end if;
  select * into r from public.payroll_runs where period = v_period;
  if v_today = v_pay - 3 and coalesce(r.status, 'draft') = 'draft' then
    v_msg := 'Pesara: pay for ' || to_char(v_period, 'Mon YYYY') || ' is due on ' || to_char(v_pay, 'DD Mon') || '. Prepare and approve it in Admin, Staff and pay.';
  elsif v_today = v_pay and coalesce(r.status, 'draft') <> 'paid' then
    v_msg := 'Pesara: pay for ' || to_char(v_period, 'Mon YYYY') || ' is due today. Mark it paid in Admin, Staff and pay once sent.';
  end if;
  if v_msg is null then return 0; end if;
  insert into public.sms_outbox (phone, message, source_type, source_id)
  select o.phone, v_msg, 'payroll_reminder', o.phone || ':' || v_today from public.owner_phones o
  where not exists (select 1 from public.sms_outbox s where s.source_type = 'payroll_reminder' and s.source_id = o.phone || ':' || v_today);
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke execute on function public.payroll_reminder(date) from public, anon;
grant execute on function public.payroll_reminder(date) to authenticated;

do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('pesara-payroll-reminder', '10 5 * * *', 'select public.payroll_reminder()');
  end if;
end $$;

-- ---------------------------------------------------------------- Kiswahili SMS for leave and reminders
do $$
declare d text := pg_get_functiondef('public.sms_to_swahili(text)'::regprocedure);
begin
  if position('likizo yako' in d) > 0 then return; end if;
  d := replace(d, $r$  m := replace(m, ' Acc ', ' Akaunti ');$r$,
$r$  m := regexp_replace(m, '^Pesara: your (annual|sick|maternity|paternity|compassionate|unpaid) leave from (.+) to (.+) is approved\.$', 'Pesara: likizo yako (\1) kuanzia \2 hadi \3 imekubaliwa.');
  m := regexp_replace(m, '^Pesara: your (annual|sick|maternity|paternity|compassionate|unpaid) leave from (.+?) to ([0-9]{2} [A-Za-z]{3} [0-9]{4}) was not approved\.(.*)$', 'Pesara: likizo yako (\1) kuanzia \2 hadi \3 haikukubaliwa.\4');
  m := replace(m, '(annual)', '(ya mwaka)'); m := replace(m, '(sick)', '(ya ugonjwa)'); m := replace(m, '(maternity)', '(ya uzazi)');
  m := replace(m, '(paternity)', '(ya baba)'); m := replace(m, '(compassionate)', '(ya msiba)'); m := replace(m, '(unpaid)', '(bila malipo)');
  m := replace(m, ' Acc ', ' Akaunti ');$r$);
  if position('likizo yako' in d) = 0 then raise exception 'sms patch failed'; end if;
  execute d;
end $$;
create or replace function public.prepare_employment_contract(p_employee uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  e public.employees;
  v uuid;
  v_body text;
  k text := 'KSh ';
begin
  if not public.is_admin() then raise exception 'Admins only'; end if;
  select * into e from public.employees where id = p_employee;
  if e.id is null then raise exception 'Employee not found'; end if;
  select id into v from public.employment_contracts where employee_id = p_employee and status <> 'void';
  if v is not null then return v; end if;
  v_body := 'PESARA LIMITED — CONTRACT OF EMPLOYMENT' || E'\n'
    || 'Version employment-2026-12-v2 · prepared ' || to_char(public.nairobi_today(), 'DD Mon YYYY') || E'\n\n'
    || 'BETWEEN' || E'\n' || 'Pesara Limited, Nairobi, Kenya ("Pesara"), the employer, and' || E'\n'
    || e.full_name || ', ID ' || coalesce(e.national_id, '(to be added)') || ', phone 0' || right(e.phone, 9) || ' ("the Employee").' || E'\n\n'
    || '1. THE JOB' || E'\n' || 'The Employee is employed as ' || e.job_title || ' from ' || to_char(e.start_date, 'DD Mon YYYY')
    || case e.employment_type when 'fixed_term' then ' for a fixed term agreed in writing' when 'casual' then ' on casual terms' else '' end
    || '. The first three months are probation, during which either side may end this contract with seven days'' notice.' || E'\n'
    || 'Duties include registering members, explaining Pesara''s products honestly, helping members order stock and following up payments, and any other reasonable duties Pesara gives.' || E'\n\n'
    || '2. PAY' || E'\n' || public.employment_pay_clause(e.id) || E'\n\n'
    || '3. HOURS, LEAVE AND HOLIDAYS' || E'\n' || 'Normal working time is up to 45 hours a week, Monday to Saturday. The Employee gets ' || e.annual_leave_days
    || ' working days of paid annual leave a year (earned at the same rate each month), public holidays, sick leave and maternity or paternity leave as set out in the Employment Act, 2007. Leave is asked for and approved in the app.' || E'\n\n'
    || '4. MONEY AND CONDUCT' || E'\n' || 'All member money goes to Pesara''s KCB account. The Employee must never receive member money on their own phone, take any gift or payment from a member or supplier, charge interest or any fee not in Pesara''s fee guide, or make promises Pesara has not approved. Breaking this is gross misconduct.' || E'\n\n'
    || '5. CONFIDENTIALITY AND DATA' || E'\n' || 'The Employee keeps members'' personal data and Pesara''s business information confidential during and after employment, and uses it only for Pesara''s work, in line with the Data Protection Act, 2019.' || E'\n\n'
    || '6. STAFF ORDERS' || E'\n' || 'If the Employee buys stock from Pesara on the staff plan, the Employee agrees that the weekly payments falling due each month may be deducted from pay, leaving at least a third of pay as take-home, and that any balance still owed is deducted from final dues if employment ends.' || E'\n\n'
    || '7. ENDING THIS CONTRACT' || E'\n' || 'After probation, either side may end this contract with one month''s notice in writing or one month''s pay instead of notice. Pesara may end it without notice for gross misconduct, after hearing the Employee''s side, as the Employment Act allows. On leaving, the Employee returns any Pesara property and passbooks.' || E'\n\n'
    || '8. LAW' || E'\n' || 'This contract follows the Employment Act, 2007 and the laws of Kenya. Anything not covered here follows the Act.' || E'\n\n'
    || '9. SIGNING' || E'\n' || 'The Employee signs by typing their full name and entering the one-time code sent by SMS to their phone. That electronic signature has the same effect as signing on paper.' || E'\n\n'
    || 'KWA UFUPI' || E'\n' || 'Umeajiriwa kama ' || e.job_title || ' kuanzia ' || to_char(e.start_date, 'DD Mon YYYY') || '. ' || public.employment_pay_sw(e.id) || ' Pesa za wanachama zote zinaenda KCB ya Pesara, kamwe si kwa simu yako. Likizo ni siku ' || e.annual_leave_days || ' kwa mwaka.';
  insert into public.employment_contracts (employee_id, version, body, body_sha256, created_by)
  values (p_employee, 'employment-2026-12-v2', v_body, encode(sha256(convert_to(v_body, 'UTF8')), 'hex'), auth.uid())
  returning id into v;
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'employment_contract.prepared', 'employee', p_employee::text, jsonb_build_object('contract', v));
  return v;
end;
$$;
revoke execute on function public.prepare_employment_contract(uuid) from public, anon;
grant execute on function public.prepare_employment_contract(uuid) to authenticated;
