-- Repayment reminders and a watchlist, so everyone stays up to date with what members owe.
--  * Every morning (08:10 Nairobi) members get an SMS the day before a weekly payment, on the day,
--    and when it is late (1, 3, 7, 14, 21 and 28 days). Never a late charge.
--  * Maintenance: a reminder on the 1st and on the 4th if the month is still unpaid.
--  * Each field officer gets one SMS a day listing who is due today and who is late.
--  * The SMS queue is sent every 10 minutes. Rows are claimed atomically, so nothing is sent twice.
-- Also: a supplier payment can be recorded as paid from a staff member's own M-Pesa (with its charge),
-- the same way as facilitation.

-- ---------------------------------------------------------------- SMS queue claiming
alter table public.sms_outbox drop constraint sms_outbox_status_check;
alter table public.sms_outbox add constraint sms_outbox_status_check check (status in ('pending', 'sending', 'sent', 'failed'));
alter table public.sms_outbox add column claimed_at timestamptz;

create or replace function public.claim_sms_batch(p_limit int default 50)
returns setof public.sms_outbox
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.sms_outbox set status = 'pending' where status = 'sending' and claimed_at < now() - interval '10 minutes';
  return query
  update public.sms_outbox s set status = 'sending', claimed_at = now()
  where s.id in (select id from public.sms_outbox where status = 'pending' and attempts < 5
                 order by id limit p_limit for update skip locked)
  returning s.*;
end;
$$;
revoke execute on function public.claim_sms_batch(int) from public, anon, authenticated;
grant execute on function public.claim_sms_batch(int) to service_role;

-- ---------------------------------------------------------------- who looks after a member
create or replace function public.member_officer(p_member uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select q.officer_id from public.quick_registrations q where q.claimed_by = p_member order by q.created_at desc limit 1),
    (select o.officer_id from public.officer_registrations o where o.claimed_by = p_member order by o.created_at desc limit 1));
