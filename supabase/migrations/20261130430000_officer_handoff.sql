-- Members registered for an officer who has not signed in yet. When that officer opens the app for the
-- first time, their members move to them (quick registration, member profile and any orders entered for them).
create table public.officer_handoffs (
  member_phone text primary key check (member_phone ~ '^254[17][0-9]{8}$'),
  officer_phone text not null check (officer_phone ~ '^254[17][0-9]{8}$'),
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  done_at timestamptz
);
alter table public.officer_handoffs enable row level security;
create policy "staff read" on public.officer_handoffs for select to authenticated using (public.is_staff());
revoke all on public.officer_handoffs from anon, authenticated;
grant select on public.officer_handoffs to authenticated;

create or replace function public.apply_officer_handoffs()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  h public.officer_handoffs;
  v_officer uuid;
  v_member uuid;
begin
  for h in select * from public.officer_handoffs where done_at is null and (officer_phone = new.phone or member_phone = new.phone) loop
    select id into v_officer from public.profiles where phone = h.officer_phone;
    continue when v_officer is null;
    update public.quick_registrations set officer_id = v_officer where phone = h.member_phone;
    select id into v_member from public.profiles where phone = h.member_phone;
    if v_member is not null then
      update public.profiles set registered_by = v_officer where id = v_member;
      update public.stock_requests set entered_by = v_officer where member_id = v_member and express;
    end if;
    update public.officer_handoffs set done_at = now() where member_phone = h.member_phone;
    insert into public.audit_log (actor_id, action, target_type, target_id, details)
    values (null, 'member.handed_to_officer', 'profile', h.member_phone, jsonb_build_object('officer_phone', h.officer_phone));
  end loop;
  return new;
end;
$$;
create trigger profiles_officer_handoff after insert or update of status on public.profiles
  for each row execute function public.apply_officer_handoffs();

-- The member's officer: who registered her, else the registration she claimed.
create or replace function public.member_officer(p_member uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select p.registered_by from public.profiles p where p.id = p_member),
    (select q.officer_id from public.quick_registrations q where q.claimed_by = p_member order by q.created_at desc limit 1),
    (select o.officer_id from public.officer_registrations o where o.claimed_by = p_member order by o.created_at desc limit 1));
$$;

-- Khadija Mohamed belongs to Mary (0729 021 759).
insert into public.officer_handoffs (member_phone, officer_phone, created_by)
select '254758365659', '254729021759', id from public.profiles where phone = '254722210711'
on conflict (member_phone) do nothing;
