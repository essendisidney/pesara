-- Marking a payroll paid now links any salary payment already booked under a
-- reference found in what was typed or pasted (e.g. the whole KCB SMS), so the
-- same money never leaves KCB twice in the books.
create or replace function public.mark_payroll_paid(p_run uuid, p_paid_from text, p_ref text)
 returns void
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  r public.payroll_runs;
  v_net bigint; v_ded bigint; v_linked bigint := 0; v_refs text[] := '{}'; d record;
begin
  if not public.is_admin() then raise exception 'Admins only'; end if;
  if p_paid_from not in ('kcb', 'staff') then raise exception 'Say whether KCB or staff paid'; end if;
  if coalesce(length(trim(p_ref)), 0) < 4 then raise exception 'Enter the payment reference'; end if;
  select * into r from public.payroll_runs where id = p_run for update;
  if r.id is null then raise exception 'Payroll not found'; end if;
  if r.status <> 'approved' then raise exception 'Approve the payroll before marking it paid'; end if;
  select coalesce(sum(net_minor), 0), coalesce(sum(deductions_minor), 0) into v_net, v_ded from public.payslips where run_id = p_run;
  v_net := v_net - coalesce((select sum(pp.amount_minor) from public.payslip_payments pp join public.payslips ps on ps.id = pp.payslip_id where ps.run_id = p_run), 0);

  -- Salary payments booked earlier (source 'salary_payment') whose reference appears in p_ref
  -- and that no payroll has linked yet.
  select coalesce(sum(amt), 0), coalesce(array_agg(ref), '{}') into v_linked, v_refs from (
    select je.source_id as ref, sum(l.debit_minor) as amt
    from public.journal_entries je join public.journal_lines l on l.entry_id = je.id
    join public.ledger_accounts a on a.id = l.account_id
    where je.source_type = 'salary_payment' and a.code = '5300' and coalesce(l.debit_minor, 0) > 0
      and position(upper(je.source_id) in upper(p_ref)) > 0
      and not exists (select 1 from public.journal_entries x
                      where x.source_type in ('payroll_paid', 'payslip_payment', 'salary_payment_linked')
                        and position(upper(je.source_id) in upper(x.memo)) > 0)
    group by je.source_id) s;
  v_linked := least(v_linked, greatest(v_net, 0));

  if v_net + v_ded > 0 then perform public.post_journal_entry('payroll_paid', p_run::text,
    'Salaries paid ' || to_char(r.period, 'Mon YYYY') || ' · ' || trim(p_ref)
      || case when v_linked > 0 then ' (linked to payments booked earlier: ' || array_to_string(v_refs, ', ') || ')' else '' end,
    (select jsonb_agg(x) from (
      select jsonb_build_object('account_code', '2500', 'debit_minor', v_net + v_ded) x
      union all select jsonb_build_object('account_code', '5300', 'credit_minor', v_linked) where v_linked > 0
      union all select jsonb_build_object('account_code', case p_paid_from when 'kcb' then '1100' else '2400' end, 'credit_minor', v_net - v_linked) where v_net - v_linked > 0
      union all select jsonb_build_object('account_code', '1100', 'credit_minor', v_ded) where v_ded > 0) q));
  end if;
  update public.payroll_runs set status = 'paid', paid_at = now(), paid_from = p_paid_from, paid_ref = trim(p_ref) where id = p_run;
  for d in select (x->>'request_id')::uuid as request_id, (x->>'amount_minor')::bigint as amount, ps.id as slip
           from public.payslips ps, jsonb_array_elements(ps.deductions) x where ps.run_id = p_run loop
    perform public.record_stock_payment(d.request_id, d.amount, 'PAYROLL-' || to_char(r.period, 'YYYYMM') || '-' || left(d.slip::text, 8), 'bank');
  end loop;
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'payroll.paid', 'payroll_run', p_run::text, jsonb_build_object('paid_from', p_paid_from, 'ref', p_ref, 'net_minor', v_net, 'linked_minor', v_linked));
end;
$function$;