$$;
revoke execute on function public.member_officer(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------- watchlist
-- One row per open order: what is due next, what is late, who the officer is.
create or replace function public.repayment_watchlist()
returns table (request_id uuid, ref text, member_id uuid, member_name text, member_phone text, officer_name text,
               next_due_date date, next_due_minor bigint, overdue_minor bigint, days_late int, owed_minor bigint, express boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_today date := public.nairobi_today();
begin
  if not public.is_officer() then raise exception 'Staff only'; end if;
  return query
  with o as (
    select r.*, coalesce(r.entered_by, public.member_officer(r.member_id)) as officer_id
    from public.stock_requests r where r.status in ('supplier_paid', 'delivered')
  )
  select o.id, o.ref, o.member_id, p.full_name, p.phone, op.full_name,
    (select min(i.due_date) from public.stock_instalments i where i.request_id = o.id and i.paid_minor < i.amount_minor),
    (select (i.amount_minor - i.paid_minor) from public.stock_instalments i where i.request_id = o.id and i.paid_minor < i.amount_minor order by i.seq limit 1),
    coalesce((select sum(i.amount_minor - i.paid_minor) from public.stock_instalments i where i.request_id = o.id and i.due_date < v_today), 0)::bigint,
    coalesce((select (v_today - min(i.due_date)) from public.stock_instalments i where i.request_id = o.id and i.paid_minor < i.amount_minor and i.due_date < v_today), 0)::int,
    o.sale_price_minor - o.paid_minor, o.express
  from o
  join public.profiles p on p.id = o.member_id
  left join public.profiles op on op.id = o.officer_id
  where public.is_staff() or o.officer_id = auth.uid()
  order by 10 desc, 7 nulls last;
end;
$$;
revoke execute on function public.repayment_watchlist() from public, anon;
grant execute on function public.repayment_watchlist() to authenticated;

-- ---------------------------------------------------------------- daily reminders
create or replace function public.queue_repayment_reminders(p_today date default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today date := coalesce(p_today, public.nairobi_today());
  v_pay text := (select 'Paybill ' || paybill || coalesce(' Acc ' || account_no, '') from public.payment_settings);
  v_member int := 0;
  v_maint int := 0;
  v_officer int := 0;
  r record;
  v_msg text;
  v_key text;
begin
  if auth.uid() is not null and not public.is_admin() then raise exception 'Admins only'; end if;

  -- Members: one SMS per open order per day at most.
  for r in
    select o.id, o.ref, p.phone,
      (select min(i.due_date) from public.stock_instalments i where i.request_id = o.id and i.paid_minor < i.amount_minor) as next_due,
      (select i.amount_minor - i.paid_minor from public.stock_instalments i where i.request_id = o.id and i.paid_minor < i.amount_minor order by i.seq limit 1) as next_amt,
      coalesce((select sum(i.amount_minor - i.paid_minor) from public.stock_instalments i where i.request_id = o.id and i.due_date < v_today), 0) as late_amt
    from public.stock_requests o join public.profiles p on p.id = o.member_id
    where o.status in ('supplier_paid', 'delivered')
  loop
    continue when r.next_due is null;
    v_msg := null;
    if r.late_amt > 0 and (v_today - r.next_due) in (1, 3, 7, 14, 21, 28) then
      v_msg := 'Pesara ' || r.ref || ': ' || public.ksh(r.late_amt) || ' was due on ' || to_char(r.next_due, 'DD Mon')
        || ' and is still unpaid. There is no extra charge. Please pay to ' || v_pay || ', or call your officer if you need a new plan.';
    elsif r.late_amt = 0 and r.next_due = v_today + 1 then
      v_msg := 'Pesara ' || r.ref || ': your weekly payment of ' || public.ksh(r.next_amt) || ' is due tomorrow. Pay to ' || v_pay || '. Asante.';
    elsif r.late_amt = 0 and r.next_due = v_today then
      v_msg := 'Pesara ' || r.ref || ': your weekly payment of ' || public.ksh(r.next_amt) || ' is due today. Pay to ' || v_pay || '. Ignore this if you have paid.';
    end if;
    continue when v_msg is null;
    v_key := r.id::text || ':' || v_today::text;
    if not exists (select 1 from public.sms_outbox where source_type = 'repayment_reminder' and source_id = v_key) then
      insert into public.sms_outbox (phone, message, source_type, source_id) values (r.phone, v_msg, 'repayment_reminder', v_key);
      v_member := v_member + 1;
    end if;
  end loop;

  -- Maintenance: the 1st and the 4th of the month.
  if extract(day from v_today) in (1, 4) then
    for r in
      select p.id, p.phone, count(*) as months, sum(f.amount_minor) as owed
      from public.member_fees f join public.profiles p on p.id = f.member_id
      where f.kind = 'maintenance' and f.status = 'due' and p.status = 'active' and f.period <= date_trunc('month', v_today)::date
      group by p.id, p.phone
    loop
      v_key := r.id::text || ':' || v_today::text;
      continue when exists (select 1 from public.sms_outbox where source_type = 'maintenance_reminder' and source_id = v_key);
      insert into public.sms_outbox (phone, message, source_type, source_id)
      values (r.phone, 'Pesara: your monthly maintenance ' || case when r.months > 1 then 'for ' || r.months || ' months, ' || public.ksh(r.owed) else 'of ' || public.ksh(r.owed) end
        || ', is due by the 5th. Pay to ' || v_pay || '. New stock orders wait until it is paid. No penalty is ever added.',
        'maintenance_reminder', v_key);
      v_maint := v_maint + 1;
    end loop;
  end if;

  -- Officers: one summary a day of who is due today and who is late.
  for r in
    with o as (
      select coalesce(sr.entered_by, public.member_officer(sr.member_id)) as officer_id, p.full_name, p.phone,
        coalesce((select sum(i.amount_minor - i.paid_minor) from public.stock_instalments i where i.request_id = sr.id and i.due_date < v_today), 0) as late_amt,
        coalesce((select sum(i.amount_minor - i.paid_minor) from public.stock_instalments i where i.request_id = sr.id and i.due_date = v_today), 0) as today_amt
      from public.stock_requests sr join public.profiles p on p.id = sr.member_id
      where sr.status in ('supplier_paid', 'delivered')
    )
    select o.officer_id, op.phone as officer_phone,
      count(*) filter (where o.today_amt > 0) as due_n, coalesce(sum(o.today_amt), 0) as due_amt,
      count(*) filter (where o.late_amt > 0) as late_n, coalesce(sum(o.late_amt), 0) as late_amt,
      string_agg(case when o.late_amt > 0 or o.today_amt > 0 then coalesce(split_part(o.full_name, ' ', 1), o.phone)
                      || ' ' || public.ksh(o.late_amt + o.today_amt) end, ', ') as names
    from o join public.profiles op on op.id = o.officer_id
    group by o.officer_id, op.phone
    having count(*) filter (where o.today_amt > 0 or o.late_amt > 0) > 0
  loop
    v_key := r.officer_id::text || ':' || v_today::text;
    continue when exists (select 1 from public.sms_outbox where source_type = 'officer_digest' and source_id = v_key);
    insert into public.sms_outbox (phone, message, source_type, source_id)
    values (r.officer_phone, left('Pesara today: ' || r.due_n || ' due (' || public.ksh(r.due_amt) || '), ' || r.late_n || ' late ('
      || public.ksh(r.late_amt) || '). ' || coalesce(r.names, '') || '. Details in the app under Repayments.', 480),
      'officer_digest', v_key);
    v_officer := v_officer + 1;
  end loop;

  return jsonb_build_object('members', v_member, 'maintenance', v_maint, 'officers', v_officer);
end;
$$;
revoke execute on function public.queue_repayment_reminders(date) from public, anon;
grant execute on function public.queue_repayment_reminders(date) to authenticated;

-- ---------------------------------------------------------------- paying a supplier from staff funds
do $$
declare d text;
begin
  d := pg_get_functiondef('public.mark_supplier_paid(uuid,text)'::regprocedure);
  d := replace(d, 'public.mark_supplier_paid(p_request uuid, p_reference text)',
                  'public.mark_supplier_paid_from(p_request uuid, p_reference text, p_paid_from text, p_fee_minor bigint)');
  d := replace(d, $a$jsonb_build_object('account_code', '1100', 'credit_minor', r.cost_minor)$a$,
                  $b$jsonb_build_object('account_code', case when p_paid_from = 'staff' then '2400' else '1100' end,
                       'credit_minor', r.cost_minor + coalesce(p_fee_minor, 0))$b$);
  d := replace(d, $a$  if r.markup_minor > 0 then$a$, $b$  if coalesce(p_fee_minor, 0) > 0 then
    v_lines := v_lines || jsonb_build_array(jsonb_build_object('account_code', '5110', 'debit_minor', p_fee_minor));
  end if;
  if r.markup_minor > 0 then$b$);
  d := replace(d, $a$  if length(trim(coalesce(p_reference, ''))) < 4 then$a$, $b$  if coalesce(p_paid_from, '') not in ('kcb', 'staff') then raise exception 'Say whether KCB or staff paid'; end if;
  if coalesce(p_fee_minor, 0) < 0 or coalesce(p_fee_minor, 0) % 100 <> 0 then raise exception 'Enter the charge in whole shillings'; end if;
  if length(trim(coalesce(p_reference, ''))) < 4 then$b$);
  if position('mark_supplier_paid_from' in d) = 0 or position('''2400''' in d) = 0 or position('''5110''' in d) = 0
     or position('Say whether KCB' in d) = 0 then
    raise exception 'mark_supplier_paid_from build failed';
  end if;
  execute d;
end $$;
revoke execute on function public.mark_supplier_paid_from(uuid, text, text, bigint) from public, anon;
grant execute on function public.mark_supplier_paid_from(uuid, text, text, bigint) to authenticated;

-- ---------------------------------------------------------------- schedules
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_net') then
    execute 'create extension if not exists pg_net with schema extensions';
  end if;
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    execute $c$select cron.schedule('pesara-reminders-daily', '10 5 * * *', 'select public.queue_repayment_reminders(null)')$c$;
    execute $c$select cron.schedule('pesara-sms-send', '*/10 * * * *',
      $q$select net.http_post(url := 'https://xuykevtljyotigeyefok.supabase.co/functions/v1/sms-outbox',
                              body := '{}'::jsonb, headers := '{"Content-Type": "application/json"}'::jsonb)$q$)$c$;
  end if;
exception when others then
  raise notice 'schedules not set: %', sqlerrm;
end $$;
