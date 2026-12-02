-- Field officers can hand in clients' weekly repayments with their collection, like registration
-- and savings. A repayment line names the client's open order; when an admin confirms the
-- collection, the repayment is recorded on the order through record_stock_payment, so the weekly
-- payments, profit and the books move exactly as for a Paybill payment.
--
-- Books: the collection debits the bank (as before) and credits 1290 Field collections clearing;
-- record_stock_payment (method 'collection') debits 1290 and credits the member's account, so
-- 1290 always comes back to zero.

insert into public.ledger_accounts (code, name, type)
values ('1290', 'Field collections clearing', 'asset')
on conflict (code) do nothing;

alter table public.stock_payments drop constraint if exists stock_payments_method_check;
alter table public.stock_payments add constraint stock_payments_method_check
  check (method in ('mpesa', 'bank', 'cash', 'savings', 'collection'));

do $$
declare d text;
begin
  d := pg_get_functiondef('public.record_stock_payment(uuid,bigint,text,text)'::regprocedure);
  if position('''collection'' then ''1290''' in d) = 0 then
    d := replace(d, 'when ''savings'' then ''2300''', 'when ''savings'' then ''2300'' when ''collection'' then ''1290''');
    if position('''collection'' then ''1290''' in d) = 0 then raise exception 'record_stock_payment patch failed'; end if;
    execute d;
  end if;
  -- An M-Pesa code an officer already handed in can't be recorded again as a direct payment.
  d := pg_get_functiondef('public.record_stock_payment(uuid,bigint,text,text)'::regprocedure);
  if position('already handed in by a field officer' in d) = 0 then
    d := replace(d, '  if v_payment is not null then return v_payment; end if;',
      '  if v_payment is not null then return v_payment; end if;
  if p_method <> ''collection'' and exists (select 1 from public.remittance_payments rp join public.remittances rm on rm.id = rp.remittance_id
             where rp.mpesa_ref = upper(p_reference) and rm.status in (''pending'', ''confirmed'')) then
    raise exception ''M-Pesa code % was already handed in by a field officer'', upper(p_reference);
  end if;');
    if position('already handed in by a field officer' in d) = 0 then raise exception 'record_stock_payment guard patch failed'; end if;
    execute d;
  end if;
end $$;

alter table public.remittance_lines add column if not exists request_id uuid references public.stock_requests (id);
alter table public.remittance_lines drop constraint if exists remittance_lines_item_check;
alter table public.remittance_lines add constraint remittance_lines_item_check
  check (item in ('registration', 'passbook', 'savings', 'maintenance', 'repayment'));
alter table public.remittance_lines drop constraint if exists remittance_lines_repayment_order;
alter table public.remittance_lines add constraint remittance_lines_repayment_order
  check ((item = 'repayment') = (request_id is not null));
create index if not exists remittance_lines_request_idx on public.remittance_lines (request_id) where request_id is not null;

-- What a client still owes on an order, less repayments already handed in and waiting to be checked.
create or replace function public.order_owed_after_pending(p_request uuid) returns bigint
language sql stable security definer set search_path = '' as $$
  select r.sale_price_minor - r.paid_minor
    - coalesce((select sum(x.amount_minor) from public.remittance_lines x join public.remittances m on m.id = x.remittance_id
                where x.request_id = r.id and x.item = 'repayment' and m.status = 'pending'), 0)
  from public.stock_requests r where r.id = p_request;
$$;
revoke execute on function public.order_owed_after_pending(uuid) from public, anon, authenticated;

create or replace function public.submit_collection(p_payments jsonb, p_lines jsonb)
 returns uuid
 language plpgsql
 security definer
 set search_path to ''
as $function$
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
  v_phone text;
  v_name text;
  v_sav bigint;
  v_rep bigint;
  v_req uuid;
  v_owed bigint;
  rq public.stock_requests;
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
       or exists (select 1 from public.stock_payments where reference = v_ref or reference like v_ref || '-%') then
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
    v_member := nullif(l->>'member_id', '')::uuid;
    v_phone := null;
    v_name := null;
    if v_member is not null then
      if not exists (select 1 from public.profiles where id = v_member and (registered_by = auth.uid() or public.is_admin())) then
        raise exception 'You can only send money for members you registered';
      end if;
    else
      select phone, full_name into v_phone, v_name from public.quick_registrations
      where phone = l->>'phone' and claimed_by is null and (officer_id = auth.uid() or public.is_admin());
      if v_phone is null then raise exception 'You can only send money for members you registered'; end if;
    end if;

    if coalesce((l->>'registration')::boolean, false) then
      if (v_member is not null and exists (select 1 from public.member_fees where member_id = v_member and kind = 'registration' and status <> 'due'))
         or exists (select 1 from public.remittance_lines x join public.remittances r on r.id = x.remittance_id
                    where x.item = 'registration' and r.status in ('pending', 'confirmed') and r.id <> v_id
                      and (x.member_id = v_member or (v_phone is not null and x.member_phone = v_phone))) then
        raise exception 'Registration for one of these members is already paid or waiting to be checked';
      end if;
      insert into public.remittance_lines (remittance_id, member_id, member_name, member_phone, item, amount_minor)
      values (v_id, v_member, v_name, v_phone, 'registration', 60000);
      v_total := v_total + 60000;
    end if;
    if coalesce((l->>'passbook')::boolean, false) then
      if (v_member is not null and exists (select 1 from public.member_fees where member_id = v_member and kind = 'passbook'))
         or exists (select 1 from public.remittance_lines x join public.remittances r on r.id = x.remittance_id
                    where x.item = 'passbook' and r.status in ('pending', 'confirmed') and r.id <> v_id
                      and (x.member_id = v_member or (v_phone is not null and x.member_phone = v_phone))) then
        raise exception 'One of these members already has a Passbook';
      end if;
      insert into public.remittance_lines (remittance_id, member_id, member_name, member_phone, item, amount_minor)
      values (v_id, v_member, v_name, v_phone, 'passbook', 10000);
      v_total := v_total + 10000;
    end if;
    if coalesce(nullif((l->>'maintenance_months'), '')::int, 0) > 0 then
      if (select role::text from public.profiles where id = v_member) in ('admin', 'operations', 'officer') then
        raise exception 'Staff do not pay the maintenance fee';
      end if;
      insert into public.remittance_lines (remittance_id, member_id, member_name, member_phone, item, amount_minor)
      values (v_id, v_member, v_name, v_phone, 'maintenance', public.maintenance_fee_minor() * (l->>'maintenance_months')::int);
      v_total := v_total + public.maintenance_fee_minor() * (l->>'maintenance_months')::int;
    end if;
    v_sav := coalesce(nullif(l->>'savings_minor', '')::bigint, 0);
    if v_sav < 0 or v_sav % 100 <> 0 then raise exception 'Savings must be whole shillings'; end if;
    if v_sav > 0 then
      insert into public.remittance_lines (remittance_id, member_id, member_name, member_phone, item, amount_minor)
      values (v_id, v_member, v_name, v_phone, 'savings', v_sav);
      v_total := v_total + v_sav;
    end if;

    -- Weekly repayment on the client's open Duka Stock order.
    v_rep := coalesce(nullif(l->>'repayment_minor', '')::bigint, 0);
    if v_rep < 0 or v_rep % 100 <> 0 then raise exception 'Repayments must be whole shillings'; end if;
    if v_rep > 0 then
      v_req := nullif(l->>'request_id', '')::uuid;
      select * into rq from public.stock_requests where id = v_req;
      if v_member is null or rq.id is null or rq.member_id <> v_member then
        raise exception 'Choose the order this repayment is for';
      end if;
      if rq.status::text not in ('supplier_paid', 'delivered') then
        raise exception 'Order % is not taking repayments', rq.ref;
      end if;
      v_owed := public.order_owed_after_pending(rq.id);
      if v_rep > v_owed then
        raise exception 'Order % has KSh % left to pay (after collections waiting to be checked). The repayment of KSh % is too much.',
          rq.ref, to_char(v_owed / 100, 'FM999,999,999'), to_char(v_rep / 100, 'FM999,999,999');
      end if;
      insert into public.remittance_lines (remittance_id, member_id, member_name, member_phone, item, amount_minor, request_id)
      values (v_id, v_member, null, null, 'repayment', v_rep, rq.id);
      v_total := v_total + v_rep;
    end if;
  end loop;

  if v_total = 0 then raise exception 'Nothing to send: enter a repayment, tick registration or Passbook, or enter savings'; end if;
  if v_paid <> v_total then
    raise exception 'The members add up to KSh % but the M-Pesa payments add up to KSh %. Check who paid what.',
      to_char(v_total / 100, 'FM999,999,999'), to_char(v_paid / 100, 'FM999,999,999');
  end if;
  return v_id;
end;
$function$;

create or replace function public.review_remittance(p_remittance uuid, p_accept boolean, p_note text)
 returns void
 language plpgsql
 security definer
 set search_path to ''
as $function$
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

  if public.is_owner() and (r.entered_by = auth.uid() or r.amount_minor >= public.dual_approval_minor()) then
    insert into public.audit_log (actor_id, action, target_type, target_id, details)
    values (auth.uid(), 'owner_override.remittance', 'remittance', r.id::text, jsonb_build_object('amount_minor', r.amount_minor, 'accept', p_accept));
  end if;
  if r.entered_by = auth.uid() and not public.is_owner() then
    raise exception 'You recorded this collection, so another admin must confirm it';
  end if;
  if r.amount_minor >= public.dual_approval_minor() and not public.is_owner() then
    if r.first_approved_by is null then
      update public.remittances set first_approved_by = auth.uid(), first_approved_at = now() where id = r.id;
      insert into public.audit_log (actor_id, action, target_type, target_id, details)
      values (auth.uid(), 'remittance.first_approval', 'remittance', r.id::text, jsonb_build_object('amount_minor', r.amount_minor));
      return;
    elsif r.first_approved_by = auth.uid() then
      raise exception 'You already approved this. A second admin must confirm it';
    end if;
  end if;

  select coalesce(sum(amount_minor) filter (where paid_to = 'kcb'), 0), coalesce(sum(amount_minor) filter (where paid_to = 'gab'), 0)
    into v_kcb, v_gab from public.remittance_payments where remittance_id = r.id;
  if v_kcb + v_gab = 0 then v_kcb := r.amount_minor; end if;
  if v_kcb > 0 then v_lines := v_lines || jsonb_build_array(jsonb_build_object('account_code', '1100', 'debit_minor', v_kcb)); end if;
  if v_gab > 0 then v_lines := v_lines || jsonb_build_array(jsonb_build_object('account_code', '1250', 'debit_minor', v_gab)); end if;

  for x in select * from public.remittance_lines where remittance_id = r.id order by id loop
    n := n + 1;
    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      'account_code', case x.item when 'registration' then '4110' when 'passbook' then '4120' when 'maintenance' then '4130'
                                  when 'repayment' then '1290' else '2300' end,
      'credit_minor', x.amount_minor));
    continue when x.member_id is null;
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
    elsif x.item = 'maintenance' then
      perform public.apply_maintenance(x.member_id, x.amount_minor, r.mpesa_ref || '-' || n);
    elsif x.item = 'passbook' then
      insert into public.member_fees (member_id, kind, amount_minor, breakdown, status, method, reference, paid_at)
      values (x.member_id, 'passbook', 10000,
        jsonb_build_array(jsonb_build_object('account_code', '4120', 'label', 'Passbook', 'amount_minor', 10000)),
        'paid', 'bank', r.mpesa_ref || '-' || n, now());
    elsif x.item = 'repayment' then
      perform public.record_stock_payment(x.request_id, x.amount_minor, r.mpesa_ref || '-' || n, 'collection');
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
$function$;

