-- Pay one person at a time (a part-month, an advance on the approved payslip, or each person on a different day).
-- "Pay this person" records the amount and the KCB or M-Pesa reference against that payslip.
-- "Mark salaries paid" then pays only what is still owed. A payment already booked straight in the books
-- (source 'salary_payment' with the same reference, e.g. 4 Dec 2026) is linked instead of being paid twice.

create table if not exists public.payslip_payments (
  id uuid primary key default gen_random_uuid(),
  payslip_id uuid not null references public.payslips (id),
  amount_minor bigint not null check (amount_minor > 0),
  reference text not null unique,
  paid_from text not null check (paid_from in ('kcb', 'staff')),
  paid_at timestamptz not null default now(),
  recorded_by uuid references public.profiles (id)
);
create index if not exists payslip_payments_slip on public.payslip_payments (payslip_id);
alter table public.payslip_payments enable row level security;
drop policy if exists "admin or own read" on public.payslip_payments;
create policy "admin or own read" on public.payslip_payments for select to authenticated
  using (public.is_admin() or exists (select 1 from public.payslips s join public.employees e on e.id = s.employee_id
                                      where s.id = payslip_id and e.profile_id = auth.uid() and s.released));
revoke insert, update, delete on public.payslip_payments from anon, authenticated;
grant select on public.payslip_payments to authenticated;

create or replace function public.pay_payslip(p_slip uuid, p_amount_minor bigint, p_ref text, p_paid_from text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  s public.payslips;
  r public.payroll_runs;
  v_paid bigint;
  v_ref text := upper(trim(coalesce(p_ref, '')));
  v_id uuid;
  v_booked boolean;
  v_name text;
  v_phone text;
begin
  if not public.is_admin() then raise exception 'Admins only'; end if;
  if p_paid_from not in ('kcb', 'staff') then raise exception 'Say whether KCB or staff paid'; end if;
  if length(v_ref) < 4 then raise exception 'Enter the payment reference'; end if;
  select * into s from public.payslips where id = p_slip for update;
  if s.id is null then raise exception 'Payslip not found'; end if;
  select * into r from public.payroll_runs where id = s.run_id;
  if r.status <> 'approved' then raise exception 'Approve the payroll first. Once marked paid it is closed'; end if;
  if exists (select 1 from public.payslip_payments where reference = v_ref) then raise exception 'Reference % is already recorded', v_ref; end if;
  v_paid := coalesce((select sum(amount_minor) from public.payslip_payments where payslip_id = p_slip), 0);
  if p_amount_minor is null or p_amount_minor <= 0 then raise exception 'Enter the amount'; end if;
  if p_amount_minor > s.net_minor - v_paid then
    raise exception 'Only KSh % of this take-home is still to pay', to_char((s.net_minor - v_paid) / 100.0, 'FM999,999,990.00');
  end if;

  insert into public.payslip_payments (payslip_id, amount_minor, reference, paid_from, recorded_by)
  values (p_slip, p_amount_minor, v_ref, p_paid_from, auth.uid()) returning id into v_id;

  -- Already booked straight in the books as salary cost and money out? Then move that cost onto the payslip
  -- (the payslip approval booked the cost again) instead of taking the money out a second time.
  v_booked := exists (select 1 from public.journal_entries where source_type = 'salary_payment' and source_id = v_ref);
  perform public.post_journal_entry('payslip_payment', v_id::text,
    'Salary paid ' || to_char(r.period, 'Mon YYYY') || ' · ' || v_ref || case when v_booked then ' (booked earlier, linked)' else '' end,
    jsonb_build_array(
      jsonb_build_object('account_code', '2500', 'debit_minor', p_amount_minor),
      jsonb_build_object('account_code', case when v_booked then '5300' when p_paid_from = 'kcb' then '1100' else '2400' end, 'credit_minor', p_amount_minor)));

  select e.full_name, e.phone into v_name, v_phone from public.employees e where e.id = s.employee_id;
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'payroll.person_paid', 'payslip', p_slip::text, jsonb_build_object('amount_minor', p_amount_minor, 'ref', v_ref, 'linked', v_booked));
  if not v_booked then
    insert into public.sms_outbox (phone, message, source_type, source_id)
    values (v_phone, 'Pesara: ' || public.ksh(p_amount_minor) || ' of your ' || to_char(r.period, 'FMMonth') || ' pay has been sent (ref ' || v_ref || ').',
            'payslip_payment', v_id::text);
  end if;
  return v_id;
end $$;
revoke all on function public.pay_payslip(uuid, bigint, text, text) from public, anon;
grant execute on function public.pay_payslip(uuid, bigint, text, text) to authenticated;

-- "Mark salaries paid" pays only what is still owed after any one-person payments.
do $do$
declare d text := pg_get_functiondef('public.mark_payroll_paid(uuid,text,text)'::regprocedure);
  a text := $a$select coalesce(sum(net_minor), 0), coalesce(sum(deductions_minor), 0) into v_net, v_ded from public.payslips where run_id = p_run;$a$;
begin
  if position('payslip_payments' in d) > 0 then return; end if;
  if position(a in d) = 0 then raise exception 'mark_payroll_paid changed; update this migration'; end if;
  d := replace(d, a, a || $b$
  v_net := v_net - coalesce((select sum(pp.amount_minor) from public.payslip_payments pp join public.payslips ps on ps.id = pp.payslip_id where ps.run_id = p_run), 0);$b$);
  -- Everything already paid person by person: nothing left to post, just close the payroll.
  d := replace(d, $c$  perform public.post_journal_entry('payroll_paid'$c$, $c$  if v_net + v_ded > 0 then perform public.post_journal_entry('payroll_paid'$c$);
  d := replace(d, $c$
  update public.payroll_runs set status = 'paid'$c$, $c$
  end if;
  update public.payroll_runs set status = 'paid'$c$);
  if position('if v_net + v_ded > 0 then perform' in d) = 0 or position('end if;
  update public.payroll_runs set status' in d) = 0 then raise exception 'mark_payroll_paid patch failed'; end if;
  execute d;
end $do$;
