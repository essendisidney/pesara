-- Finance home: repayments due today and tomorrow and who is late, with the officer to call; and
-- matching pasted bank and M-Pesa messages against the books to catch money nobody recorded.

create or replace function public.finance_repayments() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_today date := public.nairobi_today();
begin
  if not public.is_admin() then raise exception 'Admins only'; end if;
  return (
    with o as (
      select r.id, r.ref, r.member_id, r.sale_price_minor - r.paid_minor as owed_minor, p.full_name, p.phone,
        coalesce(op.full_name, r.eligibility->>'lead') as officer_name, coalesce(op.phone, r.eligibility->>'lead_phone') as officer_phone
      from public.stock_requests r join public.profiles p on p.id = r.member_id
      left join public.profiles op on op.id = public.member_officer(r.member_id) and op.role::text in ('officer', 'operations')
      where r.status::text in ('supplier_paid', 'delivered')
    ), i as (
      select o.*, s.due_date, s.amount_minor - s.paid_minor as left_minor from o join public.stock_instalments s on s.request_id = o.id where s.paid_minor < s.amount_minor
    )
    select jsonb_build_object(
      'today', v_today,
      'due_today', coalesce((select jsonb_agg(jsonb_build_object('ref', ref, 'name', full_name, 'phone', phone, 'officer', officer_name, 'officer_phone', officer_phone, 'amount_minor', left_minor) order by full_name) from i where due_date = v_today), '[]'::jsonb),
      'due_tomorrow', coalesce((select jsonb_agg(jsonb_build_object('ref', ref, 'name', full_name, 'phone', phone, 'officer', officer_name, 'officer_phone', officer_phone, 'amount_minor', left_minor) order by full_name) from i where due_date = v_today + 1), '[]'::jsonb),
      'late', coalesce((select jsonb_agg(x order by (x->>'days_late')::int desc) from (
          select jsonb_build_object('ref', ref, 'name', full_name, 'phone', phone, 'officer', officer_name, 'officer_phone', officer_phone,
            'overdue_minor', sum(left_minor), 'days_late', v_today - min(due_date), 'owed_minor', max(owed_minor)) as x
          from i where due_date < v_today group by ref, full_name, phone, officer_name, officer_phone) s), '[]'::jsonb)
    )
  );
end;
$$;

-- Which pasted M-Pesa codes are already in Pesara's records, and where.
create or replace function public.match_receipts(p_refs text[]) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_ref text; out jsonb := '[]'::jsonb; v_where text;
begin
  if not public.is_admin() then raise exception 'Admins only'; end if;
  if coalesce(array_length(p_refs, 1), 0) > 200 then raise exception 'Paste at most 200 messages at a time'; end if;
  foreach v_ref in array coalesce(p_refs, '{}') loop
    v_ref := upper(trim(v_ref));
    continue when v_ref !~ '^[A-Z0-9]{10}$';
    v_where := coalesce(
      (select 'Fee: ' || coalesce(p.full_name, 'member') || ' (' || f.kind || ')' from public.member_fees f join public.profiles p on p.id = f.member_id
        where f.reference = v_ref or f.reference like v_ref || '-%' limit 1),
      (select 'Repayment: ' || r.ref from public.stock_payments s join public.stock_requests r on r.id = s.request_id where s.reference = v_ref or s.reference like v_ref || '-%' limit 1),
      (select 'Officer collection' from public.remittance_payments where mpesa_ref = v_ref limit 1),
      (select 'Officer collection' from public.remittances where mpesa_ref = v_ref limit 1),
      (select 'Payment claim (' || status || ')' from public.payment_claims where mpesa_ref = v_ref limit 1),
      (select 'Payout: ' || ref from public.stock_requests where supplier_payment_ref = v_ref limit 1),
      (select 'Facilitation' from public.facilitation_payments where mpesa_ref = v_ref limit 1),
      (select 'Investor money' from public.investor_movements where reference = v_ref limit 1));
    out := out || jsonb_build_array(jsonb_build_object('mpesa_ref', v_ref, 'found', v_where is not null, 'where', v_where));
  end loop;
  return out;
end;
$$;

revoke all on function public.finance_repayments(), public.match_receipts(text[]) from public, anon;
grant execute on function public.finance_repayments(), public.match_receipts(text[]) to authenticated;
