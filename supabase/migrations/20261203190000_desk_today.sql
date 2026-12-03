-- Each head of department opens the app to their own "Today": only their jobs, each one tap away, and the few
-- numbers that matter to them. desk = which department a staff member heads; set by an admin, never by the user.
alter table public.profiles add column if not exists desk text check (desk in ('ceo', 'finance', 'operations', 'growth', 'it'));

update public.profiles set desk = 'ceo' where role::text = 'admin' and full_name ilike 'Jamila Sophia%';
update public.profiles set desk = 'finance' where role::text = 'admin' and full_name ilike 'Khadija%';
update public.profiles set desk = 'operations' where role::text = 'operations' and full_name ilike 'Faruq%';
update public.profiles set desk = 'it' where role::text = 'admin' and full_name ilike 'Florence Wakio%';

create or replace function public.set_staff_desk(p_profile uuid, p_desk text) returns void
language plpgsql security definer set search_path to '' as $$
begin
  if not public.is_owner() then raise exception 'Only the owner can change departments'; end if;
  if p_desk is not null and p_desk not in ('ceo', 'finance', 'operations', 'growth', 'it') then raise exception 'Unknown department'; end if;
  update public.profiles set desk = p_desk where id = p_profile and role::text in ('admin', 'operations');
  if not found then raise exception 'Not an admin or operations account'; end if;
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'staff.desk', 'profile', p_profile::text, jsonb_build_object('desk', p_desk));
end $$;
revoke all on function public.set_staff_desk(uuid, text) from public, anon;
grant execute on function public.set_staff_desk(uuid, text) to authenticated;

create or replace function public.desk_today() returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare
  me public.profiles;
  v_desk text;
  v_today date := public.nairobi_today();
  v_month timestamptz := (date_trunc('month', v_today)::timestamp at time zone 'Africa/Nairobi');
  v_week timestamptz := (date_trunc('week', v_today)::timestamp at time zone 'Africa/Nairobi');
  ft jsonb;
  jobs jsonb := '[]'::jsonb;
  nums jsonb := '[]'::jsonb;
  n_unsigned int; n_second int; n_kyc int; n_complaints int; n_leads int;
  m_orders int; m_paid bigint; m_earned bigint; w_orders int; w_members int;
  l_total int; l_called_day int; l_joined int; l_first int;
