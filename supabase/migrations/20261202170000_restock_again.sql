-- Restock in one tap: a member (or their officer) repeats an order that is paid, or at least
-- three-quarters paid, with the same wholesaler, items and guarantors. It goes in as a new request
-- for the usual offer and approval; nothing is paid out until then. The officer gets an SMS.
create or replace function public.repeat_order(p_request uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  r public.stock_requests;
  v_id uuid;
  v_officer uuid;
  v_phone text;
  v_name text;
begin
  select * into r from public.stock_requests where id = p_request;
  if r.id is null then raise exception 'Order not found'; end if;
  if not (r.member_id = auth.uid()
          or (public.is_officer() and (public.is_admin() or public.is_operations()
              or exists (select 1 from public.profiles p where p.id = r.member_id and p.registered_by = auth.uid())))) then
    raise exception 'Not allowed';
  end if;
  if r.member_id = auth.uid() and (select role::text from public.profiles where id = auth.uid()) <> 'member' then
    raise exception 'Staff restock through the staff plan';
  end if;
  if not (r.status::text = 'completed'
          or (r.status::text in ('supplier_paid', 'delivered') and r.paid_minor * 4 >= r.sale_price_minor * 3)) then
    raise exception 'You can order the same again once this order is at least three-quarters paid';
  end if;
  if exists (select 1 from public.stock_requests x where x.member_id = r.member_id and x.status::text in ('requested', 'offered', 'accepted')) then
    raise exception 'There is already a new order waiting. Check it under Finance';
  end if;
  if exists (select 1 from public.member_fees f where f.member_id = r.member_id and f.kind = 'maintenance' and f.status = 'due'
             and f.period < date_trunc('month', public.nairobi_today())) then
    raise exception 'Pay the monthly maintenance first, then order again';
  end if;

  insert into public.stock_requests (member_id, duka_id, product_code, supplier_name, supplier_phone, supplier_payment, items,
    requested_total_minor, member_note, express, entered_by)
  values (r.member_id, r.duka_id, r.product_code, r.supplier_name, r.supplier_phone, r.supplier_payment, r.items,
    coalesce(r.requested_total_minor, r.cost_minor), 'Same again as ' || r.ref, r.express,
    case when r.member_id = auth.uid() then null else auth.uid() end)
  returning id into v_id;
  insert into public.request_guarantors (request_id, role, full_name, phone, relationship)
  select v_id, g.role, g.full_name, g.phone, g.relationship from public.request_guarantors g where g.request_id = r.id;
  perform public.log_stock(v_id, 'requested', jsonb_build_object('repeat_of', r.ref, 'total_minor', coalesce(r.requested_total_minor, r.cost_minor)));

  v_officer := coalesce(r.entered_by, public.member_officer(r.member_id));
  select phone into v_phone from public.profiles where id = v_officer and role::text in ('officer', 'operations', 'admin');
  select full_name into v_name from public.profiles where id = r.member_id;
  if v_phone is not null and v_officer <> auth.uid() then
    insert into public.sms_outbox (phone, message, source_type, source_id)
    values (v_phone, left('Pesara: ' || coalesce(v_name, 'A client') || ' asked to restock the same as ' || r.ref || ' ('
      || public.ksh(coalesce(r.requested_total_minor, r.cost_minor)) || ' from ' || left(coalesce(r.supplier_name, 'the same wholesaler'), 30)
      || '). Check and send for approval in the app.', 300), 'restock_request', v_id::text);
  end if;
  return v_id;
end;
$$;
revoke execute on function public.repeat_order(uuid) from public, anon;
grant execute on function public.repeat_order(uuid) to authenticated;
