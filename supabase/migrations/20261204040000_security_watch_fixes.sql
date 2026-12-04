-- Security watch 4 Dec 2026.
-- 1. Trigger functions are never called directly: nobody needs EXECUTE on them
--    (Postgres checks it only when a trigger is created, not when it fires).
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.prorettype = 'trigger'::regtype loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end $$;

-- 2. same_person is only used inside block_same_person (security definer), so members
--    do not need it; it told any member whether two accounts belong to one person.
revoke all on function public.same_person(uuid, uuid) from public, anon, authenticated;

-- 3. Payroll maths: staff screens only. Calls with no signed-in user (service key, payroll
--    jobs) still work; anon has no grant.
create or replace function public.pay_calc(p_basis text, p_amount bigint, p_allowance bigint default 0)
returns jsonb language plpgsql stable security definer set search_path to '' as $$
begin
  if auth.uid() is not null and not public.is_staff() then
    raise exception 'Only admin or operations can work out pay.';
  end if;
  if p_basis = 'stipend' then
    return jsonb_build_object('gross_minor', p_amount + p_allowance, 'nssf_minor', 0, 'shif_minor', 0, 'ahl_minor', 0, 'taxable_minor', 0, 'tax_minor', 0,
      'relief_minor', 0, 'paye_minor', 0, 'net_minor', p_amount + p_allowance, 'employer_nssf_minor', 0, 'employer_ahl_minor', 0, 'nita_minor', 0);
  elsif p_basis = 'net' then
    return public.payroll_calc(public.gross_for_net(p_amount) + p_allowance);
  end if;
  return public.payroll_calc(p_amount + p_allowance);
end;
$$;
revoke all on function public.pay_calc(text, bigint, bigint) from public, anon;
grant execute on function public.pay_calc(text, bigint, bigint) to authenticated;

-- Pay date: staff and officers (they download their own payslips), not members.
create or replace function public.payroll_pay_date(p_period date)
returns date language plpgsql stable security definer set search_path to '' as $$
begin
  if auth.uid() is not null and not (public.is_staff() or public.is_officer()) then
    raise exception 'Only staff can see payroll dates.';
  end if;
  return (date_trunc('month', p_period) + interval '1 month')::date
    + ((select pay_day from public.payroll_settings where id = 1) - 1);
end;
$$;
revoke all on function public.payroll_pay_date(date) from public, anon;
grant execute on function public.payroll_pay_date(date) to authenticated;

-- 4. Fix from access_rules (3 Dec): the notes and receipts rules looked up the order under the
--    reader's own row rules, and officers cannot read stock_requests, so officers saw no notes or
--    receipts for their own clients. Look the order up with a definer helper instead.
create or replace function public.can_see_request(p_request uuid) returns boolean
language sql stable security definer set search_path to '' as $$
  select auth.uid() is not null
     and exists (select 1 from public.stock_requests r where r.id = p_request and public.can_see_member(r.member_id));
$$;
revoke all on function public.can_see_request(uuid) from public, anon;
grant execute on function public.can_see_request(uuid) to authenticated;

drop policy if exists "staff read notes" on public.order_notes;
create policy "staff read notes" on public.order_notes for select to authenticated
  using ((select public.is_officer()) and public.can_see_request(request_id));
drop policy if exists "staff or owner read receipts" on public.order_receipts;
create policy "staff or owner read receipts" on public.order_receipts for select to authenticated
  using (public.can_see_request(request_id));
