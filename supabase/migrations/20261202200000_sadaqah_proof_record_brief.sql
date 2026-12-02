-- Sadaqah round-up, order proof for audit, the member's repayment record, and the owner's morning SMS.

-- 1. Sadaqah: members can round up when they pay their officer. The extra is held in its own account
--    (2700) and paid out by an admin to a named recipient. Everyone sees the community total.
insert into public.ledger_accounts (code, name, type)
values ('2700', 'Sadaqah held for distribution', 'liability')
on conflict (code) do nothing;

create table if not exists public.sadaqah_gifts (
  id bigint generated always as identity primary key,
  member_id uuid references public.profiles (id),
  amount_minor bigint not null check (amount_minor > 0),
  remittance_id uuid references public.remittances (id),
  given_at timestamptz not null default now()
);
create table if not exists public.sadaqah_payouts (
  id uuid primary key default gen_random_uuid(),
  recipient text not null check (length(recipient) between 3 and 120),
  amount_minor bigint not null check (amount_minor > 0 and amount_minor % 100 = 0),
  reference text not null unique check (length(reference) between 4 and 40),
  note text,
  paid_by uuid not null references public.profiles (id),
  paid_at timestamptz not null default now()
);
alter table public.sadaqah_gifts enable row level security;
alter table public.sadaqah_payouts enable row level security;
drop policy if exists "own or staff read gifts" on public.sadaqah_gifts;
create policy "own or staff read gifts" on public.sadaqah_gifts for select to authenticated
  using (member_id = (select auth.uid()) or (select public.is_staff()));
drop policy if exists "staff read sadaqah payouts" on public.sadaqah_payouts;
create policy "staff read sadaqah payouts" on public.sadaqah_payouts for select to authenticated using ((select public.is_staff()));
revoke insert, update, delete on public.sadaqah_gifts, public.sadaqah_payouts from anon, authenticated;

alter table public.remittance_lines drop constraint if exists remittance_lines_item_check;
alter table public.remittance_lines add constraint remittance_lines_item_check
  check (item in ('registration', 'passbook', 'savings', 'maintenance', 'repayment', 'sadaqah'));

