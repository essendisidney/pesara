-- Admins paste bank / M-Pesa SMS. Each receipt (code + amount + account) is stored once, and any
-- collection or member payment whose codes and amounts all match is confirmed automatically.

create table public.bank_receipts (
  id bigint generated always as identity primary key,
  mpesa_ref text not null unique check (mpesa_ref ~ '^[A-Z0-9]{10}$'),
  amount_minor bigint not null check (amount_minor > 0),
  account text not null check (account in ('kcb', 'gab')),
  raw text check (raw is null or length(raw) <= 1000),
  entered_by uuid references public.profiles (id),
  entered_at timestamptz not null default now()
);
alter table public.bank_receipts enable row level security;
create policy "admins read receipts" on public.bank_receipts for select to authenticated using (public.is_admin());
revoke insert, update, delete on public.bank_receipts from anon, authenticated;
grant select on public.bank_receipts to authenticated;

-- p_receipts: [{"mpesa_ref": "UKU754JAHB", "amount_minor": 200000, "account": "kcb", "raw": "..."}, ...]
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
  r record;
  c record;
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

  -- Collections: every payment must be on a receipt with the same amount and account.
  for r in
    select rm.id from public.remittances rm
    where rm.status = 'pending'
      and exists (select 1 from public.remittance_payments p where p.remittance_id = rm.id)
      and not exists (
        select 1 from public.remittance_payments p
        where p.remittance_id = rm.id
          and not exists (select 1 from public.bank_receipts b
                          where b.mpesa_ref = p.mpesa_ref and b.amount_minor = p.amount_minor and b.account = p.paid_to))
  loop
    perform public.review_remittance(r.id, true, 'Matched to bank SMS');
    v_coll := v_coll + 1;
  end loop;

  -- Members' own payments (always into KCB).
  for c in
    select pc.id from public.payment_claims pc
    join public.bank_receipts b on b.mpesa_ref = pc.mpesa_ref and b.amount_minor = pc.amount_minor and b.account = 'kcb'
    where pc.status = 'pending'
  loop
    perform public.review_payment_claim(c.id, true, 'Matched to bank SMS');
    v_claims := v_claims + 1;
  end loop;

  return jsonb_build_object('added', v_added, 'already_had', v_known, 'collections_confirmed', v_coll, 'payments_confirmed', v_claims);
end;
$$;
revoke execute on function public.admin_add_receipts(jsonb) from public, anon;
grant execute on function public.admin_add_receipts(jsonb) to authenticated;
