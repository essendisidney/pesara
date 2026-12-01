-- Express clients often join and order on the same day. Their KSh 600 registration is now
-- collected with the first order's upfront payment (deposit + processing fee + registration),
-- so it can't be skipped and the client sends one M-Pesa. Staff pay no registration.

create or replace function public.registration_unpaid(p_member uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from public.member_fees where member_id = p_member and kind = 'registration' and status in ('paid', 'waived'))
     and exists (select 1 from public.profiles where id = p_member and role::text = 'member');
$$;
revoke execute on function public.registration_unpaid(uuid) from public, anon, authenticated;

create or replace function public.on_request_fees()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_lines jsonb := '[]'::jsonb;
  v_staff boolean := exists (select 1 from public.profiles where id = new.member_id and role::text in ('admin', 'operations', 'officer'));
  v_reg bigint := 0;
begin
  if new.status = 'offered' and old.status = 'requested' then
    if v_staff then
      new.processing_fee_minor := 0;
    else
      new.processing_fee_minor := public.processing_fee_for(new.product_code, new.cost_minor - new.deposit_minor);
      if new.processing_fee_minor is null then raise exception 'No processing fee covers this amount'; end if;
    end if;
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

-- When an upfront payment that includes registration is paid, the member's registration is paid too.
-- The money was already booked to registration income (4110) by the upfront payment.
create function public.on_upfront_paid_registration() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.kind = 'upfront' and new.status = 'paid' and old.status is distinct from 'paid'
     and exists (select 1 from jsonb_array_elements(new.breakdown) b where b->>'account_code' = '4110') then
    update public.member_fees set status = 'paid', method = new.method, reference = new.reference || '-REG', paid_at = new.paid_at
    where member_id = new.member_id and kind = 'registration' and status = 'due';
    if not found and not exists (select 1 from public.member_fees where member_id = new.member_id and kind = 'registration') then
      insert into public.member_fees (member_id, kind, amount_minor, breakdown, status, method, reference, paid_at)
      values (new.member_id, 'registration', 60000,
        jsonb_build_array(jsonb_build_object('account_code', '4110', 'label', 'Registration', 'amount_minor', 60000)),
        'paid', new.method, new.reference || '-REG', new.paid_at);
    end if;
  end if;
  return new;
end;
$$;
revoke execute on function public.on_upfront_paid_registration() from public, anon, authenticated;
create trigger member_fees_upfront_registration after update of status on public.member_fees
  for each row execute function public.on_upfront_paid_registration();

-- The officer sees the registration in the Express limit, and the offer SMS gives the full amount.
do $$
declare d text := pg_get_functiondef('public.express_limit(uuid)'::regprocedure);
begin
  d := replace(d, $x$'hold', v_hold);$x$,
    $x$'hold', v_hold, 'registration_due_minor', case when public.registration_unpaid(p_member) then 60000 else 0 end);$x$);
  if d not like '%registration_due_minor%' then raise exception 'express_limit patch failed'; end if;
  execute d;

  d := pg_get_functiondef('public.officer_express_order(uuid,text,text,jsonb,text,jsonb)'::regprocedure);
  d := replace(d, $x$|| '. Pay ' || public.ksh(v_deposit + r.processing_fee_minor) || ' now (deposit and fee) to Paybill '$x$,
    $x$|| '. Pay ' || public.ksh(v_deposit + r.processing_fee_minor + case when public.registration_unpaid(p_member) then 60000 else 0 end)
    || case when public.registration_unpaid(p_member) then ' now (deposit, fee and KSh 600 registration) to Paybill ' else ' now (deposit and fee) to Paybill ' end$x$);
  if d not like '%KSh 600 registration) to Paybill%' then raise exception 'officer_express_order patch failed'; end if;
  execute d;
end $$;
