-- Suggest a change: anyone signed in rates the app (hard / okay / easy) and says what to change.
-- The owner, CEO and operations/IT see the list and it shows on their Home until read.

create table if not exists public.app_feedback (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id),
  rating text check (rating in ('hard', 'okay', 'easy')),
  body text not null check (length(body) between 3 and 1000),
  screen text,
  created_at timestamptz not null default now(),
  read_by uuid references public.profiles(id),
  read_at timestamptz
);
alter table public.app_feedback enable row level security;
revoke all on public.app_feedback from anon, authenticated;

create or replace function public.send_feedback(p_rating text, p_body text, p_screen text default null) returns void
language plpgsql security definer set search_path to '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if length(trim(coalesce(p_body, ''))) < 3 then raise exception 'Say what we should change'; end if;
  if (select count(*) from public.app_feedback where profile_id = auth.uid() and created_at > now() - interval '1 day') >= 20 then
    raise exception 'Thanks. That is plenty for today'; end if;
  insert into public.app_feedback (profile_id, rating, body, screen)
  values (auth.uid(), nullif(p_rating, ''), left(trim(p_body), 1000), left(p_screen, 80));
end $$;
revoke all on function public.send_feedback(text, text, text) from public, anon;
grant execute on function public.send_feedback(text, text, text) to authenticated;

create or replace function public.feedback_list() returns jsonb
language plpgsql security definer set search_path to '' as $$
begin
  if not public.is_staff() then raise exception 'Staff only'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'name', p.full_name, 'role', case when p.role::text = 'member' then 'Member' when p.role::text = 'officer' then 'Field officer' else 'Staff' end,
      'rating', f.rating, 'body', f.body, 'at', f.created_at, 'read', f.read_at is not null) order by f.created_at desc)
    from public.app_feedback f join public.profiles p on p.id = f.profile_id where f.created_at > now() - interval '90 days'), '[]'::jsonb);
end $$;
revoke all on function public.feedback_list() from public, anon;
grant execute on function public.feedback_list() to authenticated;

create or replace function public.mark_feedback_read() returns void
language plpgsql security definer set search_path to '' as $$
begin
  if not public.is_staff() then raise exception 'Staff only'; end if;
  update public.app_feedback set read_by = auth.uid(), read_at = now() where read_at is null;
end $$;
revoke all on function public.mark_feedback_read() from public, anon;
grant execute on function public.mark_feedback_read() to authenticated;

do $$
declare d text := pg_get_functiondef('public.desk_today'::regproc);
  k text := 'return jsonb_build_object(''desk'', v_desk, ''jobs'', jobs';
begin
  if position(k in d) = 0 then raise exception 'desk_today changed; update this migration'; end if;
  execute replace(d, k, 'if v_desk in (''owner'', ''ceo'', ''operations'') then
    jobs := jobs || jsonb_build_array(jsonb_build_object(''key'', ''feedback'', ''label'', ''New suggestions about the app'',
      ''count'', (select count(*) from public.app_feedback f where f.read_at is null), ''route'', ''/feedback''));
  end if;
  ' || k);
end $$;
