-- Monthly maintenance fee: KSh 200 a month for every member (staff exempt), from the month they
-- joined, including the current month. Each chama member pays their own. Unpaid months add up;
-- no penalty or extra charge is ever added. Booked as income (4130) when paid.

insert into public.ledger_accounts (code, name, type) values ('4130', 'Monthly maintenance fees', 'income')
on conflict (code) do nothing;

alter table public.member_fees drop constraint member_fees_kind_check;
alter table public.member_fees add constraint member_fees_kind_check
  check (kind in ('registration', 'upfront', 'passbook', 'group_book', 'maintenance'));
alter table public.member_fees add column period date check (period is null or period = date_trunc('month', period)::date);
alter table public.member_fees add constraint member_fees_period_kind check ((kind = 'maintenance') = (period is not null));
create unique index member_fees_one_maintenance_per_month on public.member_fees (member_id, period) where kind = 'maintenance';

alter table public.remittance_lines drop constraint remittance_lines_item_check;
alter table public.remittance_lines add constraint remittance_lines_item_check
  check (item in ('registration', 'passbook', 'savings', 'maintenance'));

create or replace function public.maintenance_fee_minor()
returns bigint language sql immutable set search_path = '' as $$ select 20000::bigint $$;

-- First month a member owes: the month they joined (account created or first registration collected).
create or replace function public.maintenance_start(p_member uuid)
returns date
language sql
stable
security definer
set search_path = ''
as $$
  select date_trunc('month', least(
    p.created_at,
    coalesce((select min(r.submitted_at) from public.remittance_lines l join public.remittances r on r.id = l.remittance_id
              where l.member_id = p.id and l.item = 'registration' and r.status <> 'rejected'), p.created_at)
  ) at time zone 'Africa/Nairobi')::date
  from public.profiles p where p.id = p_member;
$$;

-- Create the due monthly fees for one member (or all members), up to and including this month.
create or replace function public.accrue_maintenance(p_member uuid default null)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now date := date_trunc('month', now() at time zone 'Africa/Nairobi')::date;
  m record;
  n int := 0;
begin
  for m in
    select p.id, public.maintenance_start(p.id) as start from public.profiles p
    where p.role::text = 'member' and (p_member is null or p.id = p_member)
      and p.status::text in ('pending_kyc', 'under_review', 'active')
  loop
    insert into public.member_fees (member_id, kind, amount_minor, breakdown, status, period)
    select m.id, 'maintenance', public.maintenance_fee_minor(),
      jsonb_build_array(jsonb_build_object('account_code', '4130', 'label', 'Maintenance ' || to_char(g, 'Mon YYYY'),
                                           'amount_minor', public.maintenance_fee_minor())),
      'due', g::date
    from generate_series(m.start, v_now, interval '1 month') g
    on conflict (member_id, period) where kind = 'maintenance' do nothing;
    get diagnostics n = row_count;
  end loop;
  return n;
end;
$$;
revoke execute on function public.accrue_maintenance(uuid) from public, anon, authenticated;

