-- Admins can record a field collection on an officer's behalf, naming members who are not in the app yet.
-- Each person is linked automatically the first time they sign up with the phone number given here.

alter table public.remittances alter column officer_id drop not null;
alter table public.remittances add column officer_phone text check (officer_phone is null or officer_phone ~ '^254[17][0-9]{8}$');
alter table public.remittances add column entered_by uuid references public.profiles (id);
alter table public.remittances add constraint remittances_officer_known check (officer_id is not null or officer_phone is not null);

alter table public.remittance_lines alter column member_id drop not null;
alter table public.remittance_lines add column member_name text check (member_name is null or length(member_name) between 2 and 80);
alter table public.remittance_lines add column member_phone text check (member_phone is null or member_phone ~ '^254[17][0-9]{8}$');
alter table public.remittance_lines add constraint remittance_lines_member_known check (member_id is not null or member_name is not null);

-- p_people: [{"name": "Godwin Wasenye", "phone": "254711...", "registration": true, "passbook": true, "savings_minor": 40000}, ...]
create or replace function public.admin_record_collection(p_officer_phone text, p_payments jsonb, p_people jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_officer uuid;
  v_id uuid;
  v_paid bigint := 0;
  v_total bigint := 0;
  v_first text;
  v_refs text[] := '{}';
  p jsonb;
  v_ref text;
  v_amt bigint;
  v_to text;
  v_name text;
  v_phone text;
  v_member uuid;
  v_sav bigint;
begin
  if not public.is_admin() then raise exception 'Only admins can record collections for officers'; end if;
  if p_officer_phone !~ '^254[17][0-9]{8}$' then raise exception 'Enter the officer''s phone as 2547XXXXXXXX'; end if;
  select id into v_officer from public.profiles where phone = p_officer_phone;
  if v_officer is null and not exists (select 1 from public.officer_phones where phone = p_officer_phone) then
    raise exception 'That number is not a field officer';
  end if;
  if jsonb_typeof(coalesce(p_payments, 'null'::jsonb)) <> 'array' or jsonb_array_length(p_payments) = 0 then raise exception 'Add the M-Pesa payments'; end if;
  if jsonb_typeof(coalesce(p_people, 'null'::jsonb)) <> 'array' or jsonb_array_length(p_people) = 0 then raise exception 'Add the members'; end if;

  for p in select * from jsonb_array_elements(p_payments) loop
    v_ref := upper(regexp_replace(coalesce(p->>'mpesa_ref', ''), '\s', '', 'g'));
    v_amt := nullif(p->>'amount_minor', '')::bigint;
    v_to := coalesce(nullif(p->>'paid_to', ''), 'kcb');
    if v_ref !~ '^[A-Z0-9]{10}$' then raise exception 'Each M-Pesa reference has 10 letters and numbers'; end if;
    if v_amt is null or v_amt <= 0 or v_amt % 100 <> 0 then raise exception 'Enter each payment in whole shillings'; end if;
    if v_to not in ('kcb', 'gab') then raise exception 'Choose where the money was paid'; end if;
    if v_ref = any (v_refs)
       or exists (select 1 from public.remittance_payments where mpesa_ref = v_ref)
       or exists (select 1 from public.remittances where mpesa_ref = v_ref)
       or exists (select 1 from public.payment_claims where mpesa_ref = v_ref)
       or exists (select 1 from public.member_fees where reference = v_ref or reference like v_ref || '-%')
       or exists (select 1 from public.stock_payments where reference = v_ref) then
      raise exception 'The M-Pesa reference % has already been used', v_ref;
    end if;
    v_refs := v_refs || v_ref;
    v_paid := v_paid + v_amt;
    if v_first is null then v_first := v_ref; end if;
  end loop;

  insert into public.remittances (officer_id, officer_phone, mpesa_ref, amount_minor, entered_by)
  values (v_officer, p_officer_phone, v_first, v_paid, auth.uid()) returning id into v_id;
  for p in select * from jsonb_array_elements(p_payments) loop
    insert into public.remittance_payments (remittance_id, mpesa_ref, amount_minor, paid_to)
    values (v_id, upper(regexp_replace(p->>'mpesa_ref', '\s', '', 'g')), (p->>'amount_minor')::bigint, coalesce(nullif(p->>'paid_to', ''), 'kcb'));
  end loop;

  for p in select * from jsonb_array_elements(p_people) loop
    v_name := trim(coalesce(p->>'name', ''));
    v_phone := nullif(p->>'phone', '');
    if length(v_name) < 2 then raise exception 'Every member needs a name'; end if;
    if v_phone is not null and v_phone !~ '^254[17][0-9]{8}$' then raise exception 'Phone for % must be 2547XXXXXXXX', v_name; end if;
    v_member := case when v_phone is null then null else (select id from public.profiles where phone = v_phone) end;
    if coalesce((p->>'registration')::boolean, false) then
      insert into public.remittance_lines (remittance_id, member_id, member_name, member_phone, item, amount_minor)
      values (v_id, v_member, v_name, v_phone, 'registration', 60000);
      v_total := v_total + 60000;
    end if;
    if coalesce((p->>'passbook')::boolean, false) then
      insert into public.remittance_lines (remittance_id, member_id, member_name, member_phone, item, amount_minor)
      values (v_id, v_member, v_name, v_phone, 'passbook', 10000);
      v_total := v_total + 10000;
    end if;
    v_sav := coalesce(nullif(p->>'savings_minor', '')::bigint, 0);
    if v_sav < 0 or v_sav % 100 <> 0 then raise exception 'Savings must be whole shillings'; end if;
    if v_sav > 0 then
      insert into public.remittance_lines (remittance_id, member_id, member_name, member_phone, item, amount_minor)
      values (v_id, v_member, v_name, v_phone, 'savings', v_sav);
      v_total := v_total + v_sav;
    end if;
  end loop;

  if v_paid <> v_total then
    raise exception 'The members add up to KSh % but the payments add up to KSh %',
      to_char(v_total / 100, 'FM999,999,999'), to_char(v_paid / 100, 'FM999,999,999');
  end if;
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'remittance.recorded_for_officer', 'remittance', v_id::text, jsonb_build_object('officer_phone', p_officer_phone, 'amount_minor', v_paid));
  return v_id;
