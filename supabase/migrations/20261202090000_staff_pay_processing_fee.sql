-- Staff pay no deposit, but they pay the processing fee like everyone else.
create or replace function public.on_request_fees()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_lines jsonb := '[]'::jsonb;
  v_reg bigint := 0;
begin
  if new.status = 'offered' and old.status = 'requested' then
    new.processing_fee_minor := public.processing_fee_for(new.product_code, new.cost_minor - new.deposit_minor);
    if new.processing_fee_minor is null then raise exception 'No processing fee covers this amount'; end if;
  end if;
  if new.status = 'accepted' and old.status = 'offered' then
    if new.express and public.registration_unpaid(new.member_id) then v_reg := 60000; end if;
    if new.deposit_minor + coalesce(new.processing_fee_minor, 0) + v_reg > 0 then
      if new.deposit_minor > 0 then
        v_lines := v_lines || jsonb_build_array(jsonb_build_object('account_code', '2200', 'label', 'Deposit', 'amount_minor', new.deposit_minor));
      end if;
      if coalesce(new.processing_fee_minor, 0) > 0 then
        v_lines := v_lines || jsonb_build_array(jsonb_build_object('account_code', '4100', 'label', 'Processing fee', 'amount_minor', new.processing_fee_minor));
      end if;
      if v_reg > 0 then
        v_lines := v_lines || jsonb_build_array(jsonb_build_object('account_code', '4110', 'label', 'Registration', 'amount_minor', v_reg));
      end if;
      insert into public.member_fees (member_id, request_id, kind, amount_minor, breakdown)
      values (new.member_id, new.id, 'upfront', new.deposit_minor + coalesce(new.processing_fee_minor, 0) + v_reg, v_lines)
      on conflict do nothing;
    end if;
  end if;
  if new.status = 'supplier_paid' and old.status = 'accepted'
     and exists (select 1 from public.member_fees where request_id = new.id and kind = 'upfront')
     and not exists (select 1 from public.member_fees where request_id = new.id and kind = 'upfront' and status in ('paid', 'waived')) then
    raise exception 'The upfront payment (deposit and processing fee) must be paid before paying out';
  end if;
  return new;
end;
$function$;
revoke execute on function public.on_request_fees() from public, anon, authenticated;
