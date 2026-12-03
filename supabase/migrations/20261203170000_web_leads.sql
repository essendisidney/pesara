-- Leads from pesara.ke: a duka owner leaves name, phone, area and business; the nearest
-- field officer gets an SMS to call them today, and the lead gets a thank-you SMS.
create table if not exists public.web_leads (
  id uuid primary key default gen_random_uuid(),
  full_name text not null check (length(full_name) between 2 and 80),
  phone text not null check (phone ~ '^254[17][0-9]{8}$'),
  area text not null check (length(area) between 2 and 60),
  business text not null check (length(business) between 2 and 60),
  amount_minor bigint check (amount_minor is null or amount_minor between 100000 and 30000000),
  source text not null default 'web' check (length(source) <= 40),
  lang text not null default 'en' check (lang in ('en', 'sw')),
  officer_id uuid references public.profiles(id),
  status text not null default 'new' check (status in ('new', 'called', 'registered', 'not_interested')),
  member_id uuid references public.profiles(id),
  note text check (note is null or length(note) <= 300),
  created_at timestamptz not null default now(),
  called_at timestamptz,
  closed_at timestamptz
);
create index if not exists web_leads_officer_idx on public.web_leads (officer_id, status);
create index if not exists web_leads_created_idx on public.web_leads (created_at);
create index if not exists web_leads_phone_idx on public.web_leads (phone);
create index if not exists web_leads_member_idx on public.web_leads (member_id);
alter table public.web_leads enable row level security;
drop policy if exists web_leads_staff_read on public.web_leads;
create policy web_leads_staff_read on public.web_leads for select to authenticated
  using (public.is_admin() or public.is_operations() or officer_id = auth.uid());

create or replace function public.ke_mobile(p text) returns text
language sql immutable set search_path to '' as $$
  select case
    when d ~ '^254[17][0-9]{8}$' then d
    when d ~ '^0[17][0-9]{8}$' then '254' || substr(d, 2)
    when d ~ '^[17][0-9]{8}$' then '254' || d
  end from (select regexp_replace(coalesce(p, ''), '[^0-9]', '', 'g') as d) x;
$$;

-- Nearest officer: the active officer with most members in that area; otherwise the one with the fewest open leads.
create or replace function public.lead_officer(p_area text) returns uuid
language sql stable security definer set search_path to '' as $$
  with officers as (
    select p.id from public.profiles p join public.employees e on e.profile_id = p.id
    where p.role::text = 'officer' and e.status = 'active' and p.phone is not null
  ), by_area as (
    select m.registered_by as id, count(*) n
    from public.profiles m join public.dukas d on d.owner_id = m.id
    where m.registered_by in (select id from officers)
      and length(trim(p_area)) >= 3
      and (d.town ilike '%' || trim(p_area) || '%' or trim(p_area) ilike '%' || d.town || '%')
    group by m.registered_by
  )
  select coalesce(
    (select id from by_area order by n desc limit 1),
    (select o.id from officers o order by (select count(*) from public.web_leads l where l.officer_id = o.id and l.status = 'new'), random() limit 1));
$$;
revoke all on function public.lead_officer(text) from public, anon, authenticated;

create or replace function public.submit_web_lead(p_name text, p_phone text, p_area text, p_business text,
  p_amount_minor bigint default null, p_source text default 'web', p_lang text default 'en') returns jsonb
language plpgsql security definer set search_path to '' as $$
declare
  v_phone text := public.ke_mobile(p_phone);
  v_name text := left(regexp_replace(trim(coalesce(p_name, '')), '\s+', ' ', 'g'), 80);
  v_area text := left(trim(coalesce(p_area, '')), 60);
  v_biz text := left(trim(coalesce(p_business, '')), 60);
  v_src text := left(lower(regexp_replace(coalesce(nullif(trim(p_source), ''), 'web'), '[^a-zA-Z0-9_-]', '', 'g')), 40);
  v_lang text := case when p_lang = 'sw' then 'sw' else 'en' end;
  v_officer uuid;
  v_ophone text;
  v_id uuid;