begin
  if not public.is_staff() then raise exception 'Staff only'; end if;
  select * into me from public.profiles where id = auth.uid();
  v_desk := coalesce(me.desk, (select o.desk from public.operations_phones o where o.phone = me.phone), case when me.role::text = 'operations' then 'operations' else 'finance' end);
  if public.is_owner() or v_desk = 'it' then v_desk := 'owner'; end if;
  ft := public.finance_today();

  select count(*) into n_unsigned from public.stock_requests r
   where r.status::text in ('accepted', 'supplier_paid', 'delivered')
     and exists (select 1 from public.contracts c where c.request_id = r.id and c.kind = 'murabaha' and c.status = 'pending');
  select (select count(*) from public.payment_claims c where c.status::text = 'pending' and c.first_approved_by is not null and c.first_approved_by <> auth.uid())
       + (select count(*) from public.remittances x where x.status::text = 'pending' and x.first_approved_by is not null and x.first_approved_by <> auth.uid())
    into n_second;
  select count(*) into n_kyc from public.profiles p where p.role::text = 'member' and p.status::text in ('active', 'under_review')
     and (p.national_id is null or p.date_of_birth is null or p.id_front_path is null or p.id_back_path is null or p.selfie_path is null or p.consent_at is null);
  select count(*) into n_complaints from public.complaints c where coalesce(c.status::text, 'open') not in ('resolved', 'closed');
  select count(*) into n_leads from public.web_leads w where w.status = 'new';
  select count(*), coalesce(sum(r.cost_minor), 0), coalesce(sum(r.markup_minor + coalesce(r.processing_fee_minor, 0)), 0)
    into m_orders, m_paid, m_earned from public.stock_requests r where r.supplier_paid_at >= v_month;
  select count(*) into w_orders from public.stock_requests r where r.supplier_paid_at >= v_week;
  select count(*) into w_members from public.profiles p where p.role::text = 'member' and p.created_at >= v_week;
  select count(*), count(*) filter (where w.called_at is not null and (w.called_at at time zone 'Africa/Nairobi')::date = (w.created_at at time zone 'Africa/Nairobi')::date),
         count(*) filter (where w.status = 'registered'),
         count(*) filter (where exists (select 1 from public.stock_requests r join public.profiles p on p.id = r.member_id where p.phone = w.phone and r.supplier_paid_at is not null))
    into l_total, l_called_day, l_joined, l_first from public.web_leads w where w.created_at >= v_month;

  -- Jobs: {key, label, count, amount_minor, route}. A job with count 0 is hidden by the app.
  if v_desk in ('ceo', 'owner') then
    jobs := jobs || jsonb_build_array(
      jsonb_build_object('key', 'approve', 'label', 'Orders waiting for your approval', 'count', (ft->>'approve')::int, 'amount_minor', (ft->>'approve_minor')::bigint, 'route', '/admin?tab=stock'),
      jsonb_build_object('key', 'second', 'label', 'Payments waiting for your second approval', 'count', n_second, 'route', '/admin?tab=payments'),
      jsonb_build_object('key', 'members', 'label', 'New members to approve', 'count', (ft->>'members')::int, 'route', '/admin?tab=members'));
  end if;
  if v_desk in ('finance', 'owner') then
    jobs := jobs || jsonb_build_array(
      jsonb_build_object('key', 'confirm', 'label', 'Payments to confirm', 'count', (ft->>'claims')::int + (ft->>'remits')::int + (ft->>'withdrawals')::int, 'route', '/admin?tab=payments'),
      jsonb_build_object('key', 'payout', 'label', 'Wholesalers to pay', 'count', (ft->>'payout')::int, 'amount_minor', (ft->>'payout_minor')::bigint, 'route', '/admin?tab=stock'),
      jsonb_build_object('key', 'sms', 'label', 'Paste today''s KCB SMS to match payments', 'count', -1, 'route', '/admin?tab=payments'));
    if v_desk = 'finance' then
      jobs := jobs || jsonb_build_array(jsonb_build_object('key', 'second', 'label', 'Payments waiting for your second approval', 'count', n_second, 'route', '/admin?tab=payments'));
    end if;
    if coalesce((ft->>'owed_to_staff_minor')::bigint, 0) > 0 then
      jobs := jobs || jsonb_build_array(jsonb_build_object('key', 'staff', 'label', 'Owed to staff', 'count', -1, 'amount_minor', (ft->>'owed_to_staff_minor')::bigint, 'route', '/admin?tab=staff'));
    end if;
  end if;
  if v_desk in ('ceo', 'operations', 'owner') then
    jobs := jobs || jsonb_build_array(
      jsonb_build_object('key', 'unsigned', 'label', 'Clients who have not signed', 'count', n_unsigned, 'route', '/officer/paperwork'));
  end if;
  if v_desk in ('operations', 'owner') then
    jobs := jobs || jsonb_build_array(
      jsonb_build_object('key', 'kyc', 'label', 'Members missing ID details', 'count', n_kyc, 'route', '/officer/paperwork'),
      jsonb_build_object('key', 'late', 'label', 'Clients behind on payments', 'count', (ft->>'late_clients')::int, 'amount_minor', (ft->>'late_minor')::bigint, 'route', '/officer/repayments'),
      jsonb_build_object('key', 'remits', 'label', 'Officer collections waiting for finance', 'count', (ft->>'remits')::int, 'route', '/admin?tab=payments'),
      jsonb_build_object('key', 'complaints', 'label', 'Open complaints', 'count', n_complaints, 'route', '/admin?tab=complaints'));
  end if;
  if v_desk in ('growth', 'owner') then
    jobs := jobs || jsonb_build_array(
      jsonb_build_object('key', 'leads', 'label', 'Website leads not called yet', 'count', n_leads, 'route', '/officer/leads'));
  end if;

  -- Numbers: {label, value, of}. value is a count or minor units (money true).
  if v_desk in ('ceo', 'owner') then
    nums := jsonb_build_array(
      jsonb_build_object('label', 'Orders this month', 'value', m_orders, 'of', 135),
      jsonb_build_object('label', 'Paid out this month', 'value', m_paid, 'money', true),
      jsonb_build_object('label', 'Earned this month', 'value', m_earned, 'money', true),
      jsonb_build_object('label', 'Late', 'value', (ft->>'late_minor')::bigint, 'money', true));
  elsif v_desk = 'finance' then
    nums := jsonb_build_array(
      jsonb_build_object('label', 'Into KCB today', 'value', (ft->>'in_minor')::bigint, 'money', true),
      jsonb_build_object('label', 'Out of KCB today', 'value', (ft->>'out_minor')::bigint, 'money', true),
      jsonb_build_object('label', 'Owed to Pesara', 'value', (ft->>'book_minor')::bigint, 'money', true),
      jsonb_build_object('label', 'Late', 'value', (ft->>'late_minor')::bigint, 'money', true));
  elsif v_desk = 'operations' then
    nums := jsonb_build_array(
      jsonb_build_object('label', 'Orders this week', 'value', w_orders, 'of', 35),
      jsonb_build_object('label', 'Orders this month', 'value', m_orders, 'of', 135),
      jsonb_build_object('label', 'New members this week', 'value', w_members),
      jsonb_build_object('label', 'Not signed', 'value', n_unsigned));
  elsif v_desk = 'growth' then
    nums := jsonb_build_array(
      jsonb_build_object('label', 'Website leads this month', 'value', l_total),
      jsonb_build_object('label', 'Called the same day', 'value', l_called_day),
      jsonb_build_object('label', 'Joined', 'value', l_joined),
      jsonb_build_object('label', 'New members this week', 'value', w_members));
  end if;

  return jsonb_build_object('desk', v_desk, 'jobs', jobs, 'numbers', nums);
end $$;
revoke all on function public.desk_today() from public, anon;
grant execute on function public.desk_today() to authenticated;
