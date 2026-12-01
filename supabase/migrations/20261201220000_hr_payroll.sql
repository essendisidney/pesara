-- HR: Pesara staff, including field officers, are employees. Staff file, employment contract signed with an
-- SMS code, monthly payroll with Kenyan statutory deductions, staff-order deductions, monthly targets and exits.

insert into public.ledger_accounts (code, name, type) values
  ('2500', 'Net salaries payable', 'liability'),
  ('2510', 'PAYE payable to KRA', 'liability'),
  ('2520', 'NSSF payable', 'liability'),
  ('2530', 'SHIF payable to SHA', 'liability'),
  ('2540', 'Housing levy payable to KRA', 'liability'),
  ('2550', 'NITA levy payable', 'liability'),
  ('5300', 'Staff salaries and allowances', 'expense'),
  ('5310', 'Employer NSSF, housing levy and NITA', 'expense')
on conflict (code) do nothing;

-- ---------------------------------------------------------------- statutory rates (edit here when the law changes)
create table public.payroll_settings (
  id int primary key default 1 check (id = 1),
  effective_from date not null,
  -- PAYE bands on monthly taxable pay: [width in cents or null for the rest, rate in basis points]
  paye_bands jsonb not null,
  personal_relief_minor bigint not null,
  nssf_bps int not null,
  nssf_lel_minor bigint not null,
  nssf_uel_minor bigint not null,
  shif_bps int not null,
  shif_min_minor bigint not null,
  ahl_bps int not null,
  nita_minor bigint not null,
  source text not null,
  updated_by uuid references public.profiles (id),
  updated_at timestamptz not null default now()
);
alter table public.payroll_settings enable row level security;
create policy "admins read payroll settings" on public.payroll_settings for select to authenticated using ((select public.is_admin()));
insert into public.payroll_settings (effective_from, paye_bands, personal_relief_minor, nssf_bps, nssf_lel_minor, nssf_uel_minor,
  shif_bps, shif_min_minor, ahl_bps, nita_minor, source)
values ('2026-02-01',
  '[[2400000, 1000], [833300, 2500], [46766700, 3000], [30000000, 3250], [null, 3500]]',
  240000, 600, 900000, 10800000, 275, 30000, 150, 5000,
  'PAYE bands and KSh 2,400 relief (Finance Act 2023, unchanged by Finance Act 2026); NSSF Year 4 from 1 Feb 2026 (LEL 9,000, UEL 108,000, 6% + 6%); SHIF 2.75% min KSh 300; Housing levy 1.5% + 1.5%; NITA KSh 50 per employee. SHIF, housing levy and NSSF are deducted before PAYE.');

