-- School Fees for parents without a shop.
-- A parent with no shop sales can still get School Fees once an officer records their monthly income
-- (M-Pesa statement, till, or payslip) with a guarantor. All their weekly payments, the first order
-- included, must stay within 30% of a week's income (monthly x 12 / 52). Without shop sales or a
-- recent income check, School Fees is refused. Other products are unchanged. The first School Fees order stays capped at KSh 10,000.

alter table public.business_checks drop constraint if exists business_checks_evidence_check;
alter table public.business_checks add constraint business_checks_evidence_check
  check (evidence in ('mpesa_statement', 'till', 'wholesaler', 'payslip'));

create or replace function public.record_business_check(
  p_member uuid, p_monthly_takings_minor bigint, p_evidence text, p_note text,
  p_guarantor_name text, p_guarantor_phone text, p_relationship text)
returns uuid language plpgsql security definer set search_path to '' as $function$
declare
  v_id uuid;
  v_name text;
  v_phone text;
begin
  if not public.is_officer() then raise exception 'Field officers only'; end if;
  if p_member = auth.uid() then raise exception 'You cannot check your own business'; end if;
  select coalesce(full_name, phone), phone into v_name, v_phone from public.profiles where id = p_member;
  if v_name is null then raise exception 'Member not found'; end if;
  if p_monthly_takings_minor is null or p_monthly_takings_minor <= 0 or p_monthly_takings_minor % 100 <> 0 then
    raise exception 'Enter a month''s takings in whole shillings';
  end if;
  if p_evidence not in ('mpesa_statement', 'till', 'wholesaler', 'payslip') then raise exception 'Say how you checked the income'; end if;
  if length(trim(coalesce(p_guarantor_name, ''))) < 3 or coalesce(p_guarantor_phone, '') !~ '^254[17][0-9]{8}$' then
    raise exception 'Enter the guarantor''s full name and phone';
  end if;
  if length(trim(coalesce(p_relationship, ''))) < 2 then raise exception 'Say how the guarantor knows her'; end if;
  if p_guarantor_phone = v_phone then raise exception 'The guarantor must be someone else'; end if;
  insert into public.business_checks (member_id, monthly_takings_minor, evidence, evidence_note, guarantor_name,
                                      guarantor_phone, guarantor_relationship, checked_by)
  values (p_member, p_monthly_takings_minor, p_evidence, nullif(trim(p_note), ''), trim(p_guarantor_name),
          p_guarantor_phone, trim(p_relationship), auth.uid())
  returning id into v_id;
  insert into public.sms_outbox (phone, message, source_type, source_id)
  values (p_guarantor_phone, 'Pesara: ' || left(v_name, 40) || ' named you as guarantor for her Pesara orders. If she does not pay, '
    || 'Pesara may ask you to help after first following up with her. If you did not agree to this, please tell Pesara.',
    'guarantor_notice', v_id::text);
  return v_id;
end;
$function$;

create or replace function public.check_order_limits()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  s public.order_limit_settings;
  v_late bigint;
  v_daily bigint;
  v_monthly bigint;
  v_week bigint;          -- a week's sales or income
  v_income boolean := false;
  v_open bigint;
  v_new bigint;
  v_cap bigint;
begin
  select coalesce(sum(i.amount_minor - i.paid_minor), 0) into v_late
    from public.stock_instalments i join public.stock_requests r on r.id = i.request_id
   where r.member_id = new.member_id and r.id <> new.id
     and r.status::text in ('accepted', 'supplier_paid', 'delivered')
     and i.due_date < public.nairobi_today() and i.paid_minor < i.amount_minor;
  if v_late > 0 then
    raise exception 'This client is late by KSh % on another order. They need to catch up before a new order.', to_char(v_late / 100, 'FM999,999,990');
  end if;

  select * into s from public.order_limit_settings;
  if s is null then return new; end if;
  select d.daily_sales_minor into v_daily from public.dukas d where d.owner_id = new.member_id;

  if coalesce(v_daily, 0) > 0 then
    v_week := v_daily * s.selling_days;
  elsif new.product_code <> 'school_fees' then
    return new; -- other products without shop sales keep their own caps (Express has its own business check)
  else
    -- School Fees with no shop sales: use the latest income check, if recent.
    select b.monthly_takings_minor into v_monthly from public.business_checks b
     where b.member_id = new.member_id
       and b.checked_at > now() - make_interval(days => coalesce((select e.business_check_days from public.express_settings e limit 1), 90))
     order by b.checked_at desc limit 1;
    if v_monthly is null then
      raise exception 'School Fees needs the parent''s shop sales or monthly income. A field officer records it first.';
    end if;
    v_week := v_monthly * 12 / 52;
    v_income := true;
  end if;

  select coalesce(sum(public.order_weekly_minor(r)), 0) into v_open from public.stock_requests r
   where r.member_id = new.member_id and r.id <> new.id
     and r.status::text in ('requested', 'offered', 'accepted', 'supplier_paid', 'delivered');
  -- With shop sales, one order on its own is sized by the plan caps. On income alone, every order is checked.
  if v_open = 0 and not v_income then return new; end if;
  v_new := public.order_weekly_minor(new);
  if new.plan_code is null then
    -- No plan chosen yet: estimate on the product's longest plan, the smallest weekly payment it could have.
    select ceil(new.requested_total_minor * (10000 + p.markup_bps) / 10000.0 * (10000 - p.deposit_bps) / 10000.0 / greatest(p.weeks, 1))::bigint
      into v_new from public.financing_plans p
     where p.product_code = new.product_code and p.active and not p.staff_only order by p.weeks desc limit 1;
    v_new := coalesce(v_new, 0);
  end if;
  v_cap := v_week * s.weekly_share_bps / 10000;
  if v_open + v_new > v_cap then
    raise exception 'Too much each week: KSh % already plus KSh % for this order is over KSh %, which is % of a week''s %. Choose a smaller amount.',
      to_char(v_open / 100, 'FM999,999,990'), to_char(v_new / 100, 'FM999,999,990'), to_char(v_cap / 100, 'FM999,999,990'),
      (s.weekly_share_bps / 100) || '%', case when v_income then 'income' else 'sales' end;
  end if;
  return new;
end $$;
revoke all on function public.check_order_limits() from public, anon, authenticated;

-- An officer can send School Fees for a parent who has no shop: a "no shop" record stands in for the duka,
-- with no daily sales, so the income check above decides how much they can carry.
do $do$
declare d text := pg_get_functiondef('public.officer_request_for_member(uuid,text,text,text,jsonb,jsonb,text)'::regprocedure);
  a text := $a$  if v_duka is null then raise exception 'The member needs their duka details in the app first'; end if;$a$;
begin
  if position('(no shop)' in d) > 0 then return; end if;
  if position(a in d) = 0 then raise exception 'officer_request_for_member changed; update this migration'; end if;
  execute replace(d, a, $b$  if v_duka is null and p_product = 'school_fees' then
    insert into public.dukas (owner_id, name, business_type, county, town, years_operating, daily_sales_minor)
    values (p_member, left(coalesce(m.full_name, 'Parent'), 60) || ' (no shop)', 'No shop', 'Mombasa', 'Not given', 0, 0)
    returning id into v_duka;
  end if;
  if v_duka is null then raise exception 'The member needs their duka details in the app first'; end if;$b$);
end $do$;
