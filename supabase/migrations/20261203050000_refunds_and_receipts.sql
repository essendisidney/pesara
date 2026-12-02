-- 1. Cancel and refund: an order that falls through before Pesara pays the supplier.
--    The deposit always goes back (it is the member's money until the stock is bought). The processing
--    fee goes back when Pesara cancels, and is kept when the member changes her mind, unless finance
--    chooses to refund it. Registration is never part of a refund: the membership stays.
-- 2. Order receipts by SMS: every payment on an order gets a receipt with what is paid, what is left and
--    the next payment, and a thank-you when the order is fully paid.

create table public.order_refunds (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null unique references public.stock_requests (id),
  reason text not null check (reason in ('pesara', 'member')),
  deposit_minor bigint not null default 0 check (deposit_minor >= 0),
  fee_minor bigint not null default 0 check (fee_minor >= 0),
  reference text,
  paid_from text check (paid_from in ('kcb', 'staff')),
  note text,
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now()
);
create index order_refunds_created_by on public.order_refunds (created_by);
alter table public.order_refunds enable row level security;
revoke all on public.order_refunds from anon;
create policy "own or staff read" on public.order_refunds for select to authenticated
  using ((select public.is_admin()) or (select public.is_operations())
         or exists (select 1 from public.stock_requests s where s.id = request_id and s.member_id = (select auth.uid())));

create or replace function public.cancel_order_refund(
  p_request uuid, p_reason text, p_refund_fee boolean, p_reference text, p_paid_from text, p_note text
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.stock_requests;
  f public.member_fees;
  v_deposit bigint := 0;
  v_fee bigint := 0;
  v_total bigint;
  v_lines jsonb;
  v_phone text;
  v_msg text;
begin
  if not public.is_admin() then raise exception 'Only finance can cancel and refund an order'; end if;
  if p_reason not in ('pesara', 'member') then raise exception 'Choose who cancelled the order'; end if;
  select * into r from public.stock_requests where id = p_request for update;
  if r.id is null then raise exception 'Order not found'; end if;
  perform public.assert_not_own(r.member_id);
  if r.status not in ('requested', 'offered', 'accepted') then
    raise exception 'Only an order that has not been paid out can be cancelled here';
  end if;

  select * into f from public.member_fees where request_id = r.id and kind = 'upfront' for update;
  if f.id is not null and f.status = 'paid' then
    v_deposit := coalesce(r.deposit_minor, 0);
    v_fee := case when coalesce(p_refund_fee, p_reason = 'pesara') then coalesce(r.processing_fee_minor, 0) else 0 end;
  end if;
  v_total := v_deposit + v_fee;

  if v_total > 0 then
    if length(trim(coalesce(p_reference, ''))) < 6 then raise exception 'Enter the M-Pesa or bank code of the refund'; end if;
    if p_paid_from not in ('kcb', 'staff') then raise exception 'Choose where the refund was paid from'; end if;
    v_lines := '[]'::jsonb;
    if v_deposit > 0 then v_lines := v_lines || jsonb_build_array(jsonb_build_object('account_code', '2200', 'debit_minor', v_deposit)); end if;
    if v_fee > 0 then v_lines := v_lines || jsonb_build_array(jsonb_build_object('account_code', '4100', 'debit_minor', v_fee)); end if;
    v_lines := v_lines || jsonb_build_array(jsonb_build_object('account_code', case p_paid_from when 'kcb' then '1100' else '2400' end, 'credit_minor', v_total));
    perform public.post_journal_entry('order_refund', r.id::text, r.ref || ': deposit refunded on cancellation', v_lines);
  end if;

  -- An upfront payment that was never made is no longer owed.
  if f.id is not null and f.status = 'due' then
    update public.member_fees set status = 'waived' where id = f.id;
  end if;

  insert into public.order_refunds (request_id, reason, deposit_minor, fee_minor, reference, paid_from, note, created_by)
  values (r.id, p_reason, v_deposit, v_fee, nullif(upper(trim(coalesce(p_reference, ''))), ''), case when v_total > 0 then p_paid_from end,
          nullif(trim(coalesce(p_note, '')), ''), auth.uid());
  update public.stock_requests set status = 'cancelled' where id = r.id;
  perform public.log_stock(r.id, 'cancelled_refunded', jsonb_build_object('reason', p_reason, 'deposit_minor', v_deposit, 'fee_minor', v_fee, 'reference', p_reference));

  select phone into v_phone from public.profiles where id = r.member_id;
  if v_phone is not null then
    v_msg := 'Pesara: your order ' || r.ref || ' has been cancelled'
      || case when p_reason = 'member' then ' as you asked.' else '. We are sorry it did not go ahead.' end
      || case when v_total > 0 then ' We have sent ' || public.ksh(v_total) || ' back to you'
           || case when v_fee > 0 and v_deposit > 0 then ' (deposit and processing fee)' when v_deposit > 0 then ' (your deposit)' else '' end
           || ', ref ' || upper(trim(p_reference)) || '.'
           || case when v_fee = 0 and coalesce(r.processing_fee_minor, 0) > 0 and f.status = 'paid'
                   then ' The processing fee of ' || public.ksh(r.processing_fee_minor) || ' is kept, as in the offer.' else '' end
         else '' end
      || ' Questions? Call 0722 210 711.';
    insert into public.sms_outbox (phone, message, source_type, source_id) values (v_phone, v_msg, 'order_refund', r.id::text);
  end if;
  return jsonb_build_object('deposit_minor', v_deposit, 'fee_minor', v_fee, 'total_minor', v_total);
end;
$$;
revoke execute on function public.cancel_order_refund(uuid, text, boolean, text, text, text) from public, anon;
grant execute on function public.cancel_order_refund(uuid, text, boolean, text, text, text) to authenticated;

-- Receipts. The order's paid amount changes once per payment, whatever the route (app, Paybill
-- matching, officer collection or finance by hand), so one trigger covers them all.
create or replace function public.on_order_paid_sms()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_phone text;
  v_amount bigint := new.paid_minor - old.paid_minor;
  v_ref text;
  v_left bigint := greatest(coalesce(new.sale_price_minor, 0) - new.paid_minor, 0);
  n record;
  v_msg text;
begin
  if v_amount <= 0 then return new; end if;
  select phone into v_phone from public.profiles where id = new.member_id;
  if v_phone is null then return new; end if;
  select reference into v_ref from public.stock_payments where request_id = new.id order by received_at desc, id desc limit 1;
  v_msg := 'Pesara: we have received ' || public.ksh(v_amount) || ' for order ' || new.ref
    || coalesce(' (ref ' || v_ref || ')', '') || '.';
  if v_left = 0 then
    v_msg := v_msg || ' Your order is fully paid. Hongera, and asante for paying with Pesara!';
  else
    select greatest(amount_minor - paid_minor, 0) as due, due_date into n from public.stock_instalments
      where request_id = new.id and paid_minor < amount_minor order by seq limit 1;
    v_msg := v_msg || ' Paid ' || public.ksh(new.paid_minor) || ' of ' || public.ksh(new.sale_price_minor)
      || ', ' || public.ksh(v_left) || ' left.'
      || case when n.due is not null then ' Next: ' || public.ksh(n.due) || ' by ' || to_char(n.due_date, 'FMDD Mon') || '.' else '' end
      || ' Asante.';
  end if;
  insert into public.sms_outbox (phone, message, source_type, source_id)
  values (v_phone, v_msg, 'order_receipt', new.id::text || ':' || new.paid_minor::text);
  return new;
end;
$$;
revoke execute on function public.on_order_paid_sms() from public, anon, authenticated;
create trigger stock_requests_paid_sms after update of paid_minor on public.stock_requests
  for each row execute function public.on_order_paid_sms();

-- The order receipt now covers payments on orders, so the claim message only goes out for fees,
-- and an officer collection's message lists only the fees and savings, with their real names.
create or replace function public.on_claim_confirmed_sms()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_phone text;
begin
  if new.status <> 'confirmed' or old.status = 'confirmed' then return new; end if;
  if new.request_id is not null then return new; end if;
  select phone into v_phone from public.profiles where id = new.member_id;
  if v_phone is not null then
    insert into public.sms_outbox (phone, message, source_type, source_id)
    values (v_phone, 'Pesara: we have received your payment of ' || public.ksh(new.amount_minor) || ' (ref ' || new.mpesa_ref || '). Asante.',
      'payment_claim', new.id::text);
  end if;
  return new;
end;
$$;

create or replace function public.on_remittance_confirmed_sms()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  m record;
  v_officer_phone text;
  v_saved bigint;
begin
  if new.status <> 'confirmed' or old.status = 'confirmed' then return new; end if;

  for m in
    select coalesce(p.phone, l.member_phone) as phone, l.member_id, l.member_phone,
           coalesce(p.full_name, l.member_name) as name,
           sum(l.amount_minor) as total,
           string_agg(case l.item when 'registration' then 'registration ' when 'passbook' then 'Passbook '
                        when 'maintenance' then 'monthly fee ' when 'savings' then 'savings ' else l.item || ' ' end
                      || public.ksh(l.amount_minor), ', ' order by l.id) as items
    from public.remittance_lines l left join public.profiles p on p.id = l.member_id
    where l.remittance_id = new.id and l.item <> 'repayment'
    group by 1, 2, 3, 4
  loop
    continue when m.phone is null;
    v_saved := case when m.member_id is not null
      then (select coalesce(sum(amount_minor), 0) from public.savings_deposits where member_id = m.member_id)
      else (select coalesce(sum(x.amount_minor), 0) from public.remittance_lines x join public.remittances r on r.id = x.remittance_id
            where x.member_id is null and x.member_phone = m.member_phone and x.item = 'savings' and r.status = 'confirmed') end;
    insert into public.sms_outbox (phone, message, source_type, source_id)
    values (m.phone,
      'Pesara: we have received ' || public.ksh(m.total) || ' for ' || coalesce(split_part(m.name, ' ', 1), 'you') || ' (' || m.items || '). '
      || 'Ref ' || new.mpesa_ref || '.' || case when v_saved > 0 then ' Savings now ' || public.ksh(v_saved) || '.' else '' end
      || ' Questions? Talk to your field officer.',
      'remittance', new.id::text);
  end loop;

  v_officer_phone := coalesce((select phone from public.profiles where id = new.officer_id), new.officer_phone);
  if v_officer_phone is not null then
    insert into public.sms_outbox (phone, message, source_type, source_id)
    values (v_officer_phone,
      'Pesara: your collection of ' || public.ksh(new.amount_minor) || ' (ref ' || new.mpesa_ref || ') is confirmed. Asante.',
      'remittance', new.id::text);
  end if;
  return new;
end;
$$;

-- The member's statement shows refunds too.
create or replace view public.member_activity with (security_invoker = true) as
 SELECT r.member_id, r.id AS request_id, r.ref, r.product_code, r.supplier_paid_at AS at, 'financed'::text AS kind,
    r.supplier_name AS counterparty, r.sale_price_minor AS amount_minor
   FROM public.stock_requests r
  WHERE r.supplier_paid_at IS NOT NULL
UNION ALL
 SELECT r.member_id, r.id, r.ref, r.product_code, p.received_at, 'payment'::text,
    (p.method || ' '::text) || p.reference, p.amount_minor
   FROM public.stock_payments p
     JOIN public.stock_requests r ON r.id = p.request_id
UNION ALL
 SELECT f.member_id, f.request_id,
    COALESCE(r.ref, CASE f.kind WHEN 'passbook'::text THEN 'Passbook'::text ELSE 'Registration'::text END),
    r.product_code, f.paid_at, 'fee'::text, f.kind, f.amount_minor
   FROM public.member_fees f
     LEFT JOIN public.stock_requests r ON r.id = f.request_id
  WHERE f.status = 'paid'::text
UNION ALL
 SELECT s.member_id, NULL::uuid, 'Savings'::text, NULL::text, s.created_at, 'savings'::text, s.reference, s.amount_minor
   FROM public.savings_deposits s
UNION ALL
 SELECT r.member_id, r.id, r.ref, r.product_code, x.created_at, 'refund'::text,
    coalesce(x.reference, ''), x.deposit_minor + x.fee_minor
   FROM public.order_refunds x
     JOIN public.stock_requests r ON r.id = x.request_id
  WHERE x.deposit_minor + x.fee_minor > 0;
