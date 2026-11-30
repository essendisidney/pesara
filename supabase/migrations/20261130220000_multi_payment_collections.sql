-- One collection can be paid with several M-Pesa payments, and some early payments went to the
-- old GAB collection account (in favour of Jameiyah Digital Limited) before Pesara moved to KCB.
-- GAB money is booked to 1200 so the books show it is held outside Pesara's own account.

insert into public.ledger_accounts (code, name, type)
values ('1200', 'Collections held in the old GAB account (Jameiyah)', 'asset')
on conflict (code) do nothing;

create table public.remittance_payments (
  id bigint generated always as identity primary key,
  remittance_id uuid not null references public.remittances (id),
  mpesa_ref text not null unique check (mpesa_ref ~ '^[A-Z0-9]{10}$'),
  amount_minor bigint not null check (amount_minor > 0 and amount_minor % 100 = 0),
  paid_to text not null default 'kcb' check (paid_to in ('kcb', 'gab'))
);
create index on public.remittance_payments (remittance_id);
alter table public.remittance_payments enable row level security;
create policy "officer or admin" on public.remittance_payments for select to authenticated
  using (exists (select 1 from public.remittances r where r.id = remittance_id and (r.officer_id = auth.uid() or public.is_admin())));
revoke insert, update, delete on public.remittance_payments from anon, authenticated;
grant select on public.remittance_payments to authenticated;

insert into public.remittance_payments (remittance_id, mpesa_ref, amount_minor, paid_to)
select id, mpesa_ref, amount_minor, 'kcb' from public.remittances
on conflict (mpesa_ref) do nothing;

-- A code used in a collection can never be claimed again as a member payment.
create or replace function public.block_collection_codes()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.remittance_payments where mpesa_ref = new.mpesa_ref) then
    raise exception 'This M-Pesa reference has already been used';
  end if;
  return new;
end;
$$;
create trigger payment_claims_block_collection_codes before insert on public.payment_claims
  for each row execute function public.block_collection_codes();