begin
  if length(v_name) < 2 then raise exception 'Please enter your name'; end if;
  if v_phone is null then raise exception 'Please enter a Kenyan mobile number, e.g. 0712 345 678'; end if;
  if length(v_area) < 2 then raise exception 'Please enter your area'; end if;
  if length(v_biz) < 2 then raise exception 'Please say what your business is'; end if;
  if (select count(*) from public.web_leads where created_at > now() - interval '1 hour') >= 200 then
    raise exception 'Too many requests right now. Please try again in an hour.';
  end if;
  -- Same phone again within a week: keep the first lead, say thank you.
  if exists (select 1 from public.web_leads where phone = v_phone and created_at > now() - interval '7 days') then
    return jsonb_build_object('ok', true, 'again', true);
  end if;
  if exists (select 1 from public.profiles where phone = v_phone) then
    insert into public.web_leads (full_name, phone, area, business, amount_minor, source, lang, status, note, closed_at)
    values (v_name, v_phone, v_area, v_biz, p_amount_minor, v_src, v_lang, 'registered', 'Already a Pesara member', now());
    return jsonb_build_object('ok', true, 'member', true);
  end if;

  v_officer := public.lead_officer(v_area);
  insert into public.web_leads (full_name, phone, area, business, amount_minor, source, lang, officer_id)
  values (v_name, v_phone, v_area, v_biz, p_amount_minor, v_src, v_lang, v_officer)
  returning id into v_id;

  select phone into v_ophone from public.profiles where id = v_officer;
  if v_ophone is not null then
    insert into public.sms_outbox (phone, message, source_type, source_id)
    values (v_ophone, left('Pesara: new client from the website. ' || v_name || ', 0' || substr(v_phone, 4) || ', ' || v_area || ', '
      || v_biz || coalesce(', wants ' || public.ksh(p_amount_minor), '') || '. Please call today. Leads in the app.', 300), 'web_lead', v_id::text);
  end if;
  insert into public.sms_outbox (phone, message, source_type, source_id)
  values (v_phone, case when v_lang = 'sw'
    then 'Asante ' || split_part(v_name, ' ', 1) || '! Afisa wa Pesara atakupigia leo au kesho. Pesara haitakuuliza PIN yako kamwe. Maswali: 0757 241 992.'
    else 'Thank you ' || split_part(v_name, ' ', 1) || '! A Pesara field officer will call you today or tomorrow. Pesara never asks for your PIN. Questions: 0757 241 992.' end,
    'web_lead_thanks', v_id::text);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.submit_web_lead(text, text, text, text, bigint, text, text) from public;
grant execute on function public.submit_web_lead(text, text, text, text, bigint, text, text) to anon, authenticated;

-- Staff: their leads (admins and operations see all).
create or replace function public.my_leads(p_days int default 30) returns jsonb
language sql stable security definer set search_path to '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'full_name', l.full_name, 'phone', l.phone, 'area', l.area,
    'business', l.business, 'amount_minor', l.amount_minor, 'source', l.source, 'status', l.status, 'note', l.note,
    'officer', o.full_name, 'created_at', l.created_at, 'called_at', l.called_at) order by (l.status = 'new') desc, l.created_at desc), '[]'::jsonb)
  from public.web_leads l left join public.profiles o on o.id = l.officer_id
  where l.created_at > now() - make_interval(days => greatest(1, least(p_days, 365)))
    and (public.is_admin() or public.is_operations() or l.officer_id = auth.uid());
$$;
revoke all on function public.my_leads(int) from public, anon;
grant execute on function public.my_leads(int) to authenticated;