-- ---------------------------------------------------------------- staff file
create table public.employees (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid unique references public.profiles (id),
  full_name text not null check (length(full_name) between 3 and 80),
  phone text not null unique check (phone ~ '^254[17][0-9]{8}$'),
  job_title text not null check (length(job_title) between 2 and 60),
  employment_type text not null default 'permanent' check (employment_type in ('permanent', 'fixed_term', 'probation', 'casual')),
  start_date date not null,
  end_date date,
  status text not null default 'active' check (status in ('active', 'exited')),
  national_id text check (national_id is null or national_id ~ '^[0-9]{6,9}$'),
  kra_pin text check (kra_pin is null or kra_pin ~ '^[AP][0-9]{9}[A-Z]$'),
  nssf_no text check (nssf_no is null or length(nssf_no) <= 20),
  sha_no text check (sha_no is null or length(sha_no) <= 20),
  basic_salary_minor bigint not null default 0 check (basic_salary_minor >= 0 and basic_salary_minor % 100 = 0),
  allowance_minor bigint not null default 0 check (allowance_minor >= 0 and allowance_minor % 100 = 0),
  pay_method text not null default 'mpesa' check (pay_method in ('mpesa', 'bank')),
  pay_account text check (pay_account is null or length(pay_account) <= 60),
  annual_leave_days int not null default 21 check (annual_leave_days between 21 and 40),
  exit_reason text,
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.employees enable row level security;
create policy "admins and the employee read" on public.employees for select to authenticated
  using ((select public.is_admin()) or profile_id = (select auth.uid()));

-- Link the staff file to the person's app account as soon as one exists for that phone.
create or replace function public.link_employee_profile()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.employees set profile_id = new.id where phone = new.phone and profile_id is null;
  return new;
end;
$$;
revoke execute on function public.link_employee_profile() from public, anon, authenticated;
create trigger profiles_link_employee after insert on public.profiles for each row execute function public.link_employee_profile();

create or replace function public.save_employee(p_id uuid, p jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v uuid;
  v_phone text := p->>'phone';
begin
  if not public.is_admin() then raise exception 'Admins only'; end if;
  if v_phone is null or v_phone !~ '^254[17][0-9]{8}$' then raise exception 'Enter a valid Kenyan mobile number'; end if;
  if coalesce((p->>'basic_salary_minor')::bigint, 0) < 0 or coalesce((p->>'allowance_minor')::bigint, 0) < 0 then raise exception 'Pay cannot be negative'; end if;
  if p_id is null then
    insert into public.employees (profile_id, full_name, phone, job_title, employment_type, start_date, national_id, kra_pin, nssf_no, sha_no,
      basic_salary_minor, allowance_minor, pay_method, pay_account, annual_leave_days, created_by)
    values ((select id from public.profiles where phone = v_phone), trim(p->>'full_name'), v_phone, trim(p->>'job_title'),
      coalesce(p->>'employment_type', 'permanent'), (p->>'start_date')::date, nullif(trim(p->>'national_id'), ''), nullif(upper(trim(p->>'kra_pin')), ''),
      nullif(trim(p->>'nssf_no'), ''), nullif(trim(p->>'sha_no'), ''), coalesce((p->>'basic_salary_minor')::bigint, 0) / 100 * 100,
      coalesce((p->>'allowance_minor')::bigint, 0) / 100 * 100, coalesce(p->>'pay_method', 'mpesa'), nullif(trim(p->>'pay_account'), ''),
      coalesce((p->>'annual_leave_days')::int, 21), auth.uid())
    returning id into v;
  else
    update public.employees set full_name = trim(p->>'full_name'), phone = v_phone, job_title = trim(p->>'job_title'),
      employment_type = coalesce(p->>'employment_type', employment_type), start_date = coalesce((p->>'start_date')::date, start_date),
      national_id = nullif(trim(p->>'national_id'), ''), kra_pin = nullif(upper(trim(p->>'kra_pin')), ''), nssf_no = nullif(trim(p->>'nssf_no'), ''),
      sha_no = nullif(trim(p->>'sha_no'), ''), basic_salary_minor = coalesce((p->>'basic_salary_minor')::bigint, 0) / 100 * 100,
      allowance_minor = coalesce((p->>'allowance_minor')::bigint, 0) / 100 * 100, pay_method = coalesce(p->>'pay_method', pay_method),
      pay_account = nullif(trim(p->>'pay_account'), ''), annual_leave_days = coalesce((p->>'annual_leave_days')::int, annual_leave_days),
      profile_id = coalesce(profile_id, (select id from public.profiles where phone = v_phone)), updated_at = now()
    where id = p_id returning id into v;
    if v is null then raise exception 'Employee not found'; end if;
  end if;
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'employee.saved', 'employee', v::text, jsonb_build_object('name', p->>'full_name', 'title', p->>'job_title',
    'basic_minor', p->>'basic_salary_minor', 'allowance_minor', p->>'allowance_minor'));
  return v;
end;
$$;
revoke execute on function public.save_employee(uuid, jsonb) from public, anon;
grant execute on function public.save_employee(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------- the payslip maths
create or replace function public.payroll_calc(p_gross bigint)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  s public.payroll_settings;
  v_nssf bigint; v_shif bigint; v_ahl bigint; v_taxable bigint; v_tax numeric := 0; v_rest bigint; b jsonb; w bigint; v_paye bigint; v_relief bigint;
begin
  select * into s from public.payroll_settings where id = 1;
  v_nssf := round(least(p_gross, s.nssf_uel_minor) * s.nssf_bps / 10000.0);
  v_shif := case when p_gross > 0 then greatest(round(p_gross * s.shif_bps / 10000.0), s.shif_min_minor) else 0 end;
  v_ahl := round(p_gross * s.ahl_bps / 10000.0);
  v_taxable := greatest(p_gross - v_nssf - v_shif - v_ahl, 0);
  v_rest := v_taxable;
  for b in select value from jsonb_array_elements(s.paye_bands) loop
    exit when v_rest <= 0;
    w := case when b->>0 is null then v_rest else least(v_rest, (b->>0)::bigint) end;
    v_tax := v_tax + w * (b->>1)::int / 10000.0;
    v_rest := v_rest - w;
  end loop;
  v_relief := least(round(v_tax), s.personal_relief_minor);
  v_paye := greatest(round(v_tax) - s.personal_relief_minor, 0);
  return jsonb_build_object('gross_minor', p_gross, 'nssf_minor', v_nssf, 'shif_minor', v_shif, 'ahl_minor', v_ahl,
    'taxable_minor', v_taxable, 'tax_minor', round(v_tax), 'relief_minor', v_relief, 'paye_minor', v_paye,
    'net_minor', p_gross - v_nssf - v_shif - v_ahl - v_paye,
    'employer_nssf_minor', v_nssf, 'employer_ahl_minor', v_ahl, 'nita_minor', case when p_gross > 0 then s.nita_minor else 0 end);
end;
$$;
revoke execute on function public.payroll_calc(bigint) from public, anon;
grant execute on function public.payroll_calc(bigint) to authenticated;

-- ---------------------------------------------------------------- payroll runs and payslips
create table public.payroll_runs (
  id uuid primary key default gen_random_uuid(),
  period date not null unique check (extract(day from period) = 1),
  status text not null default 'draft' check (status in ('draft', 'approved', 'paid')),
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  approved_by uuid references public.profiles (id),
  approved_at timestamptz,
  paid_at timestamptz,
  paid_from text check (paid_from in ('kcb', 'staff')),
  paid_ref text
);
alter table public.payroll_runs enable row level security;
create policy "admins read payroll" on public.payroll_runs for select to authenticated using ((select public.is_admin()));

create table public.payslips (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.payroll_runs (id) on delete cascade,
  employee_id uuid not null references public.employees (id),
  period date not null,
  released boolean not null default false,
  days_worked int not null,
  days_in_month int not null,
  basic_minor bigint not null,
  allowance_minor bigint not null,
  gross_minor bigint not null,
  nssf_minor bigint not null,
  shif_minor bigint not null,
  ahl_minor bigint not null,
  taxable_minor bigint not null,
  tax_minor bigint not null,
  relief_minor bigint not null,
  paye_minor bigint not null,
  deductions jsonb not null default '[]',
  deductions_minor bigint not null default 0,
  net_minor bigint not null,
  employer_nssf_minor bigint not null,
  employer_ahl_minor bigint not null,
  nita_minor bigint not null,
  unique (run_id, employee_id)
);
alter table public.payslips enable row level security;
create policy "admins and the employee read payslips" on public.payslips for select to authenticated
  using ((select public.is_admin()) or (released and exists (select 1 from public.employees e
    where e.id = payslips.employee_id and e.profile_id = (select auth.uid()))));

-- Draft (or redo the draft of) a month's payroll. Staff Duka Stock payments due in the month are deducted,
-- but never so much that take-home falls below a third of pay (Employment Act s.19).
create or replace function public.prepare_payroll(p_period date)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_run uuid;
  v_start date := date_trunc('month', p_period)::date;
  v_end date := (date_trunc('month', p_period) + interval '1 month - 1 day')::date;
  v_days int := extract(day from (date_trunc('month', p_period) + interval '1 month - 1 day'))::int;
  e public.employees;
  v_worked int; v_basic bigint; v_allow bigint; c jsonb; v_room bigint; v_ded jsonb; v_ded_total bigint; o record; v_take bigint;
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
    v_worked := (least(coalesce(e.end_date, v_end), v_end) - greatest(e.start_date, v_start)) + 1;
    v_basic := round(e.basic_salary_minor * v_worked::numeric / v_days / 100) * 100;
    v_allow := round(e.allowance_minor * v_worked::numeric / v_days / 100) * 100;
    c := public.payroll_calc(v_basic + v_allow);
    v_room := greatest((c->>'net_minor')::bigint - ceil((v_basic + v_allow) / 3.0)::bigint, 0);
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
      ahl_minor, taxable_minor, tax_minor, relief_minor, paye_minor, deductions, deductions_minor, net_minor, employer_nssf_minor, employer_ahl_minor, nita_minor)
    values (v_run, e.id, v_start, v_worked, v_days, v_basic, v_allow, v_basic + v_allow, (c->>'nssf_minor')::bigint, (c->>'shif_minor')::bigint,
      (c->>'ahl_minor')::bigint, (c->>'taxable_minor')::bigint, (c->>'tax_minor')::bigint, (c->>'relief_minor')::bigint, (c->>'paye_minor')::bigint,
      v_ded, v_ded_total, (c->>'net_minor')::bigint - v_ded_total, (c->>'employer_nssf_minor')::bigint, (c->>'employer_ahl_minor')::bigint,
      (c->>'nita_minor')::bigint);
  end loop;
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'payroll.prepared', 'payroll_run', v_run::text, jsonb_build_object('period', v_start));
  return v_run;
