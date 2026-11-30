-- A member's savings stay hers. While a Duka Stock order is open, the part that secures it
-- (order cost ÷ savings multiple, e.g. KSh 3,000 for KSh 15,000) is locked. Anything above that,
-- and everything once the order is paid off, she can:
--   A. withdraw to M-Pesa (finance pays it out from KCB),
--   B. keep saving (her next limit grows),
--   C. use to pay an order's upfront (deposit and processing fee).
-- If she defaults, finance can apply her savings to what she still owes, and never more.

-- Savings movements: deposits are positive, money taken out is negative.
alter table public.savings_deposits drop constraint savings_deposits_amount_minor_check;
alter table public.savings_deposits add constraint savings_deposits_amount_minor_check
  check (amount_minor <> 0 and amount_minor % 100 = 0);
alter table public.savings_deposits add column kind text not null default 'deposit'
  check (kind in ('deposit', 'withdrawal', 'upfront', 'applied_to_debt'));
alter table public.savings_deposits add constraint savings_deposits_sign
  check ((kind = 'deposit') = (amount_minor > 0));

alter table public.stock_payments drop constraint stock_payments_method_check;
alter table public.stock_payments add constraint stock_payments_method_check check (method in ('mpesa', 'bank', 'cash', 'savings'));
alter table public.member_fees drop constraint member_fees_method_check;
alter table public.member_fees add constraint member_fees_method_check check (method in ('mpesa', 'bank', 'cash', 'savings'));

-- An internal posting function for movements of a member's own savings that an officer or the
-- member may start (no cash moves). Not callable from the app; only from trusted functions.
do $$
declare d text;
begin
  d := pg_get_functiondef('public.post_journal_entry(text,text,text,jsonb)'::regprocedure);
  d := replace(d, 'public.post_journal_entry(', 'public.post_journal_internal(');
  d := replace(d, $a$  if auth.uid() is not null and not public.is_admin() then
    raise exception 'Only admins can post to the ledger';
  end if;$a$, '');
  if position('Only admins can post' in d) > 0 or position('post_journal_internal' in d) = 0 then raise exception 'post_journal_internal build failed'; end if;
  execute d;
end $$;
revoke execute on function public.post_journal_internal(text, text, text, jsonb) from public, anon, authenticated;

-- Paying from savings debits 2300 (member savings held) instead of a cash account.
do $$
declare d text;
begin
  d := pg_get_functiondef('public.record_stock_payment(uuid,bigint,text,text)'::regprocedure);
  d := replace(d, $a$case p_method when 'mpesa' then '1000' when 'bank' then '1100' else '1300' end$a$,
                  $b$case p_method when 'mpesa' then '1000' when 'bank' then '1100' when 'savings' then '2300' else '1300' end$b$);
  if position('''savings'' then ''2300''' in d) = 0 then raise exception 'record_stock_payment patch failed'; end if;
  execute d;
end $$;

