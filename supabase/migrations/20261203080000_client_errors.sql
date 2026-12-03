-- Problem reports from phones: when the app crashes or hangs on someone's phone, it records where.
-- Phones write only through report_client_error (rate-limited, trimmed); only admins and operations can read.
create table public.client_errors (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  profile_id uuid references public.profiles(id) on delete set null,
  kind text not null check (kind in ('crash', 'error', 'hang', 'promise')),
  message text not null,
  stack text,
  route text,
  user_agent text,
  app_version text
);
create index client_errors_created_at_idx on public.client_errors (created_at desc);
create index client_errors_profile_id_idx on public.client_errors (profile_id);
alter table public.client_errors enable row level security;
create policy client_errors_staff_read on public.client_errors for select to authenticated
  using ((select public.is_admin()) or (select public.is_operations()));

create or replace function public.report_client_error(p_kind text, p_message text, p_stack text default null,
  p_route text default null, p_user_agent text default null, p_app_version text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid();
begin
  if p_kind not in ('crash', 'error', 'hang', 'promise') or coalesce(btrim(p_message), '') = '' then return; end if;
  -- Caps: 30 an hour per signed-in person, 300 an hour for phones not yet signed in.
  if v_uid is not null then
    if (select count(*) from public.client_errors where profile_id = v_uid and created_at > now() - interval '1 hour') >= 30 then return; end if;
  else
    if (select count(*) from public.client_errors where profile_id is null and created_at > now() - interval '1 hour') >= 300 then return; end if;
  end if;
  -- The same problem from the same person within 10 minutes is recorded once.
  if exists (select 1 from public.client_errors where profile_id is not distinct from v_uid
      and message = left(p_message, 500) and created_at > now() - interval '10 minutes') then return; end if;
  insert into public.client_errors (profile_id, kind, message, stack, route, user_agent, app_version)
  values (case when exists (select 1 from public.profiles where id = v_uid) then v_uid end, p_kind,
    left(p_message, 500), left(p_stack, 3000), left(p_route, 200), left(p_user_agent, 300), left(p_app_version, 40));
  -- Keep 60 days.
  delete from public.client_errors where created_at < now() - interval '60 days';
end;
$$;
revoke all on function public.report_client_error(text, text, text, text, text, text) from public;
grant execute on function public.report_client_error(text, text, text, text, text, text) to anon, authenticated;

-- Staff list with who it happened to.
create or replace function public.admin_client_errors(p_days int default 7)
returns table (id bigint, created_at timestamptz, kind text, message text, stack text, route text, user_agent text, app_version text,
  member_name text, member_phone text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (public.is_admin() or public.is_operations()) then raise exception 'Admins and operations only'; end if;
  return query select e.id, e.created_at, e.kind, e.message, e.stack, e.route, e.user_agent, e.app_version, p.full_name, p.phone
    from public.client_errors e left join public.profiles p on p.id = e.profile_id
    where e.created_at > now() - make_interval(days => greatest(1, least(p_days, 60)))
    order by e.created_at desc limit 200;
end;
$$;
revoke all on function public.admin_client_errors(int) from public, anon;
grant execute on function public.admin_client_errors(int) to authenticated;
