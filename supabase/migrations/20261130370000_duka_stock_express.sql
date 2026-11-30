-- Duka Stock Express. Members with savings and a clean record get a standing limit. A field
-- officer places the order on the spot, the offer is made automatically within the limit, and
-- finance pays the wholesaler the same day once the upfront payment is confirmed in KCB.
-- It is a murabaha sale: Pesara buys the stock, sells it at a price fixed before the member
-- agrees, and nothing is added for paying late.
-- Members who are behind (an overdue weekly payment, or maintenance unpaid after the 5th)
-- cannot start a new order until they are current. Nothing extra is charged.

alter table public.stock_requests
  add column express boolean not null default false,
  add column entered_by uuid references public.profiles (id),
  add column accepted_via text check (accepted_via in ('app', 'officer'));

create table public.express_settings (
  id boolean primary key default true check (id),
  first_cap_minor bigint not null default 1500000,   -- first order
  second_cap_minor bigint not null default 3000000,  -- after 1 order paid off
  top_cap_minor bigint not null default 5000000,     -- after top_after orders paid off
  top_after int not null default 3,
  maintenance_grace_day int not null default 5,
  -- Maintenance only started in November 2026, so unpaid months freeze orders from December on.
  maintenance_freeze_from date not null default '2026-12-01',
  updated_at timestamptz not null default now()
);
insert into public.express_settings default values;
alter table public.express_settings enable row level security;
create policy "staff read" on public.express_settings for select to authenticated using (public.is_officer());
revoke all on public.express_settings from anon, authenticated;
grant select on public.express_settings to authenticated;

create or replace function public.nairobi_today()
returns date language sql stable set search_path = '' as $$ select (now() at time zone 'Africa/Nairobi')::date $$;

