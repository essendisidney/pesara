-- Member numbers and a member account in the books for every approved member,
-- and a catalogue of financing products that all share one simple flow.

-- ---------------------------------------------------------------- member numbers
create sequence public.member_no_seq start 1;
alter table public.profiles add column member_no text unique;

-- Each member's receivable is its own ledger account (1200-PSR000001) so what the app shows a
-- member is exactly what the books say. Account 1200 stays as the parent heading.
create or replace function public.member_account_code(p_member uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_no text;
  v_name text;
  v_code text;
begin
  select member_no, full_name into v_no, v_name from public.profiles where id = p_member;
  if v_no is null then raise exception 'Member has no member number yet'; end if;
  v_code := '1200-' || v_no;
  insert into public.ledger_accounts (code, name, type, owner_id)
  values (v_code, 'Member account ' || v_no || ' · ' || coalesce(v_name, ''), 'asset', p_member)
  on conflict (code) do nothing;
  return v_code;
end;
$$;
revoke execute on function public.member_account_code(uuid) from public, anon, authenticated;

create or replace function public.open_member_account(p_member uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_no text;
begin
  select member_no into v_no from public.profiles where id = p_member for update;
  if v_no is null then
    v_no := 'PSR' || lpad(nextval('public.member_no_seq')::text, 6, '0');
    update public.profiles set member_no = v_no where id = p_member;
  end if;
  perform public.member_account_code(p_member);
  return v_no;
end;
$$;
revoke execute on function public.open_member_account(uuid) from public, anon, authenticated;

-- Approving a member now also gives them a member number and opens their account in the books.
create or replace function public.review_member(p_member uuid, p_decision text, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status public.member_status;
  v_new public.member_status;
  v_no text;
begin
  if not public.is_admin() then raise exception 'Only admins can review members'; end if;
  if p_member = auth.uid() then raise exception 'You cannot review your own account'; end if;

  select status into v_status from public.profiles where id = p_member for update;
  if v_status is null then raise exception 'Member not found'; end if;

  v_new := case
    when p_decision = 'approve'   and v_status = 'under_review' then 'active'
    when p_decision = 'reject'    and v_status = 'under_review' then 'rejected'
    when p_decision = 'more_info' and v_status = 'under_review' then 'pending_kyc'
    when p_decision = 'suspend'   and v_status = 'active'       then 'suspended'
    when p_decision = 'reinstate' and v_status = 'suspended'    then 'active'
  end;
  if v_new is null then
    raise exception 'Cannot % a member who is %', p_decision, v_status;
  end if;
  if p_decision in ('reject', 'more_info', 'suspend') and length(trim(coalesce(p_note, ''))) < 5 then
    raise exception 'Add a note telling the member why';
  end if;

  update public.profiles set status = v_new, reviewed_at = now() where id = p_member;
  if p_decision = 'approve' then
    v_no := public.open_member_account(p_member);
  end if;

  insert into public.member_reviews (member_id, reviewer_id, decision, note)
  values (p_member, auth.uid(), p_decision, nullif(trim(p_note), ''));
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'member.' || p_decision, 'profile', p_member::text,
          jsonb_build_object('from', v_status, 'to', v_new, 'note', p_note, 'member_no', v_no));
end;
$$;

-- The admin number is active from its first sign-in, so it gets its member number then.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  is_admin_phone boolean;
begin
  if new.phone is null or new.phone = '' then
    raise exception 'Pesara accounts must sign in with a phone number';
  end if;
  select exists (select 1 from public.admin_phones where phone = new.phone) into is_admin_phone;
  insert into public.profiles (id, phone, role, status)
  values (
    new.id,
    new.phone,
    case when is_admin_phone then 'admin'::public.app_role else 'member'::public.app_role end,
    case when is_admin_phone then 'active'::public.member_status else 'pending_kyc'::public.member_status end
  );
  if is_admin_phone then
    perform public.open_member_account(new.id);
  end if;
  return new;
end;
$$;
revoke execute on function public.handle_new_user() from public, anon, authenticated;

-- Members who were already active get their numbers now.
do $$
declare r record;
begin
  for r in select id from public.profiles where status = 'active' and member_no is null order by created_at loop
    perform public.open_member_account(r.id);
  end loop;
end $$;

-- Members can read their own account in the books; admins read all.
drop policy "admins read accounts" on public.ledger_accounts;
create policy "own account or admin" on public.ledger_accounts for select to authenticated
  using (owner_id = auth.uid() or public.is_admin());
grant select on public.ledger_accounts to authenticated;

-- ---------------------------------------------------------------- financing products
create table public.financing_products (
  code text primary key,
  name text not null,
  tagline text not null,
  structure text not null check (structure in ('murabaha', 'qard')),
  min_minor bigint not null check (min_minor > 0),
  max_minor bigint not null,
  max_instalments int not null check (max_instalments between 1 and 90),
  active boolean not null default true,
  sort int not null default 0,
  check (max_minor >= min_minor)
);

insert into public.financing_products (code, name, tagline, structure, min_minor, max_minor, max_instalments, sort) values
  ('duka_stock', 'Duka Stock', 'Stock for your shop, paid straight to your supplier', 'murabaha', 100000, 20000000, 90, 1),
  ('asset', 'Asset Finance', 'A fridge, solar kit, motorbike or tools for your business', 'murabaha', 500000, 30000000, 52, 2),
  ('qard', 'Qard Hassan', 'Interest-free help for an emergency. No profit charged', 'qard', 50000, 2000000, 12, 3);

alter table public.financing_products enable row level security;
create policy "signed-in users read products" on public.financing_products for select to authenticated using (true);
revoke insert, update, delete on public.financing_products from anon, authenticated;
grant select on public.financing_products to authenticated;

alter table public.stock_requests
  add column product_code text not null default 'duka_stock' references public.financing_products (code);
create index on public.stock_requests (product_code);

-- ---------------------------------------------------------------- one request flow for every product
drop function public.create_stock_request(text, text, text, jsonb, text);

create or replace function public.create_financing_request(
  p_product text,
  p_supplier_name text,
  p_supplier_phone text,
  p_supplier_payment text,
  p_items jsonb,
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

  -- Qard Hassan is paid to the member's own M-Pesa.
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

  insert into public.stock_requests (member_id, duka_id, product_code, supplier_name, supplier_phone, supplier_payment,
                                     items, requested_total_minor, member_note)
  values (v_uid, v_duka, p_product, trim(p_supplier_name), nullif(trim(p_supplier_phone), ''), trim(p_supplier_payment),
          p_items, v_total, nullif(trim(p_note), ''))
  returning id into v_id;

  perform public.log_stock(v_id, 'requested', jsonb_build_object('product', p_product, 'total_minor', v_total));
  return v_id;
end;
$$;

-- Offers follow each product's rules.
create or replace function public.make_stock_offer(
  p_request uuid,
  p_cost_minor bigint,
  p_markup_minor bigint,
  p_instalments int,
  p_frequency public.instalment_frequency,
  p_first_due date,
  p_valid_days int,
  p_note text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  p public.financing_products;
begin
  if not public.is_admin() then raise exception 'Only admins can make offers'; end if;
  select fp.* into p from public.stock_requests r join public.financing_products fp on fp.code = r.product_code
  where r.id = p_request and r.status = 'requested';
  if p.code is null then raise exception 'This request is not waiting for an offer'; end if;
  if p_cost_minor is null or p_cost_minor <= 0 or p_cost_minor % 100 <> 0 then
    raise exception 'Cost must be whole shillings';
  end if;
  if p_markup_minor is null or p_markup_minor < 0 or p_markup_minor % 100 <> 0 then
    raise exception 'Markup must be whole shillings';
  end if;
  if p.structure = 'qard' and p_markup_minor <> 0 then raise exception 'Qard Hassan carries no profit. Set the markup to 0'; end if;
  if p_markup_minor > p_cost_minor / 2 then raise exception 'Markup looks too high (over half the cost)'; end if;
  if p_instalments < 1 or p_instalments > p.max_instalments then
    raise exception '% allows 1 to % instalments', p.name, p.max_instalments;
  end if;
  if p_first_due is null or p_first_due <= current_date then raise exception 'First payment date must be in the future'; end if;
  if p_valid_days not between 1 and 14 then raise exception 'An offer can be open for 1 to 14 days'; end if;

  update public.stock_requests set
    cost_minor = p_cost_minor, markup_minor = p_markup_minor, instalment_count = p_instalments,
    frequency = p_frequency, first_due_date = p_first_due,
    offer_expires_at = now() + make_interval(days => p_valid_days),
    admin_note = nullif(trim(p_note), ''), offered_at = now(), status = 'offered'
  where id = p_request;

  perform public.log_stock(p_request, 'offered', jsonb_build_object(
    'cost_minor', p_cost_minor, 'markup_minor', p_markup_minor,
    'instalments', p_instalments, 'frequency', p_frequency, 'first_due', p_first_due));
end;
$$;

-- Postings now go to the member's own account instead of the shared 1200.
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
  if r.markup_minor > 0 then
    v_lines := v_lines || jsonb_build_array(jsonb_build_object('account_code', '2100', 'credit_minor', r.markup_minor));
  end if;
  perform public.post_journal_entry('stock_supplier_payment', p_request::text,
    r.ref || ': paid ' || r.supplier_name, v_lines);

  update public.stock_requests set status = 'supplier_paid', supplier_paid_at = now(),
    supplier_payment_ref = trim(p_reference)
  where id = p_request;
  perform public.log_stock(p_request, 'supplier_paid', jsonb_build_object('reference', p_reference));
end;
$$;

create or replace function public.record_stock_payment(
  p_request uuid,
  p_amount_minor bigint,
  p_reference text,
  p_method text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.stock_requests;
  v_payment uuid;
  v_outstanding bigint;
  v_profit bigint;
  v_left bigint;
  inst record;
  v_take bigint;
  v_lines jsonb;
  v_account text;
begin
  if auth.uid() is not null and not public.is_admin() then
    raise exception 'Only admins can record payments';
  end if;

  select id into v_payment from public.stock_payments where reference = p_reference;
  if v_payment is not null then return v_payment; end if;

  select * into r from public.stock_requests where id = p_request for update;
  if r.id is null or r.status not in ('supplier_paid', 'delivered') then
    raise exception 'This order is not taking payments';
  end if;
  v_outstanding := r.sale_price_minor - r.paid_minor;
  if p_amount_minor is null or p_amount_minor <= 0 then raise exception 'Amount must be more than zero'; end if;
  if p_amount_minor > v_outstanding then
    raise exception 'Payment of % is more than the % still owed', p_amount_minor, v_outstanding;
  end if;
  v_account := public.member_account_code(r.member_id);

  insert into public.stock_payments (request_id, amount_minor, method, reference, recorded_by)
  values (p_request, p_amount_minor, p_method, p_reference, auth.uid())
  returning id into v_payment;

  v_left := p_amount_minor;
  for inst in select id, amount_minor, paid_minor from public.stock_instalments
              where request_id = p_request and paid_minor < amount_minor order by seq loop
    exit when v_left = 0;
    v_take := least(v_left, inst.amount_minor - inst.paid_minor);
    update public.stock_instalments set paid_minor = paid_minor + v_take where id = inst.id;
    v_left := v_left - v_take;
  end loop;

  if p_amount_minor = v_outstanding then
    v_profit := r.markup_minor - r.profit_recognised_minor;
  else
    v_profit := (p_amount_minor * r.markup_minor) / r.sale_price_minor;
  end if;

  v_lines := jsonb_build_array(
    jsonb_build_object('account_code', case p_method when 'mpesa' then '1000' when 'bank' then '1100' else '1300' end,
                       'debit_minor', p_amount_minor),
    jsonb_build_object('account_code', v_account, 'credit_minor', p_amount_minor)
  );
  if v_profit > 0 then
    v_lines := v_lines || jsonb_build_array(
      jsonb_build_object('account_code', '2100', 'debit_minor', v_profit),
      jsonb_build_object('account_code', '4000', 'credit_minor', v_profit));
  end if;
  perform public.post_journal_entry('stock_payment', v_payment::text,
    r.ref || ': payment ' || p_reference, v_lines);

  update public.stock_requests set
    paid_minor = paid_minor + p_amount_minor,
    profit_recognised_minor = profit_recognised_minor + v_profit,
    status = case when p_amount_minor = v_outstanding then 'completed'::public.stock_status else status end,
    completed_at = case when p_amount_minor = v_outstanding then now() else completed_at end
  where id = p_request;

  perform public.log_stock(p_request, 'payment', jsonb_build_object(
    'reference', p_reference, 'amount_minor', p_amount_minor, 'method', p_method));
  return v_payment;
end;
$$;

update public.ledger_accounts set name = 'Member accounts (parent)' where code = '1200';
insert into public.ledger_accounts (code, name, type) values ('1300', 'Cash on hand', 'asset') on conflict (code) do nothing;

-- ---------------------------------------------------------------- member activity (statement)
create view public.member_activity
with (security_invoker = true) as
  select r.member_id, r.id as request_id, r.ref, r.product_code, r.supplier_paid_at as at,
         'financed'::text as kind, r.supplier_name as counterparty, r.sale_price_minor as amount_minor
  from public.stock_requests r
  where r.supplier_paid_at is not null
  union all
  select r.member_id, r.id, r.ref, r.product_code, p.received_at,
         'payment', p.method || ' ' || p.reference, p.amount_minor
  from public.stock_payments p join public.stock_requests r on r.id = p.request_id;
grant select on public.member_activity to authenticated;

do $$
begin
  execute 'revoke execute on function public.create_financing_request(text, text, text, text, jsonb, text) from public, anon';
  execute 'grant execute on function public.create_financing_request(text, text, text, text, jsonb, text) to authenticated';
end $$;
