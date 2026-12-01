-- Staff (admin, operations, officer) pay no processing fee. With no deposit and no fee,
-- no upfront payment is created and the payout is not blocked waiting for one.
create or replace function public.on_request_fees()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_lines jsonb := '[]'::jsonb;
  v_staff boolean := exists (select 1 from public.profiles where id = new.member_id and role::text in ('admin', 'operations', 'officer'));
begin
  if new.status = 'offered' and old.status = 'requested' then
    if v_staff then
      new.processing_fee_minor := 0;
    else
      new.processing_fee_minor := public.processing_fee_for(new.product_code, new.cost_minor - new.deposit_minor);
      if new.processing_fee_minor is null then raise exception 'No processing fee covers this amount'; end if;
    end if;
  end if;
  if new.status = 'accepted' and old.status = 'offered' and new.deposit_minor + coalesce(new.processing_fee_minor, 0) > 0 then
    if new.deposit_minor > 0 then
      v_lines := v_lines || jsonb_build_array(jsonb_build_object('account_code', '2200', 'label', 'Deposit', 'amount_minor', new.deposit_minor));
    end if;
    if coalesce(new.processing_fee_minor, 0) > 0 then
      v_lines := v_lines || jsonb_build_array(jsonb_build_object('account_code', '4100', 'label', 'Processing fee', 'amount_minor', new.processing_fee_minor));
    end if;
    insert into public.member_fees (member_id, request_id, kind, amount_minor, breakdown)
    values (new.member_id, new.id, 'upfront', new.deposit_minor + new.processing_fee_minor, v_lines)
    on conflict do nothing;
  end if;
  if new.status = 'supplier_paid' and old.status = 'accepted'
     and new.deposit_minor + coalesce(new.processing_fee_minor, 0) > 0
     and not exists (select 1 from public.member_fees where request_id = new.id and kind = 'upfront' and status in ('paid', 'waived')) then
    raise exception 'The upfront payment (deposit and processing fee) must be paid before paying out';
  end if;
  return new;
end;
$function$;
revoke execute on function public.on_request_fees() from public, anon, authenticated;
