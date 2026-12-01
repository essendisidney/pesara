-- Performance tracking: chama/group records, wholesaler receipts on orders, complaints,
-- write-offs, and one performance report for Admin.

-- ---------------------------------------------------------------- groups (chamas)
create table public.member_groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) >= 2),
  area text,
  officer_phone text,
  treasurer_name text,
  treasurer_phone text,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);
create unique index member_groups_name_area on public.member_groups (lower(name), lower(coalesce(area, '')));
create index member_groups_created_by on public.member_groups (created_by);

create table public.group_members (
  id bigint generated always as identity primary key,
  group_id uuid not null references public.member_groups(id) on delete cascade,
  member_id uuid references public.profiles(id),
  full_name text not null check (length(trim(full_name)) >= 2),
  phone text check (phone is null or phone ~ '^254[17][0-9]{8}$'),
  role text not null default 'member' check (role in ('member', 'chair', 'treasurer', 'secretary')),
  added_by uuid references public.profiles(id),
  added_at timestamptz not null default now()
);
create unique index group_members_phone on public.group_members (group_id, phone) where phone is not null;
create unique index group_members_name on public.group_members (group_id, lower(full_name)) where phone is null;
create index group_members_group on public.group_members (group_id);
create index group_members_member on public.group_members (member_id);
create index group_members_added_by on public.group_members (added_by);

alter table public.member_groups enable row level security;
alter table public.group_members enable row level security;
create policy "staff read groups" on public.member_groups for select to authenticated using ((select public.is_officer()));
create policy "staff read group members" on public.group_members for select to authenticated
  using ((select public.is_officer()) or member_id = (select auth.uid()));
create policy "members read own groups" on public.member_groups for select to authenticated
  using (exists (select 1 from public.group_members gm where gm.group_id = member_groups.id and gm.member_id = (select auth.uid())));

