-- Step 4: duka stock (murabaha). Pesara buys stock from the member's supplier and sells it
-- to the member at cost plus a fixed markup agreed upfront, paid in instalments.
-- No interest and no late penalties: the price never changes after acceptance.

insert into public.ledger_accounts (code, name, type) values
  ('2100', 'Deferred stock profit', 'liability')
on conflict (code) do nothing;

create type public.stock_status as enum (
  'requested', 'offered', 'accepted', 'supplier_paid', 'delivered',
  'completed', 'declined', 'rejected', 'cancelled', 'expired'
);
create type public.instalment_frequency as enum ('daily', 'weekly', 'monthly');

create table public.stock_requests (
  id uuid primary key default gen_random_uuid(),
  ref text not null unique default ('ST-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))),
  member_id uuid not null references public.profiles (id),
  duka_id uuid not null references public.dukas (id),
  supplier_name text not null,
  supplier_phone text,
  supplier_payment text not null,
  items jsonb not null,
  requested_total_minor bigint not null check (requested_total_minor > 0),
  member_note text,
  status public.stock_status not null default 'requested',
  -- Offer, fixed once accepted
  cost_minor bigint check (cost_minor > 0 and cost_minor % 100 = 0),
  markup_minor bigint check (markup_minor >= 0 and markup_minor % 100 = 0),
  sale_price_minor bigint generated always as (cost_minor + markup_minor) stored,
  instalment_count int check (instalment_count between 1 and 90),
  frequency public.instalment_frequency,
  first_due_date date,
  offer_expires_at timestamptz,
  admin_note text,
  -- Progress
  paid_minor bigint not null default 0,
  profit_recognised_minor bigint not null default 0,
  supplier_payment_ref text,
  offered_at timestamptz,
  accepted_at timestamptz,
  supplier_paid_at timestamptz,
  delivered_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (paid_minor >= 0 and (sale_price_minor is null or paid_minor <= sale_price_minor))
);

create index on public.stock_requests (member_id);
create index on public.stock_requests (status);
create trigger stock_requests_touch before update on public.stock_requests
  for each row execute function public.touch_updated_at();

create table public.stock_instalments (
  id bigint generated always as identity primary key,
  request_id uuid not null references public.stock_requests (id),
  seq int not null,
  due_date date not null,
  amount_minor bigint not null check (amount_minor > 0),
  paid_minor bigint not null default 0 check (paid_minor >= 0),
  check (paid_minor <= amount_minor),
  unique (request_id, seq)
);

create table public.stock_payments (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.stock_requests (id),
  amount_minor bigint not null check (amount_minor > 0),
  method text not null check (method in ('mpesa', 'bank', 'cash')),
  reference text not null unique,
  recorded_by uuid references public.profiles (id),
  received_at timestamptz not null default now()
);

alter table public.stock_requests enable row level security;
alter table public.stock_instalments enable row level security;
alter table public.stock_payments enable row level security;

create policy "own or admin" on public.stock_requests for select to authenticated
  using (member_id = auth.uid() or public.is_admin());
create policy "own or admin" on public.stock_instalments for select to authenticated
  using (exists (select 1 from public.stock_requests r where r.id = request_id and (r.member_id = auth.uid() or public.is_admin())));
create policy "own or admin" on public.stock_payments for select to authenticated
  using (exists (select 1 from public.stock_requests r where r.id = request_id and (r.member_id = auth.uid() or public.is_admin())));

revoke insert, update, delete on public.stock_requests, public.stock_instalments, public.stock_payments from anon, authenticated;
grant select on public.stock_requests, public.stock_instalments, public.stock_payments to authenticated;

create trigger stock_payments_append_only before update or delete on public.stock_payments
  for each row execute function public.block_ledger_changes();

create or replace function public.log_stock(p_request uuid, p_action text, p_details jsonb)
returns void language sql security definer set search_path = '' as $$
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'stock.' || p_action, 'stock_request', p_request::text, p_details);
$$;
revoke execute on function public.log_stock(uuid, text, jsonb) from public, anon, authenticated;