create or replace function public.savings_position(p_member uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_balance bigint;
  v_locked bigint;
begin
  if not (public.is_officer() or auth.uid() = p_member or auth.uid() is null) then raise exception 'Not allowed'; end if;
  v_balance := coalesce((select sum(amount_minor) from public.savings_deposits where member_id = p_member), 0);
  v_locked := coalesce((
    select sum(ceil(r.cost_minor / p.savings_multiple / 100.0) * 100)
    from public.stock_requests r join public.financing_products p on p.code = r.product_code
    where r.member_id = p_member and r.cost_minor is not null and p.savings_multiple > 0
      and r.status in ('offered', 'accepted', 'supplier_paid', 'delivered')), 0);
  return jsonb_build_object('balance_minor', v_balance, 'locked_minor', least(v_locked, v_balance),
    'available_minor', greatest(v_balance - v_locked, 0),
    'pending_withdrawal_minor', coalesce((select sum(amount_minor) from public.savings_withdrawals
                                          where member_id = p_member and status = 'requested'), 0));
end;
$$;

create table public.savings_withdrawals (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.profiles (id),
  amount_minor bigint not null check (amount_minor > 0 and amount_minor % 100 = 0),
  status text not null default 'requested' check (status in ('requested', 'paid', 'rejected')),
  requested_by uuid not null references public.profiles (id),
  requested_at timestamptz not null default now(),
  decided_by uuid references public.profiles (id),
  decided_at timestamptz,
  payout_ref text unique,
  note text
);
create index on public.savings_withdrawals (status) where status = 'requested';
alter table public.savings_withdrawals enable row level security;
create policy "own or staff read" on public.savings_withdrawals for select to authenticated
  using (member_id = auth.uid() or public.is_staff());
revoke all on public.savings_withdrawals from anon, authenticated;
grant select on public.savings_withdrawals to authenticated;

-- savings_position reads savings_withdrawals, so grant after the table exists.
revoke execute on function public.savings_position(uuid) from public, anon;
grant execute on function public.savings_position(uuid) to authenticated;

-- Option A: the member (or her officer, with her) asks to withdraw.
create or replace function public.request_savings_withdrawal(p_member uuid, p_amount_minor bigint)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_member uuid := coalesce(p_member, auth.uid());
  pos jsonb;
  v_id uuid;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  if v_member <> auth.uid() and not public.is_officer() then raise exception 'Not allowed'; end if;
  if p_amount_minor is null or p_amount_minor <= 0 or p_amount_minor % 100 <> 0 then raise exception 'Enter the amount in whole shillings'; end if;
  pos := public.savings_position(v_member);
  if p_amount_minor > (pos->>'available_minor')::bigint - (pos->>'pending_withdrawal_minor')::bigint then
    raise exception 'Only KSh % can be withdrawn now. KSh % is held as security for the open order',
      to_char(greatest((pos->>'available_minor')::bigint - (pos->>'pending_withdrawal_minor')::bigint, 0) / 100, 'FM999,999,999'),
      to_char((pos->>'locked_minor')::bigint / 100, 'FM999,999,999');
  end if;
  insert into public.savings_withdrawals (member_id, amount_minor, requested_by)
  values (v_member, p_amount_minor, auth.uid()) returning id into v_id;
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'savings.withdrawal_requested', 'savings_withdrawal', v_id::text, jsonb_build_object('amount_minor', p_amount_minor));
  return v_id;
end;
$$;
revoke execute on function public.request_savings_withdrawal(uuid, bigint) from public, anon;
grant execute on function public.request_savings_withdrawal(uuid, bigint) to authenticated;

-- Finance sends the money from KCB to the member's M-Pesa, then records it here.
create or replace function public.decide_savings_withdrawal(p_id uuid, p_pay boolean, p_ref text, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  w public.savings_withdrawals;
  pos jsonb;
  v_phone text;
begin
  if not public.is_admin() then raise exception 'Only finance can pay out savings'; end if;
  select * into w from public.savings_withdrawals where id = p_id for update;
  if w.id is null or w.status <> 'requested' then raise exception 'This withdrawal is not waiting'; end if;
  perform public.assert_not_own(w.member_id);
  if w.requested_by = auth.uid() and not public.is_owner() then raise exception 'You asked for this withdrawal, so another admin must pay it'; end if;
  if not p_pay then
    if length(trim(coalesce(p_note, ''))) < 3 then raise exception 'Say why'; end if;
    update public.savings_withdrawals set status = 'rejected', decided_by = auth.uid(), decided_at = now(), note = trim(p_note) where id = p_id;
    return;
  end if;
  if length(trim(coalesce(p_ref, ''))) < 4 then raise exception 'Enter the KCB or M-Pesa reference of the payout'; end if;
  pos := public.savings_position(w.member_id);
  if w.amount_minor > (pos->>'available_minor')::bigint then raise exception 'Savings no longer cover this withdrawal'; end if;

  insert into public.savings_deposits (member_id, amount_minor, reference, kind, recorded_by)
  values (w.member_id, -w.amount_minor, upper(trim(p_ref)), 'withdrawal', auth.uid());
  perform public.post_journal_entry('savings_withdrawal', w.id::text, 'Savings paid out ' || upper(trim(p_ref)), jsonb_build_array(
    jsonb_build_object('account_code', '2300', 'debit_minor', w.amount_minor),
    jsonb_build_object('account_code', '1100', 'credit_minor', w.amount_minor)));
  update public.savings_withdrawals set status = 'paid', decided_by = auth.uid(), decided_at = now(), payout_ref = upper(trim(p_ref))
  where id = p_id;
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'savings.withdrawal_paid', 'savings_withdrawal', w.id::text, jsonb_build_object('amount_minor', w.amount_minor, 'ref', p_ref));

  select phone into v_phone from public.profiles where id = w.member_id;
  insert into public.sms_outbox (phone, message, source_type, source_id)
  values (v_phone, 'Pesara: ' || public.ksh(w.amount_minor) || ' of your savings has been sent to you (ref ' || upper(trim(p_ref))
    || '). Savings left: ' || public.ksh((pos->>'balance_minor')::bigint - w.amount_minor) || '.', 'savings_withdrawal', w.id::text);
