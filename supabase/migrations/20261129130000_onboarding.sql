-- Step 2 and 3: onboarding (KYC, duka profile, consent) and admin review.

alter table public.profiles
  add column national_id text,
  add column date_of_birth date,
  add column id_front_path text,
  add column id_back_path text,
  add column selfie_path text,
  add column consent_version text,
  add column consent_at timestamptz,
  add column submitted_at timestamptz,
  add column reviewed_at timestamptz;

-- One account per national ID.
create unique index profiles_national_id_key on public.profiles (national_id) where national_id is not null;

-- ---------------------------------------------------------------- dukas
create table public.dukas (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null unique references public.profiles (id),
  name text not null check (length(name) between 2 and 80),
  business_type text not null,
  county text not null,
  town text not null,
  years_operating int not null check (years_operating between 0 and 80),
  daily_sales_minor bigint not null check (daily_sales_minor >= 0),
  till_number text,
  main_supplier text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger dukas_touch before update on public.dukas
  for each row execute function public.touch_updated_at();

alter table public.dukas enable row level security;
create policy "owners and admins read dukas" on public.dukas
  for select to authenticated using (owner_id = auth.uid() or public.is_admin());
revoke insert, update, delete on public.dukas from anon, authenticated;
grant select on public.dukas to authenticated;

create or replace function public.save_duka(
  p_name text,
  p_business_type text,
  p_county text,
  p_town text,
  p_years_operating int,
  p_daily_sales_minor bigint,
  p_till_number text,
  p_main_supplier text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_status public.member_status;
begin
  select status into v_status from public.profiles where id = auth.uid();
  if v_status is null then raise exception 'Not signed in'; end if;
  if v_status not in ('pending_kyc', 'active') then
    raise exception 'Your duka details cannot be changed right now';
  end if;
  if p_till_number is not null and p_till_number !~ '^[0-9]{5,8}$' then
    raise exception 'Till number should be 5 to 8 digits';
  end if;

  insert into public.dukas (owner_id, name, business_type, county, town, years_operating, daily_sales_minor, till_number, main_supplier)
  values (auth.uid(), trim(p_name), p_business_type, p_county, trim(p_town), p_years_operating, p_daily_sales_minor,
          nullif(trim(p_till_number), ''), nullif(trim(p_main_supplier), ''))
  on conflict (owner_id) do update set
    name = excluded.name, business_type = excluded.business_type, county = excluded.county, town = excluded.town,
    years_operating = excluded.years_operating, daily_sales_minor = excluded.daily_sales_minor,
    till_number = excluded.till_number, main_supplier = excluded.main_supplier
  returning id into v_id;
  return v_id;
end;
$$;

-- ---------------------------------------------------------------- submit for review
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
  if not exists (select 1 from public.dukas where owner_id = v_uid) then
    raise exception 'Add your duka details first';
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

-- ---------------------------------------------------------------- admin review
create table public.member_reviews (
  id bigint generated always as identity primary key,
  member_id uuid not null references public.profiles (id),
  reviewer_id uuid not null references public.profiles (id),
  decision text not null check (decision in ('approve', 'reject', 'more_info', 'suspend', 'reinstate')),
  note text,
  created_at timestamptz not null default now()
);

alter table public.member_reviews enable row level security;
create policy "members read their reviews, admins read all" on public.member_reviews
  for select to authenticated using (member_id = auth.uid() or public.is_admin());
revoke insert, update, delete on public.member_reviews from anon, authenticated;
grant select on public.member_reviews to authenticated;

create or replace function public.review_member(p_member uuid, p_decision text, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status public.member_status;
  v_new public.member_status;
begin
  if not public.is_admin() then raise exception 'Only admins can review members'; end if;
  if p_member = auth.uid() then raise exception 'You cannot review your own account'; end if;

  select status into v_status from public.profiles where id = p_member for update;
  if v_status is null then raise exception 'Member not found'; end if;

  v_new := case
    when p_decision = 'approve'   and v_status = 'under_review' then 'active'
    when p_decision = 'reject'    and v_status = 'under_review' then 'rejected'
    when p_decision = 'more_info' and v_status = 'under_review' then 'pending_kyc'
    when p_decision = 'suspend'   and v_status = 'active'       then 'suspended'
    when p_decision = 'reinstate' and v_status = 'suspended'    then 'active'
  end;
  if v_new is null then
    raise exception 'Cannot % a member who is %', p_decision, v_status;
  end if;
  if p_decision in ('reject', 'more_info', 'suspend') and length(trim(coalesce(p_note, ''))) < 5 then
    raise exception 'Add a note telling the member why';
  end if;

  update public.profiles set status = v_new, reviewed_at = now() where id = p_member;
  insert into public.member_reviews (member_id, reviewer_id, decision, note)
  values (p_member, auth.uid(), p_decision, nullif(trim(p_note), ''));
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'member.' || p_decision, 'profile', p_member::text,
          jsonb_build_object('from', v_status, 'to', v_new, 'note', p_note));
end;
$$;

revoke execute on function public.save_duka(text, text, text, text, int, bigint, text, text) from public, anon;
revoke execute on function public.submit_onboarding(text, text, date, text, text, text, text) from public, anon;
revoke execute on function public.review_member(uuid, text, text) from public, anon;
grant execute on function public.save_duka(text, text, text, text, int, bigint, text, text) to authenticated;
grant execute on function public.submit_onboarding(text, text, date, text, text, text, text) to authenticated;
grant execute on function public.review_member(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------- KYC photo storage
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('kyc', 'kyc', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

-- Members write only into their own folder (kyc/<user id>/...). Nobody can delete.
create policy "kyc upload own folder" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'kyc' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "kyc replace own files" on storage.objects
  for update to authenticated
  using (bucket_id = 'kyc' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "kyc read own or admin" on storage.objects
  for select to authenticated
  using (bucket_id = 'kyc' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));
