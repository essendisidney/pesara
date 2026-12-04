-- Unknown numbers trying to sign in: record them, guess who they are, and flag them to staff.
-- The app logs a refused sign-in (the database refuses unregistered numbers before any SMS goes out).

create table if not exists public.signin_attempts (
  id uuid primary key default gen_random_uuid(),
  phone text not null,
  attempts int not null default 1,
  first_at timestamptz not null default now(),
  last_at timestamptz not null default now(),
  status text not null default 'open' check (status in ('open', 'ignored', 'registered')),
  decided_by uuid references public.profiles(id),
  decided_at timestamptz
);
create unique index if not exists signin_attempts_open_phone on public.signin_attempts (phone) where status = 'open';
alter table public.signin_attempts enable row level security;
revoke all on public.signin_attempts from anon, authenticated;

-- Called by the sign-in screen when a number is refused. Only real refusals are kept, and it can't be flooded.
create or replace function public.log_refused_signin(p_phone text) returns void
language plpgsql security definer set search_path to '' as $$
declare v text := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
begin
  v := case when v ~ '^0[17][0-9]{8}$' then '254' || substr(v, 2) else v end;
  if v !~ '^254[17][0-9]{8}$' then return; end if;
  if public.may_join(v) then return; end if;
  if (select count(*) from public.signin_attempts where first_at > now() - interval '1 day') >= 300 then return; end if;
  update public.signin_attempts set attempts = attempts + 1, last_at = now()
   where phone = v and status = 'open' and last_at < now() - interval '10 seconds';
  if not found and not exists (select 1 from public.signin_attempts where phone = v and status = 'open') then
    insert into public.signin_attempts (phone) values (v);
  end if;
end $$;
revoke all on function public.log_refused_signin(text) from public;
grant execute on function public.log_refused_signin(text) to anon, authenticated;

-- Staff list, newest first, with a guess at who it is from what Pesara already knows about the number.
create or replace function public.signin_attempts_list() returns jsonb
language plpgsql security definer set search_path to '' as $$
begin
  if not public.is_staff() then raise exception 'Staff only'; end if;
  -- Numbers that have since been registered close themselves.
  update public.signin_attempts set status = 'registered', decided_at = now() where status = 'open' and public.may_join(phone);
  return coalesce((select jsonb_agg(x order by x->>'last_at' desc) from (
    select jsonb_build_object('id', a.id, 'phone', a.phone, 'attempts', a.attempts, 'first_at', a.first_at, 'last_at', a.last_at,
      'guess', coalesce(
        (select 'Website lead: ' || w.full_name || coalesce(' (' || w.area || ')', '') from public.web_leads w where w.phone = a.phone order by w.created_at desc limit 1),
        (select 'Former staff: ' || e.full_name from public.employees e where e.phone = a.phone limit 1),
        (select 'Past account: ' || coalesce(p.full_name, 'no name') || ' (' || p.status::text || ')' from public.profiles p where p.phone = a.phone limit 1),
        (select 'Handed to an officer' from public.officer_handoffs h where h.member_phone = a.phone limit 1),
        (select 'Guarantor: ' || g.full_name from public.request_guarantors g where g.phone = a.phone limit 1),
        (select 'Chama treasurer: ' || c.treasurer_name from public.chama_savings_checks c where c.treasurer_phone = a.phone limit 1))
    ) x from public.signin_attempts a where a.status = 'open') s), '[]'::jsonb);
end $$;
revoke all on function public.signin_attempts_list() from public, anon;
grant execute on function public.signin_attempts_list() to authenticated;

create or replace function public.ignore_signin_attempt(p_id uuid) returns void
language plpgsql security definer set search_path to '' as $$
begin
  if not public.is_staff() then raise exception 'Staff only'; end if;
  update public.signin_attempts set status = 'ignored', decided_by = auth.uid(), decided_at = now() where id = p_id and status = 'open';
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'signin_attempt.ignored', 'signin_attempt', p_id::text, '{}'::jsonb);
end $$;
revoke all on function public.ignore_signin_attempt(uuid) from public, anon;
grant execute on function public.ignore_signin_attempt(uuid) to authenticated;

-- Flag it on the owner's, CEO's and operations/IT Homes.
do $$
declare d text := pg_get_functiondef('public.desk_today'::regproc);
  k text := 'return jsonb_build_object(''desk'', v_desk, ''jobs'', jobs';
begin
  if position(k in d) = 0 then raise exception 'desk_today changed; update this migration'; end if;
  execute replace(d, k, 'if v_desk in (''owner'', ''ceo'', ''operations'') then
    jobs := jobs || jsonb_build_array(jsonb_build_object(''key'', ''signins'', ''label'', ''Unknown numbers trying to sign in'',
      ''count'', (select count(*) from public.signin_attempts s where s.status = ''open'' and not public.may_join(s.phone)), ''route'', ''/signin-attempts''));
  end if;
  ' || k);
end $$;

-- The security check allows this one without sign-in: it only records a refused number, rate-limited.
do $$
declare d text := pg_get_functiondef('public.security_selfcheck'::regproc);
  k text := '''nairobi_today'', ''report_client_error''';
begin
  if position(k in d) = 0 then raise exception 'security_selfcheck changed; update this migration'; end if;
  execute replace(d, k, k || ', ''log_refused_signin''');
end $$;