create function public.save_group(p_id uuid, p_name text, p_area text, p_treasurer_name text, p_treasurer_phone text, p_officer_phone text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := p_id;
  v_me public.profiles;
  v_officer text;
begin
  if not public.is_officer() then raise exception 'Field officers only'; end if;
  if length(trim(coalesce(p_name, ''))) < 2 then raise exception 'Enter the group name'; end if;
  if p_treasurer_phone is not null and p_treasurer_phone !~ '^254[17][0-9]{8}$' then raise exception 'Enter the treasurer''s Kenyan mobile number'; end if;
  if p_officer_phone is not null and p_officer_phone !~ '^254[17][0-9]{8}$' then raise exception 'Enter the officer''s Kenyan mobile number'; end if;
  select * into v_me from public.profiles where id = auth.uid();
  v_officer := coalesce(p_officer_phone, case when v_me.role::text = 'officer' then v_me.phone end);
  if v_id is null then
    insert into public.member_groups (name, area, officer_phone, treasurer_name, treasurer_phone, created_by)
    values (regexp_replace(trim(p_name), '\s+', ' ', 'g'), nullif(trim(coalesce(p_area, '')), ''), v_officer,
            nullif(trim(coalesce(p_treasurer_name, '')), ''), p_treasurer_phone, auth.uid())
    returning id into v_id;
  else
    update public.member_groups set name = regexp_replace(trim(p_name), '\s+', ' ', 'g'), area = nullif(trim(coalesce(p_area, '')), ''),
      officer_phone = coalesce(v_officer, officer_phone), treasurer_name = nullif(trim(coalesce(p_treasurer_name, '')), ''),
      treasurer_phone = p_treasurer_phone
    where id = v_id;
    if not found then raise exception 'Group not found'; end if;
  end if;
  return v_id;
exception when unique_violation then
  raise exception 'A group with this name already exists in this area';
end;
$$;

create function public.add_group_member(p_group uuid, p_name text, p_phone text, p_role text default 'member')
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_id bigint;
begin
  if not public.is_officer() then raise exception 'Field officers only'; end if;
  if not exists (select 1 from public.member_groups where id = p_group) then raise exception 'Group not found'; end if;
  if length(trim(coalesce(p_name, ''))) < 2 then raise exception 'Enter the member''s name'; end if;
  if p_phone is not null and p_phone !~ '^254[17][0-9]{8}$' then raise exception 'Enter a Kenyan mobile number, or leave it empty'; end if;
  if coalesce(p_role, 'member') not in ('member', 'chair', 'treasurer', 'secretary') then raise exception 'Choose a role'; end if;
  insert into public.group_members (group_id, member_id, full_name, phone, role, added_by)
  values (p_group, (select id from public.profiles where phone = p_phone), regexp_replace(trim(p_name), '\s+', ' ', 'g'), p_phone,
          coalesce(p_role, 'member'), auth.uid())
  returning id into v_id;
  return v_id;
exception when unique_violation then
  raise exception 'This person is already in the group';
end;
$$;

create function public.remove_group_member(p_id bigint)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_officer() then raise exception 'Field officers only'; end if;
  delete from public.group_members where id = p_id;
end;
$$;

-- When someone signs up, their place in any group links to their account.
create function public.link_group_member() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.group_members set member_id = new.id where phone = new.phone and member_id is null;
  return new;
end;
$$;
create trigger profiles_link_groups after insert on public.profiles for each row execute function public.link_group_member();

-- ---------------------------------------------------------------- receipts on orders
create table public.order_receipts (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.stock_requests(id) on delete cascade,
  kind text not null check (kind in ('wholesaler', 'agent', 'delivery', 'other')),
  photo_path text,
  note text,
  amount_minor bigint check (amount_minor is null or amount_minor > 0),
  uploaded_by uuid references public.profiles(id),
  uploaded_at timestamptz not null default now(),
  check (photo_path is not null or length(trim(coalesce(note, ''))) >= 3)
);
create index order_receipts_request on public.order_receipts (request_id);
create index order_receipts_uploaded_by on public.order_receipts (uploaded_by);
alter table public.order_receipts enable row level security;
create policy "staff or owner read receipts" on public.order_receipts for select to authenticated
  using ((select public.is_officer()) or exists (select 1 from public.stock_requests r where r.id = request_id and r.member_id = (select auth.uid())));

create function public.add_order_receipt(p_request uuid, p_kind text, p_photo_path text, p_note text, p_amount_minor bigint)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  if not public.is_officer() then raise exception 'Staff only'; end if;
  if not exists (select 1 from public.stock_requests where id = p_request) then raise exception 'Order not found'; end if;
  if p_photo_path is not null and (storage.foldername(p_photo_path))[1] <> p_request::text then raise exception 'Photo is in the wrong folder'; end if;
  if p_photo_path is null and length(trim(coalesce(p_note, ''))) < 3 then raise exception 'Add a photo of the receipt, or describe it'; end if;
  if p_amount_minor is not null and (p_amount_minor <= 0 or p_amount_minor % 100 <> 0) then raise exception 'Enter the amount in whole shillings'; end if;
  insert into public.order_receipts (request_id, kind, photo_path, note, amount_minor, uploaded_by)
  values (p_request, coalesce(p_kind, 'wholesaler'), p_photo_path, nullif(trim(coalesce(p_note, '')), ''), p_amount_minor, auth.uid())
  returning id into v_id;
  perform public.log_stock(p_request, 'receipt_added', jsonb_build_object('kind', p_kind, 'photo', p_photo_path is not null));
  return v_id;
end;
$$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('receipts', 'receipts', false, 8388608, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do nothing;
-- Staff upload into receipts/<order id>/...; staff and the order's member can view. Nobody deletes.
create policy "staff upload receipts" on storage.objects for insert to authenticated
  with check (bucket_id = 'receipts' and (select public.is_officer()));
create policy "staff or owner read receipts" on storage.objects for select to authenticated
  using (bucket_id = 'receipts' and ((select public.is_officer())
    or exists (select 1 from public.stock_requests r where r.id::text = (storage.foldername(name))[1] and r.member_id = (select auth.uid()))));

-- ---------------------------------------------------------------- complaints
create table public.complaints (
  id uuid primary key default gen_random_uuid(),
  member_id uuid references public.profiles(id),
  phone text,
  full_name text,
  category text not null check (category in ('payment', 'officer', 'order', 'fees', 'sms', 'app', 'other')),
  details text not null check (length(trim(details)) >= 5),
  status text not null default 'open' check (status in ('open', 'resolved')),
  resolution text,
  recorded_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  resolved_by uuid references public.profiles(id),
  resolved_at timestamptz
);
create index complaints_member on public.complaints (member_id);
create index complaints_recorded_by on public.complaints (recorded_by);
create index complaints_resolved_by on public.complaints (resolved_by);
create index complaints_open on public.complaints (status, created_at);
alter table public.complaints enable row level security;
create policy "staff or owner read complaints" on public.complaints for select to authenticated
  using ((select public.is_staff()) or member_id = (select auth.uid()) or recorded_by = (select auth.uid()));

create function public.log_complaint(p_phone text, p_name text, p_category text, p_details text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_me public.profiles;
  v_member uuid;
  v_phone text := p_phone;
  v_id uuid;
begin
  select * into v_me from public.profiles where id = auth.uid();
  if v_me.id is null then raise exception 'Sign in first'; end if;
  if v_me.role::text = 'member' then
    v_member := v_me.id; v_phone := v_me.phone;
  else
    if v_phone is null or v_phone !~ '^254[17][0-9]{8}$' then raise exception 'Enter the member''s Kenyan mobile number'; end if;
    select id into v_member from public.profiles where phone = v_phone;
  end if;
  if p_category not in ('payment', 'officer', 'order', 'fees', 'sms', 'app', 'other') then raise exception 'Choose what the complaint is about'; end if;
  if length(trim(coalesce(p_details, ''))) < 5 then raise exception 'Describe the complaint'; end if;
  insert into public.complaints (member_id, phone, full_name, category, details, recorded_by)
  values (v_member, v_phone, coalesce(nullif(trim(coalesce(p_name, '')), ''), (select full_name from public.profiles where id = v_member)),
          p_category, trim(p_details), auth.uid())
  returning id into v_id;
  return v_id;
end;
$$;

create function public.resolve_complaint(p_id uuid, p_resolution text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_staff() then raise exception 'Admin or operations only'; end if;
  if length(trim(coalesce(p_resolution, ''))) < 5 then raise exception 'Say how it was resolved'; end if;
  update public.complaints set status = 'resolved', resolution = trim(p_resolution), resolved_by = auth.uid(), resolved_at = now()
  where id = p_id and status = 'open';
  if not found then raise exception 'This complaint is not open'; end if;
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'complaint.resolved', 'complaint', p_id::text, jsonb_build_object('resolution', trim(p_resolution)));
end;
$$;

-- ---------------------------------------------------------------- write-offs
alter table public.stock_requests add column written_off_at timestamptz, add column written_off_minor bigint, add column write_off_reason text;
insert into public.ledger_accounts (code, name, type) values ('5200', 'Orders written off', 'expense') on conflict (code) do nothing;

create function public.write_off_order(p_request uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  r public.stock_requests;
  v_out bigint;
  v_deferred bigint;
  v_lines jsonb;
begin
  if not public.is_admin() then raise exception 'Only finance admins can write off an order'; end if;
  if length(trim(coalesce(p_reason, ''))) < 5 then raise exception 'Say why it is being written off'; end if;
  select * into r from public.stock_requests where id = p_request for update;
  perform public.assert_not_own(r.member_id);
  if r.id is null or r.status::text not in ('supplier_paid', 'delivered') then raise exception 'Only orders still being paid back can be written off'; end if;
  v_out := r.sale_price_minor - r.paid_minor;
  if v_out <= 0 then raise exception 'Nothing is owed on this order'; end if;
  -- Markup not yet earned is reversed; the rest is a loss.
  v_deferred := least(greatest(r.markup_minor - r.profit_recognised_minor, 0), v_out);
  v_lines := jsonb_build_array(jsonb_build_object('account_code', public.member_account_code(r.member_id), 'credit_minor', v_out));
  if v_deferred > 0 then v_lines := v_lines || jsonb_build_array(jsonb_build_object('account_code', '2100', 'debit_minor', v_deferred)); end if;
  if v_out - v_deferred > 0 then v_lines := v_lines || jsonb_build_array(jsonb_build_object('account_code', '5200', 'debit_minor', v_out - v_deferred)); end if;
  perform public.post_journal_entry('write_off', p_request::text, r.ref || ': written off', v_lines);
  update public.stock_requests set status = 'written_off', written_off_at = now(), written_off_minor = v_out, write_off_reason = trim(p_reason)
  where id = p_request;
  perform public.log_stock(p_request, 'written_off', jsonb_build_object('amount_minor', v_out, 'reason', trim(p_reason)));
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'order.written_off', 'stock_request', p_request::text, jsonb_build_object('amount_minor', v_out, 'reason', trim(p_reason)));
end;
$$;

-- A member with a written-off order cannot take new stock until finance clears it.
do $$
declare d text := pg_get_functiondef('public.member_hold_reason(uuid)'::regprocedure);
begin
  d := replace(d, E'  return null;\nend;',
    E'  if exists (select 1 from public.stock_requests where member_id = p_member and status::text = ''written_off'') then\n'
    || E'    return ''An earlier order was written off. Talk to finance first'';\n  end if;\n  return null;\nend;');
  if d not like '%written off. Talk to finance%' then raise exception 'member_hold_reason patch failed'; end if;
  execute d;
end $$;

-- ---------------------------------------------------------------- performance report
-- When each instalment was fully paid, by matching payments to instalments in order.
create function public.instalment_timing()
returns table (request_id uuid, member_id uuid, seq int, due_date date, amount_minor bigint, paid_minor bigint, paid_at timestamptz)
language sql stable security definer set search_path = '' as $$
  with pay as (
    select p.request_id, p.received_at, sum(p.amount_minor) over (partition by p.request_id order by p.received_at, p.id) as cum_paid
    from public.stock_payments p
  ), inst as (
    select i.request_id, r.member_id, i.seq, i.due_date, i.amount_minor, i.paid_minor,
      sum(i.amount_minor) over (partition by i.request_id order by i.seq) as cum_due
    from public.stock_instalments i join public.stock_requests r on r.id = i.request_id
    where r.status::text in ('supplier_paid', 'delivered', 'completed', 'written_off')
  )
  select inst.request_id, inst.member_id, inst.seq, inst.due_date, inst.amount_minor, inst.paid_minor,
    (select min(pay.received_at) from pay where pay.request_id = inst.request_id and pay.cum_paid >= inst.cum_due)
  from inst;
$$;

create function public.performance_report(p_weeks int default 8)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_today date := public.nairobi_today();
  v_weeks int := least(greatest(coalesce(p_weeks, 8), 1), 52);
  v_finance boolean := public.is_admin();
  rep jsonb; officers jsonb; members jsonb; money jsonb; groups jsonb; areas jsonb; compliance jsonb;
begin
  if not public.is_staff() then raise exception 'Admin or operations only'; end if;

  drop table if exists t_inst, t_orders, t_members;
  create temp table t_inst on commit drop as
    select t.*, (t.paid_at at time zone 'Africa/Nairobi')::date as paid_day from public.instalment_timing() t;
  create temp table t_orders on commit drop as
    select r.id, r.ref, r.member_id, r.status::text as status, r.cost_minor, r.sale_price_minor, r.paid_minor, r.markup_minor,
      coalesce(r.processing_fee_minor, 0) as fee_minor, r.supplier_paid_at, r.completed_at, r.written_off_minor,
      case when r.status::text in ('supplier_paid', 'delivered') then r.sale_price_minor - r.paid_minor else 0 end as outstanding,
      (select min(i.due_date) from public.stock_instalments i where i.request_id = r.id and i.paid_minor < i.amount_minor and i.due_date < v_today
        and r.status::text in ('supplier_paid', 'delivered')) as oldest_overdue,
      (select coalesce(sum(i.amount_minor - i.paid_minor), 0) from public.stock_instalments i where i.request_id = r.id and i.due_date < v_today
        and r.status::text in ('supplier_paid', 'delivered')) as overdue_minor
    from public.stock_requests r
    where r.status::text in ('supplier_paid', 'delivered', 'completed', 'written_off');
  create temp table t_members on commit drop as
    select p.id, p.full_name, p.phone, p.status::text as status, p.created_at, p.consent_at, p.member_type,
      public.member_officer(p.id) as officer_id,
      coalesce((select g.area from public.group_members gm join public.member_groups g on g.id = gm.group_id where gm.member_id = p.id order by gm.added_at limit 1),
               (select d.town from public.dukas d where d.owner_id = p.id limit 1),
               (select q.town from public.quick_registrations q where q.claimed_by = p.id limit 1), 'Not set') as area,
      exists (select 1 from public.member_fees f where f.member_id = p.id and f.kind = 'registration' and f.status = 'paid') as reg_paid
    from public.profiles p where p.role::text = 'member';

  -- 1. Repayment quality
  select jsonb_build_object(
    'due_n', count(*) filter (where due_date < v_today),
    'on_time_n', count(*) filter (where due_date < v_today and paid_day <= due_date),
    'late_paid_n', count(*) filter (where due_date < v_today and paid_day > due_date),
    'unpaid_n', count(*) filter (where due_date < v_today and paid_at is null),
    'due_minor', coalesce(sum(amount_minor) filter (where due_date < v_today), 0),
    'paid_on_due_minor', coalesce(sum(least(paid_minor, amount_minor)) filter (where due_date < v_today), 0),
    'next_7_days_minor', coalesce(sum(amount_minor - paid_minor) filter (where due_date between v_today and v_today + 6), 0),
    'weekly', coalesce((select jsonb_agg(w order by w->>'week') from (
        select jsonb_build_object('week', wk, 'due_n', count(*), 'on_time_n', count(*) filter (where paid_day <= due_date),
          'due_minor', sum(amount_minor), 'unpaid_minor', sum(amount_minor - paid_minor)) as w
        from (select *, date_trunc('week', due_date)::date as wk from t_inst) x
        where due_date < v_today and wk >= date_trunc('week', v_today)::date - (v_weeks - 1) * 7
        group by wk) s), '[]'::jsonb)
  ) || (select jsonb_build_object(
    'portfolio_minor', coalesce(sum(outstanding), 0),
    'open_orders', count(*) filter (where outstanding > 0),
    'par1_minor', coalesce(sum(outstanding) filter (where v_today - oldest_overdue >= 1), 0),
    'par7_minor', coalesce(sum(outstanding) filter (where v_today - oldest_overdue > 7), 0),
    'par30_minor', coalesce(sum(outstanding) filter (where v_today - oldest_overdue > 30), 0),
    'overdue_minor', coalesce(sum(overdue_minor), 0),
    'late_ever', count(*) filter (where oldest_overdue is not null or exists (select 1 from t_inst i where i.request_id = o.id and i.paid_day > i.due_date)),
    'recovered', count(*) filter (where oldest_overdue is null and exists (select 1 from t_inst i where i.request_id = o.id and i.paid_day > i.due_date)),
    'written_off_n', count(*) filter (where status = 'written_off'),
    'written_off_minor', coalesce(sum(written_off_minor) filter (where status = 'written_off'), 0),
    'collected_7d_minor', (select coalesce(sum(amount_minor), 0) from public.stock_payments where received_at > now() - interval '7 days')
  ) from t_orders o)
  into rep from t_inst;

  -- 2. Field officers (anyone with members, collections or facilitation)
  with staff as (
    select p.id, p.full_name, p.phone from public.profiles p where p.role::text in ('officer', 'admin', 'operations')
    union all
    select null::uuid, null::text, op.phone from public.officer_phones op where not exists (select 1 from public.profiles p where p.phone = op.phone)
  ), m as (
    select s.phone,
      count(tm.id) as on_app,
      count(tm.id) filter (where tm.reg_paid) as reg_paid,
      count(tm.id) filter (where tm.status = 'active') as approved
    from staff s left join t_members tm on tm.officer_id = s.id group by s.phone
  ), off_app as (
    select s.phone,
      (select count(*) from public.quick_registrations q where q.officer_id = s.id and q.claimed_by is null) as quick_waiting,
      (select count(*) from public.remittance_lines l join public.remittances r on r.id = l.remittance_id
        where (r.officer_id = s.id or r.officer_phone = s.phone) and l.item = 'registration' and l.member_id is null and l.member_phone is null
          and r.status = 'confirmed') as reg_paid_not_on_app
    from staff s
  ), money_in as (
    select s.phone,
      ((select coalesce(sum(r.amount_minor), 0) from public.remittances r where (r.officer_id = s.id or r.officer_phone = s.phone) and r.status = 'confirmed')
      + (select coalesce(sum(c.amount_minor), 0) from public.payment_claims c where c.submitted_by = s.id and c.status = 'confirmed'))::bigint as collected_minor,
      (select coalesce(sum(r.amount_minor), 0) from public.remittances r where (r.officer_id = s.id or r.officer_phone = s.phone) and r.status = 'pending') as pending_minor,
      (select coalesce(sum(f.amount_minor + coalesce(f.fee_minor, 0)), 0) from public.facilitation_payments f where f.officer_phone = s.phone) as facilitation_minor
    from staff s
  ), book as (
    select s.phone,
      coalesce(sum(i.amount_minor) filter (where i.due_date < v_today), 0) as due_minor,
      coalesce(sum(least(i.paid_minor, i.amount_minor)) filter (where i.due_date < v_today), 0) as paid_minor,
      count(distinct i.member_id) filter (where i.due_date < v_today and i.paid_minor < i.amount_minor) as late_clients,
      coalesce(sum(i.amount_minor - i.paid_minor) filter (where i.due_date < v_today), 0) as overdue_minor
    from staff s join t_members tm on tm.officer_id = s.id join t_inst i on i.member_id = tm.id
    group by s.phone
  )
  select coalesce(jsonb_agg(x order by (x->>'collected_minor')::bigint desc, (x->>'registered')::int desc), '[]'::jsonb) into officers from (
    select jsonb_build_object(
      'name', s.full_name, 'phone', s.phone, 'signed_up', s.id is not null,
      'registered', m.on_app + a.quick_waiting + a.reg_paid_not_on_app,
      'paid_registration', m.reg_paid + a.reg_paid_not_on_app,
      'approved', m.approved,
      'collected_minor', mi.collected_minor, 'pending_minor', mi.pending_minor,
      'facilitation_minor', mi.facilitation_minor,
      'cost_per_paying_member_minor', case when m.reg_paid + a.reg_paid_not_on_app > 0 then (mi.facilitation_minor / (m.reg_paid + a.reg_paid_not_on_app))::bigint end,
      'clients_due_minor', coalesce(b.due_minor, 0), 'clients_paid_minor', coalesce(b.paid_minor, 0),
      'late_clients', coalesce(b.late_clients, 0), 'overdue_minor', coalesce(b.overdue_minor, 0)) as x
    from staff s join m on m.phone = s.phone join off_app a on a.phone = s.phone join money_in mi on mi.phone = s.phone
    left join book b on b.phone = s.phone
    where m.on_app + a.quick_waiting + a.reg_paid_not_on_app + mi.collected_minor + mi.pending_minor + mi.facilitation_minor > 0
  ) z;

  -- 3. Members and repeat business
  with ord as (
    select o.*, row_number() over (partition by o.member_id order by o.supplier_paid_at) as n,
      lag(o.supplier_paid_at) over (partition by o.member_id order by o.supplier_paid_at) as prev_at
    from t_orders o join t_members tm on tm.id = o.member_id
  ), per as (
    select tm.id, count(ord.id) as orders, min(ord.supplier_paid_at) as first_at, max(coalesce(ord.completed_at, ord.supplier_paid_at)) as last_at,
      bool_or(ord.status in ('supplier_paid', 'delivered')) as has_open
    from t_members tm left join ord on ord.member_id = tm.id group by tm.id
  )
  select jsonb_build_object(
    'members', (select count(*) from t_members),
    'approved', (select count(*) from t_members where status = 'active'),
    'with_order', (select count(*) from per where orders >= 1),
    'one_order', (select count(*) from per where orders = 1),
    'two_orders', (select count(*) from per where orders = 2),
    'three_plus', (select count(*) from per where orders >= 3),
    'avg_days_to_first_order', (select round(avg(extract(epoch from per.first_at - tm.created_at) / 86400)::numeric, 1) from per join t_members tm on tm.id = per.id where per.first_at is not null),
    'avg_days_between_orders', (select round(avg(extract(epoch from supplier_paid_at - prev_at) / 86400)::numeric, 1) from ord where prev_at is not null),
    'avg_order_minor', (select round(avg(cost_minor)) from ord),
    'avg_first_order_minor', (select round(avg(cost_minor)) from ord where n = 1),
    'avg_second_order_minor', (select round(avg(cost_minor)) from ord where n = 2),
    'avg_later_order_minor', (select round(avg(cost_minor)) from ord where n >= 3),
    'approved_no_order', (select count(*) from per join t_members tm on tm.id = per.id where tm.status = 'active' and per.orders = 0),
    'blocked', (select count(*) from t_members tm where tm.status = 'active' and public.member_hold_reason(tm.id) is not null),
    'quiet_60_days', (select count(*) from per where orders >= 1 and not coalesce(has_open, false) and last_at < now() - interval '60 days'),
    'by_type', (select coalesce(jsonb_object_agg(t, n), '{}'::jsonb) from (select coalesce(member_type, 'not set') t, count(*) n from t_members group by 1) s)
  ) into members;

  -- 4. Money and unit economics (finance admins only)
  if v_finance then
    with bal as (
      select a.code, coalesce(sum(l.debit_minor - l.credit_minor), 0) as dr
      from public.ledger_accounts a left join public.journal_lines l on l.account_id = a.id
      where a.owner_id is null group by a.code
    ), funded as (select * from t_orders)
    select jsonb_build_object(
      'income', jsonb_build_object(
        'markup_earned_minor', -(select dr from bal where code = '4000'),
        'processing_minor', -(select dr from bal where code = '4100'),
        'registration_minor', -(select dr from bal where code = '4110'),
        'books_minor', -(select dr from bal where code = '4120'),
        'maintenance_minor', -(select dr from bal where code = '4130')),
      'costs', jsonb_build_object(
        'sms_minor', (select dr from bal where code = '5000'),
        'facilitation_minor', (select dr from bal where code = '5100'),
        'charges_minor', (select dr from bal where code = '5110'),
        'written_off_minor', coalesce((select dr from bal where code = '5200'), 0)),
      'orders_funded', (select count(*) from funded),
      'lent_minor', (select coalesce(sum(cost_minor), 0) from funded),
      'earn_per_order_minor', (select round(avg(markup_minor + fee_minor)) from funded),
      'paying_members', (select count(*) from t_members where reg_paid)
        + (select count(*) from public.remittance_lines l join public.remittances r on r.id = l.remittance_id
           where l.item = 'registration' and l.member_id is null and l.member_phone is null and r.status = 'confirmed'),
      'owed_to_staff_minor', -(select dr from bal where code = '2400'),
      'kcb_minor', (select dr from bal where code = '1100'),
      'mpesa_minor', (select dr from bal where code = '1000'),
      'cash_minor', (select dr from bal where code = '1300'),
      'deferred_markup_minor', -(select dr from bal where code = '2100'),
      'receivable_minor', (select coalesce(sum(outstanding), 0) from funded),
      'weekly', coalesce((select jsonb_agg(jsonb_build_object('week', wk, 'lent_minor', lent, 'collected_minor', coll) order by wk) from (
          select wk, sum(lent) lent, sum(coll) coll from (
            select date_trunc('week', (supplier_paid_at at time zone 'Africa/Nairobi'))::date wk, cost_minor lent, 0::bigint coll from funded
            union all
            select date_trunc('week', (received_at at time zone 'Africa/Nairobi'))::date, 0, amount_minor from public.stock_payments
          ) u where wk >= date_trunc('week', v_today)::date - (v_weeks - 1) * 7 group by wk) s), '[]'::jsonb)
    ) into money;
    money := money || jsonb_build_object('cost_per_paying_member_minor',
      case when (money->>'paying_members')::int > 0 then ((money->'costs'->>'facilitation_minor')::bigint / (money->>'paying_members')::int)::bigint end);
  end if;

  -- 5. Groups and areas
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', g.id, 'name', g.name, 'area', g.area, 'officer_phone', g.officer_phone,
      'officer_name', (select full_name from public.profiles where phone = g.officer_phone),
      'members', (select count(*) from public.group_members gm where gm.group_id = g.id),
      'on_app', (select count(*) from public.group_members gm where gm.group_id = g.id and gm.member_id is not null),
      'orders', (select count(*) from t_orders o join public.group_members gm on gm.member_id = o.member_id where gm.group_id = g.id),
      'outstanding_minor', (select coalesce(sum(o.outstanding), 0) from t_orders o join public.group_members gm on gm.member_id = o.member_id where gm.group_id = g.id),
      'overdue_minor', (select coalesce(sum(o.overdue_minor), 0) from t_orders o join public.group_members gm on gm.member_id = o.member_id where gm.group_id = g.id),
      'late_members', (select count(distinct o.member_id) from t_orders o join public.group_members gm on gm.member_id = o.member_id where gm.group_id = g.id and o.overdue_minor > 0)
    ) order by g.name), '[]'::jsonb)
  into groups from public.member_groups g;

  select coalesce(jsonb_agg(jsonb_build_object('area', area, 'members', n, 'orders', orders, 'outstanding_minor', outstanding, 'overdue_minor', overdue) order by n desc), '[]'::jsonb)
  into areas from (
    select tm.area, count(distinct tm.id) n, count(o.id) orders, coalesce(sum(o.outstanding), 0) outstanding, coalesce(sum(o.overdue_minor), 0) overdue
    from t_members tm left join t_orders o on o.member_id = tm.id group by tm.area) s;

  -- 6. Compliance
  select jsonb_build_object(
    'orders_funded', (select count(*) from t_orders),
    'orders_without_receipt', (select count(*) from t_orders o where not exists (select 1 from public.order_receipts x where x.request_id = o.id)),
    'missing_receipts', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'ref', o.ref, 'name', p.full_name, 'cost_minor', o.cost_minor, 'paid_at', o.supplier_paid_at) order by o.supplier_paid_at)
      from t_orders o join public.profiles p on p.id = o.member_id where not exists (select 1 from public.order_receipts x where x.request_id = o.id)), '[]'::jsonb),
    'complaints_open', (select count(*) from public.complaints where status = 'open'),
    'complaints_resolved', (select count(*) from public.complaints where status = 'resolved'),
    'avg_days_to_resolve', (select round(avg(extract(epoch from resolved_at - created_at) / 86400)::numeric, 1) from public.complaints where status = 'resolved'),
    'members', (select count(*) from t_members),
    'members_consented', (select count(*) from t_members where consent_at is not null)
  ) into compliance;

  return jsonb_build_object('as_of', v_today, 'weeks', v_weeks, 'finance', v_finance,
    'repayment', rep, 'officers', officers, 'members', members, 'money', money, 'groups', groups, 'areas', areas, 'compliance', compliance);