end;
$$;
revoke execute on function public.admin_record_collection(text, jsonb, jsonb) from public, anon;
grant execute on function public.admin_record_collection(text, jsonb, jsonb) to authenticated;

-- Give each named member their fees and savings once their account exists.
create or replace function public.link_collection_lines(p_member uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  x record;
  v_officer uuid;
begin
  for x in
    select l.*, r.status as r_status, r.mpesa_ref, r.officer_id, r.officer_phone
    from public.remittance_lines l join public.remittances r on r.id = l.remittance_id
    join public.profiles pr on pr.id = p_member
    where l.member_id is null and l.member_phone = pr.phone
    order by l.id
  loop
    update public.remittance_lines set member_id = p_member where id = x.id;
    v_officer := coalesce(x.officer_id, (select id from public.profiles where phone = x.officer_phone));
    update public.profiles set registered_by = coalesce(registered_by, v_officer) where id = p_member and v_officer is not null and id <> v_officer;
    if x.r_status = 'confirmed' then
      if x.item = 'registration' then
        insert into public.member_fees (member_id, kind, amount_minor, breakdown, status, method, reference, paid_at)
        select p_member, 'registration', 60000,
          jsonb_build_array(jsonb_build_object('account_code', '4110', 'label', 'Registration', 'amount_minor', 60000)),
          'paid', 'bank', x.mpesa_ref || '-L' || x.id, now()
        where not exists (select 1 from public.member_fees where member_id = p_member and kind = 'registration');
        update public.member_fees set status = 'paid', method = 'bank', reference = x.mpesa_ref || '-L' || x.id, paid_at = now()
        where member_id = p_member and kind = 'registration' and status = 'due';
      elsif x.item = 'passbook' then
        insert into public.member_fees (member_id, kind, amount_minor, breakdown, status, method, reference, paid_at)
        select p_member, 'passbook', 10000,
          jsonb_build_array(jsonb_build_object('account_code', '4120', 'label', 'Passbook', 'amount_minor', 10000)),
          'paid', 'bank', x.mpesa_ref || '-L' || x.id, now()
        where not exists (select 1 from public.member_fees where member_id = p_member and kind = 'passbook');
      else
        insert into public.savings_deposits (member_id, amount_minor, reference, remittance_id, recorded_by)
        values (p_member, x.amount_minor, x.mpesa_ref, x.remittance_id, null);
      end if;
    end if;
  end loop;
end;
$$;
revoke execute on function public.link_collection_lines(uuid) from public, anon, authenticated;

-- An officer who signs up takes over collections recorded against their number; members get theirs.
create or replace function public.on_profile_created_link()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.remittances set officer_id = new.id where officer_id is null and officer_phone = new.phone;
  perform public.link_collection_lines(new.id);
  return new;
end;
$$;
create trigger profiles_link_collections after insert on public.profiles
  for each row execute function public.on_profile_created_link();

-- Admins can add or correct a member's phone on a recorded collection, then it links on sign-up
-- (or straight away if they already have an account).
create or replace function public.admin_set_line_phone(p_remittance uuid, p_name text, p_phone text)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  n int;
  v_member uuid;
begin
  if not public.is_admin() then raise exception 'Admins only'; end if;
  if p_phone !~ '^254[17][0-9]{8}$' then raise exception 'Phone must be 2547XXXXXXXX'; end if;
  update public.remittance_lines set member_phone = p_phone
  where remittance_id = p_remittance and member_id is null and member_name = p_name;
  get diagnostics n = row_count;
  select id into v_member from public.profiles where phone = p_phone;
  if v_member is not null then perform public.link_collection_lines(v_member); end if;
  return n;
end;
$$;
revoke execute on function public.admin_set_line_phone(uuid, text, text) from public, anon;
grant execute on function public.admin_set_line_phone(uuid, text, text) to authenticated;

-- Confirming a collection with named-but-unlinked members still books all the money;
-- their fee and savings records are created when they link.
create or replace function public.review_remittance(p_remittance uuid, p_accept boolean, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.remittances;
  x record;
  v_lines jsonb := '[]'::jsonb;
  n int := 0;
  v_fee uuid;
  v_kcb bigint;
  v_gab bigint;
begin
  if not public.is_admin() then raise exception 'Only admins can confirm collections'; end if;
  select * into r from public.remittances where id = p_remittance and status = 'pending' for update;
  if r.id is null then raise exception 'This collection is not waiting to be checked'; end if;

  if not p_accept then
    if length(trim(coalesce(p_note, ''))) < 3 then raise exception 'Say why the collection is rejected'; end if;
    update public.remittances set status = 'rejected', reviewed_by = auth.uid(), reviewed_at = now(), review_note = trim(p_note) where id = r.id;
    return;
  end if;

  select coalesce(sum(amount_minor) filter (where paid_to = 'kcb'), 0), coalesce(sum(amount_minor) filter (where paid_to = 'gab'), 0)
    into v_kcb, v_gab from public.remittance_payments where remittance_id = r.id;
  if v_kcb + v_gab = 0 then v_kcb := r.amount_minor; end if;
  if v_kcb > 0 then v_lines := v_lines || jsonb_build_array(jsonb_build_object('account_code', '1100', 'debit_minor', v_kcb)); end if;
  if v_gab > 0 then v_lines := v_lines || jsonb_build_array(jsonb_build_object('account_code', '1200', 'debit_minor', v_gab)); end if;

  for x in select * from public.remittance_lines where remittance_id = r.id order by id loop
    n := n + 1;
    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      'account_code', case x.item when 'registration' then '4110' when 'passbook' then '4120' else '2300' end,
      'credit_minor', x.amount_minor));
    continue when x.member_id is null;
    if x.item = 'registration' then
      select id into v_fee from public.member_fees where member_id = x.member_id and kind = 'registration';
      if v_fee is null then
        insert into public.member_fees (member_id, kind, amount_minor, breakdown, status, method, reference, paid_at)
        values (x.member_id, 'registration', 60000,
          jsonb_build_array(jsonb_build_object('account_code', '4110', 'label', 'Registration', 'amount_minor', 60000)),
          'paid', 'bank', r.mpesa_ref || '-' || n, now());
      else
        update public.member_fees set status = 'paid', method = 'bank', reference = r.mpesa_ref || '-' || n, paid_at = now()
        where id = v_fee and status = 'due';
        if not found then raise exception 'A registration in this collection was already paid. Reject it and ask the officer to resend.'; end if;
      end if;
    elsif x.item = 'passbook' then
      insert into public.member_fees (member_id, kind, amount_minor, breakdown, status, method, reference, paid_at)
      values (x.member_id, 'passbook', 10000,
        jsonb_build_array(jsonb_build_object('account_code', '4120', 'label', 'Passbook', 'amount_minor', 10000)),
        'paid', 'bank', r.mpesa_ref || '-' || n, now());
    else
      insert into public.savings_deposits (member_id, amount_minor, reference, remittance_id, recorded_by)
      values (x.member_id, x.amount_minor, r.mpesa_ref, r.id, auth.uid());
    end if;
  end loop;
  perform public.post_journal_entry('remittance', r.id::text, 'Field collection ' || r.mpesa_ref, v_lines);

  update public.remittances set status = 'confirmed', reviewed_by = auth.uid(), reviewed_at = now(),
    review_note = nullif(trim(coalesce(p_note, '')), '') where id = r.id;
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'remittance.confirmed', 'remittance', r.id::text,
    jsonb_build_object('mpesa_ref', r.mpesa_ref, 'amount_minor', r.amount_minor, 'kcb_minor', v_kcb, 'gab_minor', v_gab));