-- The officer's list now shows each client's open order: what is left, what is due next and what is late.
drop function if exists public.my_registrations();
create function public.my_registrations()
 returns table(member_id uuid, full_name text, phone text, status text, member_type text, starter_pack text, has_passbook boolean,
               savings_minor bigint, registered_at timestamp with time zone, maintenance_due_months integer, open_order jsonb)
 language sql
 stable security definer
 set search_path to ''
as $function$
  with mine as (
    select p.id, p.full_name, p.phone, p.status::text as status, p.member_type, p.created_at
    from public.profiles p where p.registered_by = auth.uid() and public.is_officer()
    union all
    select null, q.full_name, q.phone, 'not_signed_up', q.member_type, q.created_at
    from public.quick_registrations q where q.officer_id = auth.uid() and q.claimed_by is null and public.is_officer()
  ),
  lines as (
    select x.member_phone as phone, x.item, x.amount_minor, r.status, r.submitted_at
    from public.remittance_lines x join public.remittances r on r.id = x.remittance_id
    where x.member_id is null and x.member_phone is not null and r.status in ('pending', 'confirmed')
  ),
  months as (
    select m.phone,
      (extract(year from age(date_trunc('month', now() at time zone 'Africa/Nairobi'),
         date_trunc('month', least(m.created_at, coalesce((select min(l.submitted_at) from lines l where l.phone = m.phone), m.created_at)) at time zone 'Africa/Nairobi'))) * 12
       + extract(month from age(date_trunc('month', now() at time zone 'Africa/Nairobi'),
         date_trunc('month', least(m.created_at, coalesce((select min(l.submitted_at) from lines l where l.phone = m.phone), m.created_at)) at time zone 'Africa/Nairobi'))) + 1)::int as owed
    from mine m where m.id is null
  )
  select m.id, m.full_name, m.phone, m.status, m.member_type,
         case when m.id is not null then
           coalesce((select f.status from public.member_fees f where f.member_id = m.id and f.kind = 'registration'), 'not yet')
         else coalesce((select case when bool_or(l.status = 'confirmed') then 'paid' else 'checking' end
                        from lines l where l.phone = m.phone and l.item = 'registration'), 'not yet') end,
         case when m.id is not null then exists (select 1 from public.member_fees f where f.member_id = m.id and f.kind = 'passbook')
         else exists (select 1 from lines l where l.phone = m.phone and l.item = 'passbook') end,
         case when m.id is not null then coalesce((select sum(s.amount_minor) from public.savings_deposits s where s.member_id = m.id), 0)
         else coalesce((select sum(l.amount_minor) from lines l where l.phone = m.phone and l.item = 'savings' and l.status = 'confirmed'), 0) end::bigint,
         m.created_at,
         case when m.id is not null then
           (select count(*) from public.member_fees f where f.member_id = m.id and f.kind = 'maintenance' and f.status = 'due')::int
           - coalesce((select sum(x.amount_minor) / public.maintenance_fee_minor() from public.remittance_lines x join public.remittances r on r.id = x.remittance_id
                       where x.member_id = m.id and x.item = 'maintenance' and r.status = 'pending'), 0)::int
         else greatest(0, (select owed from months where months.phone = m.phone)
           - coalesce((select sum(l.amount_minor) / public.maintenance_fee_minor() from lines l where l.phone = m.phone and l.item = 'maintenance'), 0)::int) end,
         case when m.id is not null then (
           select jsonb_build_object(
             'request_id', r.id, 'ref', r.ref,
             'owed_minor', public.order_owed_after_pending(r.id),
             'checking_minor', r.sale_price_minor - r.paid_minor - public.order_owed_after_pending(r.id),
             'late_minor', coalesce((select sum(i.amount_minor - i.paid_minor) from public.stock_instalments i
                                     where i.request_id = r.id and i.paid_minor < i.amount_minor and i.due_date < public.nairobi_today()), 0),
             'next_due_date', (select min(i.due_date) from public.stock_instalments i where i.request_id = r.id and i.paid_minor < i.amount_minor),
             'next_due_minor', (select i.amount_minor - i.paid_minor from public.stock_instalments i
                                where i.request_id = r.id and i.paid_minor < i.amount_minor order by i.seq limit 1))
           from public.stock_requests r
           where r.member_id = m.id and r.status::text in ('supplier_paid', 'delivered')
           order by r.supplier_paid_at limit 1)
         end
  from mine m
  order by m.created_at desc
  limit 300;
$function$;
revoke execute on function public.my_registrations() from public, anon;
grant execute on function public.my_registrations() to authenticated;
