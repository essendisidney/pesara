-- How registration really works on the ground (30 Nov 2026):
-- * Joining is KSh 600 registration. The Passbook (KSh 100) is only for members who take one.
--   The Group Book (KSh 200) is for chamas when they register as a group.
-- * Members also save (e.g. KSh 400) into Pesara's KCB account. Savings are owed back to the member:
--   they sit in a liability account (2300), never in Pesara's income.
-- * A field officer collects from several members and sends one M-Pesa payment. The officer lists who
--   paid what; the total must equal the M-Pesa amount; an admin confirms it against the KCB SMS.

insert into public.ledger_accounts (code, name, type) values ('2300', 'Member savings held', 'liability')
on conflict (code) do nothing;

alter table public.member_fees drop constraint member_fees_kind_check;
alter table public.member_fees add constraint member_fees_kind_check
  check (kind in ('registration', 'upfront', 'passbook', 'group_book'));
create unique index member_fees_one_passbook on public.member_fees (member_id) where kind = 'passbook';

-- Registration is now KSh 600. Fees not yet paid are brought down to match.
update public.member_fees set amount_minor = 60000,
  breakdown = jsonb_build_array(jsonb_build_object('account_code', '4110', 'label', 'Registration', 'amount_minor', 60000))
where kind = 'registration' and status = 'due';

create or replace function public.on_profile_submitted()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'under_review' and old.status is distinct from 'under_review' and new.role = 'member' then
    insert into public.member_fees (member_id, kind, amount_minor, breakdown)
    values (new.id, 'registration', 60000,
      jsonb_build_array(jsonb_build_object('account_code', '4110', 'label', 'Registration', 'amount_minor', 60000)))
    on conflict do nothing;
  end if;
  if new.status = 'active' and old.status = 'under_review' and new.role = 'member'
     and not exists (select 1 from public.member_fees where member_id = new.id and kind = 'registration' and status in ('paid', 'waived')) then
    raise exception 'The KSh 600 registration fee has not been paid yet';
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------- savings
create table public.savings_deposits (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.profiles (id),
  amount_minor bigint not null check (amount_minor > 0 and amount_minor % 100 = 0),
  reference text not null,
  remittance_id uuid,
  recorded_by uuid references public.profiles (id),
  created_at timestamptz not null default now()
);
create index on public.savings_deposits (member_id);
alter table public.savings_deposits enable row level security;
create policy "own or admin" on public.savings_deposits for select to authenticated
  using (member_id = auth.uid() or public.is_admin());
revoke insert, update, delete on public.savings_deposits from anon, authenticated;
grant select on public.savings_deposits to authenticated;

create or replace view public.member_savings
with (security_invoker = true) as
  select member_id, sum(amount_minor)::bigint as balance_minor, count(*)::int as deposits, max(created_at) as last_at
  from public.savings_deposits group by member_id;
grant select on public.member_savings to authenticated;

-- ---------------------------------------------------------------- officer remittances
create table public.remittances (
  id uuid primary key default gen_random_uuid(),
  officer_id uuid not null references public.profiles (id),
  mpesa_ref text not null unique check (mpesa_ref ~ '^[A-Z0-9]{10}$'),
  amount_minor bigint not null check (amount_minor > 0 and amount_minor % 100 = 0),
  status text not null default 'pending' check (status in ('pending', 'confirmed', 'rejected')),
  submitted_at timestamptz not null default now(),
  reviewed_by uuid references public.profiles (id),
  reviewed_at timestamptz,
  review_note text
);
create table public.remittance_lines (
  id bigint generated always as identity primary key,
  remittance_id uuid not null references public.remittances (id),
  member_id uuid not null references public.profiles (id),
  item text not null check (item in ('registration', 'passbook', 'savings')),
  amount_minor bigint not null check (amount_minor > 0 and amount_minor % 100 = 0)
);
create index on public.remittance_lines (remittance_id);
alter table public.remittances enable row level security;
alter table public.remittance_lines enable row level security;
create policy "officer or admin" on public.remittances for select to authenticated
  using (officer_id = auth.uid() or public.is_admin());
create policy "officer or admin" on public.remittance_lines for select to authenticated
  using (exists (select 1 from public.remittances r where r.id = remittance_id and (r.officer_id = auth.uid() or public.is_admin())));
revoke insert, update, delete on public.remittances, public.remittance_lines from anon, authenticated;
grant select on public.remittances, public.remittance_lines to authenticated;

