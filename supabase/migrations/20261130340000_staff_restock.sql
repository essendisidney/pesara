-- Staff Duka Restock: a Murabaha plan for Pesara staff with the deposit waived (staff benefit).
-- 30 days, 4 weekly payments, 12% markup on the full stock value. Repayment is backed by the
-- staff member's written consent to salary deduction, so the savings multiple does not apply.
--
-- Conflict of interest: no admin can make an offer on, pay the supplier for, reject, record or
-- confirm payments on, or waive fees on their OWN request or account. Another admin must do it.

alter table public.financing_plans add column staff_only boolean not null default false;

insert into public.financing_plans (code, product_code, name, weeks, markup_bps, deposit_bps, sort, staff_only)
values ('duka_30_staff', 'duka_stock', '30 days · 4 weekly payments · 12% · staff, no deposit', 4, 1200, 0, 90, true)
on conflict (code) do nothing;

create or replace function public.assert_not_own(p_member uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is not null and p_member = auth.uid() then
    raise exception 'This is your own account or request, so another admin must do this';
  end if;
end;
$$;
revoke execute on function public.assert_not_own(uuid) from public, anon, authenticated;

do $$
declare d text;
begin
  -- make_offer: no self-offers; staff plans only for staff; staff plans skip the savings multiple.
  d := pg_get_functiondef('public.make_offer(uuid,text,bigint,boolean,bigint,text)'::regprocedure);
  d := replace(d, $a$  if pl.code is null then raise exception 'That plan is not available for this product'; end if;$a$,
    $b$  if pl.code is null then raise exception 'That plan is not available for this product'; end if;
  perform public.assert_not_own(r.member_id);
  if pl.staff_only and not exists (select 1 from public.profiles where id = r.member_id and role::text in ('admin', 'operations', 'officer')) then
    raise exception 'The staff plan is only for Pesara staff';
  end if;$b$);
  d := replace(d, $a$  if p.savings_multiple > 0 then$a$, $b$  if p.savings_multiple > 0 and not pl.staff_only then$b$);
  if position('assert_not_own' in d) = 0 or position('not pl.staff_only' in d) = 0 then raise exception 'make_offer patch failed'; end if;
  execute d;

  d := pg_get_functiondef('public.mark_supplier_paid(uuid,text)'::regprocedure);
  d := replace(d, $a$  select * into r from public.stock_requests where id = p_request for update;$a$,
    $b$  select * into r from public.stock_requests where id = p_request for update;
  perform public.assert_not_own(r.member_id);$b$);
  if position('assert_not_own' in d) = 0 then raise exception 'mark_supplier_paid patch failed'; end if;
  execute d;

  d := pg_get_functiondef('public.reject_stock_request(uuid,text)'::regprocedure);
  d := replace(d, $a$  if not public.is_admin() then raise exception 'Only admins can reject requests'; end if;$a$,
    $b$  if not public.is_admin() then raise exception 'Only admins can reject requests'; end if;
  perform public.assert_not_own((select member_id from public.stock_requests where id = p_request));$b$);
  if position('assert_not_own' in d) = 0 then raise exception 'reject_stock_request patch failed'; end if;
  execute d;

  d := pg_get_functiondef('public.record_stock_payment(uuid,bigint,text,text)'::regprocedure);
  d := replace(d, $a$  select * into r from public.stock_requests where id = p_request for update;$a$,
    $b$  select * into r from public.stock_requests where id = p_request for update;
  perform public.assert_not_own(r.member_id);$b$);
  if position('assert_not_own' in d) = 0 then raise exception 'record_stock_payment patch failed'; end if;
  execute d;

  d := pg_get_functiondef('public.record_fee_payment(uuid,bigint,text,text)'::regprocedure);
  d := replace(d, $a$  select * into f from public.member_fees where id = p_fee for update;$a$,
    $b$  select * into f from public.member_fees where id = p_fee for update;
  perform public.assert_not_own(f.member_id);$b$);
  if position('assert_not_own' in d) = 0 then raise exception 'record_fee_payment patch failed'; end if;
  execute d;

  d := pg_get_functiondef('public.waive_fee(uuid,text)'::regprocedure);
  d := replace(d, $a$  if not public.is_admin() then raise exception 'Only admins can waive fees'; end if;$a$,
    $b$  if not public.is_admin() then raise exception 'Only admins can waive fees'; end if;
  perform public.assert_not_own((select member_id from public.member_fees where id = p_fee));$b$);
  if position('assert_not_own' in d) = 0 then raise exception 'waive_fee patch failed'; end if;
  execute d;

  d := pg_get_functiondef('public.review_payment_claim(uuid,boolean,text)'::regprocedure);
  d := replace(d, $a$  if c.id is null then raise exception 'This payment is not waiting to be checked'; end if;$a$,
    $b$  if c.id is null then raise exception 'This payment is not waiting to be checked'; end if;
  perform public.assert_not_own(c.member_id);$b$);
  if position('assert_not_own' in d) = 0 then raise exception 'review_payment_claim patch failed'; end if;
  execute d;

  -- Staff are guaranteed by their salary-deduction consent, so product guarantors are not required.
  d := pg_get_functiondef('public.create_financing_request(text,text,text,text,jsonb,jsonb,text)'::regprocedure);
  d := replace(d, $a$  foreach v_role in array p.guarantor_roles loop$a$,
    $b$  foreach v_role in array (case when exists (select 1 from public.profiles where id = v_uid and role::text in ('admin', 'operations', 'officer'))
                                  then '{}'::text[] else p.guarantor_roles end) loop$b$);
  if position('then ''{}''::text[]' in d) = 0 then raise exception 'create_financing_request patch failed'; end if;
  execute d;
end $$;