end;
$$;
revoke execute on function public.prepare_payroll(date) from public, anon;
grant execute on function public.prepare_payroll(date) to authenticated;

-- Approve: the cost goes into the books and each employee's payslip opens in their app.
create or replace function public.approve_payroll(p_run uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  r public.payroll_runs;
  t record;
begin
  if not public.is_admin() then raise exception 'Admins only'; end if;
  select * into r from public.payroll_runs where id = p_run for update;
  if r.id is null then raise exception 'Payroll not found'; end if;
  if r.status <> 'draft' then raise exception 'This payroll is already approved'; end if;
  select coalesce(sum(gross_minor), 0) g, coalesce(sum(employer_nssf_minor + employer_ahl_minor + nita_minor), 0) er,
         coalesce(sum(paye_minor), 0) paye, coalesce(sum(nssf_minor + employer_nssf_minor), 0) nssf, coalesce(sum(shif_minor), 0) shif,
         coalesce(sum(ahl_minor + employer_ahl_minor), 0) ahl, coalesce(sum(nita_minor), 0) nita,
         coalesce(sum(net_minor + deductions_minor), 0) payable, count(*) n
    into t from public.payslips where run_id = p_run;
  if t.n = 0 then raise exception 'No payslips in this payroll'; end if;
  perform public.post_journal_entry('payroll', p_run::text, 'Payroll ' || to_char(r.period, 'Mon YYYY'),
    (select jsonb_agg(x) from (
      select jsonb_build_object('account_code', '5300', 'debit_minor', t.g) x
      union all select jsonb_build_object('account_code', '5310', 'debit_minor', t.er) where t.er > 0
      union all select jsonb_build_object('account_code', '2510', 'credit_minor', t.paye) where t.paye > 0
      union all select jsonb_build_object('account_code', '2520', 'credit_minor', t.nssf) where t.nssf > 0
      union all select jsonb_build_object('account_code', '2530', 'credit_minor', t.shif) where t.shif > 0
      union all select jsonb_build_object('account_code', '2540', 'credit_minor', t.ahl) where t.ahl > 0
      union all select jsonb_build_object('account_code', '2550', 'credit_minor', t.nita) where t.nita > 0
      union all select jsonb_build_object('account_code', '2500', 'credit_minor', t.payable) where t.payable > 0) q));
  update public.payroll_runs set status = 'approved', approved_by = auth.uid(), approved_at = now() where id = p_run;
  update public.payslips set released = true where run_id = p_run;
  insert into public.sms_outbox (phone, message, source_type, source_id)
  select e.phone, 'Pesara: your payslip for ' || to_char(r.period, 'Mon YYYY') || ' is ready in the app. Take-home pay ' || public.ksh(ps.net_minor) || '.',
    'payslip', ps.id::text
  from public.payslips ps join public.employees e on e.id = ps.employee_id where ps.run_id = p_run;
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'payroll.approved', 'payroll_run', p_run::text, jsonb_build_object('period', r.period, 'gross_minor', t.g, 'employees', t.n));
end;
$$;
revoke execute on function public.approve_payroll(uuid) from public, anon;
grant execute on function public.approve_payroll(uuid) to authenticated;

