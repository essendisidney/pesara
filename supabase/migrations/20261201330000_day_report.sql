-- The day at Pesara, for the owner and finance: payouts, money in, repayments, new members,
-- agreements, what is still owed, and the money position. An SMS summary goes to the people on
-- day_report_recipients at 8:15 pm Nairobi time, with the full report in the app.
create table public.day_report_recipients (
  phone text primary key check (phone ~ '^254[17][0-9]{8}$'),
  full_name text not null,
  added_at timestamptz not null default now()
);
alter table public.day_report_recipients enable row level security;
revoke all on public.day_report_recipients from anon, authenticated;
insert into public.day_report_recipients (phone, full_name) values ('254722210711', 'Sidney Essendi'), ('254704770221', 'Jamila Sophia')
on conflict do nothing;

create or replace function public.day_report(p_day date default null) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_day date := coalesce(p_day, public.nairobi_today()); out jsonb;
begin
  if auth.uid() is not null and not public.is_admin() then raise exception 'Admins only'; end if;
  select jsonb_build_object(
    'day', v_day,
    'payouts', coalesce((select jsonb_agg(jsonb_build_object('name', p.full_name, 'member_no', p.member_no, 'ref', r.ref, 'officer', r.eligibility->>'lead',
        'stock_minor', r.cost_minor, 'price_minor', r.sale_price_minor, 'payout_ref', r.supplier_payment_ref,
        'at', to_char(r.supplier_paid_at at time zone 'Africa/Nairobi', 'HH24:MI'),
        'signed', exists (select 1 from public.contracts c where c.request_id = r.id and c.kind = 'murabaha' and c.status = 'signed')) order by r.supplier_paid_at)
      from public.stock_requests r join public.profiles p on p.id = r.member_id
      where (r.supplier_paid_at at time zone 'Africa/Nairobi')::date = v_day), '[]'::jsonb),
    'fees', coalesce((select jsonb_agg(jsonb_build_object('name', p.full_name, 'kind', f.kind, 'amount_minor', f.amount_minor, 'reference', f.reference) order by f.paid_at)
      from public.member_fees f join public.profiles p on p.id = f.member_id
      where f.status = 'paid' and (f.paid_at at time zone 'Africa/Nairobi')::date = v_day), '[]'::jsonb),
    'repayments', coalesce((select jsonb_agg(jsonb_build_object('name', p.full_name, 'ref', r.ref, 'amount_minor', s.amount_minor, 'reference', s.reference) order by s.received_at)
      from public.stock_payments s join public.stock_requests r on r.id = s.request_id join public.profiles p on p.id = r.member_id
      where (s.received_at at time zone 'Africa/Nairobi')::date = v_day), '[]'::jsonb),
    'collections', coalesce((select jsonb_agg(jsonb_build_object('officer', coalesce(o.full_name, x.officer_phone), 'mpesa_ref', x.mpesa_ref, 'amount_minor', x.amount_minor, 'status', x.status))
      from public.remittances x left join public.profiles o on o.id = x.officer_id
      where (x.submitted_at at time zone 'Africa/Nairobi')::date = v_day), '[]'::jsonb),
    'new_members', coalesce((select jsonb_agg(jsonb_build_object('name', p.full_name, 'member_no', p.member_no) order by p.created_at)
      from public.profiles p where p.role::text = 'member' and (p.created_at at time zone 'Africa/Nairobi')::date = v_day), '[]'::jsonb),
    'signed_today', (select count(*) from public.contracts c where c.status = 'signed' and (c.signed_at at time zone 'Africa/Nairobi')::date = v_day),
    'unsigned_paid_out', coalesce((select jsonb_agg(jsonb_build_object('name', p.full_name, 'ref', r.ref))
      from public.stock_requests r join public.profiles p on p.id = r.member_id
      where r.status::text in ('supplier_paid', 'delivered') and exists (select 1 from public.contracts c where c.request_id = r.id and c.kind = 'murabaha' and c.status = 'pending')), '[]'::jsonb),
    'registration_owed', coalesce((select jsonb_agg(jsonb_build_object('name', p.full_name, 'amount_minor', f.amount_minor))
      from public.member_fees f join public.profiles p on p.id = f.member_id where f.kind = 'registration' and f.status = 'due'
        and exists (select 1 from public.stock_requests r where r.member_id = f.member_id and r.supplier_paid_at is not null)), '[]'::jsonb),
    'waiting_approval', (select count(*) from public.stock_requests where status::text = 'requested'),
    'due_next_day', (select jsonb_build_object('n', count(*), 'amount_minor', coalesce(sum(i.amount_minor - i.paid_minor), 0))
      from public.stock_instalments i join public.stock_requests r on r.id = i.request_id
      where r.status::text in ('supplier_paid', 'delivered') and i.due_date = v_day + 1 and i.paid_minor < i.amount_minor),
    'overdue', (select jsonb_build_object('members', count(distinct r.member_id), 'amount_minor', coalesce(sum(i.amount_minor - i.paid_minor), 0))
      from public.stock_instalments i join public.stock_requests r on r.id = i.request_id
      where r.status::text in ('supplier_paid', 'delivered') and i.due_date <= v_day and i.paid_minor < i.amount_minor),
    'position', (select jsonb_build_object(
        'owed_by_members_minor', (select coalesce(sum(sale_price_minor - paid_minor), 0) from public.stock_requests where status::text in ('supplier_paid', 'delivered')),
        'open_orders', (select count(*) from public.stock_requests where status::text in ('supplier_paid', 'delivered')),
        'owed_to_staff_minor', coalesce(sum(l.credit_minor - l.debit_minor) filter (where a.code = '2400'), 0),
        'kcb_minor', coalesce(sum(l.debit_minor - l.credit_minor) filter (where a.code = '1100'), 0),
        'charges_today_minor', coalesce(sum(l.debit_minor - l.credit_minor) filter (where a.code in ('5000', '5110') and (e.posted_at at time zone 'Africa/Nairobi')::date = v_day), 0))
      from public.journal_lines l join public.journal_entries e on e.id = l.entry_id join public.ledger_accounts a on a.id = l.account_id
      where (e.posted_at at time zone 'Africa/Nairobi')::date <= v_day)
  ) into out;
  return out;
