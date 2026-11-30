-- Pesara fees.
-- 1. Registration (Starter Pack): KSh 900 once on joining = 600 registration + 100 Passbook + 200 Group Book.
--    Non-refundable. Must be paid (or waived by an admin) before a member can be approved.
-- 2. Processing fee: flat KSh amount by band of the financed amount. Charged separately and paid upfront,
--    after the member accepts an offer and before anything is paid out. Never deducted from the financing,
--    so the member always receives the full amount (no riba).
-- Murabaha markup is unchanged: fixed on day 1 and built into the instalments.

update public.ledger_accounts set name = 'Processing fees' where code = '4100';
insert into public.ledger_accounts (code, name, type) values
  ('4110', 'Registration fees', 'income'),
  ('4120', 'Passbook and Group Book sales', 'income')
on conflict (code) do nothing;

-- ---------------------------------------------------------------- processing fee bands
-- PLACEHOLDER BANDS: replace with the bands from Sidney's processing fee list.
create table public.fee_bands (
  id int generated always as identity primary key,
  min_minor bigint not null,
  max_minor bigint not null,
  fee_minor bigint not null check (fee_minor > 0 and fee_minor % 100 = 0),
  check (max_minor >= min_minor)
);
insert into public.fee_bands (min_minor, max_minor, fee_minor) values
  (1, 1000000, 100000),            -- up to KSh 10,000          -> KSh 1,000
  (1000001, 2500000, 150000),      -- KSh 10,001 - 25,000       -> KSh 1,500
  (2500001, 5000000, 250000),      -- KSh 25,001 - 50,000       -> KSh 2,500
  (5000001, 10000000, 350000),     -- KSh 50,001 - 100,000      -> KSh 3,500
  (10000001, 1000000000, 500000);  -- above KSh 100,000         -> KSh 5,000

alter table public.fee_bands enable row level security;
create policy "anyone signed in can see the fee bands" on public.fee_bands for select to authenticated using (true);
revoke insert, update, delete on public.fee_bands from anon, authenticated;
grant select on public.fee_bands to authenticated;

create or replace function public.processing_fee_quote(p_amount_minor bigint)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select fee_minor from public.fee_bands
  where p_amount_minor between min_minor and max_minor
  order by min_minor limit 1;
$$;
revoke execute on function public.processing_fee_quote(bigint) from public, anon;
grant execute on function public.processing_fee_quote(bigint) to authenticated;

-- ---------------------------------------------------------------- fees owed by members
create table public.member_fees (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.profiles (id),
  request_id uuid references public.stock_requests (id),
  kind text not null check (kind in ('registration', 'processing')),
  amount_minor bigint not null check (amount_minor > 0 and amount_minor % 100 = 0),
  -- How the fee is split in the books: [{"account_code": "4110", "label": "Registration", "amount_minor": 60000}, ...]
  breakdown jsonb not null,
  status text not null default 'due' check (status in ('due', 'paid', 'waived')),
  method text check (method in ('mpesa', 'bank', 'cash')),
  reference text unique,
  paid_at timestamptz,
  waived_by uuid references public.profiles (id),
  waive_reason text,
  created_at timestamptz not null default now(),
  check ((kind = 'processing') = (request_id is not null))
);
create unique index member_fees_one_registration on public.member_fees (member_id) where kind = 'registration';
create unique index member_fees_one_per_request on public.member_fees (request_id) where kind = 'processing';

alter table public.member_fees enable row level security;
create policy "own or admin" on public.member_fees for select to authenticated using (member_id = auth.uid() or public.is_admin());
revoke insert, update, delete on public.member_fees from anon, authenticated;
grant select on public.member_fees to authenticated;

alter table public.stock_requests add column processing_fee_minor bigint;
alter table public.profiles add column passbook_no text unique;

-- Registration fee becomes due when a member submits their details.
create or replace function public.on_profile_submitted()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'under_review' and old.status is distinct from 'under_review' and new.role = 'member' then
    insert into public.member_fees (member_id, kind, amount_minor, breakdown)
    values (new.id, 'registration', 90000, jsonb_build_array(
      jsonb_build_object('account_code', '4110', 'label', 'Registration', 'amount_minor', 60000),
      jsonb_build_object('account_code', '4120', 'label', 'Passbook', 'amount_minor', 10000),
      jsonb_build_object('account_code', '4120', 'label', 'Group Book', 'amount_minor', 20000)))
    on conflict do nothing;
  end if;
  -- No approval until the Starter Pack is paid or waived.
  if new.status = 'active' and old.status = 'under_review' and new.role = 'member'
     and not exists (select 1 from public.member_fees where member_id = new.id and kind = 'registration' and status in ('paid', 'waived')) then
    raise exception 'The KSh 900 registration fee has not been paid yet';
  end if;
  return new;
end;
$$;
create trigger profiles_fees before update on public.profiles
  for each row execute function public.on_profile_submitted();

