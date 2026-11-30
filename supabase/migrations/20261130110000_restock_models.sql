-- Pesara restock models (from Sidney's 27 Nov 2026 notes).
-- * Offers come from fixed plans: Duka Stock 14 days at 10%, Duka Stock 30 days at 12%, Qard Hassan 12 weeks at 0%.
-- * 15% deposit on stock value. Pesara finances the rest; markup is a % of the amount financed.
-- * Deposit + processing fee are paid together up front, before Pesara pays the supplier.
-- * Processing fee is set by the amount financed (after deposit).
-- * Weekly instalments, due every Friday by 6pm (EAT).
-- * Guarantors per product; Qard Hassan needs 3 months of savings and at most 2x savings.

insert into public.ledger_accounts (code, name, type) values
  ('2200', 'Member deposits held', 'liability')
on conflict (code) do nothing;

-- ---------------------------------------------------------------- processing fee bands (by amount financed)
-- Bands marked * match Sidney's worked examples. The others are placeholders until the full grid is confirmed.
delete from public.fee_bands;
insert into public.fee_bands (min_minor, max_minor, fee_minor) values
  (1,        999999,     100000),  --   below 10,000         -> 1,000  (placeholder)
  (1000000,  1999999,    150000),  -- * 10,000 - 19,999      -> 1,500  (17,000 financed)
  (2000000,  2999999,    200000),  -- * 20,000 - 29,999      -> 2,000  (Qard 20,000)
  (3000000,  4999999,    250000),  -- * 30,000 - 49,999      -> 2,500  (42,500 financed)
  (5000000,  6999999,    350000),  --   50,000 - 69,999      -> 3,500  (placeholder)
  (7000000,  9999999,    450000),  -- * 70,000 - 99,999      -> 4,500  (85,000 financed)
  (10000000, 1000000000, 500000);  --   100,000 and above    -> 5,000  (placeholder)

-- ---------------------------------------------------------------- plans
create table public.financing_plans (
  code text primary key,
  product_code text not null references public.financing_products (code),
  name text not null,
  weeks int not null check (weeks between 1 and 52),
  markup_bps int not null check (markup_bps between 0 and 5000),   -- 1000 = 10% of amount financed
  deposit_bps int not null check (deposit_bps between 0 and 5000), -- 1500 = 15% of stock value
  active boolean not null default true,
  sort int not null default 0
);
insert into public.financing_plans (code, product_code, name, weeks, markup_bps, deposit_bps, sort) values
  ('duka_14', 'duka_stock', '14 days · 2 weekly payments · 10%', 2, 1000, 1500, 1),
  ('duka_30', 'duka_stock', '30 days · 4 weekly payments · 12%', 4, 1200, 1500, 2),
  ('qard_12', 'qard', '3 months · 12 weekly payments · 0%', 12, 0, 0, 3);

alter table public.financing_plans enable row level security;
create policy "signed-in users read plans" on public.financing_plans for select to authenticated using (true);
revoke insert, update, delete on public.financing_plans from anon, authenticated;
grant select on public.financing_plans to authenticated;

-- Asset Finance stays off until its terms are set.
update public.financing_products set active = false where code = 'asset';
update public.financing_products set max_instalments = 52 where code = 'duka_stock';

-- Who must guarantee each product.
alter table public.financing_products add column guarantor_roles text[] not null default '{}';
update public.financing_products set guarantor_roles = '{chama}' where code = 'duka_stock';
update public.financing_products set guarantor_roles = '{chama}' where code = 'asset';
update public.financing_products set guarantor_roles = '{treasurer,household}' where code = 'qard';
update public.financing_products set tagline = 'For chama members who have saved 3 months. Up to 2x your savings, interest-free'
where code = 'qard';
update public.financing_products set tagline = 'Stock for your shop, paid straight to your wholesaler. 15% deposit'
where code = 'duka_stock';

-- ---------------------------------------------------------------- request changes
alter table public.stock_requests
  add column plan_code text references public.financing_plans (code),
  add column deposit_minor bigint not null default 0 check (deposit_minor >= 0 and deposit_minor % 100 = 0),
  add column eligibility jsonb;

-- What the member owes = stock value - deposit + markup.
alter table public.stock_requests drop column sale_price_minor cascade;
alter table public.stock_requests add column sale_price_minor bigint
  generated always as (cost_minor - deposit_minor + markup_minor) stored;
alter table public.stock_requests add constraint stock_requests_paid_within_price
  check (paid_minor >= 0 and (sale_price_minor is null or paid_minor <= sale_price_minor));
alter table public.stock_requests add constraint stock_requests_deposit_below_cost
  check (cost_minor is null or deposit_minor < cost_minor);

create table public.request_guarantors (
  id bigint generated always as identity primary key,
  request_id uuid not null references public.stock_requests (id),
  role text not null check (role in ('chama', 'treasurer', 'household')),
  full_name text not null check (length(full_name) between 3 and 80),
  phone text not null check (phone ~ '^254[17][0-9]{8}$'),
  relationship text,
  created_at timestamptz not null default now(),
  unique (request_id, role)
);
alter table public.request_guarantors enable row level security;
create policy "own or admin" on public.request_guarantors for select to authenticated
  using (exists (select 1 from public.stock_requests r where r.id = request_id and (r.member_id = auth.uid() or public.is_admin())));
revoke insert, update, delete on public.request_guarantors from anon, authenticated;
grant select on public.request_guarantors to authenticated;

-- ---------------------------------------------------------------- upfront payment replaces the processing-only fee
alter table public.member_fees drop constraint member_fees_kind_check;
alter table public.member_fees drop constraint member_fees_check;
drop index public.member_fees_one_per_request;
alter table public.member_fees add constraint member_fees_kind_check check (kind in ('registration', 'upfront'));
alter table public.member_fees add constraint member_fees_request_check check ((kind = 'upfront') = (request_id is not null));
create unique index member_fees_one_per_request on public.member_fees (request_id) where kind = 'upfront';

create or replace function public.on_request_fees()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_lines jsonb;
begin
  if new.status = 'offered' and old.status = 'requested' then
    new.processing_fee_minor := public.processing_fee_quote(new.cost_minor - new.deposit_minor);
    if new.processing_fee_minor is null then raise exception 'No processing fee band covers this amount'; end if;
  end if;
  -- One upfront M-Pesa payment: deposit (held for the member) + processing fee (Pesara income).
  if new.status = 'accepted' and old.status = 'offered' then
    v_lines := jsonb_build_array(jsonb_build_object('account_code', '4100', 'label', 'Processing fee', 'amount_minor', new.processing_fee_minor));
    if new.deposit_minor > 0 then
      v_lines := jsonb_build_array(jsonb_build_object('account_code', '2200', 'label', 'Deposit', 'amount_minor', new.deposit_minor)) || v_lines;
    end if;
    insert into public.member_fees (member_id, request_id, kind, amount_minor, breakdown)
    values (new.member_id, new.id, 'upfront', new.deposit_minor + new.processing_fee_minor, v_lines)
    on conflict do nothing;
  end if;
  if new.status = 'supplier_paid' and old.status = 'accepted'
     and not exists (select 1 from public.member_fees where request_id = new.id and kind = 'upfront' and status in ('paid', 'waived')) then
    raise exception 'The upfront payment (deposit and processing fee) must be paid before paying out';
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------- requests now carry guarantors
drop function public.create_financing_request(text, text, text, text, jsonb, text);

create or replace function public.create_financing_request(
  p_product text,
  p_supplier_name text,
  p_supplier_phone text,
  p_supplier_payment text,
  p_items jsonb,
  p_guarantors jsonb,
  p_note text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_phone text;
  v_duka uuid;
  v_total bigint := 0;
  v_item jsonb;
  v_g jsonb;
  v_role text;
  v_id uuid;
  p public.financing_products;
begin
  select phone into v_phone from public.profiles where id = v_uid and status = 'active';
  if v_phone is null then raise exception 'Your account must be approved first'; end if;
  select * into p from public.financing_products where code = p_product and active;
  if p.code is null then raise exception 'That product is not available'; end if;
  select id into v_duka from public.dukas where owner_id = v_uid;
  if v_duka is null then raise exception 'Add your duka details first'; end if;
  if exists (select 1 from public.stock_requests where member_id = v_uid and product_code = p_product
             and status in ('requested', 'offered', 'accepted', 'supplier_paid', 'delivered')) then
    raise exception 'You already have an open % request. Finish it before starting another', p.name;
  end if;

  if p.structure = 'qard' then
    p_supplier_name := 'Your M-Pesa';
    p_supplier_payment := v_phone;
    p_supplier_phone := null;
  end if;
  if length(trim(coalesce(p_supplier_name, ''))) < 2 then raise exception 'Enter who should be paid'; end if;
  if length(trim(coalesce(p_supplier_payment, ''))) < 3 then
    raise exception 'Enter how they are paid (till, paybill and account, or phone)';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 30 then
    raise exception 'Add between 1 and 30 items';
  end if;
  for v_item in select * from jsonb_array_elements(p_items) loop
    if length(trim(coalesce(v_item->>'name', ''))) < 2
       or coalesce((v_item->>'qty')::int, 0) <= 0
       or coalesce((v_item->>'unit_cost_minor')::bigint, 0) <= 0 then
      raise exception 'Each item needs a name, a quantity and a price';
    end if;
    v_total := v_total + (v_item->>'qty')::int * (v_item->>'unit_cost_minor')::bigint;
  end loop;
  if v_total < p.min_minor or v_total > p.max_minor then
    raise exception '% is for amounts from KSh % to KSh %', p.name,
      to_char(p.min_minor / 100, 'FM999,999,999'), to_char(p.max_minor / 100, 'FM999,999,999');
  end if;

  -- Guarantors required by the product.
  if jsonb_typeof(coalesce(p_guarantors, '[]'::jsonb)) <> 'array' then raise exception 'Guarantors are missing'; end if;
  foreach v_role in array p.guarantor_roles loop
    select g into v_g from jsonb_array_elements(coalesce(p_guarantors, '[]'::jsonb)) g where g->>'role' = v_role limit 1;
    if v_g is null then
      raise exception 'Add your % guarantor', case v_role when 'chama' then 'chama' when 'treasurer' then 'chama treasurer' else 'household' end;
    end if;
    if length(trim(coalesce(v_g->>'full_name', ''))) < 3 or coalesce(v_g->>'phone', '') !~ '^254[17][0-9]{8}$' then
      raise exception 'Each guarantor needs a full name and a valid phone number';
    end if;
    if v_g->>'phone' = v_phone then raise exception 'You cannot be your own guarantor'; end if;
  end loop;

  insert into public.stock_requests (member_id, duka_id, product_code, supplier_name, supplier_phone, supplier_payment,
                                     items, requested_total_minor, member_note)
  values (v_uid, v_duka, p_product, trim(p_supplier_name), nullif(trim(p_supplier_phone), ''), trim(p_supplier_payment),
          p_items, v_total, nullif(trim(p_note), ''))
  returning id into v_id;

  insert into public.request_guarantors (request_id, role, full_name, phone, relationship)
  select v_id, g->>'role', trim(g->>'full_name'), g->>'phone', nullif(trim(g->>'relationship'), '')
  from jsonb_array_elements(coalesce(p_guarantors, '[]'::jsonb)) g
  where g->>'role' = any (p.guarantor_roles);

  perform public.log_stock(v_id, 'requested', jsonb_build_object('product', p_product, 'total_minor', v_total));
  return v_id;
end;
$$;

-- ---------------------------------------------------------------- offers come from plans
drop function public.make_stock_offer(uuid, bigint, bigint, int, public.instalment_frequency, date, int, text);

create or replace function public.make_offer(
  p_request uuid,
  p_plan text,
  p_cost_minor bigint,
  p_saved_3_months boolean,
  p_savings_minor bigint,
  p_note text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.stock_requests;
  pl public.financing_plans;
  p public.financing_products;
  v_deposit bigint;
  v_financed bigint;
  v_markup bigint;
begin
  if not public.is_admin() then raise exception 'Only admins can make offers'; end if;
  select * into r from public.stock_requests where id = p_request and status = 'requested' for update;
  if r.id is null then raise exception 'This request is not waiting for an offer'; end if;
  select * into pl from public.financing_plans where code = p_plan and active and product_code = r.product_code;
  if pl.code is null then raise exception 'That plan is not available for this product'; end if;
  select * into p from public.financing_products where code = r.product_code;
  if p_cost_minor is null or p_cost_minor <= 0 or p_cost_minor % 100 <> 0 then raise exception 'Stock value must be whole shillings'; end if;

  -- Qard Hassan: only for members who have saved for 3 months, and up to 2x their savings.
  if p.structure = 'qard' then
    if not coalesce(p_saved_3_months, false) then raise exception 'Qard Hassan needs 3 months of savings'; end if;
    if p_savings_minor is null or p_savings_minor <= 0 then raise exception 'Enter the member''s total savings'; end if;
    if p_cost_minor > 2 * p_savings_minor then
      raise exception 'Qard Hassan is limited to 2x savings (KSh %)', to_char(2 * p_savings_minor / 100, 'FM999,999,999');
    end if;
  end if;

  -- Whole shillings, rounded to the nearest shilling.
  v_deposit := round(p_cost_minor * pl.deposit_bps / 10000.0 / 100) * 100;
  v_financed := p_cost_minor - v_deposit;
  v_markup := round(v_financed * pl.markup_bps / 10000.0 / 100) * 100;

  update public.stock_requests set
    plan_code = pl.code,
    cost_minor = p_cost_minor,
    deposit_minor = v_deposit,
    markup_minor = v_markup,
    instalment_count = pl.weeks,
    frequency = 'weekly',
    first_due_date = null,
    offer_expires_at = now() + interval '3 days',
    admin_note = nullif(trim(p_note), ''),
    eligibility = case when p.structure = 'qard'
                       then jsonb_build_object('saved_3_months', p_saved_3_months, 'savings_minor', p_savings_minor, 'checked_by', auth.uid())
                  end,
    offered_at = now(),
    status = 'offered'
  where id = p_request;

  perform public.log_stock(p_request, 'offered', jsonb_build_object(
    'plan', pl.code, 'cost_minor', p_cost_minor, 'deposit_minor', v_deposit, 'markup_minor', v_markup));
end;
$$;

-- First Friday at least 7 days from the given day.
create or replace function public.first_friday_after(p_from date)
returns date
language sql
immutable
set search_path = ''
as $$
  select (p_from + 7 + ((5 - extract(isodow from p_from + 7)::int + 7) % 7))::date;
$$;

-- Accepting builds the Friday schedule. Any odd shillings go on the first payments.
create or replace function public.respond_to_stock_offer(p_request uuid, p_accept boolean)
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
  select * into r from public.stock_requests where id = p_request and member_id = auth.uid() for update;
  if r.id is null or r.status <> 'offered' then raise exception 'There is no open offer on this request'; end if;
  if r.offer_expires_at < now() then
    update public.stock_requests set status = 'expired' where id = p_request;
    perform public.log_stock(p_request, 'expired', '{}');
    return;
  end if;
  if not p_accept then
    update public.stock_requests set status = 'declined' where id = p_request;
    perform public.log_stock(p_request, 'declined', '{}');
    return;
  end if;

  v_total_sh := r.sale_price_minor / 100;
  v_base_sh := v_total_sh / r.instalment_count;
  v_extra := (v_total_sh % r.instalment_count)::int;
  v_first := public.first_friday_after((now() at time zone 'Africa/Nairobi')::date);
  for i in 1..r.instalment_count loop
    insert into public.stock_instalments (request_id, seq, due_date, amount_minor)
    values (p_request, i, v_first + (i - 1) * 7, (v_base_sh + case when i <= v_extra then 1 else 0 end) * 100);
  end loop;

  update public.stock_requests set status = 'accepted', accepted_at = now(), first_due_date = v_first where id = p_request;
  perform public.log_stock(p_request, 'accepted', jsonb_build_object('sale_price_minor', r.sale_price_minor, 'first_due', v_first));
end;
$$;

-- Paying the wholesaler: Pesara pays the full stock value; the member's deposit is used up
-- and the member now owes the rest plus the markup.
create or replace function public.mark_supplier_paid(p_request uuid, p_reference text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.stock_requests;
  v_lines jsonb;
  v_account text;
begin
  if not public.is_admin() then raise exception 'Only admins can record supplier payments'; end if;
  if length(trim(coalesce(p_reference, ''))) < 4 then raise exception 'Enter the payment reference'; end if;
  select * into r from public.stock_requests where id = p_request for update;
  if r.id is null or r.status <> 'accepted' then raise exception 'Supplier can only be paid after the member accepts'; end if;
  v_account := public.member_account_code(r.member_id);

  v_lines := jsonb_build_array(
    jsonb_build_object('account_code', v_account, 'debit_minor', r.sale_price_minor),
    jsonb_build_object('account_code', '1100', 'credit_minor', r.cost_minor)
  );
  if r.deposit_minor > 0 then
    v_lines := v_lines || jsonb_build_array(jsonb_build_object('account_code', '2200', 'debit_minor', r.deposit_minor));
  end if;
  if r.markup_minor > 0 then
    v_lines := v_lines || jsonb_build_array(jsonb_build_object('account_code', '2100', 'credit_minor', r.markup_minor));
  end if;
  perform public.post_journal_entry('stock_supplier_payment', p_request::text, r.ref || ': paid ' || r.supplier_name, v_lines);

  update public.stock_requests set status = 'supplier_paid', supplier_paid_at = now(), supplier_payment_ref = trim(p_reference)
  where id = p_request;
  perform public.log_stock(p_request, 'supplier_paid', jsonb_build_object('reference', p_reference));
end;
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'public.create_financing_request(text, text, text, text, jsonb, jsonb, text)',
    'public.make_offer(uuid, text, bigint, boolean, bigint, text)'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
revoke execute on function public.first_friday_after(date) from public, anon;

-- The statement view used the old price column; rebuild it.
create or replace view public.member_activity
with (security_invoker = true) as
  select r.member_id, r.id as request_id, r.ref, r.product_code, r.supplier_paid_at as at,
         'financed'::text as kind, r.supplier_name as counterparty, r.sale_price_minor as amount_minor
  from public.stock_requests r
  where r.supplier_paid_at is not null
  union all
  select r.member_id, r.id, r.ref, r.product_code, p.received_at,
         'payment', p.method || ' ' || p.reference, p.amount_minor
  from public.stock_payments p join public.stock_requests r on r.id = p.request_id
  union all
  select f.member_id, f.request_id, coalesce(r.ref, 'Starter Pack'), r.product_code, f.paid_at,
         'fee', f.kind, f.amount_minor
  from public.member_fees f left join public.stock_requests r on r.id = f.request_id
  where f.status = 'paid';
grant select on public.member_activity to authenticated;
