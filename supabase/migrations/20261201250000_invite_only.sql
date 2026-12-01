-- Membership by invitation. A new phone number can only create a Pesara account if Pesara staff
-- put it in first: a field officer's registration, a staff file, a staff phone list, or an
-- invitation from an admin. Anyone else who asks for a sign-in code is refused before any SMS
-- goes out, so nothing is created for them and nothing costs us an SMS.

create table public.join_settings (
  id int primary key default 1 check (id = 1),
  mode text not null default 'invite' check (mode in ('invite', 'open')),
  updated_by uuid references public.profiles (id),
  updated_at timestamptz not null default now()
);
insert into public.join_settings (mode) values ('invite');
alter table public.join_settings enable row level security;
create policy "admins read join settings" on public.join_settings for select to authenticated using ((select public.is_admin()));

create table public.member_invites (
  phone text primary key check (phone ~ '^254[17][0-9]{8}$'),
  full_name text check (full_name is null or length(full_name) between 2 and 80),
  note text check (note is null or length(note) <= 200),
  invited_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '30 days'
);
alter table public.member_invites enable row level security;
create policy "staff read invites" on public.member_invites for select to authenticated using ((select public.is_officer()));

-- Who may create a new account.
create or replace function public.may_join(p_phone text)
returns boolean language sql stable security definer set search_path = '' as $$
  select (select mode from public.join_settings where id = 1) = 'open'
    or exists (select 1 from public.admin_phones where phone = p_phone)
    or exists (select 1 from public.owner_phones where phone = p_phone)
    or exists (select 1 from public.officer_phones where phone = p_phone)
    or exists (select 1 from public.operations_phones where phone = p_phone)
    or exists (select 1 from public.employees where phone = p_phone and status = 'active')
    or exists (select 1 from public.quick_registrations where phone = p_phone)
    or exists (select 1 from public.officer_registrations where phone = p_phone and claimed_by is null and created_at > now() - interval '2 hours')
    or exists (select 1 from public.member_invites where phone = p_phone and expires_at > now());
$$;
revoke execute on function public.may_join(text) from public, anon, authenticated;

-- Staff invite a number (with an optional name and note). Officers can also use quick registration.
create or replace function public.invite_member(p_phone text, p_name text, p_note text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_officer() then raise exception 'Staff only'; end if;
  if coalesce(p_phone, '') !~ '^254[17][0-9]{8}$' then raise exception 'Enter a valid Kenyan mobile number'; end if;
  if exists (select 1 from public.profiles where phone = p_phone) then raise exception 'This number already has a Pesara account'; end if;
  insert into public.member_invites (phone, full_name, note, invited_by) values (p_phone, nullif(trim(p_name), ''), nullif(trim(p_note), ''), auth.uid())
  on conflict (phone) do update set full_name = excluded.full_name, note = excluded.note, invited_by = excluded.invited_by,
    created_at = now(), expires_at = now() + interval '30 days';
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'member.invited', 'phone', p_phone, jsonb_build_object('name', p_name, 'note', p_note));
end;
$$;
revoke execute on function public.invite_member(text, text, text) from public, anon;
grant execute on function public.invite_member(text, text, text) to authenticated;

create or replace function public.set_join_mode(p_mode text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Admins only'; end if;
  if p_mode not in ('invite', 'open') then raise exception 'Pick invite or open'; end if;
  update public.join_settings set mode = p_mode, updated_by = auth.uid(), updated_at = now() where id = 1;
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'join.mode', 'join_settings', '1', jsonb_build_object('mode', p_mode));
end;
$$;
revoke execute on function public.set_join_mode(text) from public, anon;
grant execute on function public.set_join_mode(text) to authenticated;

-- The account trigger refuses numbers nobody invited. The sign-in service then fails the code request.
do $$
declare d text := pg_get_functiondef('public.handle_new_user()'::regprocedure);
begin
  if position('may_join' in d) > 0 then return; end if;
  d := replace(d, $r$    raise exception 'Pesara accounts must sign in with a phone number';
  end if;$r$, $r$    raise exception 'Pesara accounts must sign in with a phone number';
  end if;
  if not public.may_join(new.phone) then
    raise exception 'PESARA_INVITE_ONLY: this number has not been registered by Pesara';
  end if;$r$);
  if position('may_join' in d) = 0 then raise exception 'handle_new_user patch failed'; end if;
  execute d;
end $$;