end;
$$;
revoke execute on function public.decide_savings_withdrawal(uuid, boolean, text, text) from public, anon;
grant execute on function public.decide_savings_withdrawal(uuid, boolean, text, text) to authenticated;

-- Option C: pay an order's upfront (deposit and processing fee) from savings above the security.
create or replace function public.pay_upfront_from_savings(p_fee uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  f public.member_fees;
  pos jsonb;
  v_lines jsonb;
  v_ref text;
  v_phone text;
begin
  select * into f from public.member_fees where id = p_fee for update;
  if f.id is null or f.kind <> 'upfront' or f.status <> 'due' then raise exception 'This upfront payment is not waiting'; end if;
  if not (f.member_id = auth.uid() or (public.is_officer() and f.member_id <> auth.uid())) then raise exception 'Not allowed'; end if;
  if exists (select 1 from public.payment_claims where fee_id = p_fee and status = 'pending') then
    raise exception 'An M-Pesa payment for this is already waiting to be checked';
  end if;
  pos := public.savings_position(f.member_id);
  if f.amount_minor > (pos->>'available_minor')::bigint - (pos->>'pending_withdrawal_minor')::bigint then
    raise exception 'Savings above the KSh % security are KSh %, not enough for the KSh % upfront',
      to_char((pos->>'locked_minor')::bigint / 100, 'FM999,999,999'),
      to_char(greatest((pos->>'available_minor')::bigint - (pos->>'pending_withdrawal_minor')::bigint, 0) / 100, 'FM999,999,999'),
      to_char(f.amount_minor / 100, 'FM999,999,999');
  end if;
  v_ref := 'SAV' || upper(substr(replace(f.id::text, '-', ''), 1, 7));

  select jsonb_build_array(jsonb_build_object('account_code', '2300', 'debit_minor', f.amount_minor))
         || jsonb_agg(jsonb_build_object('account_code', b->>'account_code', 'credit_minor', (b->>'amount_minor')::bigint))
  into v_lines from jsonb_array_elements(f.breakdown) b;
  perform public.post_journal_internal('fee_payment', f.id::text, 'Upfront paid from savings ' || v_ref, v_lines);

  insert into public.savings_deposits (member_id, amount_minor, reference, kind, recorded_by)
  values (f.member_id, -f.amount_minor, v_ref, 'upfront', auth.uid());
  update public.member_fees set status = 'paid', method = 'savings', reference = v_ref, paid_at = now() where id = f.id;
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'fee.paid_from_savings', 'member_fee', f.id::text, jsonb_build_object('amount_minor', f.amount_minor));

  select phone into v_phone from public.profiles where id = f.member_id;
  insert into public.sms_outbox (phone, message, source_type, source_id)
  values (v_phone, 'Pesara: ' || public.ksh(f.amount_minor) || ' upfront (deposit and fee) was paid from your savings. Savings left: '
    || public.ksh((pos->>'balance_minor')::bigint - f.amount_minor) || '.', 'upfront_from_savings', f.id::text);