-- Processing fee is fixed when the offer is made, falls due when the member accepts,
-- and must be paid before Pesara pays anything out.
create or replace function public.on_request_fees()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'offered' and old.status = 'requested' then
    new.processing_fee_minor := public.processing_fee_quote(new.cost_minor);
    if new.processing_fee_minor is null then raise exception 'No processing fee band covers this amount'; end if;
  end if;
  if new.status = 'accepted' and old.status = 'offered' then
    insert into public.member_fees (member_id, request_id, kind, amount_minor, breakdown)
    values (new.member_id, new.id, 'processing', new.processing_fee_minor, jsonb_build_array(
      jsonb_build_object('account_code', '4100', 'label', 'Processing fee', 'amount_minor', new.processing_fee_minor)))
    on conflict do nothing;
  end if;
  if new.status = 'supplier_paid' and old.status = 'accepted'
     and not exists (select 1 from public.member_fees where request_id = new.id and kind = 'processing' and status in ('paid', 'waived')) then
    raise exception 'The processing fee must be paid before paying out';
  end if;
  return new;
end;
$$;
create trigger stock_requests_fees before update on public.stock_requests
  for each row execute function public.on_request_fees();

revoke execute on function public.on_profile_submitted() from public, anon, authenticated;
revoke execute on function public.on_request_fees() from public, anon, authenticated;

-- ---------------------------------------------------------------- paying and waiving fees
-- Called by admins (cash/bank) or by the M-Pesa callback with the service key. Safe to retry.
create or replace function public.record_fee_payment(p_fee uuid, p_amount_minor bigint, p_reference text, p_method text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  f public.member_fees;
  v_lines jsonb;
begin
  if auth.uid() is not null and not public.is_admin() then raise exception 'Only admins can record payments'; end if;
  if exists (select 1 from public.member_fees where reference = p_reference) then
    return (select id from public.member_fees where reference = p_reference);
  end if;
  select * into f from public.member_fees where id = p_fee for update;
  if f.id is null or f.status <> 'due' then raise exception 'This fee is not waiting for payment'; end if;
  if p_amount_minor <> f.amount_minor then
    raise exception 'Fee is %, payment was %', f.amount_minor, p_amount_minor;
  end if;
  if length(trim(coalesce(p_reference, ''))) < 4 then raise exception 'Enter the payment reference'; end if;

  select jsonb_build_array(jsonb_build_object(
           'account_code', case p_method when 'mpesa' then '1000' when 'bank' then '1100' else '1300' end,
           'debit_minor', f.amount_minor))
         || jsonb_agg(jsonb_build_object('account_code', b->>'account_code', 'credit_minor', (b->>'amount_minor')::bigint))
  into v_lines
  from jsonb_array_elements(f.breakdown) b;

  perform public.post_journal_entry('fee_payment', f.id::text, initcap(f.kind) || ' fee ' || p_reference, v_lines);

  update public.member_fees set status = 'paid', method = p_method, reference = trim(p_reference), paid_at = now()
  where id = f.id;
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'fee.paid', 'member_fee', f.id::text,
          jsonb_build_object('kind', f.kind, 'amount_minor', f.amount_minor, 'reference', p_reference, 'method', p_method));
  return f.id;
end;
$$;

create or replace function public.waive_fee(p_fee uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'Only admins can waive fees'; end if;
  if length(trim(coalesce(p_reason, ''))) < 5 then raise exception 'Give a reason for waiving the fee'; end if;
  update public.member_fees set status = 'waived', waived_by = auth.uid(), waive_reason = trim(p_reason)
  where id = p_fee and status = 'due';
  if not found then raise exception 'This fee is not waiting for payment'; end if;
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'fee.waived', 'member_fee', p_fee::text, jsonb_build_object('reason', p_reason));
end;
$$;

create or replace function public.set_passbook_no(p_member uuid, p_passbook_no text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'Only admins can issue passbooks'; end if;
  if length(trim(coalesce(p_passbook_no, ''))) < 2 then raise exception 'Enter the passbook number'; end if;
  update public.profiles set passbook_no = upper(trim(p_passbook_no)) where id = p_member;
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'member.passbook_issued', 'profile', p_member::text, jsonb_build_object('passbook_no', p_passbook_no));
end;
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'public.record_fee_payment(uuid, bigint, text, text)',
    'public.waive_fee(uuid, text)',
    'public.set_passbook_no(uuid, text)'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

-- ---------------------------------------------------------------- M-Pesa can now pay fees too
alter table public.mpesa_requests alter column stock_request_id drop not null;
alter table public.mpesa_requests add column fee_id uuid references public.member_fees (id);
alter table public.mpesa_requests add constraint mpesa_one_target check ((stock_request_id is null) <> (fee_id is null));

-- ---------------------------------------------------------------- statement includes fees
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
