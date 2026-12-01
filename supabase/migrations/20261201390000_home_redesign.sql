-- New Home screens: promise to pay, and one call each for the officer's day, finance's day and the client's officer.

-- A client who can't pay today promises a date. The officer records it; it shows on the client's row until then.
create table if not exists public.payment_promises (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.stock_requests (id),
  member_id uuid not null references public.profiles (id),
  promised_for date not null,
  amount_minor bigint check (amount_minor is null or (amount_minor > 0 and amount_minor % 100 = 0)),
  note text check (note is null or length(note) <= 200),
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now()
);
create index if not exists payment_promises_request_idx on public.payment_promises (request_id, created_at desc);
create index if not exists payment_promises_created_by_idx on public.payment_promises (created_by);
create index if not exists payment_promises_member_idx on public.payment_promises (member_id);
alter table public.payment_promises enable row level security;
revoke all on public.payment_promises from anon, authenticated;
drop policy if exists "staff and own read" on public.payment_promises;
create policy "staff and own read" on public.payment_promises for select to authenticated
  using (member_id = auth.uid() or public.is_officer());
grant select on public.payment_promises to authenticated;

create or replace function public.record_promise(p_request uuid, p_date date, p_amount_minor bigint default null, p_note text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare r public.stock_requests; v_id uuid; v_today date := public.nairobi_today();
begin
  if not public.is_officer() then raise exception 'Field officers only'; end if;
  select * into r from public.stock_requests where id = p_request;
  if r.id is null or r.status::text not in ('supplier_paid', 'delivered') then raise exception 'This order is not being repaid'; end if;
  if not (public.is_staff() or coalesce(r.entered_by, public.member_officer(r.member_id)) = auth.uid()) then
    raise exception 'You can only record promises for your own clients'; end if;
  if p_date is null or p_date < v_today or p_date > v_today + 30 then raise exception 'Pick a date in the next 30 days'; end if;
  insert into public.payment_promises (request_id, member_id, promised_for, amount_minor, note, created_by)
  values (r.id, r.member_id, p_date, p_amount_minor, nullif(trim(coalesce(p_note, '')), ''), auth.uid())
  returning id into v_id;
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'repayment.promise', 'stock_request', r.id::text, jsonb_build_object('promised_for', p_date, 'amount_minor', p_amount_minor));
  return v_id;
end;
$$;

-- The officer's day: what came in today, what is still due today or late, and the visit list.
create or replace function public.officer_today() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_today date := public.nairobi_today(); v_out jsonb;
begin
  if not public.is_officer() then raise exception 'Field officers only'; end if;
  with w as (select * from public.repayment_watchlist()),
  mine as (
    select r.id from public.stock_requests r
    where r.status::text in ('supplier_paid', 'delivered', 'completed')
      and (public.is_staff() or coalesce(r.entered_by, public.member_officer(r.member_id)) = auth.uid())
  ),
  visits as (
    select w.request_id, w.ref, w.member_name, w.member_phone, w.officer_name, w.next_due_date, w.days_late,
      case when w.overdue_minor > 0 then w.overdue_minor else coalesce(w.next_due_minor, 0) end as amount_minor,
      w.overdue_minor > 0 as late,
      (select pp.promised_for from public.payment_promises pp where pp.request_id = w.request_id and pp.promised_for >= v_today order by pp.created_at desc limit 1) as promised_for
    from w where w.overdue_minor > 0 or w.next_due_date = v_today
  )
  select jsonb_build_object(
    'today', v_today,
    'collected_today_minor', coalesce((select sum(s.amount_minor) from public.stock_payments s join mine on mine.id = s.request_id
        where (s.received_at at time zone 'Africa/Nairobi')::date = v_today), 0),
    'to_collect_minor', coalesce((select sum(amount_minor) from visits), 0),
    'late', (select count(*) from visits where late),
    'due_today', (select count(*) from visits where not late),
    'visits', coalesce((select jsonb_agg(to_jsonb(vv) order by vv.late desc, vv.days_late desc, vv.member_name) from visits vv), '[]'::jsonb)
  ) into v_out;
  return v_out;
end;
$$;

-- Finance's day in one call: money in and out of the bank today, late book, what Pesara owes staff, and what is waiting.
create or replace function public.finance_today() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_today date := public.nairobi_today(); v_bank uuid;
begin
  if not public.is_staff() then raise exception 'Admin or operations only'; end if;
  select id into v_bank from public.ledger_accounts where code = '1100' and owner_id is null;
  return jsonb_build_object(
    'today', v_today,
    'in_minor', case when public.is_admin() then coalesce((select sum(l.debit_minor) from public.journal_lines l join public.journal_entries e on e.id = l.entry_id
        where l.account_id = v_bank and e.posted_at >= (v_today::timestamp at time zone 'Africa/Nairobi')), 0) end,
    'out_minor', case when public.is_admin() then coalesce((select sum(l.credit_minor) from public.journal_lines l join public.journal_entries e on e.id = l.entry_id
        where l.account_id = v_bank and e.posted_at >= (v_today::timestamp at time zone 'Africa/Nairobi')), 0) end,
    'owed_to_staff_minor', case when public.is_admin() then coalesce((select sum(l.credit_minor - l.debit_minor) from public.journal_lines l
        join public.ledger_accounts a on a.id = l.account_id where a.code = '2400'), 0) end,
    'late_minor', coalesce((select sum(w.overdue_minor) from public.repayment_watchlist() w), 0),
    'late_clients', (select count(*) from public.repayment_watchlist() w where w.overdue_minor > 0),
    'book_minor', coalesce((select sum(r.sale_price_minor - r.paid_minor) from public.stock_requests r where r.status::text in ('supplier_paid', 'delivered')), 0),
    'approve', (select count(*) from public.stock_requests r where r.status::text = 'requested'),
    'approve_minor', coalesce((select sum(r.requested_total_minor) from public.stock_requests r where r.status::text = 'requested'), 0),
    'payout', (select count(*) from public.stock_requests r where r.status::text = 'accepted'),
    'payout_minor', coalesce((select sum(r.cost_minor) from public.stock_requests r where r.status::text = 'accepted'), 0),
    'claims', (select count(*) from public.payment_claims c where c.status::text = 'pending'),
    'remits', (select count(*) from public.remittances x where x.status::text = 'pending'),
    'withdrawals', (select count(*) from public.savings_withdrawals s where s.status::text = 'pending'),
    'withdrawals_minor', coalesce((select sum(s.amount_minor) from public.savings_withdrawals s where s.status::text = 'pending'), 0),
    'members', (select count(*) from public.profiles p where p.role::text = 'member' and p.status::text = 'under_review'));
end;
$$;

-- The client's own field officer, so the Home screen can offer "Call Fred".
create or replace function public.my_officer() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('name', split_part(coalesce(o.full_name, ''), ' ', 1), 'phone', o.phone)
  from public.profiles o
  where o.id = coalesce(
    (select r.entered_by from public.stock_requests r join public.profiles e on e.id = r.entered_by
      where r.member_id = auth.uid() and e.role::text in ('officer', 'operations') order by r.created_at desc limit 1),
    public.member_officer(auth.uid()))
    and o.role::text in ('officer', 'operations', 'admin');
$$;

revoke all on function public.record_promise(uuid, date, bigint, text), public.officer_today(), public.finance_today(), public.my_officer() from public, anon;
grant execute on function public.record_promise(uuid, date, bigint, text), public.officer_today(), public.finance_today(), public.my_officer() to authenticated;