-- p_lines: [{"member_id": "...", "registration": true, "passbook": false, "savings_minor": 40000}, ...]
create or replace function public.submit_remittance(p_ref text, p_amount_minor bigint, p_lines jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ref text := upper(regexp_replace(coalesce(p_ref, ''), '\s', '', 'g'));
  v_id uuid;
  v_total bigint := 0;
  l jsonb;
  v_member uuid;
  v_sav bigint;
begin
  if not public.is_officer() then raise exception 'Only field officers can send collections'; end if;
  if v_ref !~ '^[A-Z0-9]{10}$' then raise exception 'The M-Pesa reference has 10 letters and numbers, e.g. UKU754JAHB'; end if;
  if exists (select 1 from public.remittances where mpesa_ref = v_ref)
     or exists (select 1 from public.payment_claims where mpesa_ref = v_ref)
     or exists (select 1 from public.member_fees where reference = v_ref or reference like v_ref || '-%')
     or exists (select 1 from public.stock_payments where reference = v_ref) then
    raise exception 'This M-Pesa reference has already been used';
  end if;
  if jsonb_typeof(coalesce(p_lines, 'null'::jsonb)) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'Add the members you collected from';
  end if;

  insert into public.remittances (officer_id, mpesa_ref, amount_minor) values (auth.uid(), v_ref, coalesce(p_amount_minor, 0))
  returning id into v_id;

  for l in select * from jsonb_array_elements(p_lines) loop
    v_member := (l->>'member_id')::uuid;
    if not exists (select 1 from public.profiles where id = v_member and (registered_by = auth.uid() or public.is_admin())) then
      raise exception 'You can only send money for members you registered';
    end if;
    if coalesce((l->>'registration')::boolean, false) then
      if exists (select 1 from public.member_fees where member_id = v_member and kind = 'registration' and status <> 'due')
         or exists (select 1 from public.remittance_lines x join public.remittances r on r.id = x.remittance_id
                    where x.member_id = v_member and x.item = 'registration' and r.status = 'pending' and r.id <> v_id) then
        raise exception 'Registration for one of these members is already paid or waiting to be checked';
      end if;
      insert into public.remittance_lines (remittance_id, member_id, item, amount_minor) values (v_id, v_member, 'registration', 60000);
      v_total := v_total + 60000;
    end if;
    if coalesce((l->>'passbook')::boolean, false) then
      if exists (select 1 from public.member_fees where member_id = v_member and kind = 'passbook') then
        raise exception 'One of these members already has a Passbook';
      end if;
      insert into public.remittance_lines (remittance_id, member_id, item, amount_minor) values (v_id, v_member, 'passbook', 10000);
      v_total := v_total + 10000;
    end if;
    v_sav := coalesce(nullif(l->>'savings_minor', '')::bigint, 0);
    if v_sav < 0 or v_sav % 100 <> 0 then raise exception 'Savings must be whole shillings'; end if;
    if v_sav > 0 then
      insert into public.remittance_lines (remittance_id, member_id, item, amount_minor) values (v_id, v_member, 'savings', v_sav);
      v_total := v_total + v_sav;
    end if;
  end loop;

  if v_total = 0 then raise exception 'Nothing to send: tick registration or Passbook, or enter savings'; end if;
  if p_amount_minor is distinct from v_total then
    raise exception 'The members add up to KSh % but the M-Pesa payment is KSh %. Check who paid what.',
      to_char(v_total / 100, 'FM999,999,999'), to_char(coalesce(p_amount_minor, 0) / 100, 'FM999,999,999');
  end if;
  return v_id;
end;
$$;
revoke execute on function public.submit_remittance(text, bigint, jsonb) from public, anon;
grant execute on function public.submit_remittance(text, bigint, jsonb) to authenticated;

create or replace function public.review_remittance(p_remittance uuid, p_accept boolean, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.remittances;
  x record;
  v_lines jsonb;
  n int := 0;
  v_fee uuid;
begin
  if not public.is_admin() then raise exception 'Only admins can confirm collections'; end if;
  select * into r from public.remittances where id = p_remittance and status = 'pending' for update;
  if r.id is null then raise exception 'This collection is not waiting to be checked'; end if;

  if not p_accept then
    if length(trim(coalesce(p_note, ''))) < 3 then raise exception 'Say why the collection is rejected'; end if;
    update public.remittances set status = 'rejected', reviewed_by = auth.uid(), reviewed_at = now(), review_note = trim(p_note) where id = r.id;
    return;
  end if;

  -- One journal entry for the whole M-Pesa payment: KCB in, split to registration, Passbook and savings owed.
  v_lines := jsonb_build_array(jsonb_build_object('account_code', '1100', 'debit_minor', r.amount_minor));
  for x in select * from public.remittance_lines where remittance_id = r.id order by id loop
    n := n + 1;
    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      'account_code', case x.item when 'registration' then '4110' when 'passbook' then '4120' else '2300' end,
      'credit_minor', x.amount_minor));
    if x.item = 'registration' then
      select id into v_fee from public.member_fees where member_id = x.member_id and kind = 'registration';
      if v_fee is null then
        insert into public.member_fees (member_id, kind, amount_minor, breakdown, status, method, reference, paid_at)
        values (x.member_id, 'registration', 60000,
          jsonb_build_array(jsonb_build_object('account_code', '4110', 'label', 'Registration', 'amount_minor', 60000)),
          'paid', 'bank', r.mpesa_ref || '-' || n, now());
      else
        update public.member_fees set status = 'paid', method = 'bank', reference = r.mpesa_ref || '-' || n, paid_at = now()
        where id = v_fee and status = 'due';
        if not found then raise exception 'A registration in this collection was already paid. Reject it and ask the officer to resend.'; end if;
      end if;
    elsif x.item = 'passbook' then
      insert into public.member_fees (member_id, kind, amount_minor, breakdown, status, method, reference, paid_at)
      values (x.member_id, 'passbook', 10000,
        jsonb_build_array(jsonb_build_object('account_code', '4120', 'label', 'Passbook', 'amount_minor', 10000)),
        'paid', 'bank', r.mpesa_ref || '-' || n, now());
    else
      insert into public.savings_deposits (member_id, amount_minor, reference, remittance_id, recorded_by)
      values (x.member_id, x.amount_minor, r.mpesa_ref, r.id, auth.uid());
    end if;
  end loop;
  perform public.post_journal_entry('remittance', r.id::text, 'Field collection ' || r.mpesa_ref, v_lines);

  update public.remittances set status = 'confirmed', reviewed_by = auth.uid(), reviewed_at = now(),
    review_note = nullif(trim(coalesce(p_note, '')), '') where id = r.id;
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'remittance.confirmed', 'remittance', r.id::text, jsonb_build_object('mpesa_ref', r.mpesa_ref, 'amount_minor', r.amount_minor));
end;
$$;
revoke execute on function public.review_remittance(uuid, boolean, text) from public, anon;
grant execute on function public.review_remittance(uuid, boolean, text) to authenticated;