end;
$$;

-- 8:15 pm: one short SMS each to the owner and finance, with the full report in the app.
create or replace function public.send_day_summary() returns int language plpgsql security definer set search_path = '' as $$
declare r jsonb := public.day_report(public.nairobi_today()); v_msg text; n int := 0; x record;
  v_paid bigint; v_stock bigint; v_in bigint;
begin
  if auth.uid() is not null and not public.is_admin() then raise exception 'Admins only'; end if;
  select coalesce(sum((p->>'stock_minor')::bigint), 0) into v_stock from jsonb_array_elements(r->'payouts') p;
  select coalesce(sum((f->>'amount_minor')::bigint), 0) into v_in from jsonb_array_elements(r->'fees') f;
  select coalesce(sum((s->>'amount_minor')::bigint), 0) into v_paid from jsonb_array_elements(r->'repayments') s;
  v_msg := 'Pesara ' || to_char((r->>'day')::date, 'DD Mon') || ': ' || jsonb_array_length(r->'payouts') || ' payouts ' || public.ksh(v_stock)
    || '; fees in ' || public.ksh(v_in) || '; repayments ' || public.ksh(v_paid)
    || '; ' || jsonb_array_length(r->'new_members') || ' new members; ' || jsonb_array_length(r->'unsigned_paid_out') || ' agreements unsigned'
    || case when (r->'overdue'->>'members')::int > 0 then '; ' || (r->'overdue'->>'members') || ' members late ' || public.ksh((r->'overdue'->>'amount_minor')::bigint) else '' end
    || '. Due tomorrow ' || public.ksh((r->'due_next_day'->>'amount_minor')::bigint) || '. Full report: app.pesara.ke/admin';
  for x in select phone from public.day_report_recipients loop
    if not exists (select 1 from public.sms_outbox where phone = x.phone and source_type = 'day_summary' and source_id = r->>'day') then
      insert into public.sms_outbox (phone, message, source_type, source_id) values (x.phone, v_msg, 'day_summary', r->>'day');
      n := n + 1;
    end if;
  end loop;
  return n;
end;
$$;

revoke all on function public.day_report(date), public.send_day_summary() from public, anon;
grant execute on function public.day_report(date) to authenticated;

do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('pesara-day-summary', '15 17 * * *', 'select public.send_day_summary()');
  end if;
end $$;
