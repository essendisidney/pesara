-- Staff fill their own HR details in the app (Profile -> My staff details), instead of a paper form.
-- Kept to what payroll and the law need: ID, date of birth, KRA, NSSF, SHA, how they are paid, next of kin.
-- A change to how someone is paid is flagged for finance to check before the next payday.
alter table public.employees
  add column if not exists date_of_birth date,
  add column if not exists next_of_kin_name text check (next_of_kin_name is null or length(next_of_kin_name) between 3 and 80),
  add column if not exists next_of_kin_phone text check (next_of_kin_phone is null or next_of_kin_phone ~ '^254[17][0-9]{8}$'),
  add column if not exists details_at timestamptz,
  add column if not exists pay_changed_at timestamptz;

create or replace function public.save_my_staff_details(p jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare e public.employees; v_id text; v_kra text; v_dob date; v_method text; v_acct text; v_kin_phone text;
begin
  select * into e from public.employees where profile_id = auth.uid() and status = 'active' for update;
  if e.id is null then raise exception 'You are not on the staff list. Ask finance to add you'; end if;
  v_id := regexp_replace(coalesce(p->>'national_id', ''), '\s', '', 'g');
  if v_id !~ '^[0-9]{6,9}$' then raise exception 'Enter your ID number (6 to 9 digits)'; end if;
  begin v_dob := (p->>'date_of_birth')::date; exception when others then v_dob := null; end;
  if v_dob is null or v_dob > public.nairobi_today() - interval '18 years' or v_dob < date '1940-01-01' then
    raise exception 'Enter your date of birth as YYYY-MM-DD'; end if;
  v_kra := upper(regexp_replace(coalesce(p->>'kra_pin', ''), '\s', '', 'g'));
  if v_kra <> '' and v_kra !~ '^[AP][0-9]{9}[A-Z]$' then raise exception 'KRA PIN looks wrong. It is like A012345678Z'; end if;
  v_method := coalesce(p->>'pay_method', 'mpesa');
  if v_method not in ('mpesa', 'bank') then raise exception 'Choose M-Pesa or bank'; end if;
  v_acct := trim(coalesce(p->>'pay_account', ''));
  if v_method = 'mpesa' then
    v_acct := regexp_replace(v_acct, '[^0-9]', '', 'g');
    v_acct := case when v_acct ~ '^0[17][0-9]{8}$' then '254' || substr(v_acct, 2) else v_acct end;
    if v_acct !~ '^254[17][0-9]{8}$' then raise exception 'Enter the M-Pesa number you are paid on'; end if;
  elsif length(v_acct) < 8 then raise exception 'Enter your bank, branch and account number';
  end if;
  v_kin_phone := regexp_replace(coalesce(p->>'next_of_kin_phone', ''), '[^0-9]', '', 'g');
  v_kin_phone := case when v_kin_phone ~ '^0[17][0-9]{8}$' then '254' || substr(v_kin_phone, 2) else v_kin_phone end;
  if length(trim(coalesce(p->>'next_of_kin_name', ''))) < 3 then raise exception 'Enter your next of kin''s name'; end if;
  if v_kin_phone !~ '^254[17][0-9]{8}$' then raise exception 'Enter your next of kin''s phone number'; end if;
  if coalesce((p->>'consent')::boolean, false) is not true then raise exception 'Tick the box to agree that Pesara keeps these details for payroll'; end if;

  update public.employees set national_id = v_id, date_of_birth = v_dob, kra_pin = nullif(v_kra, ''),
    nssf_no = nullif(left(trim(coalesce(p->>'nssf_no', '')), 20), ''), sha_no = nullif(left(trim(coalesce(p->>'sha_no', '')), 20), ''),
    pay_method = v_method, pay_account = left(v_acct, 60),
    next_of_kin_name = left(trim(p->>'next_of_kin_name'), 80), next_of_kin_phone = v_kin_phone,
    details_at = now(),
    pay_changed_at = case when e.pay_account is not null and (e.pay_method, e.pay_account) is distinct from (v_method, left(v_acct, 60)) then now() else e.pay_changed_at end,
    updated_at = now()
  where id = e.id;
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'employee.self_details', 'employee', e.id::text,
    jsonb_build_object('pay_changed', e.pay_account is not null and (e.pay_method, e.pay_account) is distinct from (v_method, left(v_acct, 60))));
end;
$$;
revoke all on function public.save_my_staff_details(jsonb) from public, anon;
grant execute on function public.save_my_staff_details(jsonb) to authenticated;

-- Finance checks a changed pay account (by phone with the person) and clears the flag. Not for your own record.
create or replace function public.confirm_staff_pay(p_employee uuid) returns void language plpgsql security definer set search_path = '' as $$
declare e public.employees;
begin
  if not public.is_admin() then raise exception 'Only finance can confirm pay details'; end if;
  select * into e from public.employees where id = p_employee;
  if e.id is null then raise exception 'Staff member not found'; end if;
  if e.profile_id = auth.uid() then raise exception 'Another admin must confirm your own pay details'; end if;
  update public.employees set pay_changed_at = null where id = p_employee;
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'employee.pay_confirmed', 'employee', p_employee::text, jsonb_build_object('pay_method', e.pay_method, 'pay_account', e.pay_account));
end;
$$;
revoke all on function public.confirm_staff_pay(uuid) from public, anon;
grant execute on function public.confirm_staff_pay(uuid) to authenticated;