-- Paid: take-home pay leaves KCB (or the owner's own M-Pesa, which Pesara then owes him); staff order
-- deductions are applied to those orders as payments.
create or replace function public.mark_payroll_paid(p_run uuid, p_paid_from text, p_ref text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  r public.payroll_runs;
  v_net bigint; v_ded bigint; d record;
begin
  if not public.is_admin() then raise exception 'Admins only'; end if;
  if p_paid_from not in ('kcb', 'staff') then raise exception 'Say whether KCB or staff paid'; end if;
  if coalesce(length(trim(p_ref)), 0) < 4 then raise exception 'Enter the payment reference'; end if;
  select * into r from public.payroll_runs where id = p_run for update;
  if r.id is null then raise exception 'Payroll not found'; end if;
  if r.status <> 'approved' then raise exception 'Approve the payroll before marking it paid'; end if;
  select coalesce(sum(net_minor), 0), coalesce(sum(deductions_minor), 0) into v_net, v_ded from public.payslips where run_id = p_run;
  perform public.post_journal_entry('payroll_paid', p_run::text, 'Salaries paid ' || to_char(r.period, 'Mon YYYY') || ' · ' || trim(p_ref),
    (select jsonb_agg(x) from (
      select jsonb_build_object('account_code', '2500', 'debit_minor', v_net + v_ded) x
      union all select jsonb_build_object('account_code', case p_paid_from when 'kcb' then '1100' else '2400' end, 'credit_minor', v_net) where v_net > 0
      union all select jsonb_build_object('account_code', '1100', 'credit_minor', v_ded) where v_ded > 0) q));
  update public.payroll_runs set status = 'paid', paid_at = now(), paid_from = p_paid_from, paid_ref = trim(p_ref) where id = p_run;
  for d in select (x->>'request_id')::uuid as request_id, (x->>'amount_minor')::bigint as amount, ps.id as slip
           from public.payslips ps, jsonb_array_elements(ps.deductions) x where ps.run_id = p_run loop
    perform public.record_stock_payment(d.request_id, d.amount, 'PAYROLL-' || to_char(r.period, 'YYYYMM') || '-' || left(d.slip::text, 8), 'bank');
  end loop;
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'payroll.paid', 'payroll_run', p_run::text, jsonb_build_object('paid_from', p_paid_from, 'ref', p_ref, 'net_minor', v_net));
end;
$$;
revoke execute on function public.mark_payroll_paid(uuid, text, text) from public, anon;
grant execute on function public.mark_payroll_paid(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------- employment contract
create table public.employment_contracts (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.employees (id),
  version text not null,
  body text not null,
  body_sha256 text not null,
  status text not null default 'pending' check (status in ('pending', 'signed', 'void')),
  code_hash text,
  code_expires_at timestamptz,
  code_sent_count int not null default 0,
  code_attempts int not null default 0,
  signed_name text,
  signed_at timestamptz,
  signature_sha256 text,
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now()
);
create unique index employment_contracts_one_open on public.employment_contracts (employee_id) where status <> 'void';
alter table public.employment_contracts enable row level security;
revoke all on public.employment_contracts from anon, authenticated;
grant select (id, employee_id, version, body, body_sha256, status, signed_name, signed_at, signature_sha256, created_at)
  on public.employment_contracts to authenticated;
create policy "admins and the employee read" on public.employment_contracts for select to authenticated
  using ((select public.is_admin()) or exists (select 1 from public.employees e where e.id = employment_contracts.employee_id and e.profile_id = (select auth.uid())));

create or replace function public.protect_signed_employment_contract()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    if old.status = 'signed' then raise exception 'A signed contract cannot be changed'; end if;
    return old;
  end if;
  if old.status = 'signed' and (new.body is distinct from old.body or new.body_sha256 is distinct from old.body_sha256
     or new.signed_name is distinct from old.signed_name or new.signed_at is distinct from old.signed_at
     or new.signature_sha256 is distinct from old.signature_sha256 or new.status <> 'signed') then
    raise exception 'A signed contract cannot be changed';
  end if;
  return new;
end;
$$;
revoke execute on function public.protect_signed_employment_contract() from public, anon, authenticated;
create trigger employment_contracts_protect before update or delete on public.employment_contracts
  for each row execute function public.protect_signed_employment_contract();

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
    || 'Version employment-2026-12-v1 · prepared ' || to_char(public.nairobi_today(), 'DD Mon YYYY') || E'\n\n'
    || 'BETWEEN' || E'\n' || 'Pesara Limited, Nairobi, Kenya ("Pesara"), the employer, and' || E'\n'
    || e.full_name || ', ID ' || coalesce(e.national_id, '(to be added)') || ', phone 0' || right(e.phone, 9) || ' ("the Employee").' || E'\n\n'
    || '1. THE JOB' || E'\n' || 'The Employee is employed as ' || e.job_title || ' from ' || to_char(e.start_date, 'DD Mon YYYY')
    || case e.employment_type when 'fixed_term' then ' for a fixed term agreed in writing' when 'casual' then ' on casual terms' else '' end
    || '. The first three months are probation, during which either side may end this contract with seven days'' notice.' || E'\n'
    || 'Duties include registering members, explaining Pesara''s products honestly, helping members order stock and following up payments, and any other reasonable duties Pesara gives.' || E'\n\n'
    || '2. PAY' || E'\n' || 'Basic pay: ' || k || to_char(e.basic_salary_minor / 100, 'FM999,999,990') || ' a month.' || E'\n'
    || 'Allowance (transport and airtime): ' || k || to_char(e.allowance_minor / 100, 'FM999,999,990') || ' a month.' || E'\n'
    || 'Pay is made by the last working day of each month by ' || case e.pay_method when 'bank' then 'bank transfer' else 'M-Pesa' end || '. Pesara deducts PAYE, NSSF, SHIF and the Housing Levy as the law requires and gives a payslip every month in the app.' || E'\n\n'
    || '3. HOURS, LEAVE AND HOLIDAYS' || E'\n' || 'Normal working time is up to 45 hours a week, Monday to Saturday. The Employee gets ' || e.annual_leave_days
    || ' working days of paid annual leave a year, public holidays, sick leave and maternity or paternity leave as set out in the Employment Act, 2007.' || E'\n\n'
    || '4. MONEY AND CONDUCT' || E'\n' || 'All member money goes to Pesara''s KCB account. The Employee must never receive member money on their own phone, take any gift or payment from a member or supplier, charge interest or any fee not in Pesara''s fee guide, or make promises Pesara has not approved. Breaking this is gross misconduct.' || E'\n\n'
    || '5. CONFIDENTIALITY AND DATA' || E'\n' || 'The Employee keeps members'' personal data and Pesara''s business information confidential during and after employment, and uses it only for Pesara''s work, in line with the Data Protection Act, 2019.' || E'\n\n'
    || '6. STAFF ORDERS' || E'\n' || 'If the Employee buys stock from Pesara on the staff plan, the Employee agrees that the weekly payments falling due each month may be deducted from pay, leaving at least a third of pay as take-home, and that any balance still owed is deducted from final dues if employment ends.' || E'\n\n'
    || '7. ENDING THIS CONTRACT' || E'\n' || 'After probation, either side may end this contract with one month''s notice in writing or one month''s pay instead of notice. Pesara may end it without notice for gross misconduct, after hearing the Employee''s side, as the Employment Act allows. On leaving, the Employee returns any Pesara property and passbooks.' || E'\n\n'
    || '8. LAW' || E'\n' || 'This contract follows the Employment Act, 2007 and the laws of Kenya. Anything not covered here follows the Act.' || E'\n\n'
    || '9. SIGNING' || E'\n' || 'The Employee signs by typing their full name and entering the one-time code sent by SMS to their phone. That electronic signature has the same effect as signing on paper.' || E'\n\n'
    || 'KWA UFUPI' || E'\n' || 'Umeajiriwa kama ' || e.job_title || ' kuanzia ' || to_char(e.start_date, 'DD Mon YYYY') || ', mshahara wa ' || k || to_char(e.basic_salary_minor / 100, 'FM999,999,990')
    || ' na posho ya ' || k || to_char(e.allowance_minor / 100, 'FM999,999,990') || ' kwa mwezi. Pesa za wanachama zote zinaenda KCB ya Pesara, kamwe si kwa simu yako. Likizo ni siku ' || e.annual_leave_days || ' kwa mwaka.';
  insert into public.employment_contracts (employee_id, version, body, body_sha256, created_by)
  values (p_employee, 'employment-2026-12-v1', v_body, encode(sha256(convert_to(v_body, 'UTF8')), 'hex'), auth.uid())
  returning id into v;
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'employment_contract.prepared', 'employee', p_employee::text, jsonb_build_object('contract', v));
  return v;
end;
$$;
revoke execute on function public.prepare_employment_contract(uuid) from public, anon;
grant execute on function public.prepare_employment_contract(uuid) to authenticated;

create or replace function public.send_employment_code(p_contract uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  c public.employment_contracts;
  e public.employees;
  v_code text;
begin
  select * into c from public.employment_contracts where id = p_contract for update;
  if c.id is null or c.status <> 'pending' then raise exception 'Contract not found'; end if;
  select * into e from public.employees where id = c.employee_id;
  if e.profile_id is distinct from auth.uid() then raise exception 'Only the employee can sign this contract'; end if;
  if (select count(*) from public.sms_outbox where source_type = 'employment_code' and source_id like c.id::text || ':%'
      and created_at > now() - interval '1 hour') >= 5 then raise exception 'Too many codes. Try again in an hour'; end if;
  v_code := lpad((abs(('x' || substr(md5(gen_random_uuid()::text), 1, 8))::bit(32)::int) % 1000000)::text, 6, '0');
  update public.employment_contracts set code_hash = encode(sha256(convert_to(c.id::text || ':' || v_code, 'UTF8')), 'hex'),
    code_expires_at = now() + interval '10 minutes', code_attempts = 0, code_sent_count = c.code_sent_count + 1 where id = c.id;
  insert into public.sms_outbox (phone, message, source_type, source_id)
  values (e.phone, 'Pesara: your code to sign your employment contract is ' || v_code || '. It expires in 10 minutes. Never share it with anyone else.',
    'employment_code', c.id::text || ':' || (c.code_sent_count + 1));
end;
$$;
revoke execute on function public.send_employment_code(uuid) from public, anon;
grant execute on function public.send_employment_code(uuid) to authenticated;

create or replace function public.sign_employment_contract(p_contract uuid, p_name text, p_code text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  c public.employment_contracts;
  e public.employees;
  v_at timestamptz := now();
begin
  select * into c from public.employment_contracts where id = p_contract for update;
  if c.id is null then raise exception 'Contract not found'; end if;
  if c.status = 'signed' then raise exception 'This contract is already signed'; end if;
  select * into e from public.employees where id = c.employee_id;
  if e.profile_id is distinct from auth.uid() then raise exception 'Only the employee can sign this contract'; end if;
  if length(trim(coalesce(p_name, ''))) < 5 then raise exception 'Type your full name, as on your ID'; end if;
  if c.code_hash is null or c.code_expires_at < now() then raise exception 'The code has expired. Ask for a new one'; end if;
  if c.code_attempts >= 5 then raise exception 'Too many wrong codes. Ask for a new one'; end if;
  if encode(sha256(convert_to(c.id::text || ':' || coalesce(p_code, ''), 'UTF8')), 'hex') <> c.code_hash then
    update public.employment_contracts set code_attempts = code_attempts + 1 where id = c.id;
    raise exception 'That code is not right';
  end if;
  update public.employment_contracts set status = 'signed', signed_name = trim(p_name), signed_at = v_at, code_hash = null,
    signature_sha256 = encode(sha256(convert_to(c.body_sha256 || '|' || trim(p_name) || '|' || e.phone || '|' || v_at::text, 'UTF8')), 'hex')
  where id = c.id;
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'employment_contract.signed', 'employee', e.id::text, jsonb_build_object('contract', c.id));
end;
$$;
revoke execute on function public.sign_employment_contract(uuid, text, text) from public, anon;
grant execute on function public.sign_employment_contract(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------- monthly targets per officer
create table public.staff_targets (
  employee_id uuid not null references public.employees (id),
  period date not null check (extract(day from period) = 1),
  registrations int not null default 0 check (registrations >= 0),
  collected_minor bigint not null default 0 check (collected_minor >= 0),
  on_time_pct int not null default 90 check (on_time_pct between 0 and 100),
  note text,
  set_by uuid references public.profiles (id),
  updated_at timestamptz not null default now(),
  primary key (employee_id, period)
);
alter table public.staff_targets enable row level security;
create policy "admins and the employee read targets" on public.staff_targets for select to authenticated
  using ((select public.is_admin()) or exists (select 1 from public.employees e where e.id = staff_targets.employee_id and e.profile_id = (select auth.uid())));

create or replace function public.set_staff_target(p_employee uuid, p_period date, p_registrations int, p_collected_minor bigint, p_on_time_pct int, p_note text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Admins only'; end if;
  insert into public.staff_targets (employee_id, period, registrations, collected_minor, on_time_pct, note, set_by)
  values (p_employee, date_trunc('month', p_period)::date, greatest(p_registrations, 0), greatest(p_collected_minor, 0),
    least(greatest(p_on_time_pct, 0), 100), nullif(trim(p_note), ''), auth.uid())
  on conflict (employee_id, period) do update set registrations = excluded.registrations, collected_minor = excluded.collected_minor,
    on_time_pct = excluded.on_time_pct, note = excluded.note, set_by = excluded.set_by, updated_at = now();
end;
$$;
revoke execute on function public.set_staff_target(uuid, date, int, bigint, int, text) from public, anon;
grant execute on function public.set_staff_target(uuid, date, int, bigint, int, text) to authenticated;

-- Targets against what actually happened this month: registrations, client payments collected, on-time rate.
create or replace function public.staff_scorecard(p_period date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_start date := date_trunc('month', p_period)::date;
  v_end date := (date_trunc('month', p_period) + interval '1 month - 1 day')::date;
  v_today date := public.nairobi_today();
begin
  if not (public.is_admin() or exists (select 1 from public.employees where profile_id = auth.uid())) then raise exception 'Staff only'; end if;
  return coalesce((
    select jsonb_agg(row_to_json(x) order by x.full_name) from (
      select e.id, e.full_name, e.job_title, e.status,
        t.registrations as target_registrations, t.collected_minor as target_collected_minor, t.on_time_pct as target_on_time_pct, t.note,
        (select count(*) from public.quick_registrations q where q.officer_id = e.profile_id and q.created_at::date between v_start and v_end)
          + (select count(*) from public.officer_registrations o where o.officer_id = e.profile_id and o.created_at::date between v_start and v_end
             and not exists (select 1 from public.quick_registrations q2 where q2.phone = o.phone)) as registrations,
        (select coalesce(sum(sp.amount_minor), 0) from public.stock_payments sp join public.stock_requests r on r.id = sp.request_id
          where public.member_officer(r.member_id) = e.profile_id and (sp.received_at at time zone 'Africa/Nairobi')::date between v_start and v_end) as collected_minor,
        (select case when count(*) = 0 then null else round(100.0 * count(*) filter (where i.paid_minor >= i.amount_minor) / count(*)) end
          from public.stock_instalments i join public.stock_requests r on r.id = i.request_id
          where public.member_officer(r.member_id) = e.profile_id and i.due_date between v_start and least(v_end, v_today)) as on_time_pct
      from public.employees e
      left join public.staff_targets t on t.employee_id = e.id and t.period = v_start
      where (public.is_admin() or e.profile_id = auth.uid()) and e.start_date <= v_end and (e.end_date is null or e.end_date >= v_start)
    ) x), '[]'::jsonb);
end;
$$;
revoke execute on function public.staff_scorecard(date) from public, anon;
grant execute on function public.staff_scorecard(date) to authenticated;

-- ---------------------------------------------------------------- leaving
-- Ends employment, removes staff access in one step, and hands the person's members to another officer.
create or replace function public.offboard_employee(p_employee uuid, p_end_date date, p_reason text, p_handover_phone text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  e public.employees;
  v_new uuid;
  v_moved int := 0;
  m record;
begin
  if not public.is_admin() then raise exception 'Admins only'; end if;
  select * into e from public.employees where id = p_employee for update;
  if e.id is null then raise exception 'Employee not found'; end if;
  if e.status = 'exited' then raise exception 'This person has already left'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'Say why they are leaving'; end if;
  if exists (select 1 from public.owner_phones where phone = e.phone) then raise exception 'The owner cannot be offboarded'; end if;
  if e.profile_id = auth.uid() then raise exception 'You cannot offboard yourself'; end if;
  if p_handover_phone is not null and p_handover_phone !~ '^254[17][0-9]{8}$' then raise exception 'Enter a valid Kenyan mobile number'; end if;

  update public.employees set status = 'exited', end_date = coalesce(p_end_date, public.nairobi_today()), exit_reason = trim(p_reason), updated_at = now()
  where id = e.id;
  delete from public.officer_phones where phone = e.phone;
  delete from public.operations_phones where phone = e.phone;
  if e.profile_id is not null then
    update public.profiles set role = 'member' where id = e.profile_id and role::text in ('officer', 'operations');
  end if;

  if p_handover_phone is not null and e.profile_id is not null then
    select id into v_new from public.profiles where phone = p_handover_phone;
    for m in select p.id, p.phone from public.profiles p where public.member_officer(p.id) = e.profile_id
             union select null, q.phone from public.quick_registrations q where q.officer_id = e.profile_id and q.claimed_by is null loop
      insert into public.officer_handoffs (member_phone, officer_phone, created_by) values (m.phone, p_handover_phone, auth.uid())
      on conflict (member_phone) do update set officer_phone = excluded.officer_phone, done_at = null, created_by = excluded.created_by;
      if v_new is not null then
        update public.quick_registrations set officer_id = v_new where phone = m.phone;
        update public.officer_registrations set officer_id = v_new where phone = m.phone;
        if m.id is not null then
          update public.profiles set registered_by = v_new where id = m.id;
          update public.stock_requests set entered_by = v_new where member_id = m.id and express;
        end if;
        update public.officer_handoffs set done_at = now() where member_phone = m.phone;
      end if;
      v_moved := v_moved + 1;
    end loop;
  end if;
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'employee.offboarded', 'employee', e.id::text,
    jsonb_build_object('reason', p_reason, 'end_date', p_end_date, 'handover_to', p_handover_phone, 'members_moved', v_moved));
  return jsonb_build_object('members_moved', v_moved);
end;
$$;
revoke execute on function public.offboard_employee(uuid, date, text, text) from public, anon;
grant execute on function public.offboard_employee(uuid, date, text, text) to authenticated;
