-- Weekly field officer facilitation (movement allowance).
-- Rule (adjustable by finance): an officer qualifies for the weekly amount when, in that week
-- (Monday to Sunday, Nairobi time), they registered at least N members AND had at least KSh X of
-- collections confirmed. Defaults: KSh 2,500, at least 1 registration, no collection minimum.
-- Operations sees the sheet. Only finance records a payment, which is booked to the ledger.

insert into public.ledger_accounts (code, name, type)
values ('5100', 'Field officer facilitation', 'expense')
on conflict (code) do nothing;

create table public.facilitation_settings (
  id boolean primary key default true check (id),
  weekly_minor bigint not null default 250000 check (weekly_minor >= 0 and weekly_minor % 100 = 0),
  min_registrations int not null default 1 check (min_registrations >= 0),
  min_collected_minor bigint not null default 0 check (min_collected_minor >= 0),
  updated_by uuid references public.profiles (id),
  updated_at timestamptz not null default now()
);
insert into public.facilitation_settings (id) values (true) on conflict do nothing;
alter table public.facilitation_settings enable row level security;
create policy "staff read" on public.facilitation_settings for select to authenticated using (public.is_staff());
revoke insert, update, delete on public.facilitation_settings from anon, authenticated;
grant select on public.facilitation_settings to authenticated;

create table public.facilitation_payments (
  id uuid primary key default gen_random_uuid(),
  officer_phone text not null check (officer_phone ~ '^254[17][0-9]{8}$'),
  week_start date not null,
  amount_minor bigint not null check (amount_minor > 0 and amount_minor % 100 = 0),
  mpesa_ref text not null unique check (mpesa_ref ~ '^[A-Z0-9]{10}$'),
  paid_by uuid not null references public.profiles (id),
  paid_at timestamptz not null default now(),
  unique (officer_phone, week_start)
);
alter table public.facilitation_payments enable row level security;
create policy "staff read" on public.facilitation_payments for select to authenticated using (public.is_staff());
revoke insert, update, delete on public.facilitation_payments from anon, authenticated;
grant select on public.facilitation_payments to authenticated;

create or replace function public.set_facilitation_rule(p_weekly_minor bigint, p_min_registrations int, p_min_collected_minor bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'Only finance can change the facilitation rule'; end if;
  update public.facilitation_settings set weekly_minor = p_weekly_minor, min_registrations = p_min_registrations,
    min_collected_minor = p_min_collected_minor, updated_by = auth.uid(), updated_at = now() where id;
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'facilitation.rule_changed', 'facilitation_settings', 'rule',
    jsonb_build_object('weekly_minor', p_weekly_minor, 'min_registrations', p_min_registrations, 'min_collected_minor', p_min_collected_minor));
end;
$$;
revoke execute on function public.set_facilitation_rule(bigint, int, bigint) from public, anon;
grant execute on function public.set_facilitation_rule(bigint, int, bigint) to authenticated;

