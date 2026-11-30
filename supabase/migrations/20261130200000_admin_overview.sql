-- Admin dashboard: business totals and a per-officer view. Admins only.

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

create or replace function public.admin_officers()
returns table (
  officer_id uuid, full_name text, phone text, signed_up boolean,
  registered bigint, registered_week bigint, approved bigint,
  unpaid_registrations bigint, unpaid_minor bigint,
  sent_minor bigint, sent_week_minor bigint, pending_minor bigint, rejected bigint,
  last_sent_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_week timestamptz := date_trunc('week', now() at time zone 'Africa/Nairobi') at time zone 'Africa/Nairobi';
begin
  if not public.is_admin() then raise exception 'Admins only'; end if;
  return query
  with o as (
    select p.id, p.full_name, p.phone, true as signed_up from public.profiles p where p.role = 'officer'
    union all
    select null::uuid, null::text, op.phone, false from public.officer_phones op
    where not exists (select 1 from public.profiles p where p.phone = op.phone)
  )
  select o.id, o.full_name, o.phone, o.signed_up,
    (select count(*) from public.profiles m where m.registered_by = o.id),
    (select count(*) from public.profiles m where m.registered_by = o.id and m.created_at >= v_week),
    (select count(*) from public.profiles m where m.registered_by = o.id and m.status = 'active'),
    (select count(*) from public.member_fees f join public.profiles m on m.id = f.member_id
       where m.registered_by = o.id and f.kind = 'registration' and f.status = 'due'),
    coalesce((select sum(f.amount_minor) from public.member_fees f join public.profiles m on m.id = f.member_id
       where m.registered_by = o.id and f.kind = 'registration' and f.status = 'due'), 0)::bigint,
    coalesce((select sum(r.amount_minor) from public.remittances r where r.officer_id = o.id and r.status = 'confirmed'), 0)::bigint,
    coalesce((select sum(r.amount_minor) from public.remittances r where r.officer_id = o.id and r.status = 'confirmed' and r.submitted_at >= v_week), 0)::bigint,
    coalesce((select sum(r.amount_minor) from public.remittances r where r.officer_id = o.id and r.status = 'pending'), 0)::bigint,
    (select count(*) from public.remittances r where r.officer_id = o.id and r.status = 'rejected'),
    (select max(r.submitted_at) from public.remittances r where r.officer_id = o.id)
  from o
  order by o.signed_up desc, 5 desc, o.phone;
end;
$$;

revoke execute on function public.admin_overview() from public, anon;
revoke execute on function public.admin_officers() from public, anon;
grant execute on function public.admin_overview() to authenticated;
grant execute on function public.admin_officers() to authenticated;