-- p_payments: [{"mpesa_ref": "UKJ022Q18E", "amount_minor": 60000, "paid_to": "gab"}, ...]
-- p_lines:    [{"member_id": "...", "registration": true, "passbook": false, "savings_minor": 40000}, ...]
create or replace function public.submit_collection(p_payments jsonb, p_lines jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_total bigint := 0;
  v_paid bigint := 0;
  v_first text;
  p jsonb;
  l jsonb;
  v_ref text;
  v_amt bigint;
  v_to text;
  v_refs text[] := '{}';
  v_member uuid;
  v_sav bigint;
begin
  if not public.is_officer() then raise exception 'Only field officers can send collections'; end if;
  if jsonb_typeof(coalesce(p_payments, 'null'::jsonb)) <> 'array' or jsonb_array_length(p_payments) = 0 then
    raise exception 'Add the M-Pesa payment for this collection';
  end if;
  if jsonb_typeof(coalesce(p_lines, 'null'::jsonb)) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'Add the members you collected from';
  end if;

  for p in select * from jsonb_array_elements(p_payments) loop
    v_ref := upper(regexp_replace(coalesce(p->>'mpesa_ref', ''), '\s', '', 'g'));
    v_amt := nullif(p->>'amount_minor', '')::bigint;
    v_to := coalesce(nullif(p->>'paid_to', ''), 'kcb');
    if v_ref !~ '^[A-Z0-9]{10}$' then raise exception 'Each M-Pesa reference has 10 letters and numbers, e.g. UKU754JAHB'; end if;
    if v_amt is null or v_amt <= 0 or v_amt % 100 <> 0 then raise exception 'Enter each payment in whole shillings'; end if;
    if v_to not in ('kcb', 'gab') then raise exception 'Choose where the money was paid'; end if;
    if v_ref = any (v_refs)
       or exists (select 1 from public.remittance_payments where mpesa_ref = v_ref)
       or exists (select 1 from public.remittances where mpesa_ref = v_ref)
       or exists (select 1 from public.payment_claims where mpesa_ref = v_ref)
       or exists (select 1 from public.member_fees where reference = v_ref or reference like v_ref || '-%')
       or exists (select 1 from public.stock_payments where reference = v_ref) then
      raise exception 'The M-Pesa reference % has already been used', v_ref;
    end if;
    v_refs := v_refs || v_ref;
    v_paid := v_paid + v_amt;
    if v_first is null then v_first := v_ref; end if;
  end loop;

  insert into public.remittances (officer_id, mpesa_ref, amount_minor) values (auth.uid(), v_first, v_paid)
  returning id into v_id;

  for p in select * from jsonb_array_elements(p_payments) loop
    insert into public.remittance_payments (remittance_id, mpesa_ref, amount_minor, paid_to)
    values (v_id, upper(regexp_replace(p->>'mpesa_ref', '\s', '', 'g')), (p->>'amount_minor')::bigint, coalesce(nullif(p->>'paid_to', ''), 'kcb'));
  end loop;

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
  if v_paid <> v_total then
    raise exception 'The members add up to KSh % but the M-Pesa payments add up to KSh %. Check who paid what.',
      to_char(v_total / 100, 'FM999,999,999'), to_char(v_paid / 100, 'FM999,999,999');
  end if;
  return v_id;
end;
$$;
revoke execute on function public.submit_collection(jsonb, jsonb) from public, anon;
grant execute on function public.submit_collection(jsonb, jsonb) to authenticated;

-- The single-payment version now goes through the same path.
create or replace function public.submit_remittance(p_ref text, p_amount_minor bigint, p_lines jsonb)
returns uuid
language sql
security definer
set search_path = ''
as $$
  select public.submit_collection(
    jsonb_build_array(jsonb_build_object('mpesa_ref', p_ref, 'amount_minor', p_amount_minor, 'paid_to', 'kcb')), p_lines);
$$;

-- Confirming: money in by where it was paid (1100 KCB, 1200 old GAB account), out to income and savings owed.
create or replace function public.review_remittance(p_remittance uuid, p_accept boolean, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.remittances;
  x record;
  v_lines jsonb := '[]'::jsonb;
  n int := 0;
  v_fee uuid;
  v_kcb bigint;
  v_gab bigint;
begin
  if not public.is_admin() then raise exception 'Only admins can confirm collections'; end if;
  select * into r from public.remittances where id = p_remittance and status = 'pending' for update;
  if r.id is null then raise exception 'This collection is not waiting to be checked'; end if;

  if not p_accept then
    if length(trim(coalesce(p_note, ''))) < 3 then raise exception 'Say why the collection is rejected'; end if;
    update public.remittances set status = 'rejected', reviewed_by = auth.uid(), reviewed_at = now(), review_note = trim(p_note) where id = r.id;
    return;
  end if;

  select coalesce(sum(amount_minor) filter (where paid_to = 'kcb'), 0), coalesce(sum(amount_minor) filter (where paid_to = 'gab'), 0)
    into v_kcb, v_gab from public.remittance_payments where remittance_id = r.id;
  if v_kcb + v_gab = 0 then v_kcb := r.amount_minor; end if;
  if v_kcb > 0 then v_lines := v_lines || jsonb_build_array(jsonb_build_object('account_code', '1100', 'debit_minor', v_kcb)); end if;
  if v_gab > 0 then v_lines := v_lines || jsonb_build_array(jsonb_build_object('account_code', '1200', 'debit_minor', v_gab)); end if;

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
  values (auth.uid(), 'remittance.confirmed', 'remittance', r.id::text,
    jsonb_build_object('mpesa_ref', r.mpesa_ref, 'amount_minor', r.amount_minor, 'kcb_minor', v_kcb, 'gab_minor', v_gab));
end;
$$;

-- Overview also shows money still held in the old GAB account.
create or replace function public.admin_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_week timestamptz := date_trunc('week', now() at time zone 'Africa/Nairobi') at time zone 'Africa/Nairobi';
  v jsonb;
begin
  if not public.is_admin() then raise exception 'Admins only'; end if;

  with bal as (
    select a.code,
           case when a.type in ('asset', 'expense') then sum(l.debit_minor - l.credit_minor)
                else sum(l.credit_minor - l.debit_minor) end as amount
    from public.ledger_accounts a
    join public.journal_lines l on l.account_id = a.id
    group by a.code, a.type
  ),
  m as (select * from public.profiles where role = 'member')
  select jsonb_build_object(
    'members', (select count(*) from m),
    'members_active', (select count(*) from m where status = 'active'),
    'members_review', (select count(*) from m where status = 'under_review'),
    'members_unfinished', (select count(*) from m where status = 'pending_kyc'),
    'members_this_week', (select count(*) from m where created_at >= v_week),
    'by_type', (select coalesce(jsonb_object_agg(t, n), '{}'::jsonb)
                from (select coalesce(member_type, 'not set') t, count(*) n from m group by 1) x),
    'officers', (select count(*) from public.profiles where role = 'officer'),
    'kcb_minor', coalesce((select amount from bal where code = '1100'), 0),
    'gab_minor', coalesce((select amount from bal where code = '1200'), 0),
    'registration_minor', coalesce((select amount from bal where code = '4110'), 0),
    'books_minor', coalesce((select amount from bal where code = '4120'), 0),
    'processing_minor', coalesce((select amount from bal where code = '4100'), 0),
    'markup_minor', coalesce((select amount from bal where code = '4000'), 0),
    'savings_minor', coalesce((select amount from bal where code = '2300'), 0),
    'deposits_held_minor', coalesce((select amount from bal where code = '2200'), 0),
    'registration_unpaid', (select count(*) from public.member_fees where kind = 'registration' and status = 'due'),
    'registration_unpaid_minor', coalesce((select sum(amount_minor) from public.member_fees where kind = 'registration' and status = 'due'), 0),
    'pending_collections', (select count(*) from public.remittances where status = 'pending'),
    'pending_collections_minor', coalesce((select sum(amount_minor) from public.remittances where status = 'pending'), 0),
    'stock_open', (select count(*) from public.stock_requests where status in ('supplier_paid', 'delivered')),
    'stock_outstanding_minor', coalesce((select sum(greatest(coalesce(sale_price_minor, 0) - paid_minor, 0))
                                         from public.stock_requests where status in ('supplier_paid', 'delivered')), 0),
    'stock_waiting', (select count(*) from public.stock_requests where status in ('requested', 'offered', 'accepted')),
    'enquiries', (select count(*) from public.enquiries),
    'enquiries_this_week', (select count(*) from public.enquiries where created_at >= v_week),
    'week_start', v_week
  ) into v;
  return v;
end;
$$;