create or replace function public.update_lead(p_lead uuid, p_status text, p_note text default null) returns void
language plpgsql security definer set search_path to '' as $$
declare l public.web_leads;
begin
  select * into l from public.web_leads where id = p_lead for update;
  if l.id is null or not (public.is_admin() or public.is_operations() or l.officer_id = auth.uid()) then raise exception 'Lead not found'; end if;
  if p_status not in ('called', 'registered', 'not_interested') then raise exception 'Choose called, registered or not interested'; end if;
  update public.web_leads set status = p_status,
    note = coalesce(nullif(left(trim(coalesce(p_note, '')), 300), ''), note),
    called_at = coalesce(called_at, now()),
    closed_at = case when p_status in ('registered', 'not_interested') then now() end,
    member_id = case when p_status = 'registered' then (select id from public.profiles where phone = l.phone) else member_id end
  where id = l.id;
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'lead.' || p_status, 'web_lead', l.id::text, jsonb_build_object('source', l.source));
end $$;
revoke all on function public.update_lead(uuid, text, text) from public, anon;
grant execute on function public.update_lead(uuid, text, text) to authenticated;

-- Funnel by source for admin Performance.
create or replace function public.lead_funnel(p_days int default 30) returns jsonb
language sql stable security definer set search_path to '' as $$
  select case when not (public.is_admin() or public.is_operations()) then null else coalesce(jsonb_agg(x order by (x->>'leads')::int desc), '[]'::jsonb) end
  from (
    select jsonb_build_object('source', l.source, 'leads', count(*),
      'called', count(*) filter (where l.called_at is not null),
      'called_same_day', count(*) filter (where l.called_at is not null and (l.called_at at time zone 'Africa/Nairobi')::date = (l.created_at at time zone 'Africa/Nairobi')::date),
      'registered', count(*) filter (where l.status = 'registered'),
      'first_order', count(*) filter (where exists (select 1 from public.stock_requests r join public.profiles p on p.id = r.member_id
          where p.phone = l.phone and r.status::text in ('supplier_paid', 'delivered')))) x
    from public.web_leads l
    where l.created_at > now() - make_interval(days => greatest(1, least(p_days, 365)))
    group by l.source
  ) t;
$$;
revoke all on function public.lead_funnel(int) from public, anon;
grant execute on function public.lead_funnel(int) to authenticated;

-- Morning brief line: leads yesterday and how many were called.
do $m$
declare d text := pg_get_functiondef('public.send_morning_brief()'::regprocedure);
  o text := $o$    || '. In old GAB: ' || public.ksh(coalesce((select sum(l.debit_minor - l.credit_minor) from public.journal_lines l
         join public.ledger_accounts a on a.id = l.account_id where a.code = '1250'), 0));$o$;
  n text := $n$    || '. In old GAB: ' || public.ksh(coalesce((select sum(l.debit_minor - l.credit_minor) from public.journal_lines l
         join public.ledger_accounts a on a.id = l.account_id where a.code = '1250'), 0))
    || chr(10) || 'Website leads yesterday: ' || (select count(*) from public.web_leads w where (w.created_at at time zone 'Africa/Nairobi')::date = v_today - 1)
    || ', called: ' || (select count(*) from public.web_leads w where (w.created_at at time zone 'Africa/Nairobi')::date = v_today - 1 and w.called_at is not null)
    || '. Not yet called: ' || (select count(*) from public.web_leads w where w.status = 'new');$n$;
begin
  if position(o in d) = 0 then raise exception 'send_morning_brief: text not found'; end if;
  execute replace(d, o, n);
end $m$;

-- Website lead form is allowed for anonymous visitors (validated and rate-limited above).
do $m$
declare d text := pg_get_functiondef('public.security_selfcheck()'::regprocedure);
begin
  if position($q$'report_client_error'];$q$ in d) = 0 then raise exception 'security_selfcheck: allow list not found'; end if;
  execute replace(d, $q$'report_client_error'];$q$, $q$'report_client_error', 'submit_web_lead', 'ke_mobile'];$q$);
end $m$;
