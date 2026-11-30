-- Members are not only duka owners. Field officers also register riders, traders and chama members.
-- Duka owners keep their details in public.dukas (used by Duka Stock); everyone else in public.member_work.

alter table public.profiles add column member_type text check (member_type in ('duka', 'rider', 'trader', 'chama'));
update public.profiles p set member_type = 'duka' where exists (select 1 from public.dukas d where d.owner_id = p.id);

create table public.member_work (
  member_id uuid primary key references public.profiles (id),
  member_type text not null check (member_type in ('rider', 'trader', 'chama')),
  details jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.member_work enable row level security;
create policy "own or admin" on public.member_work for select to authenticated
  using (member_id = auth.uid() or public.is_admin());
revoke insert, update, delete on public.member_work from anon, authenticated;
grant select on public.member_work to authenticated;

-- Saving duka details makes the member a duka owner.
create or replace function public.on_duka_saved()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.profiles set member_type = 'duka' where id = new.owner_id;
  delete from public.member_work where member_id = new.owner_id;
  return new;
end;
$$;
create trigger dukas_member_type after insert or update on public.dukas
  for each row execute function public.on_duka_saved();

create or replace function public.save_member_work(p_type text, p_details jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_status public.member_status;
  d jsonb := coalesce(p_details, '{}'::jsonb);
  v jsonb;
  t text := lower(trim(coalesce(p_type, '')));
  req text[];
  k text;
begin
  select status into v_status from public.profiles where id = v_uid;
  if v_status is null then raise exception 'Not signed in'; end if;
  if v_status not in ('pending_kyc', 'active') then raise exception 'Your work details cannot be changed right now'; end if;
  if t not in ('rider', 'trader', 'chama') then raise exception 'Choose what you do'; end if;

  if length(trim(coalesce(d->>'county', ''))) < 2 or length(trim(coalesce(d->>'town', ''))) < 2 then
    raise exception 'Enter the county and town';
  end if;

  if t = 'rider' then
    if coalesce(d->>'vehicle', '') not in ('boda', 'e-boda', 'tuktuk') then raise exception 'Choose the vehicle'; end if;
    if coalesce(d->>'ownership', '') not in ('own', 'rent', 'paying') then raise exception 'Choose whether they own, rent or are paying for the vehicle'; end if;
    if length(trim(coalesce(d->>'stage', ''))) < 2 then raise exception 'Enter the stage they work from'; end if;
    if coalesce(d->>'daily_earnings_minor', '') !~ '^[1-9][0-9]*00$' then raise exception 'Enter usual daily earnings in shillings'; end if;
    if coalesce(d->>'years', '') !~ '^[0-9]{1,2}$' then raise exception 'Enter years riding'; end if;
    v := jsonb_build_object('vehicle', d->>'vehicle', 'ownership', d->>'ownership', 'stage', trim(d->>'stage'),
      'stage_chair', nullif(trim(coalesce(d->>'stage_chair', '')), ''), 'daily_earnings_minor', (d->>'daily_earnings_minor')::bigint,
      'years', (d->>'years')::int, 'county', trim(d->>'county'), 'town', trim(d->>'town'));
  elsif t = 'trader' then
    if length(trim(coalesce(d->>'goods', ''))) < 2 then raise exception 'Enter what they sell'; end if;
    if length(trim(coalesce(d->>'market', ''))) < 2 then raise exception 'Enter the market or place they trade'; end if;
    if coalesce(d->>'daily_sales_minor', '') !~ '^[1-9][0-9]*00$' then raise exception 'Enter usual daily sales in shillings'; end if;
    if coalesce(d->>'years', '') !~ '^[0-9]{1,2}$' then raise exception 'Enter years trading'; end if;
    v := jsonb_build_object('goods', trim(d->>'goods'), 'market', trim(d->>'market'),
      'daily_sales_minor', (d->>'daily_sales_minor')::bigint, 'years', (d->>'years')::int,
      'county', trim(d->>'county'), 'town', trim(d->>'town'));
  else
    if length(trim(coalesce(d->>'chama_name', ''))) < 2 then raise exception 'Enter the chama name'; end if;
    if length(trim(coalesce(d->>'treasurer_name', ''))) < 3 then raise exception 'Enter the treasurer''s name'; end if;
    if coalesce(d->>'treasurer_phone', '') !~ '^254[17][0-9]{8}$' then raise exception 'Enter the treasurer''s phone number'; end if;
    if coalesce(d->>'monthly_saving_minor', '') !~ '^[1-9][0-9]*00$' then raise exception 'Enter how much they save a month'; end if;
    if coalesce(d->>'months_saving', '') !~ '^[0-9]{1,3}$' then raise exception 'Enter how many months they have saved'; end if;
    v := jsonb_build_object('chama_name', trim(d->>'chama_name'), 'treasurer_name', trim(d->>'treasurer_name'),
      'treasurer_phone', d->>'treasurer_phone', 'monthly_saving_minor', (d->>'monthly_saving_minor')::bigint,
      'months_saving', (d->>'months_saving')::int, 'occupation', nullif(trim(coalesce(d->>'occupation', '')), ''),
      'county', trim(d->>'county'), 'town', trim(d->>'town'));
  end if;

  insert into public.member_work (member_id, member_type, details) values (v_uid, t, v)
  on conflict (member_id) do update set member_type = excluded.member_type, details = excluded.details, updated_at = now();
  update public.profiles set member_type = t where id = v_uid;
  -- A member is one type; switching away from duka removes the old duka profile only if no stock request uses it.
  delete from public.dukas where owner_id = v_uid
    and not exists (select 1 from public.stock_requests r where r.member_id = v_uid);
end;
$$;
revoke execute on function public.save_member_work(text, jsonb) from public, anon;
grant execute on function public.save_member_work(text, jsonb) to authenticated;

create or replace function public.submit_onboarding(
  p_full_name text,
  p_national_id text,
  p_date_of_birth date,
  p_id_front_path text,
  p_id_back_path text,
  p_selfie_path text,
  p_consent_version text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_prefix text := auth.uid()::text || '/';
begin
  if v_uid is null then raise exception 'Not signed in'; end if;
  if not exists (select 1 from public.profiles where id = v_uid and status = 'pending_kyc') then
    raise exception 'Your account is not waiting for details';
  end if;
  if length(trim(coalesce(p_full_name, ''))) < 3 or position(' ' in trim(p_full_name)) = 0 then
    raise exception 'Enter your full name as on your ID';
  end if;
  if coalesce(p_national_id, '') !~ '^[0-9]{6,9}$' then
    raise exception 'Enter a valid ID number';
  end if;
  if exists (select 1 from public.profiles where national_id = p_national_id and id <> v_uid) then
    raise exception 'This ID number is already registered';
  end if;
  if p_date_of_birth is null or p_date_of_birth > (current_date - interval '18 years')::date then
    raise exception 'You must be 18 or older';
  end if;
  if not (starts_with(coalesce(p_id_front_path, ''), v_prefix)
      and starts_with(coalesce(p_id_back_path, ''), v_prefix)
      and starts_with(coalesce(p_selfie_path, ''), v_prefix)) then
    raise exception 'Upload your ID photos and selfie';
  end if;
  if coalesce(p_consent_version, '') = '' then
    raise exception 'You must agree to how we use your data';
  end if;
  if not exists (select 1 from public.dukas where owner_id = v_uid)
     and not exists (select 1 from public.member_work where member_id = v_uid) then
    raise exception 'Add your work details first';
  end if;

  update public.profiles set
    full_name = trim(p_full_name),
    national_id = p_national_id,
    date_of_birth = p_date_of_birth,
    id_front_path = p_id_front_path,
    id_back_path = p_id_back_path,
    selfie_path = p_selfie_path,
    consent_version = p_consent_version,
    consent_at = now(),
    submitted_at = now(),
    status = 'under_review'
  where id = v_uid;

  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (v_uid, 'member.submitted', 'profile', v_uid::text, jsonb_build_object('consent_version', p_consent_version));
end;
$$;