-- ---------------------------------------------------------------- member: request stock
create or replace function public.create_stock_request(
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
  v_duka uuid;
  v_total bigint := 0;
  v_item jsonb;
  v_id uuid;
begin
  if not exists (select 1 from public.profiles where id = v_uid and status = 'active') then
    raise exception 'Your account must be approved before you can request stock';
  end if;
  select id into v_duka from public.dukas where owner_id = v_uid;
  if v_duka is null then raise exception 'Add your duka details first'; end if;
  if exists (select 1 from public.stock_requests where member_id = v_uid
             and status in ('requested', 'offered', 'accepted', 'supplier_paid', 'delivered')) then
    raise exception 'You already have an open stock order. Finish it before starting another';
  end if;
  if length(trim(coalesce(p_supplier_name, ''))) < 2 then raise exception 'Enter the supplier name'; end if;
  if length(trim(coalesce(p_supplier_payment, ''))) < 3 then
    raise exception 'Enter how the supplier is paid (till, paybill and account, or phone)';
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

  if v_total < 100000 then raise exception 'The smallest stock order is KSh 1,000'; end if;
  if v_total > 20000000 then raise exception 'The largest stock order for now is KSh 200,000'; end if;

  insert into public.stock_requests (member_id, duka_id, supplier_name, supplier_phone, supplier_payment, items,
                                     requested_total_minor, member_note)
  values (v_uid, v_duka, trim(p_supplier_name), nullif(trim(p_supplier_phone), ''), trim(p_supplier_payment), p_items,
          v_total, nullif(trim(p_note), ''))
  returning id into v_id;

  perform public.log_stock(v_id, 'requested', jsonb_build_object('total_minor', v_total));
  return v_id;
end;
$$;

-- ---------------------------------------------------------------- admin: offer or reject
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
begin
  if not public.is_admin() then raise exception 'Only admins can make offers'; end if;
  if not exists (select 1 from public.stock_requests where id = p_request and status = 'requested') then
    raise exception 'This request is not waiting for an offer';
  end if;
  if p_cost_minor is null or p_cost_minor <= 0 or p_cost_minor % 100 <> 0 then
    raise exception 'Cost must be whole shillings';
  end if;
  if p_markup_minor is null or p_markup_minor < 0 or p_markup_minor % 100 <> 0 then
    raise exception 'Markup must be whole shillings';
  end if;
  if p_markup_minor > p_cost_minor / 2 then raise exception 'Markup looks too high (over half the cost)'; end if;
  if p_instalments not between 1 and 90 then raise exception 'Instalments must be between 1 and 90'; end if;
  if p_first_due is null or p_first_due <= current_date then raise exception 'First payment date must be in the future'; end if;
  if p_valid_days not between 1 and 14 then raise exception 'An offer can be open for 1 to 14 days'; end if;

  update public.stock_requests set
    cost_minor = p_cost_minor,
    markup_minor = p_markup_minor,
    instalment_count = p_instalments,
    frequency = p_frequency,
    first_due_date = p_first_due,
    offer_expires_at = now() + make_interval(days => p_valid_days),
    admin_note = nullif(trim(p_note), ''),
    offered_at = now(),
    status = 'offered'
  where id = p_request;

  perform public.log_stock(p_request, 'offered', jsonb_build_object(
    'cost_minor', p_cost_minor, 'markup_minor', p_markup_minor,
    'instalments', p_instalments, 'frequency', p_frequency, 'first_due', p_first_due));
end;
$$;

create or replace function public.reject_stock_request(p_request uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'Only admins can reject requests'; end if;
  if length(trim(coalesce(p_reason, ''))) < 5 then raise exception 'Tell the member why'; end if;
  update public.stock_requests set status = 'rejected', admin_note = trim(p_reason)
  where id = p_request and status in ('requested', 'offered');
  if not found then raise exception 'This request can no longer be rejected'; end if;
  perform public.log_stock(p_request, 'rejected', jsonb_build_object('reason', p_reason));
end;
$$;

-- ---------------------------------------------------------------- member: cancel, accept or decline
create or replace function public.cancel_stock_request(p_request uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.stock_requests set status = 'cancelled'
  where id = p_request and member_id = auth.uid() and status = 'requested';
  if not found then raise exception 'This request can no longer be cancelled'; end if;
  perform public.log_stock(p_request, 'cancelled', '{}');
end;
$$;

create or replace function public.respond_to_stock_offer(p_request uuid, p_accept boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.stock_requests;
  v_base bigint;
  v_step interval;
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

  -- Whole-shilling instalments; the last one takes any remainder.
  v_base := (r.sale_price_minor / 100 / r.instalment_count) * 100;
  v_step := case r.frequency when 'daily' then interval '1 day' when 'weekly' then interval '7 days' else interval '1 month' end;
  for i in 1..r.instalment_count loop
    insert into public.stock_instalments (request_id, seq, due_date, amount_minor)
    values (
      p_request, i, (r.first_due_date + (i - 1) * v_step)::date,
      case when i = r.instalment_count then r.sale_price_minor - v_base * (r.instalment_count - 1) else v_base end
    );
  end loop;

  update public.stock_requests set status = 'accepted', accepted_at = now() where id = p_request;
  perform public.log_stock(p_request, 'accepted', jsonb_build_object('sale_price_minor', r.sale_price_minor));
end;
$$;

-- ---------------------------------------------------------------- admin: pay supplier, delivery
create or replace function public.mark_supplier_paid(p_request uuid, p_reference text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.stock_requests;
  v_lines jsonb;
begin
  if not public.is_admin() then raise exception 'Only admins can record supplier payments'; end if;
  if length(trim(coalesce(p_reference, ''))) < 4 then raise exception 'Enter the payment reference'; end if;
  select * into r from public.stock_requests where id = p_request for update;
  if r.id is null or r.status <> 'accepted' then raise exception 'Supplier can only be paid after the member accepts'; end if;

  -- Pesara pays cost to the supplier and the member now owes the agreed sale price.
  v_lines := jsonb_build_array(
    jsonb_build_object('account_code', '1200', 'debit_minor', r.sale_price_minor),
    jsonb_build_object('account_code', '1100', 'credit_minor', r.cost_minor)
  );
  if r.markup_minor > 0 then
    v_lines := v_lines || jsonb_build_array(jsonb_build_object('account_code', '2100', 'credit_minor', r.markup_minor));
  end if;
  perform public.post_journal_entry('stock_supplier_payment', p_request::text,
    'Stock bought for ' || r.ref || ' from ' || r.supplier_name, v_lines);

  update public.stock_requests set status = 'supplier_paid', supplier_paid_at = now(),
    supplier_payment_ref = trim(p_reference)
  where id = p_request;
  perform public.log_stock(p_request, 'supplier_paid', jsonb_build_object('reference', p_reference));
end;
$$;

-- The member (or an admin) confirms the stock arrived.
create or replace function public.confirm_stock_delivered(p_request uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.stock_requests set status = 'delivered', delivered_at = now()
  where id = p_request and status = 'supplier_paid' and (member_id = auth.uid() or public.is_admin());
  if not found then raise exception 'This order is not waiting for delivery'; end if;
  perform public.log_stock(p_request, 'delivered', '{}');
end;
$$;

-- ---------------------------------------------------------------- payments in
-- Called by admins (cash/bank) or by the M-Pesa callback with the service key.
-- Safe to retry: the same reference is only ever recorded once.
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

  insert into public.stock_payments (request_id, amount_minor, method, reference, recorded_by)
  values (p_request, p_amount_minor, p_method, p_reference, auth.uid())
  returning id into v_payment;

  -- Pay instalments oldest first.
  v_left := p_amount_minor;
  for inst in select id, amount_minor, paid_minor from public.stock_instalments
              where request_id = p_request and paid_minor < amount_minor order by seq loop
    exit when v_left = 0;
    v_take := least(v_left, inst.amount_minor - inst.paid_minor);
    update public.stock_instalments set paid_minor = paid_minor + v_take where id = inst.id;
    v_left := v_left - v_take;
  end loop;

  -- Profit is earned in proportion to what is paid; the final payment takes the remainder.
  if p_amount_minor = v_outstanding then
    v_profit := r.markup_minor - r.profit_recognised_minor;
  else
    v_profit := (p_amount_minor * r.markup_minor) / r.sale_price_minor;
  end if;

  v_lines := jsonb_build_array(
    jsonb_build_object('account_code', '1000', 'debit_minor', p_amount_minor),
    jsonb_build_object('account_code', '1200', 'credit_minor', p_amount_minor)
  );
  if v_profit > 0 then
    v_lines := v_lines || jsonb_build_array(
      jsonb_build_object('account_code', '2100', 'debit_minor', v_profit),
      jsonb_build_object('account_code', '4000', 'credit_minor', v_profit));
  end if;
  perform public.post_journal_entry('stock_payment', v_payment::text,
    'Payment ' || p_reference || ' for ' || r.ref, v_lines);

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

do $$
declare f text;
begin
  foreach f in array array[
    'public.create_stock_request(text, text, text, jsonb, text)',
    'public.make_stock_offer(uuid, bigint, bigint, int, public.instalment_frequency, date, int, text)',
    'public.reject_stock_request(uuid, text)',
    'public.cancel_stock_request(uuid)',
    'public.respond_to_stock_offer(uuid, boolean)',
    'public.mark_supplier_paid(uuid, text)',
    'public.confirm_stock_delivered(uuid)',
    'public.record_stock_payment(uuid, bigint, text, text)'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