-- Statement: savings show alongside payouts, payments and fees.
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
  select f.member_id, f.request_id, coalesce(r.ref, case f.kind when 'passbook' then 'Passbook' else 'Registration' end), r.product_code, f.paid_at,
         'fee', f.kind, f.amount_minor
  from public.member_fees f left join public.stock_requests r on r.id = f.request_id
  where f.status = 'paid'
  union all
  select s.member_id, null, 'Savings', null, s.created_at, 'savings', s.reference, s.amount_minor
  from public.savings_deposits s;
grant select on public.member_activity to authenticated;

-- The officer's list also shows each member's savings.
drop function public.my_registrations();
create or replace function public.my_registrations()
returns table (member_id uuid, full_name text, phone text, status text, member_type text, starter_pack text,
               has_passbook boolean, savings_minor bigint, registered_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.full_name, p.phone, p.status::text, p.member_type,
         coalesce((select f.status from public.member_fees f where f.member_id = p.id and f.kind = 'registration'), 'not yet'),
         exists (select 1 from public.member_fees f where f.member_id = p.id and f.kind = 'passbook'),
         coalesce((select sum(s.amount_minor) from public.savings_deposits s where s.member_id = p.id), 0)::bigint,
         p.created_at
  from public.profiles p
  where p.registered_by = auth.uid() and public.is_officer()
  order by p.created_at desc
  limit 300;
$$;
revoke execute on function public.my_registrations() from public, anon;
grant execute on function public.my_registrations() to authenticated;

-- A member's own payment cannot reuse an M-Pesa code already sent as an officer collection.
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
     or exists (select 1 from public.stock_payments where reference = v_ref)
     or exists (select 1 from public.remittances where mpesa_ref = v_ref) then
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