-- p_week_start: any date; the week is the Monday-to-Sunday week containing it.
create or replace function public.officer_week(p_week_start date)
returns table (
  officer_phone text, full_name text, signed_up boolean,
  registered bigint, collected_minor bigint, pending_minor bigint, active_days bigint,
  qualifies boolean, due_minor bigint, paid_minor bigint, paid_ref text, week_start date
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_week date := date_trunc('week', p_week_start)::date;
  v_from timestamptz := v_week::timestamp at time zone 'Africa/Nairobi';
  v_to timestamptz := (v_week + 7)::timestamp at time zone 'Africa/Nairobi';
  s public.facilitation_settings;
begin
  if not public.is_staff() then raise exception 'Staff only'; end if;
  select * into s from public.facilitation_settings where id;
  return query
  with o as (
    select p.id, p.phone, p.full_name, true as signed_up from public.profiles p where p.role = 'officer'
    union all
    select null::uuid, op.phone, null::text, false from public.officer_phones op
    where not exists (select 1 from public.profiles p where p.phone = op.phone)
  ),
  events as (
    select o.phone, m.created_at as at from o join public.profiles m on m.registered_by = o.id
    union all
    select o.phone, q.created_at from o join public.quick_registrations q on q.officer_id = o.id and q.claimed_by is null
    union all
    select o.phone, r.submitted_at from o join public.remittances r on (r.officer_id = o.id or r.officer_phone = o.phone)
  ),
  stats as (
    select o.phone,
      (select count(*) from public.profiles m where m.registered_by = o.id and m.created_at >= v_from and m.created_at < v_to)
        + (select count(*) from public.quick_registrations q where q.officer_id = o.id and q.claimed_by is null
             and q.created_at >= v_from and q.created_at < v_to) as registered,
      coalesce((select sum(r.amount_minor) from public.remittances r where (r.officer_id = o.id or r.officer_phone = o.phone)
        and r.status = 'confirmed' and r.submitted_at >= v_from and r.submitted_at < v_to), 0)::bigint as collected,
      coalesce((select sum(r.amount_minor) from public.remittances r where (r.officer_id = o.id or r.officer_phone = o.phone)
        and r.status = 'pending' and r.submitted_at >= v_from and r.submitted_at < v_to), 0)::bigint as pending,
      (select count(distinct (e.at at time zone 'Africa/Nairobi')::date) from events e
        where e.phone = o.phone and e.at >= v_from and e.at < v_to) as days
    from o
  )
  select o.phone, o.full_name, o.signed_up, st.registered, st.collected, st.pending, st.days,
    (st.registered >= s.min_registrations and st.collected >= s.min_collected_minor and (st.registered + st.days) > 0),
    case when st.registered >= s.min_registrations and st.collected >= s.min_collected_minor and (st.registered + st.days) > 0
      then s.weekly_minor else 0 end::bigint,
    coalesce(fp.amount_minor, 0)::bigint, fp.mpesa_ref, v_week
  from o join stats st on st.phone = o.phone
  left join public.facilitation_payments fp on fp.officer_phone = o.phone and fp.week_start = v_week
  order by st.registered desc, o.phone;
end;
$$;
revoke execute on function public.officer_week(date) from public, anon;
grant execute on function public.officer_week(date) to authenticated;

-- Finance records a facilitation payment it made (by M-Pesa from the KCB account): Dr 5100, Cr 1100.
create or replace function public.record_facilitation(p_officer_phone text, p_week_start date, p_amount_minor bigint, p_ref text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ref text := upper(regexp_replace(coalesce(p_ref, ''), '\s', '', 'g'));
  v_week date := date_trunc('week', p_week_start)::date;
  v_id uuid;
begin
  if not public.is_admin() then raise exception 'Only finance can record facilitation payments'; end if;
  if not exists (select 1 from public.officer_phones where phone = p_officer_phone)
     and not exists (select 1 from public.profiles where phone = p_officer_phone and role::text = 'officer') then
    raise exception 'That number is not a field officer';
  end if;
  if v_ref !~ '^[A-Z0-9]{10}$' then raise exception 'The M-Pesa reference has 10 letters and numbers'; end if;
  if p_amount_minor is null or p_amount_minor <= 0 or p_amount_minor % 100 <> 0 then raise exception 'Enter the amount in whole shillings'; end if;
  if exists (select 1 from public.facilitation_payments where officer_phone = p_officer_phone and week_start = v_week) then
    raise exception 'This officer has already been paid for that week';
  end if;
  insert into public.facilitation_payments (officer_phone, week_start, amount_minor, mpesa_ref, paid_by)
  values (p_officer_phone, v_week, p_amount_minor, v_ref, auth.uid()) returning id into v_id;
  perform public.post_journal_entry('facilitation', v_id::text, 'Facilitation ' || p_officer_phone || ' week of ' || v_week,
    jsonb_build_array(jsonb_build_object('account_code', '5100', 'debit_minor', p_amount_minor),
                      jsonb_build_object('account_code', '1100', 'credit_minor', p_amount_minor)));
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'facilitation.paid', 'facilitation_payment', v_id::text,
    jsonb_build_object('officer_phone', p_officer_phone, 'week_start', v_week, 'amount_minor', p_amount_minor, 'mpesa_ref', v_ref));
  return v_id;
end;
$$;
revoke execute on function public.record_facilitation(text, date, bigint, text) from public, anon;
grant execute on function public.record_facilitation(text, date, bigint, text) to authenticated;