do $$
declare d text;
begin
  d := pg_get_functiondef('public.submit_collection(jsonb,jsonb)'::regprocedure);
  if position('sadaqah_minor' in d) = 0 then
    d := replace(d, '  v_owed bigint;', '  v_owed bigint;
  v_sad bigint;');
    d := replace(d, '    v_rep := coalesce(nullif(l->>''repayment_minor'', '''')::bigint, 0);', '    v_sad := coalesce(nullif(l->>''sadaqah_minor'', '''')::bigint, 0);
    if v_sad < 0 or v_sad % 100 <> 0 or v_sad > 500000 then raise exception ''Sadaqah must be whole shillings, up to KSh 5,000''; end if;
    if v_sad > 0 then
      insert into public.remittance_lines (remittance_id, member_id, member_name, member_phone, item, amount_minor)
      values (v_id, v_member, v_name, v_phone, ''sadaqah'', v_sad);
      v_total := v_total + v_sad;
    end if;

    v_rep := coalesce(nullif(l->>''repayment_minor'', '''')::bigint, 0);');
    if position('sadaqah_minor' in d) = 0 or position('v_sad bigint;' in d) = 0 then raise exception 'submit_collection sadaqah patch failed'; end if;
    execute d;
  end if;

  d := pg_get_functiondef('public.review_remittance(uuid,boolean,text)'::regprocedure);
  if position('sadaqah' in d) = 0 then
    d := replace(d, 'when ''repayment'' then ''1290'' else ''2300'' end', 'when ''repayment'' then ''1290'' when ''sadaqah'' then ''2700'' else ''2300'' end');
    d := replace(d, '    continue when x.member_id is null;', '    if x.item = ''sadaqah'' then
      insert into public.sadaqah_gifts (member_id, amount_minor, remittance_id) values (x.member_id, x.amount_minor, r.id);
      continue;
    end if;
    continue when x.member_id is null;');
    if position('''sadaqah'' then ''2700''' in d) = 0 or position('insert into public.sadaqah_gifts' in d) = 0 then raise exception 'review_remittance sadaqah patch failed'; end if;
    execute d;
  end if;
end $$;

create or replace function public.sadaqah_summary() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'given_minor', coalesce((select sum(amount_minor) from public.sadaqah_gifts), 0),
    'givers', (select count(distinct coalesce(member_id::text, id::text)) from public.sadaqah_gifts),
    'this_month_minor', coalesce((select sum(amount_minor) from public.sadaqah_gifts where given_at >= date_trunc('month', now() at time zone 'Africa/Nairobi') at time zone 'Africa/Nairobi'), 0),
    'paid_out_minor', coalesce((select sum(amount_minor) from public.sadaqah_payouts), 0),
    'mine_minor', coalesce((select sum(amount_minor) from public.sadaqah_gifts where member_id = auth.uid()), 0),
    'payouts', case when public.is_staff() then coalesce((select jsonb_agg(jsonb_build_object('recipient', recipient, 'amount_minor', amount_minor, 'reference', reference, 'paid_at', paid_at) order by paid_at desc) from public.sadaqah_payouts), '[]'::jsonb) end,
    'recipients', coalesce((select jsonb_agg(distinct recipient) from public.sadaqah_payouts), '[]'::jsonb));
$$;
revoke execute on function public.sadaqah_summary() from public, anon;
grant execute on function public.sadaqah_summary() to authenticated;

create or replace function public.record_sadaqah_payout(p_recipient text, p_amount_minor bigint, p_reference text, p_note text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_held bigint;
begin
  if not public.is_admin() then raise exception 'Admins only'; end if;
  if length(trim(coalesce(p_recipient, ''))) < 3 then raise exception 'Name who receives the Sadaqah'; end if;
  if p_amount_minor is null or p_amount_minor <= 0 or p_amount_minor % 100 <> 0 then raise exception 'Enter the amount in whole shillings'; end if;
  select coalesce(sum(l.credit_minor - l.debit_minor), 0) into v_held from public.journal_lines l join public.ledger_accounts a on a.id = l.account_id where a.code = '2700';
  if p_amount_minor > v_held then raise exception 'Only % is held for Sadaqah', public.ksh(v_held); end if;
  insert into public.sadaqah_payouts (recipient, amount_minor, reference, note, paid_by)
  values (trim(p_recipient), p_amount_minor, upper(trim(p_reference)), nullif(trim(p_note), ''), auth.uid()) returning id into v_id;
  perform public.post_journal_entry('sadaqah_payout', v_id::text, 'Sadaqah to ' || trim(p_recipient),
    jsonb_build_array(jsonb_build_object('account_code', '2700', 'debit_minor', p_amount_minor),
                      jsonb_build_object('account_code', '1100', 'credit_minor', p_amount_minor)));
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'sadaqah.paid_out', 'sadaqah_payout', v_id::text, jsonb_build_object('recipient', trim(p_recipient), 'amount_minor', p_amount_minor));
  return v_id;
end;
$$;
revoke execute on function public.record_sadaqah_payout(text, bigint, text, text) from public, anon;
grant execute on function public.record_sadaqah_payout(text, bigint, text, text) to authenticated;

-- 2. Proof for audit: everything that shows an order was a real stock sale, on one page.
create or replace function public.order_proof(p_request uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r public.stock_requests; res jsonb;
begin
  if not public.is_staff() then raise exception 'Admin or operations only'; end if;
  select * into r from public.stock_requests where id = p_request;
  if r.id is null then raise exception 'Order not found'; end if;
  select jsonb_build_object(
    'ref', r.ref, 'status', r.status::text, 'plan', r.plan_code, 'items', r.items,
    'member', (select jsonb_build_object('name', p.full_name, 'member_no', p.member_no, 'phone', p.phone) from public.profiles p where p.id = r.member_id),
    'officer', (select p.full_name from public.profiles p where p.id = coalesce(r.entered_by, public.member_officer(r.member_id))),
    'supplier', jsonb_build_object('name', r.supplier_name, 'pays_via', r.supplier_payment, 'payout_ref', r.supplier_payment_ref, 'paid_at', r.supplier_paid_at),
    'money', jsonb_build_object('cost_minor', r.cost_minor, 'deposit_minor', r.deposit_minor, 'markup_minor', r.markup_minor, 'sale_price_minor', r.sale_price_minor,
      'processing_fee_minor', r.processing_fee_minor, 'paid_minor', r.paid_minor, 'owed_minor', coalesce(r.sale_price_minor, 0) - r.paid_minor),
    'dates', jsonb_build_object('requested', r.created_at, 'offered', r.offered_at, 'accepted', r.accepted_at, 'paid_out', r.supplier_paid_at, 'completed', r.completed_at),
    'contracts', coalesce((select jsonb_agg(jsonb_build_object('kind', c.kind, 'status', c.status, 'signed_at', c.signed_at, 'version', c.template_version) order by c.kind)
                           from public.contracts c where c.request_id = r.id), '[]'::jsonb),
    'receipts', coalesce((select jsonb_agg(jsonb_build_object('kind', o.kind, 'amount_minor', o.amount_minor, 'note', o.note, 'has_photo', o.photo_path is not null, 'uploaded_at', o.uploaded_at) order by o.uploaded_at)
                          from public.order_receipts o where o.request_id = r.id), '[]'::jsonb),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('amount_minor', s.amount_minor, 'method', s.method, 'reference', s.reference, 'received_at', s.received_at) order by s.received_at)
                          from public.stock_payments s where s.request_id = r.id), '[]'::jsonb),
    'schedule', coalesce((select jsonb_agg(jsonb_build_object('seq', i.seq, 'due_date', i.due_date, 'amount_minor', i.amount_minor, 'paid_minor', i.paid_minor, 'paid_at', i.paid_at) order by i.seq)
                          from public.stock_instalments i where i.request_id = r.id), '[]'::jsonb),
    'checks', jsonb_build_object(
      'signed', exists (select 1 from public.contracts c where c.request_id = r.id and c.kind = 'murabaha' and c.status = 'signed'),
      'receipt', exists (select 1 from public.order_receipts o where o.request_id = r.id),
      'paid_out_to_wholesaler', r.supplier_payment_ref is not null,
      'schedule_adds_up', coalesce((select sum(i.amount_minor) from public.stock_instalments i where i.request_id = r.id), 0) = coalesce(r.sale_price_minor, 0)),
    'generated_at', now())
  into res;
  return res;
end;
$$;
revoke execute on function public.order_proof(uuid) from public, anon;
grant execute on function public.order_proof(uuid) to authenticated;

-- 3. The member's own record, to keep or show a supplier or lender.
create or replace function public.my_record() returns jsonb
language sql stable security definer set search_path = '' as $$
  with me as (select * from public.profiles where id = auth.uid()),
  inst as (
    select i.* from public.stock_instalments i join public.stock_requests r on r.id = i.request_id
    where r.member_id = auth.uid() and r.status::text in ('supplier_paid', 'delivered', 'completed', 'written_off') and i.paid_at is not null
  )
  select jsonb_build_object(
    'name', me.full_name, 'member_no', me.member_no, 'since', me.created_at,
    'orders_completed', (select count(*) from public.stock_requests where member_id = me.id and status::text = 'completed'),
    'orders_open', (select count(*) from public.stock_requests where member_id = me.id and status::text in ('supplier_paid', 'delivered')),
    'written_off', (select count(*) from public.stock_requests where member_id = me.id and status::text = 'written_off'),
    'stock_minor', coalesce((select sum(cost_minor) from public.stock_requests where member_id = me.id and supplier_paid_at is not null), 0),
    'repaid_minor', coalesce((select sum(paid_minor) from public.stock_requests where member_id = me.id), 0),
    'payments', (select count(*) from inst),
    'on_time', (select count(*) from inst where (paid_at at time zone 'Africa/Nairobi')::date <= due_date),
    'late_now_minor', coalesce((select sum(i.amount_minor - i.paid_minor) from public.stock_instalments i join public.stock_requests r on r.id = i.request_id
                                where r.member_id = me.id and r.status::text in ('supplier_paid', 'delivered') and i.due_date < public.nairobi_today() and i.paid_minor < i.amount_minor), 0),
    'streak', public.member_streak(me.id),
    'as_of', public.nairobi_today(),
    'check_code', upper(substr(md5(me.id::text || public.nairobi_today()::text || 'pesara-record'), 1, 8)))
  from me;
$$;
revoke execute on function public.my_record() from public, anon;
grant execute on function public.my_record() to authenticated;

-- Staff confirm a record someone shows them: same member number and check code (valid for the day it was made).
create or replace function public.check_member_record(p_member_no text, p_code text, p_date date) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when not public.is_officer() then null else coalesce((select jsonb_build_object('name', p.full_name, 'valid', true)
    from public.profiles p where p.member_no = upper(trim(p_member_no))
      and upper(substr(md5(p.id::text || p_date::text || 'pesara-record'), 1, 8)) = upper(trim(p_code))), jsonb_build_object('valid', false)) end;
$$;
revoke execute on function public.check_member_record(text, text, date) from public, anon;
grant execute on function public.check_member_record(text, text, date) to authenticated;

-- 4. Morning brief to the owner at 07:30 Nairobi: yesterday's money in, today's dues, late, and what waits for approval.
create or replace function public.send_morning_brief() returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_today date := public.nairobi_today();
  v_from timestamptz := ((v_today - 1)::timestamp at time zone 'Africa/Nairobi');
  v_to timestamptz := (v_today::timestamp at time zone 'Africa/Nairobi');
  v_in bigint; v_n_in int; v_due bigint; v_due_n int; v_late bigint; v_late_n int;
  v_approve int; v_payout int; v_checks int; v_msg text; v_sent int := 0; o record;
begin
  if auth.uid() is not null then raise exception 'permission denied'; end if;
  select coalesce(sum(amount_minor), 0), count(*) into v_in, v_n_in from public.stock_payments where received_at >= v_from and received_at < v_to;
  v_in := v_in + coalesce((select sum(amount_minor) from public.member_fees where status = 'paid' and paid_at >= v_from and paid_at < v_to), 0);
  select coalesce(sum(i.amount_minor - i.paid_minor), 0), count(distinct i.request_id) into v_due, v_due_n
  from public.stock_instalments i join public.stock_requests r on r.id = i.request_id
  where r.status::text in ('supplier_paid', 'delivered') and i.due_date = v_today and i.paid_minor < i.amount_minor;
  select coalesce(sum(i.amount_minor - i.paid_minor), 0), count(distinct i.request_id) into v_late, v_late_n
  from public.stock_instalments i join public.stock_requests r on r.id = i.request_id
  where r.status::text in ('supplier_paid', 'delivered') and i.due_date < v_today and i.paid_minor < i.amount_minor;
  select count(*) into v_approve from public.stock_requests where status::text = 'requested';
  select count(*) into v_payout from public.stock_requests where status::text = 'accepted';
  v_checks := (select count(*) from public.remittances where status = 'pending') + (select count(*) from public.payment_claims where status::text = 'pending');
  v_msg := 'Pesara ' || to_char(v_today, 'Dy DD Mon') || chr(10)
    || 'In yesterday: ' || public.ksh(v_in) || chr(10)
    || 'Due today: ' || v_due_n || ' (' || public.ksh(v_due) || ')' || chr(10)
    || 'Late: ' || v_late_n || ' (' || public.ksh(v_late) || ')' || chr(10)
    || 'Waiting: ' || v_approve || ' to approve, ' || v_payout || ' to pay out, ' || v_checks || ' payments to check';
  for o in select phone from public.owner_phones loop
    continue when exists (select 1 from public.sms_outbox where source_type = 'morning_brief' and source_id = v_today::text and phone = o.phone);
    insert into public.sms_outbox (phone, message, source_type, source_id) values (o.phone, v_msg, 'morning_brief', v_today::text);
    v_sent := v_sent + 1;
  end loop;
  return v_sent;
end;
$$;
revoke execute on function public.send_morning_brief() from public, anon, authenticated;

do $$ begin
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'pesara-morning-brief';
    perform cron.schedule('pesara-morning-brief', '30 4 * * *', 'select public.send_morning_brief()');
  end if;
end $$;
