-- KCB Buni IPN: one row per KCB notification. Signed (verified) notifications also become bank receipts,
-- so member payments and collections with the same M-Pesa code and amount match without pasting SMS.
create table if not exists public.kcb_ipn (
  id bigint generated always as identity primary key,
  transaction_reference text not null unique check (length(transaction_reference) between 1 and 64),
  amount_minor bigint,
  customer_reference text,
  customer_name text,
  customer_phone text,
  narration text,
  account text,
  short_code text,
  verified boolean not null default false,
  payload jsonb not null,
  received_at timestamptz not null default now()
);
create index if not exists kcb_ipn_received_idx on public.kcb_ipn (received_at);
alter table public.kcb_ipn enable row level security;
drop policy if exists kcb_ipn_staff_read on public.kcb_ipn;
create policy kcb_ipn_staff_read on public.kcb_ipn for select to authenticated using (public.is_admin() or public.is_operations());
revoke insert, update, delete on public.kcb_ipn from anon, authenticated;

create or replace function public.kcb_ipn_receive(p_payload jsonb, p_verified boolean) returns void
language plpgsql security definer set search_path to '' as $$
declare
  v_ref text := left(trim(coalesce(p_payload->>'transactionReference', '')), 64);
  v_amt bigint := round(nullif(regexp_replace(coalesce(p_payload->>'transactionAmount', ''), '[^0-9.]', '', 'g'), '')::numeric * 100);
begin
  if v_ref = '' then raise exception 'transactionReference missing'; end if;
  insert into public.kcb_ipn (transaction_reference, amount_minor, customer_reference, customer_name, customer_phone,
                              narration, account, short_code, verified, payload)
  values (v_ref, v_amt, left(p_payload->>'customerReference', 100), left(p_payload->>'customerName', 100),
          left(p_payload->>'customerMobileNumber', 20), left(p_payload->>'narration', 300),
          left(p_payload->>'creditAccountIdentifier', 40), left(p_payload->>'organizationShortCode', 20),
          p_verified, p_payload)
  on conflict (transaction_reference) do update set verified = public.kcb_ipn.verified or excluded.verified;

  if p_verified and upper(v_ref) ~ '^[A-Z0-9]{10}$' and v_amt > 0 then
    insert into public.bank_receipts (mpesa_ref, amount_minor, account, raw)
    values (upper(v_ref), v_amt, 'kcb', left('KCB IPN: ' || coalesce(p_payload->>'narration', '') || ' ' || coalesce(p_payload->>'customerName', ''), 1000))
    on conflict (mpesa_ref) do nothing;
  end if;
end $$;
revoke all on function public.kcb_ipn_receive(jsonb, boolean) from public, anon, authenticated;
grant execute on function public.kcb_ipn_receive(jsonb, boolean) to service_role;