-- Apply a maintenance payment to the oldest due months; anything extra pays months ahead.
create or replace function public.apply_maintenance(p_member uuid, p_amount_minor bigint, p_ref text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_left bigint := p_amount_minor;
  f public.member_fees;
  v_next date;
  i int := 0;
begin
  perform public.accrue_maintenance(p_member);
  while v_left >= public.maintenance_fee_minor() loop
    i := i + 1;
    select * into f from public.member_fees where member_id = p_member and kind = 'maintenance' and status = 'due'
      order by period limit 1 for update;
    if f.id is not null then
      update public.member_fees set status = 'paid', method = 'bank', reference = p_ref || '-M' || to_char(period, 'YYYYMM'), paid_at = now()
      where id = f.id;
    else
      select coalesce(max(period), date_trunc('month', now() at time zone 'Africa/Nairobi')::date - interval '1 month')::date + interval '1 month'
        into v_next from public.member_fees where member_id = p_member and kind = 'maintenance';
      insert into public.member_fees (member_id, kind, amount_minor, breakdown, status, method, reference, paid_at, period)
      values (p_member, 'maintenance', public.maintenance_fee_minor(),
        jsonb_build_array(jsonb_build_object('account_code', '4130', 'label', 'Maintenance ' || to_char(v_next, 'Mon YYYY'),
                                             'amount_minor', public.maintenance_fee_minor())),
        'paid', 'bank', p_ref || '-M' || to_char(v_next, 'YYYYMM'), now(), v_next);
    end if;
    v_left := v_left - public.maintenance_fee_minor();
  end loop;
end;
$$;
revoke execute on function public.apply_maintenance(uuid, bigint, text) from public, anon, authenticated;

do $$
declare d text;
begin
  -- Officer collections and admin-recorded collections take "maintenance_months".
  foreach d in array array['public.submit_collection(jsonb,jsonb)', 'public.admin_record_collection(text,jsonb,jsonb)'] loop
    declare def text := pg_get_functiondef(d::regprocedure);
    begin
      def := replace(def, $a$    v_sav := coalesce(nullif($a$, $b$    if coalesce(nullif(l_months_text(l), '')::int, 0) > 0 then
      if (select role::text from public.profiles where id = v_member) in ('admin', 'operations', 'officer') then
        raise exception 'Staff do not pay the maintenance fee';
      end if;
      insert into public.remittance_lines (remittance_id, member_id, member_name, member_phone, item, amount_minor)
      values (v_id, v_member, v_name, v_phone, 'maintenance', public.maintenance_fee_minor() * l_months_text(l)::int);
      v_total := v_total + public.maintenance_fee_minor() * l_months_text(l)::int;
    end if;
    v_sav := coalesce(nullif($b$);
      if position('maintenance_fee_minor' in def) = 0 then raise exception '% patch failed', d; end if;
      -- the loop variable is l in submit_collection and p in admin_record_collection
      def := replace(def, 'l_months_text(l)', case when d like '%submit_collection%' then $c$(l->>'maintenance_months')$c$ else $c$(p->>'maintenance_months')$c$ end);
      execute def;
    end;
  end loop;

  -- Confirming a collection books maintenance to 4130 and marks the member's months paid.
  begin
    d := pg_get_functiondef('public.review_remittance(uuid,boolean,text)'::regprocedure);
    d := replace(d, $a$case x.item when 'registration' then '4110' when 'passbook' then '4120' else '2300' end$a$,
                    $b$case x.item when 'registration' then '4110' when 'passbook' then '4120' when 'maintenance' then '4130' else '2300' end$b$);
    d := replace(d, $a$    elsif x.item = 'passbook' then$a$, $b$    elsif x.item = 'maintenance' then
      perform public.apply_maintenance(x.member_id, x.amount_minor, r.mpesa_ref || '-' || n);
    elsif x.item = 'passbook' then$b$);
    if position('apply_maintenance' in d) = 0 or position('''4130''' in d) = 0 then raise exception 'review_remittance patch failed'; end if;
    execute d;
  end;

  -- A member linked later gets their paid months too.
  d := pg_get_functiondef('public.link_collection_lines(uuid)'::regprocedure);
  d := replace(d, $a$      elsif x.item = 'passbook' then$a$, $b$      elsif x.item = 'maintenance' then
        perform public.apply_maintenance(p_member, x.amount_minor, x.mpesa_ref || '-L' || x.id);
      elsif x.item = 'passbook' then$b$);
  if position('apply_maintenance' in d) = 0 then raise exception 'link_collection_lines patch failed'; end if;
  execute d;

  -- SMS receipts name the item.
  d := pg_get_functiondef('public.on_remittance_confirmed_sms()'::regprocedure);
  d := replace(d, $a$when 'passbook' then 'Passbook ' else 'savings '$a$, $b$when 'passbook' then 'Passbook ' when 'maintenance' then 'maintenance ' else 'savings '$b$);
  if position('''maintenance ''' in d) = 0 then raise exception 'sms patch failed'; end if;
  execute d;

  -- A member's own Paybill payment for a maintenance month: no change needed (record_fee_payment
  -- books the fee's breakdown, which points at 4130).

  -- Overview shows maintenance income and what is outstanding.
  d := pg_get_functiondef('public.admin_overview()'::regprocedure);
  d := replace(d, $a$    'books_minor', coalesce((select amount from bal where code = '4120'), 0),$a$,
    $b$    'books_minor', coalesce((select amount from bal where code = '4120'), 0),
    'maintenance_minor', coalesce((select amount from bal where code = '4130'), 0),
    'maintenance_due_minor', coalesce((select sum(amount_minor) from public.member_fees where kind = 'maintenance' and status = 'due'), 0),$b$);
  if position('maintenance_due_minor' in d) = 0 then raise exception 'admin_overview patch failed'; end if;
  execute d;
end $$;

-- New and existing members get their months; existing members are backfilled now.
create or replace function public.on_profile_maintenance()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.accrue_maintenance(new.id);
  return new;
end;
$$;
create trigger profiles_maintenance after insert on public.profiles
  for each row execute function public.on_profile_maintenance();

select public.accrue_maintenance(null);

-- The officer's list shows months due for each member, including people not on the app yet.
drop function public.my_registrations();
create or replace function public.my_registrations()
returns table (member_id uuid, full_name text, phone text, status text, member_type text, starter_pack text,
               has_passbook boolean, savings_minor bigint, registered_at timestamptz, maintenance_due_months int)
language sql
stable
security definer
set search_path = ''
as $$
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
           - coalesce((select sum(l.amount_minor) / public.maintenance_fee_minor() from lines l where l.phone = m.phone and l.item = 'maintenance'), 0)::int) end
  from mine m
  order by m.created_at desc
  limit 300;
$$;
revoke execute on function public.my_registrations() from public, anon;
grant execute on function public.my_registrations() to authenticated;

-- Fees are topped up daily at 00:05 Nairobi (idempotent), so each new month appears on the 1st.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    execute 'create extension if not exists pg_cron';
    execute $c$select cron.schedule('pesara-maintenance-monthly', '5 21 * * *', 'select public.accrue_maintenance(null)')$c$;
  end if;
exception when others then
  raise notice 'pg_cron not scheduled: %', sqlerrm;
end $$;