end;
$$;
revoke execute on function public.pay_upfront_from_savings(uuid) from public, anon;
grant execute on function public.pay_upfront_from_savings(uuid) to authenticated;

-- Default: a weekly payment 3+ weeks overdue lets finance apply savings to what is still owed.
-- Only the debt is taken; whatever is left stays the member's.
create or replace function public.apply_savings_to_debt(p_request uuid)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.stock_requests;
  pos jsonb;
  v_amt bigint;
  v_ref text;
  v_phone text;
begin
  if not public.is_admin() then raise exception 'Only finance can do this'; end if;
  select * into r from public.stock_requests where id = p_request;
  if r.id is null or r.status not in ('supplier_paid', 'delivered') then raise exception 'This order is not open'; end if;
  if not exists (select 1 from public.stock_instalments where request_id = p_request and paid_minor < amount_minor
                 and due_date <= public.nairobi_today() - 21) then
    raise exception 'Savings can only be applied once a weekly payment is 3 weeks overdue';
  end if;
  pos := public.savings_position(r.member_id);
  v_amt := least((pos->>'balance_minor')::bigint, r.sale_price_minor - r.paid_minor);
  if v_amt <= 0 then raise exception 'The member has no savings to apply'; end if;
  v_ref := 'SAVD' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
  perform public.record_stock_payment(p_request, v_amt, v_ref, 'savings');
  insert into public.savings_deposits (member_id, amount_minor, reference, kind, recorded_by)
  values (r.member_id, -v_amt, v_ref, 'applied_to_debt', auth.uid());
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'savings.applied_to_debt', 'stock_request', p_request::text, jsonb_build_object('amount_minor', v_amt));
  select phone into v_phone from public.profiles where id = r.member_id;
  insert into public.sms_outbox (phone, message, source_type, source_id)
  values (v_phone, 'Pesara ' || r.ref || ': your weekly payments are 3 weeks late, so ' || public.ksh(v_amt)
    || ' of your savings was applied to what you owe. Still owed: ' || public.ksh(r.sale_price_minor - r.paid_minor - v_amt) || '.',
    'savings_applied', p_request::text);
  return v_amt;
end;
$$;
revoke execute on function public.apply_savings_to_debt(uuid) from public, anon;
grant execute on function public.apply_savings_to_debt(uuid) to authenticated;

-- When an order is paid off, the member hears her three choices.
create or replace function public.on_order_completed_sms()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_phone text;
  v_bal bigint;
begin
  if new.status = 'completed' and old.status is distinct from 'completed' then
    select phone into v_phone from public.profiles where id = new.member_id;
    v_bal := coalesce((select sum(amount_minor) from public.savings_deposits where member_id = new.member_id), 0);
    if v_bal > 0 then
      insert into public.sms_outbox (phone, message, source_type, source_id)
      values (v_phone, 'Pesara ' || new.ref || ' is fully paid. Asante! Your savings of ' || public.ksh(v_bal)
        || ' are yours: keep saving for a bigger next order, withdraw them, or use them for your next order. Tell your officer.',
        'order_completed', new.id::text);
    end if;
  end if;
  return new;
end;
$$;
create trigger stock_requests_completed_sms after update of status on public.stock_requests
  for each row execute function public.on_order_completed_sms();

-- Officers see the savings position when they look a member up.
do $$
declare d text;
begin
  d := pg_get_functiondef('public.officer_find_member(text)'::regprocedure);
  d := replace(d, $a$    'express', public.express_limit(m.id),$a$,
                  $b$    'express', public.express_limit(m.id),
    'savings', public.savings_position(m.id),$b$);
  if position('savings_position' in d) = 0 then raise exception 'officer_find_member patch failed'; end if;
  execute d;
end $$;