end;
$$;

-- Officer stats include collections recorded against their number before they signed up.
create or replace function public.admin_officers()
returns table (
  officer_id uuid, full_name text, phone text, signed_up boolean,
  registered bigint, registered_week bigint, approved bigint,
  unpaid_registrations bigint, unpaid_minor bigint,
  sent_minor bigint, sent_week_minor bigint, pending_minor bigint, rejected bigint,
  last_sent_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_week timestamptz := date_trunc('week', now() at time zone 'Africa/Nairobi') at time zone 'Africa/Nairobi';
begin
  if not public.is_admin() then raise exception 'Admins only'; end if;
  return query
  with o as (
    select p.id, p.full_name, p.phone, true as signed_up from public.profiles p where p.role = 'officer'
    union all
    select null::uuid, null::text, op.phone, false from public.officer_phones op
    where not exists (select 1 from public.profiles p where p.phone = op.phone)
  )
  select o.id, o.full_name, o.phone, o.signed_up,
    (select count(*) from public.profiles m where m.registered_by = o.id),
    (select count(*) from public.profiles m where m.registered_by = o.id and m.created_at >= v_week),
    (select count(*) from public.profiles m where m.registered_by = o.id and m.status = 'active'),
    (select count(*) from public.member_fees f join public.profiles m on m.id = f.member_id
       where m.registered_by = o.id and f.kind = 'registration' and f.status = 'due'),
    coalesce((select sum(f.amount_minor) from public.member_fees f join public.profiles m on m.id = f.member_id
       where m.registered_by = o.id and f.kind = 'registration' and f.status = 'due'), 0)::bigint,
    coalesce((select sum(r.amount_minor) from public.remittances r where (r.officer_id = o.id or r.officer_phone = o.phone) and r.status = 'confirmed'), 0)::bigint,
    coalesce((select sum(r.amount_minor) from public.remittances r where (r.officer_id = o.id or r.officer_phone = o.phone) and r.status = 'confirmed' and r.submitted_at >= v_week), 0)::bigint,
    coalesce((select sum(r.amount_minor) from public.remittances r where (r.officer_id = o.id or r.officer_phone = o.phone) and r.status = 'pending'), 0)::bigint,
    (select count(*) from public.remittances r where (r.officer_id = o.id or r.officer_phone = o.phone) and r.status = 'rejected'),
    (select max(r.submitted_at) from public.remittances r where (r.officer_id = o.id or r.officer_phone = o.phone))
  from o
  order by o.signed_up desc, 5 desc, o.phone;
end;
$$;

