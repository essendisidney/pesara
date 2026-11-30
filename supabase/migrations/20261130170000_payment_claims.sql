-- Until Pesara has its own Paybill, members pay by M-Pesa into Pesara's KCB account (KCB Paybill 522522).
-- KCB's SMS shows the amount and M-Pesa reference but not who paid, so the member (or their field officer)
-- enters the M-Pesa reference in the app, and an admin confirms it against the KCB SMS or statement.
-- Confirming records it in the books against KCB (account 1100).

create table public.payment_settings (
  id boolean primary key default true check (id),
  paybill text not null,
  account_no text,
  account_name text not null,
  updated_at timestamptz not null default now()
);
insert into public.payment_settings (paybill, account_no, account_name) values ('522522', null, 'PESARA LIMITED');
alter table public.payment_settings enable row level security;
create policy "signed-in users read" on public.payment_settings for select to authenticated using (true);
revoke insert, update, delete on public.payment_settings from anon, authenticated;
grant select on public.payment_settings to authenticated;

create or replace function public.set_payment_settings(p_paybill text, p_account_no text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'Only admins can change payment details'; end if;
  if coalesce(p_paybill, '') !~ '^[0-9]{5,7}$' then raise exception 'Enter the Paybill number'; end if;
  if coalesce(p_account_no, '') !~ '^[0-9A-Za-z]{4,20}$' then raise exception 'Enter the account number'; end if;
  update public.payment_settings set paybill = p_paybill, account_no = upper(p_account_no), updated_at = now();
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'settings.payment_changed', 'payment_settings', 'main', jsonb_build_object('paybill', p_paybill, 'account_no', p_account_no));
end;
$$;
revoke execute on function public.set_payment_settings(text, text) from public, anon;
grant execute on function public.set_payment_settings(text, text) to authenticated;

create table public.payment_claims (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.profiles (id),
  fee_id uuid references public.member_fees (id),
  request_id uuid references public.stock_requests (id),
  amount_minor bigint not null check (amount_minor > 0 and amount_minor % 100 = 0),
  mpesa_ref text not null unique check (mpesa_ref ~ '^[A-Z0-9]{10}$'),
  status text not null default 'pending' check (status in ('pending', 'confirmed', 'rejected')),
  submitted_by uuid not null references public.profiles (id),
  submitted_at timestamptz not null default now(),
  reviewed_by uuid references public.profiles (id),
  reviewed_at timestamptz,
  review_note text,
  check ((fee_id is null) <> (request_id is null))
);
create index on public.payment_claims (status);
create index on public.payment_claims (member_id);
alter table public.payment_claims enable row level security;
create policy "own or admin" on public.payment_claims for select to authenticated
  using (member_id = auth.uid() or public.is_admin());
revoke insert, update, delete on public.payment_claims from anon, authenticated;
grant select on public.payment_claims to authenticated;

-- The member says: "I paid KSh X, M-Pesa reference Y" for a fee or an instalment.
create or replace function public.submit_payment_claim(p_fee uuid, p_request uuid, p_amount_minor bigint, p_ref text)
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
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  if v_ref !~ '^[A-Z0-9]{10}$' then raise exception 'The M-Pesa reference has 10 letters and numbers, e.g. UKU754JAHB'; end if;
  if (p_fee is null) = (p_request is null) then raise exception 'Choose what this payment is for'; end if;
  if exists (select 1 from public.payment_claims where mpesa_ref = v_ref)
     or exists (select 1 from public.member_fees where reference = v_ref)
     or exists (select 1 from public.stock_payments where reference = v_ref) then
    raise exception 'This M-Pesa reference has already been used';
  end if;
  if p_amount_minor is null or p_amount_minor <= 0 or p_amount_minor % 100 <> 0 then raise exception 'Enter the amount in whole shillings'; end if;

  if p_fee is not null then
    select * into f from public.member_fees where id = p_fee and member_id = auth.uid();
    if f.id is null then raise exception 'Payment not found'; end if;
    if f.status <> 'due' then raise exception 'This has already been paid'; end if;
    if p_amount_minor <> f.amount_minor then
      raise exception 'Please pay the full KSh % in one M-Pesa payment', to_char(f.amount_minor / 100, 'FM999,999,999');
    end if;
    if exists (select 1 from public.payment_claims where fee_id = p_fee and status = 'pending') then
      raise exception 'A payment for this is already waiting to be checked';
    end if;
  else
    select * into r from public.stock_requests where id = p_request and member_id = auth.uid();
    if r.id is null then raise exception 'Order not found'; end if;
    if r.status not in ('supplier_paid', 'delivered') then raise exception 'This order is not taking payments'; end if;
    if p_amount_minor > r.sale_price_minor - r.paid_minor then raise exception 'That is more than you owe'; end if;
  end if;

  insert into public.payment_claims (member_id, fee_id, request_id, amount_minor, mpesa_ref, submitted_by)
  values (auth.uid(), p_fee, p_request, p_amount_minor, v_ref, auth.uid())
  returning id into v_id;
  return v_id;
end;
$$;
revoke execute on function public.submit_payment_claim(uuid, uuid, bigint, text) from public, anon;
grant execute on function public.submit_payment_claim(uuid, uuid, bigint, text) to authenticated;

-- The admin checks the KCB SMS or statement, then confirms (records the payment) or rejects with a reason.
create or replace function public.review_payment_claim(p_claim uuid, p_accept boolean, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.payment_claims;
begin
  if not public.is_admin() then raise exception 'Only admins can confirm payments'; end if;
  select * into c from public.payment_claims where id = p_claim and status = 'pending' for update;
  if c.id is null then raise exception 'This payment is not waiting to be checked'; end if;
  if p_accept then
    if c.fee_id is not null then
      perform public.record_fee_payment(c.fee_id, c.amount_minor, c.mpesa_ref, 'bank');
    else
      perform public.record_stock_payment(c.request_id, c.amount_minor, c.mpesa_ref, 'bank');
    end if;
  elsif length(trim(coalesce(p_note, ''))) < 3 then
    raise exception 'Say why the payment is rejected, e.g. not found on the KCB statement';
  end if;
  update public.payment_claims set status = case when p_accept then 'confirmed' else 'rejected' end,
    reviewed_by = auth.uid(), reviewed_at = now(), review_note = nullif(trim(coalesce(p_note, '')), '')
  where id = c.id;
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (auth.uid(), case when p_accept then 'payment.confirmed' else 'payment.rejected' end, 'payment_claim', c.id::text,
          jsonb_build_object('mpesa_ref', c.mpesa_ref, 'amount_minor', c.amount_minor, 'note', p_note));
end;
$$;
revoke execute on function public.review_payment_claim(uuid, boolean, text) from public, anon;
grant execute on function public.review_payment_claim(uuid, boolean, text) to authenticated;
