-- Members approved without their ID details (entered by hand from WhatsApp) finish them in the app:
-- ID number, date of birth, ID photos, selfie and data consent. Their status does not change.
-- Officers see which of their clients are missing details, and finish them with the client in person.

create or replace function public.complete_kyc(p_full_name text, p_national_id text, p_date_of_birth date,
  p_id_front_path text, p_id_back_path text, p_selfie_path text, p_consent_version text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_prefix text := auth.uid()::text || '/'; p public.profiles;
begin
  if v_uid is null then raise exception 'Not signed in'; end if;
  select * into p from public.profiles where id = v_uid;
  if p.status::text = 'pending_kyc' then raise exception 'Open your account first: your details go in there'; end if;
  if p.status::text in ('suspended', 'rejected') then raise exception 'This account is closed. Talk to Pesara'; end if;
  if length(trim(coalesce(p_full_name, ''))) < 3 or position(' ' in trim(p_full_name)) = 0 then raise exception 'Enter your full name as on your ID'; end if;
  if coalesce(p_national_id, '') !~ '^[0-9]{6,9}$' then raise exception 'Enter a valid ID number'; end if;
  if exists (select 1 from public.profiles where national_id = p_national_id and id <> v_uid) then raise exception 'This ID number is already registered'; end if;
  if p_date_of_birth is null or p_date_of_birth > (current_date - interval '18 years')::date then raise exception 'You must be 18 or older'; end if;
  if not (starts_with(coalesce(p_id_front_path, ''), v_prefix) and starts_with(coalesce(p_id_back_path, ''), v_prefix) and starts_with(coalesce(p_selfie_path, ''), v_prefix)) then
    raise exception 'Upload your ID photos and selfie'; end if;
  if coalesce(p_consent_version, '') = '' then raise exception 'You must agree to how we use your data'; end if;
  update public.profiles set full_name = trim(p_full_name), national_id = p_national_id, date_of_birth = p_date_of_birth,
    id_front_path = p_id_front_path, id_back_path = p_id_back_path, selfie_path = p_selfie_path,
    consent_version = p_consent_version, consent_at = now(), submitted_at = coalesce(submitted_at, now())
  where id = v_uid;
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (v_uid, 'member.kyc_completed', 'profile', v_uid::text, jsonb_build_object('consent_version', p_consent_version));
end;
$$;

-- Approved members missing any ID detail: an officer sees their own clients, finance sees everyone.
create or replace function public.kyc_gaps() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_me public.profiles;
begin
  if not public.is_officer() then raise exception 'Field officers and admins only'; end if;
  select * into v_me from public.profiles where id = auth.uid();
  return coalesce((select jsonb_agg(x order by x->>'name') from (
    select jsonb_build_object('name', p.full_name, 'phone', p.phone, 'member_no', p.member_no,
      'missing', array_remove(array[
        case when p.national_id is null then 'ID number' end,
        case when p.date_of_birth is null then 'date of birth' end,
        case when p.id_front_path is null or p.id_back_path is null then 'ID photos' end,
        case when p.selfie_path is null then 'selfie' end,
        case when p.consent_at is null then 'consent' end], null),
      'open_order', (select r.ref from public.stock_requests r where r.member_id = p.id and r.status::text in ('accepted', 'supplier_paid', 'delivered') order by r.created_at desc limit 1),
      'officer', coalesce((select o.full_name from public.profiles o where o.id = public.member_officer(p.id) and o.role::text in ('officer', 'operations')),
                          (select r.eligibility->>'lead' from public.stock_requests r where r.member_id = p.id and r.eligibility ? 'lead' order by r.created_at desc limit 1)),
      'signed_in', exists (select 1 from auth.users u where u.id = p.id and u.last_sign_in_at is not null)) as x
    from public.profiles p
    where p.role::text = 'member' and p.status::text in ('active', 'under_review')
      and (p.national_id is null or p.date_of_birth is null or p.id_front_path is null or p.id_back_path is null or p.selfie_path is null or p.consent_at is null)
      and (public.is_admin() or public.is_operations() or public.member_officer(p.id) = auth.uid()
        or exists (select 1 from public.stock_requests r where r.member_id = p.id and r.eligibility->>'lead_phone' = v_me.phone)
        or exists (select 1 from public.officer_handoffs h where h.member_phone = p.phone and h.officer_phone = v_me.phone))
  ) s), '[]'::jsonb);
end;
$$;

revoke all on function public.complete_kyc(text, text, date, text, text, text, text), public.kyc_gaps() from public, anon;
grant execute on function public.complete_kyc(text, text, date, text, text, text, text), public.kyc_gaps() to authenticated;