end;
$$;

-- ---------------------------------------------------------------- grants
revoke execute on function public.instalment_timing() from public, anon, authenticated;
revoke execute on function public.link_group_member() from public, anon, authenticated;
revoke execute on function public.save_group(uuid, text, text, text, text, text) from public, anon;
revoke execute on function public.add_group_member(uuid, text, text, text) from public, anon;
revoke execute on function public.remove_group_member(bigint) from public, anon;
revoke execute on function public.add_order_receipt(uuid, text, text, text, bigint) from public, anon;
revoke execute on function public.log_complaint(text, text, text, text) from public, anon;
revoke execute on function public.resolve_complaint(uuid, text) from public, anon;
revoke execute on function public.write_off_order(uuid, text) from public, anon;
revoke execute on function public.performance_report(int) from public, anon;
grant execute on function public.save_group(uuid, text, text, text, text, text) to authenticated;
grant execute on function public.add_group_member(uuid, text, text, text) to authenticated;
grant execute on function public.remove_group_member(bigint) to authenticated;
grant execute on function public.add_order_receipt(uuid, text, text, text, bigint) to authenticated;
grant execute on function public.log_complaint(text, text, text, text) to authenticated;
grant execute on function public.resolve_complaint(uuid, text) to authenticated;
grant execute on function public.write_off_order(uuid, text) to authenticated;
grant execute on function public.performance_report(int) to authenticated;