-- Why a member cannot start a new order right now (null when they can).
create or replace function public.member_hold_reason(p_member uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_today date := public.nairobi_today();
  v_grace int := (select maintenance_grace_day from public.express_settings);
  v_from date := (select maintenance_freeze_from from public.express_settings);
begin
  if not exists (select 1 from public.profiles where id = p_member and status = 'active') then
    return 'This member is not approved yet';
  end if;
  if exists (select 1 from public.stock_instalments i join public.stock_requests r on r.id = i.request_id
             where r.member_id = p_member and r.status in ('supplier_paid', 'delivered')
               and i.due_date < v_today and i.paid_minor < i.amount_minor) then
    return 'A weekly payment is overdue. Clear it before a new order';
  end if;
  if exists (select 1 from public.member_fees f where f.member_id = p_member and f.kind = 'maintenance' and f.status = 'due' and f.period >= v_from
               and (f.period < date_trunc('month', v_today)::date
                    or (f.period = date_trunc('month', v_today)::date and extract(day from v_today) > v_grace))) then
    return 'Monthly maintenance (KSh 200) is unpaid. Pay it before a new order';
  end if;
  return null;
end;
$$;
revoke execute on function public.member_hold_reason(uuid) from public, anon;
grant execute on function public.member_hold_reason(uuid) to authenticated;

-- The member's standing Duka Stock Express limit.
create or replace function public.express_limit(p_member uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  s public.express_settings;
  p public.financing_products;
  v_savings bigint;
  v_done int;
  v_cap bigint;
  v_limit bigint;
  v_hold text;
begin
  if not (public.is_officer() or auth.uid() = p_member) then raise exception 'Not allowed'; end if;
  select * into s from public.express_settings;
  select * into p from public.financing_products where code = 'duka_stock';
  v_savings := coalesce((select balance_minor from public.member_savings where member_id = p_member), 0);
  v_done := (select count(*) from public.stock_requests where member_id = p_member and product_code = 'duka_stock' and status = 'completed');
  v_cap := case when v_done >= s.top_after then s.top_cap_minor when v_done >= 1 then s.second_cap_minor else s.first_cap_minor end;
  v_limit := least(p.savings_multiple * v_savings, v_cap, p.max_minor);
  v_limit := (v_limit / 100) * 100;
  v_hold := public.member_hold_reason(p_member);
  if v_hold is null and exists (select 1 from public.profiles where id = p_member and role::text in ('admin', 'operations', 'officer')) then
    v_hold := 'Staff orders use the staff plan';
  end if;
  if v_hold is null and exists (select 1 from public.stock_requests where member_id = p_member and product_code = 'duka_stock'
                                and status in ('requested', 'offered', 'accepted', 'supplier_paid', 'delivered')) then
    v_hold := 'Has an open Duka Stock order. Finish it first';
  end if;
  if v_hold is null and v_limit < p.min_minor then
    v_hold := 'Not enough savings yet. Savings of KSh ' || to_char(ceil(p.min_minor / p.savings_multiple / 100.0), 'FM999,999') || ' unlock the first order';
  end if;
  return jsonb_build_object('limit_minor', case when v_hold is null then v_limit else 0 end, 'savings_minor', v_savings,
    'orders_completed', v_done, 'cap_minor', v_cap, 'savings_multiple', p.savings_multiple, 'hold', v_hold);
end;
$$;
revoke execute on function public.express_limit(uuid) from public, anon;
grant execute on function public.express_limit(uuid) to authenticated;

-- Officers look a member up by phone: their limit, last guarantor and any open order.
create or replace function public.officer_find_member(p_phone text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_phone text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  m public.profiles;
  r public.stock_requests;
  v_order jsonb;
begin
  if not public.is_officer() then raise exception 'Field officers only'; end if;
  if v_phone ~ '^0[17][0-9]{8}$' then v_phone := '254' || substr(v_phone, 2);
  elsif v_phone ~ '^[17][0-9]{8}$' then v_phone := '254' || v_phone; end if;
  select * into m from public.profiles where phone = v_phone;
  if m.id is null then return null; end if;

  select * into r from public.stock_requests where member_id = m.id and product_code = 'duka_stock'
    and status in ('requested', 'offered', 'accepted', 'supplier_paid', 'delivered') order by created_at desc limit 1;
  if r.id is not null then
    v_order := jsonb_build_object('id', r.id, 'ref', r.ref, 'status', r.status, 'express', r.express,
      'supplier_name', r.supplier_name, 'cost_minor', r.cost_minor, 'deposit_minor', r.deposit_minor,
      'markup_minor', r.markup_minor, 'processing_fee_minor', r.processing_fee_minor, 'sale_price_minor', r.sale_price_minor,
      'paid_minor', r.paid_minor, 'instalment_count', r.instalment_count, 'offer_expires_at', r.offer_expires_at,
      'upfront', (select jsonb_build_object('id', f.id, 'amount_minor', f.amount_minor, 'status', f.status,
                    'checking', exists (select 1 from public.payment_claims c where c.fee_id = f.id and c.status = 'pending'))
                  from public.member_fees f where f.request_id = r.id and f.kind = 'upfront' limit 1),
      'next_due', (select jsonb_build_object('due_date', i.due_date, 'amount_minor', i.amount_minor - i.paid_minor)
                   from public.stock_instalments i where i.request_id = r.id and i.paid_minor < i.amount_minor order by i.seq limit 1));
  end if;

  return jsonb_build_object('member_id', m.id, 'full_name', m.full_name, 'phone', m.phone, 'status', m.status,
    'is_self', m.id = auth.uid(),
    'duka', (select jsonb_build_object('name', d.name, 'town', d.town, 'main_supplier', d.main_supplier) from public.dukas d where d.owner_id = m.id),
    'express', public.express_limit(m.id),
    'guarantor', (select jsonb_build_object('full_name', g.full_name, 'phone', g.phone)
                  from public.request_guarantors g join public.stock_requests x on x.id = g.request_id
                  where x.member_id = m.id and g.role = 'chama' order by g.created_at desc limit 1),
    'order', v_order);
end;
$$;
revoke execute on function public.officer_find_member(text) from public, anon;
grant execute on function public.officer_find_member(text) to authenticated;

-- The officer places the order with the member present. Within the limit the offer is made at once.
create or replace function public.officer_express_order(
  p_member uuid, p_supplier_name text, p_supplier_payment text, p_items jsonb, p_plan text, p_guarantor jsonb default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_lim jsonb;
  v_total bigint := 0;
  v_item jsonb;
  v_g jsonb := p_guarantor;
  v_phone text;
  v_duka uuid;
  v_id uuid;
  r public.stock_requests;
  pl public.financing_plans;
  v_deposit bigint;
  v_markup bigint;
  v_weekly bigint;
begin
  if not public.is_officer() then raise exception 'Field officers only'; end if;
  if p_member = auth.uid() then raise exception 'You cannot place an order for yourself'; end if;
  select phone into v_phone from public.profiles where id = p_member;
  v_lim := public.express_limit(p_member);
  if v_lim->>'hold' is not null then raise exception '%', v_lim->>'hold'; end if;
  select id into v_duka from public.dukas where owner_id = p_member;
  if v_duka is null then raise exception 'The member needs their duka details in the app first'; end if;
  select * into pl from public.financing_plans where code = coalesce(p_plan, 'duka_30') and active and product_code = 'duka_stock' and not staff_only;
  if pl.code is null then raise exception 'Choose 14 or 30 days'; end if;

  if length(trim(coalesce(p_supplier_name, ''))) < 2 then raise exception 'Enter the wholesaler'; end if;
  if length(trim(coalesce(p_supplier_payment, ''))) < 3 then raise exception 'Enter how the wholesaler is paid (till, paybill and account, or phone)'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 30 then raise exception 'Add between 1 and 30 items'; end if;
  for v_item in select * from jsonb_array_elements(p_items) loop
    if length(trim(coalesce(v_item->>'name', ''))) < 2 or coalesce((v_item->>'qty')::int, 0) <= 0
       or coalesce((v_item->>'unit_cost_minor')::bigint, 0) <= 0 or (v_item->>'unit_cost_minor')::bigint % 100 <> 0 then
      raise exception 'Each item needs a name, a quantity and a price in whole shillings';
    end if;
    v_total := v_total + (v_item->>'qty')::int * (v_item->>'unit_cost_minor')::bigint;
  end loop;
  if v_total < (select min_minor from public.financing_products where code = 'duka_stock') then raise exception 'Orders start from KSh 1,000'; end if;
  if v_total > (v_lim->>'limit_minor')::bigint then
    raise exception 'This order is KSh % but the member''s limit is KSh %', to_char(v_total / 100, 'FM999,999,999'),
      to_char((v_lim->>'limit_minor')::bigint / 100, 'FM999,999,999');
  end if;

  if v_g is null then
    select jsonb_build_object('full_name', g.full_name, 'phone', g.phone) into v_g
    from public.request_guarantors g join public.stock_requests x on x.id = g.request_id
    where x.member_id = p_member and g.role = 'chama' order by g.created_at desc limit 1;
  end if;
  if v_g is null or length(trim(coalesce(v_g->>'full_name', ''))) < 3 or coalesce(v_g->>'phone', '') !~ '^254[17][0-9]{8}$' then
    raise exception 'Add the chama guarantor (full name and phone)';
  end if;
  if v_g->>'phone' = v_phone then raise exception 'The member cannot be their own guarantor'; end if;

  insert into public.stock_requests (member_id, duka_id, product_code, supplier_name, supplier_payment, items,
                                     requested_total_minor, express, entered_by)
  values (p_member, v_duka, 'duka_stock', trim(p_supplier_name), trim(p_supplier_payment), p_items, v_total, true, auth.uid())
  returning id into v_id;
  insert into public.request_guarantors (request_id, role, full_name, phone)
  values (v_id, 'chama', trim(v_g->>'full_name'), v_g->>'phone');
  perform public.log_stock(v_id, 'requested', jsonb_build_object('product', 'duka_stock', 'total_minor', v_total, 'express', true));

  -- Automatic offer within the pre-approved limit (same pricing as make_offer).
  v_deposit := round(v_total * pl.deposit_bps / 10000.0 / 100) * 100;
  v_markup := round((v_total - v_deposit) * pl.markup_bps / 10000.0 / 100) * 100;
  update public.stock_requests set
    plan_code = pl.code, cost_minor = v_total, deposit_minor = v_deposit, markup_minor = v_markup,
    instalment_count = pl.weeks, frequency = 'weekly', first_due_date = null,
    offer_expires_at = now() + interval '1 day',
    eligibility = jsonb_build_object('express', true, 'limit_minor', v_lim->'limit_minor', 'savings_minor', v_lim->'savings_minor',
                                     'savings_multiple', v_lim->'savings_multiple', 'checked_by', auth.uid()),
    offered_at = now(), status = 'offered'
  where id = v_id
  returning * into r;
  perform public.log_stock(v_id, 'offered', jsonb_build_object('plan', pl.code, 'cost_minor', v_total, 'deposit_minor', v_deposit,
                                                               'markup_minor', v_markup, 'express', true));

  v_weekly := ceil(r.sale_price_minor / 100.0 / r.instalment_count) * 100;
  insert into public.sms_outbox (phone, message, source_type, source_id)
  values (v_phone, 'Pesara Duka Stock ' || r.ref || ': stock of ' || public.ksh(v_total) || ' from ' || left(r.supplier_name, 40)
    || '. Your price ' || public.ksh(r.sale_price_minor) || ', ' || r.instalment_count || ' weekly payments of about ' || public.ksh(v_weekly)
    || '. Pay ' || public.ksh(v_deposit + r.processing_fee_minor) || ' now (deposit and fee) to Paybill '
    || (select paybill || coalesce(' Acc ' || account_no, '') from public.payment_settings) || '. No extra charge for paying late.',
    'express_offer', v_id::text);
  return v_id;
end;
$$;
revoke execute on function public.officer_express_order(uuid, text, text, jsonb, text, jsonb) from public, anon;
grant execute on function public.officer_express_order(uuid, text, text, jsonb, text, jsonb) to authenticated;

-- The member agrees in person. The officer records it and the member gets an SMS copy.
create or replace function public.officer_accept_express(p_request uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.stock_requests;
  v_total_sh bigint;
  v_base_sh bigint;
  v_extra int;
  v_first date;
  i int;
begin
  if not public.is_officer() then raise exception 'Field officers only'; end if;
  select * into r from public.stock_requests where id = p_request and express for update;
  if r.id is null or r.status <> 'offered' then raise exception 'This order is not waiting for the member''s agreement'; end if;
  if r.member_id = auth.uid() then raise exception 'You cannot accept your own order'; end if;
  if r.offer_expires_at < now() then
    update public.stock_requests set status = 'expired' where id = p_request;
    perform public.log_stock(p_request, 'expired', '{}');
    raise exception 'The offer expired. Place the order again';
  end if;

  v_total_sh := r.sale_price_minor / 100;
  v_base_sh := v_total_sh / r.instalment_count;
  v_extra := (v_total_sh % r.instalment_count)::int;
  v_first := public.first_friday_after(public.nairobi_today());
  for i in 1..r.instalment_count loop
    insert into public.stock_instalments (request_id, seq, due_date, amount_minor)
    values (p_request, i, v_first + (i - 1) * 7, (v_base_sh + case when i <= v_extra then 1 else 0 end) * 100);
  end loop;
  update public.stock_requests set status = 'accepted', accepted_at = now(), first_due_date = v_first, accepted_via = 'officer'
  where id = p_request;
  perform public.log_stock(p_request, 'accepted', jsonb_build_object('sale_price_minor', r.sale_price_minor, 'first_due', v_first, 'via', 'officer'));

  insert into public.sms_outbox (phone, message, source_type, source_id)
  select p.phone, 'Pesara ' || r.ref || ': you agreed to buy this stock for ' || public.ksh(r.sale_price_minor)
    || ', first weekly payment due ' || to_char(v_first, 'DD Mon') || '. If you did not agree, tell Pesara before paying.',
    'express_accepted', p_request::text
  from public.profiles p where p.id = r.member_id;
end;
$$;
revoke execute on function public.officer_accept_express(uuid) from public, anon;
grant execute on function public.officer_accept_express(uuid) to authenticated;

-- Officers record a member's upfront or weekly payment by its M-Pesa code. Finance confirms it
-- against KCB (or the bank SMS paste matches it) exactly like a payment the member sends in.
create or replace function public.officer_submit_claim(p_member uuid, p_fee uuid, p_request uuid, p_amount_minor bigint, p_ref text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ref text := upper(regexp_replace(coalesce(p_ref, ''), '\s', '', 'g'));
  f public.member_fees;
  r public.stock_requests;
  v_id uuid;
begin
  if not public.is_officer() then raise exception 'Field officers only'; end if;
  if p_member = auth.uid() then raise exception 'Send your own payments from your member screen'; end if;
  if v_ref !~ '^[A-Z0-9]{10}$' then raise exception 'The M-Pesa code has 10 letters and numbers, e.g. UKU754JAHB'; end if;
  if (p_fee is null) = (p_request is null) then raise exception 'Choose what this payment is for'; end if;
  if exists (select 1 from public.payment_claims where mpesa_ref = v_ref)
     or exists (select 1 from public.member_fees where reference = v_ref)
     or exists (select 1 from public.stock_payments where reference = v_ref)
     or exists (select 1 from public.remittances where mpesa_ref = v_ref)
     or exists (select 1 from public.remittance_payments where mpesa_ref = v_ref) then
    raise exception 'This M-Pesa code has already been used';
  end if;
  if p_amount_minor is null or p_amount_minor <= 0 or p_amount_minor % 100 <> 0 then raise exception 'Enter the amount in whole shillings'; end if;

  if p_fee is not null then
    select * into f from public.member_fees where id = p_fee and member_id = p_member;
    if f.id is null then raise exception 'Payment not found'; end if;
    if f.status <> 'due' then raise exception 'This has already been paid'; end if;
    if p_amount_minor <> f.amount_minor then
      raise exception 'The member must pay the full KSh % in one M-Pesa payment', to_char(f.amount_minor / 100, 'FM999,999,999');
    end if;
    if exists (select 1 from public.payment_claims where fee_id = p_fee and status = 'pending') then
      raise exception 'A payment for this is already waiting to be checked';
    end if;
  else
    select * into r from public.stock_requests where id = p_request and member_id = p_member;
    if r.id is null then raise exception 'Order not found'; end if;
    if r.status not in ('supplier_paid', 'delivered') then raise exception 'This order is not taking weekly payments yet'; end if;
    if p_amount_minor > r.sale_price_minor - r.paid_minor then raise exception 'That is more than the member owes'; end if;
  end if;

  insert into public.payment_claims (member_id, fee_id, request_id, amount_minor, mpesa_ref, submitted_by)
  values (p_member, p_fee, p_request, p_amount_minor, v_ref, auth.uid())
  returning id into v_id;
  return v_id;
end;
$$;
revoke execute on function public.officer_submit_claim(uuid, uuid, uuid, bigint, text) from public, anon;
grant execute on function public.officer_submit_claim(uuid, uuid, uuid, bigint, text) to authenticated;

-- The same freeze applies to orders made in the member app and offers made by finance.
do $$
declare d text;
begin
  d := pg_get_functiondef('public.create_financing_request(text,text,text,text,jsonb,jsonb,text)'::regprocedure);
  d := replace(d, $a$  if v_phone is null then raise exception 'Your account must be approved first'; end if;$a$,
                  $b$  if v_phone is null then raise exception 'Your account must be approved first'; end if;
  if public.member_hold_reason(v_uid) is not null then raise exception '%', public.member_hold_reason(v_uid); end if;$b$);
  if position('member_hold_reason' in d) = 0 then raise exception 'create_financing_request hold patch failed'; end if;
  execute d;

  d := pg_get_functiondef('public.make_offer(uuid,text,bigint,boolean,bigint,text)'::regprocedure);
  d := replace(d, $a$  perform public.assert_not_own(r.member_id);$a$,
                  $b$  perform public.assert_not_own(r.member_id);
  if public.member_hold_reason(r.member_id) is not null then raise exception '%', public.member_hold_reason(r.member_id); end if;$b$);
  if position('member_hold_reason' in d) = 0 then raise exception 'make_offer hold patch failed'; end if;
  execute d;

  d := pg_get_functiondef('public.respond_to_stock_offer(uuid,boolean)'::regprocedure);
  d := replace(d, $a$status = 'accepted', accepted_at = now(), first_due_date = v_first where id = p_request;$a$,
                  $b$status = 'accepted', accepted_at = now(), first_due_date = v_first, accepted_via = 'app' where id = p_request;$b$);
  if position('accepted_via' in d) = 0 then raise exception 'respond_to_stock_offer patch failed'; end if;
  execute d;
end $$;
