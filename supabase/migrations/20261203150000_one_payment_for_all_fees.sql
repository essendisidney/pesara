-- One M-Pesa payment can cover every fee a member owes (deposit and fee, registration, maintenance).
-- The claim sits on the first fee; the others ride along in extra_fee_ids and are posted together.
alter table public.payment_claims add column if not exists extra_fee_ids uuid[] not null default '{}';

create or replace function public.submit_fees_claim(p_fees uuid[], p_amount_minor bigint, p_ref text) returns uuid
language plpgsql security definer set search_path to '' as $$
declare
  v_ref text := upper(regexp_replace(coalesce(p_ref, ''), '\s', '', 'g'));
  v_total bigint;
  v_n int;
  v_id uuid;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  if v_ref !~ '^[A-Z0-9]{10}$' then raise exception 'The M-Pesa reference has 10 letters and numbers, e.g. UKU754JAHB'; end if;
  if coalesce(array_length(p_fees, 1), 0) = 0 then raise exception 'Choose what this payment is for'; end if;
  if exists (select 1 from public.payment_claims where mpesa_ref = v_ref)
     or exists (select 1 from public.member_fees where reference = v_ref or reference like v_ref || '-%')
     or exists (select 1 from public.stock_payments where reference = v_ref)
     or exists (select 1 from public.remittances where mpesa_ref = v_ref) then
    raise exception 'This M-Pesa reference has already been used';
  end if;
  select count(*), coalesce(sum(amount_minor), 0) into v_n, v_total
  from public.member_fees where id = any(p_fees) and member_id = auth.uid() and status = 'due';
  if v_n <> array_length(p_fees, 1) then raise exception 'Some of these are already paid. Pull down to refresh.'; end if;
  if exists (select 1 from public.payment_claims where status = 'pending' and (fee_id = any(p_fees) or extra_fee_ids && p_fees)) then
    raise exception 'A payment for this is already waiting to be checked';
  end if;
  if p_amount_minor <> v_total then
    raise exception 'Please pay the full KSh % in one M-Pesa payment', to_char(v_total / 100, 'FM999,999,999');
  end if;
  insert into public.payment_claims (member_id, fee_id, amount_minor, mpesa_ref, submitted_by, extra_fee_ids)
  values (auth.uid(), p_fees[1], v_total, v_ref, auth.uid(), p_fees[2:])
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.submit_fees_claim(uuid[], bigint, text) from public, anon;
grant execute on function public.submit_fees_claim(uuid[], bigint, text) to authenticated;

-- Confirming a combined claim posts each fee: the first under the M-Pesa code, the rest as CODE-2, CODE-3...
do $m$
declare d text := pg_get_functiondef('public.review_payment_claim(uuid,boolean,text)'::regprocedure);
  old text := $o$    if c.fee_id is not null then
      perform public.record_fee_payment(c.fee_id, c.amount_minor, c.mpesa_ref, 'bank');$o$;
  new text := $n$    if c.fee_id is not null and cardinality(c.extra_fee_ids) > 0 then
      perform public.record_fee_payment(c.fee_id, (select amount_minor from public.member_fees where id = c.fee_id), c.mpesa_ref, 'bank');
      for i in 1 .. cardinality(c.extra_fee_ids) loop
        perform public.record_fee_payment(c.extra_fee_ids[i], (select amount_minor from public.member_fees where id = c.extra_fee_ids[i]),
          c.mpesa_ref || '-' || (i + 1), 'bank');
      end loop;
    elsif c.fee_id is not null then
      perform public.record_fee_payment(c.fee_id, c.amount_minor, c.mpesa_ref, 'bank');$n$;
begin
  if position(old in d) = 0 then raise exception 'review_payment_claim: text not found'; end if;
  execute replace(d, old, new);
end $m$;
