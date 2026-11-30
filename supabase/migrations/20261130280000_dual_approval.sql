-- Four-eyes controls on money.
-- 1. Maker-checker: an admin who recorded a collection for an officer cannot confirm it.
-- 2. Dual approval: collections and member payments at or above the threshold (default KSh 10,000)
--    need two different admins. The first confirm records an approval; the second books the money.
-- Rejecting still takes one admin.

create table public.approval_settings (
  id boolean primary key default true check (id),
  dual_approval_minor bigint not null default 1000000 check (dual_approval_minor > 0),
  updated_at timestamptz not null default now()
);
insert into public.approval_settings (id) values (true) on conflict do nothing;
alter table public.approval_settings enable row level security;
create policy "staff read" on public.approval_settings for select to authenticated using (public.is_staff());
revoke insert, update, delete on public.approval_settings from anon, authenticated;
grant select on public.approval_settings to authenticated;

create or replace function public.dual_approval_minor()
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select dual_approval_minor from public.approval_settings where id), 1000000);
$$;
revoke execute on function public.dual_approval_minor() from public, anon;
grant execute on function public.dual_approval_minor() to authenticated;

alter table public.remittances add column first_approved_by uuid references public.profiles (id);
alter table public.remittances add column first_approved_at timestamptz;
alter table public.payment_claims add column first_approved_by uuid references public.profiles (id);
alter table public.payment_claims add column first_approved_at timestamptz;

do $$
declare d text;
begin
  d := pg_get_functiondef('public.review_remittance(uuid,boolean,text)'::regprocedure);
  d := replace(d, $a$  select coalesce(sum(amount_minor) filter (where paid_to = 'kcb'), 0)$a$, $b$  if r.entered_by = auth.uid() then
    raise exception 'You recorded this collection, so another admin must confirm it';
  end if;
  if r.amount_minor >= public.dual_approval_minor() then
    if r.first_approved_by is null then
      update public.remittances set first_approved_by = auth.uid(), first_approved_at = now() where id = r.id;
      insert into public.audit_log (actor_id, action, target_type, target_id, details)
      values (auth.uid(), 'remittance.first_approval', 'remittance', r.id::text, jsonb_build_object('amount_minor', r.amount_minor));
      return;
    elsif r.first_approved_by = auth.uid() then
      raise exception 'You already approved this. A second admin must confirm it';
    end if;
  end if;

  select coalesce(sum(amount_minor) filter (where paid_to = 'kcb'), 0)$b$);
  if position('first_approved_by' in d) = 0 then raise exception 'review_remittance patch failed'; end if;
  execute d;

  d := pg_get_functiondef('public.review_payment_claim(uuid,boolean,text)'::regprocedure);
  d := replace(d, $a$  if p_accept then
    if c.fee_id is not null then$a$, $b$  if p_accept and c.amount_minor >= public.dual_approval_minor() then
    if c.first_approved_by is null then
      update public.payment_claims set first_approved_by = auth.uid(), first_approved_at = now() where id = c.id;
      insert into public.audit_log (actor_id, action, target_type, target_id, details)
      values (auth.uid(), 'payment.first_approval', 'payment_claim', c.id::text, jsonb_build_object('amount_minor', c.amount_minor));
      return;
    elsif c.first_approved_by = auth.uid() then
      raise exception 'You already approved this. A second admin must confirm it';
    end if;
  end if;
  if p_accept then
    if c.fee_id is not null then$b$);
  if position('first_approved_by' in d) = 0 then raise exception 'review_payment_claim patch failed'; end if;
  execute d;
end $$;

-- Matching from bank SMS follows the same rules: it counts as the pasting admin's approval,
-- and anything that admin may not confirm is simply left for someone else.
create or replace function public.admin_add_receipts(p_receipts jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  x jsonb;
  v_ref text;
  v_amt bigint;
  v_acct text;
  v_added int := 0;
  v_known int := 0;
  v_coll int := 0;
  v_claims int := 0;
  v_second int := 0;
  r record;
  c record;
  v_status text;
begin
  if not public.is_admin() then raise exception 'Admins only'; end if;
  if jsonb_typeof(coalesce(p_receipts, 'null'::jsonb)) <> 'array' then raise exception 'No receipts found'; end if;

  for x in select * from jsonb_array_elements(p_receipts) loop
    v_ref := upper(regexp_replace(coalesce(x->>'mpesa_ref', ''), '\s', '', 'g'));
    v_amt := nullif(x->>'amount_minor', '')::bigint;
    v_acct := coalesce(nullif(x->>'account', ''), 'kcb');
    if v_ref !~ '^[A-Z0-9]{10}$' or v_amt is null or v_amt <= 0 or v_acct not in ('kcb', 'gab') then continue; end if;
    insert into public.bank_receipts (mpesa_ref, amount_minor, account, raw, entered_by)
    values (v_ref, v_amt, v_acct, left(x->>'raw', 1000), auth.uid())
    on conflict (mpesa_ref) do nothing;
    if found then v_added := v_added + 1; else v_known := v_known + 1; end if;
  end loop;

  for r in
    select rm.id from public.remittances rm
    where rm.status = 'pending'
      and rm.entered_by is distinct from auth.uid()
      and rm.first_approved_by is distinct from auth.uid()
      and exists (select 1 from public.remittance_payments p where p.remittance_id = rm.id)
      and not exists (
        select 1 from public.remittance_payments p
        where p.remittance_id = rm.id
          and not exists (select 1 from public.bank_receipts b
                          where b.mpesa_ref = p.mpesa_ref and b.amount_minor = p.amount_minor and b.account = p.paid_to))
  loop
    perform public.review_remittance(r.id, true, 'Matched to bank SMS');
    select status into v_status from public.remittances where id = r.id;
    if v_status = 'confirmed' then v_coll := v_coll + 1; else v_second := v_second + 1; end if;
  end loop;

  for c in
    select pc.id from public.payment_claims pc
    join public.bank_receipts b on b.mpesa_ref = pc.mpesa_ref and b.amount_minor = pc.amount_minor and b.account = 'kcb'
    where pc.status = 'pending' and pc.first_approved_by is distinct from auth.uid()
  loop
    perform public.review_payment_claim(c.id, true, 'Matched to bank SMS');
    select status into v_status from public.payment_claims where id = c.id;
    if v_status = 'confirmed' then v_claims := v_claims + 1; else v_second := v_second + 1; end if;
  end loop;

  return jsonb_build_object('added', v_added, 'already_had', v_known, 'collections_confirmed', v_coll,
    'payments_confirmed', v_claims, 'need_second_admin', v_second);
end;
$$;
