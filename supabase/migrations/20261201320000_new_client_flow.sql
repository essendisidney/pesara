-- The WhatsApp flow, in the app: an officer enters a new client and their order on one screen;
-- finance approves it (price fixed, weekly payments set, agreement made, SMS with a signing link);
-- the deposit and fee are recorded from the pasted M-Pesa message; the payout from the pasted
-- confirmation. Members sign their agreement from the SMS link, like guarantors do.

-- A signing link for a member's own agreement, sent by SMS. Officers and admins only.
create or replace function public.send_sign_link(p_contract uuid) returns void language plpgsql security definer set search_path = '' as $$
declare c public.contracts; r public.stock_requests; v_lang text; v_token text;
begin
  if not public.is_officer() then raise exception 'Field officers and admins only'; end if;
  select * into c from public.contracts where id = p_contract for update;
  if c.id is null or c.kind <> 'murabaha' then raise exception 'Agreement not found'; end if;
  if c.status <> 'pending' then raise exception 'This agreement is already signed'; end if;
  if c.member_id = auth.uid() then raise exception 'You cannot send a link for your own agreement'; end if;
  if exists (select 1 from public.sms_outbox where source_type = 'sign_link' and source_id = c.id::text and created_at > now() - interval '10 minutes') then
    raise exception 'A link was sent less than 10 minutes ago. Ask the member to check their messages';
  end if;
  select * into r from public.stock_requests where id = c.request_id;
  v_token := coalesce(c.token, replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''));
  update public.contracts set token = v_token where id = c.id;
  select coalesce(language, 'sw') into v_lang from public.profiles where id = c.member_id;
  insert into public.sms_outbox (phone, message, source_type, source_id) values (c.signer_phone,
    case when v_lang = 'en'
      then 'Pesara ' || r.ref || ': read and sign your stock agreement (' || public.ksh(r.sale_price_minor) || '): https://app.pesara.ke/sign/' || v_token
      else 'Pesara ' || r.ref || ': soma na utie sahihi makubaliano yako ya bidhaa (' || public.ksh(r.sale_price_minor) || '): https://app.pesara.ke/sign/' || v_token end,
    'sign_link', c.id::text);
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'contract.link_sent', 'contract', c.id::text, jsonb_build_object('ref', r.ref));
end;
$$;

-- An officer enters a new client and the order they want, as in the WhatsApp format.
create or replace function public.officer_new_client(p_name text, p_phone text, p_business text, p_town text, p_amount_minor bigint, p_plan text, p_note text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_member uuid; p public.profiles; v_duka uuid; v_id uuid; v_ref text; pl public.financing_plans; v_officer public.profiles;
begin
  if not public.is_officer() then raise exception 'Field officers only'; end if;
  if p_phone !~ '^254[17][0-9]{8}$' then raise exception 'Enter the client''s phone as 07XX XXX XXX'; end if;
  if length(trim(coalesce(p_name, ''))) < 5 or position(' ' in trim(p_name)) = 0 then raise exception 'Enter the client''s full name'; end if;
  if length(trim(coalesce(p_business, ''))) < 3 then raise exception 'Enter what the client sells'; end if;
  if length(trim(coalesce(p_town, ''))) < 2 then raise exception 'Enter where the business is'; end if;
  select * into pl from public.financing_plans where code = coalesce(p_plan, 'duka_30') and active and product_code = 'duka_stock' and not staff_only;
  if pl.code is null then raise exception 'Choose 14 or 30 days'; end if;
  if p_amount_minor is null or p_amount_minor % 100 <> 0 or p_amount_minor < (select min_minor from public.financing_products where code = 'duka_stock') then
    raise exception 'Orders start from KSh 1,000, in whole shillings'; end if;
  if p_amount_minor > (select max_minor from public.financing_products where code = 'duka_stock') then raise exception 'That is above the largest Duka Stock order'; end if;
  select * into v_officer from public.profiles where id = auth.uid();
  if v_officer.phone = p_phone then raise exception 'You cannot enter yourself as a client'; end if;

  select * into p from public.profiles where phone = p_phone;
  if p.id is not null then
    if p.role::text <> 'member' then raise exception 'That number belongs to Pesara staff or an investor'; end if;
    if p.status::text in ('suspended', 'rejected') then raise exception 'This client''s account is closed. Talk to finance'; end if;
    if exists (select 1 from public.stock_requests where member_id = p.id and status::text in ('requested', 'offered', 'accepted', 'supplier_paid', 'delivered')) then
      raise exception 'This client already has an order open'; end if;
    v_member := p.id;
  else
    insert into public.member_invites (phone, full_name, note, expires_at)
    values (p_phone, trim(p_name), 'Entered by ' || coalesce(v_officer.full_name, 'an officer') || ' with a Duka Stock order', now() + interval '30 days')
    on conflict (phone) do update set expires_at = greatest(public.member_invites.expires_at, excluded.expires_at);
    insert into auth.users (instance_id, id, aud, role, phone, raw_app_meta_data, raw_user_meta_data, is_sso_user, is_anonymous, created_at, updated_at)
    values ('00000000-0000-0000-0000-000000000000', gen_random_uuid(), 'authenticated', 'authenticated', p_phone,
      '{"provider":"phone","providers":["phone"]}', '{}', false, false, now(), now())
    returning id into v_member;
  end if;
  update public.profiles set full_name = coalesce(full_name, trim(p_name)), member_type = coalesce(member_type, 'duka'),
    registered_by = coalesce(registered_by, auth.uid()) where id = v_member;
  perform public.open_member_account(v_member);
  select id into v_duka from public.dukas where owner_id = v_member;
  if v_duka is null then
    insert into public.dukas (owner_id, name, business_type, county, town, years_operating, daily_sales_minor)
    values (v_member, left(trim(p_name), 40) || ' ' || left(trim(p_business), 30), trim(p_business), 'Mombasa', trim(p_town), 0, 0) returning id into v_duka;
  end if;
  insert into public.stock_requests (member_id, duka_id, product_code, plan_code, supplier_name, supplier_payment, items, requested_total_minor, express, entered_by, eligibility)
  values (v_member, v_duka, 'duka_stock', pl.code, 'Stock bought through ' || split_part(trim(p_name), ' ', 1) || ' (agent)', 'M-Pesa 0' || right(p_phone, 9),
    jsonb_build_array(jsonb_build_object('qty', 1, 'name', left(trim(p_business), 40) || ' stock', 'unit_cost_minor', p_amount_minor)), p_amount_minor, true, auth.uid(),
    jsonb_build_object('source', 'new_client', 'express', true, 'lead', v_officer.full_name, 'lead_phone', v_officer.phone, 'business', trim(p_business), 'location', trim(p_town),
      'note', nullif(trim(coalesce(p_note, '')), '')))
  returning id, ref into v_id, v_ref;
  perform public.log_stock(v_id, 'requested', jsonb_build_object('product', 'duka_stock', 'total_minor', p_amount_minor, 'source', 'new_client'));
  return jsonb_build_object('request_id', v_id, 'ref', v_ref, 'member_no', (select member_no from public.profiles where id = v_member),
    'registration_unpaid', public.registration_unpaid(v_member));
end;
$$;

-- Finance approves a new client's order: price fixed, weekly payments set, agreement made, client told by SMS with a signing link.
create or replace function public.approve_client_order(p_request uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.stock_requests; pl public.financing_plans; v_deposit bigint; v_markup bigint; v_total_sh bigint; v_base_sh bigint; v_extra int;
  v_first date := public.nairobi_today() + 7; i int; v_hold text; v_contract uuid; v_upfront bigint;
begin
  if not public.is_admin() then raise exception 'Only finance can approve orders'; end if;
  select * into r from public.stock_requests where id = p_request for update;
  if r.id is null or r.status <> 'requested' or not r.express then raise exception 'This order is not waiting for approval'; end if;
  perform public.assert_not_own(r.member_id);
  update public.profiles set status = 'active' where id = r.member_id and status::text in ('pending_kyc', 'under_review');
  v_hold := public.member_hold_reason(r.member_id);
  -- A first-time client's own first month of maintenance does not block their first order.
  if v_hold is not null and not (v_hold like 'Monthly maintenance%' and not exists (
      select 1 from public.stock_requests x where x.member_id = r.member_id and x.id <> r.id and x.supplier_paid_at is not null)) then
    raise exception '%', v_hold;
  end if;
  select * into pl from public.financing_plans where code = coalesce(r.plan_code, 'duka_30') and active and product_code = 'duka_stock';
  v_deposit := round(r.requested_total_minor * pl.deposit_bps / 10000.0 / 100) * 100;
  v_markup := round((r.requested_total_minor - v_deposit) * pl.markup_bps / 10000.0 / 100) * 100;
  update public.stock_requests set plan_code = pl.code, cost_minor = requested_total_minor, deposit_minor = v_deposit, markup_minor = v_markup,
    instalment_count = pl.weeks, frequency = 'weekly', offer_expires_at = now() + interval '1 day', offered_at = now(), status = 'offered',
    eligibility = coalesce(eligibility, '{}'::jsonb) || jsonb_build_object('approved_by', auth.uid(), 'approved_at', now())
  where id = p_request returning * into r;
  perform public.log_stock(p_request, 'offered', jsonb_build_object('plan', pl.code, 'cost_minor', r.cost_minor, 'deposit_minor', v_deposit, 'markup_minor', v_markup));
  v_total_sh := r.sale_price_minor / 100; v_base_sh := v_total_sh / r.instalment_count; v_extra := (v_total_sh % r.instalment_count)::int;
  for i in 1..r.instalment_count loop
    insert into public.stock_instalments (request_id, seq, due_date, amount_minor)
    values (p_request, i, v_first + (i - 1) * 7, (v_base_sh + case when i <= v_extra then 1 else 0 end) * 100);
  end loop;
  update public.stock_requests set status = 'accepted', accepted_at = now(), first_due_date = v_first, accepted_via = 'officer' where id = p_request returning * into r;
  perform public.log_stock(p_request, 'accepted', jsonb_build_object('sale_price_minor', r.sale_price_minor, 'first_due', v_first, 'via', 'approval'));
  -- Registration stays its own fee: it is owed, but it does not hold up the payout (deposit and fee do).
  update public.member_fees f set amount_minor = f.amount_minor - 60000,
    breakdown = (select coalesce(jsonb_agg(b), '[]'::jsonb) from jsonb_array_elements(f.breakdown) b where b->>'account_code' <> '4110')
  where f.request_id = p_request and f.kind = 'upfront' and f.status = 'due' and f.breakdown @> '[{"account_code":"4110"}]';
  if found then
    insert into public.member_fees (member_id, kind, amount_minor, breakdown, status)
    select r.member_id, 'registration', 60000, '[{"label":"Registration","account_code":"4110","amount_minor":60000}]', 'due'
    where not exists (select 1 from public.member_fees where member_id = r.member_id and kind = 'registration' and status::text in ('due', 'paid', 'waived'));
  end if;
  perform public.prepare_contracts(p_request);
  select id into v_contract from public.contracts where request_id = p_request and kind = 'murabaha' and status = 'pending';
  select amount_minor into v_upfront from public.member_fees where request_id = p_request and kind = 'upfront';
  insert into public.sms_outbox (phone, message, source_type, source_id)
  select p.phone, 'Pesara ' || r.ref || ': stock of ' || public.ksh(r.cost_minor) || ' approved. Price ' || public.ksh(r.sale_price_minor) || ', '
    || r.instalment_count || ' weekly payments of ' || public.ksh(v_base_sh * 100) || ' from ' || to_char(v_first, 'DD Mon') || '. Upfront: '
    || public.ksh(coalesce(v_upfront, 0)) || ' to Paybill ' || (select paybill || coalesce(' Acc ' || account_no, '') from public.payment_settings) || '. No extra charge for paying late.',
    'order_approved', p_request::text
  from public.profiles p where p.id = r.member_id;
  if v_contract is not null then perform public.send_sign_link(v_contract); end if;
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'order.approved', 'stock_request', p_request::text, jsonb_build_object('ref', r.ref, 'cost_minor', r.cost_minor, 'plan', pl.code));
  return jsonb_build_object('ref', r.ref, 'sale_price_minor', r.sale_price_minor, 'upfront_minor', v_upfront, 'first_due', v_first);
end;
$$;

-- Orders moving through the new-client path, for the officer who entered them and for finance.
create or replace function public.new_client_queue() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_officer() then raise exception 'Field officers and admins only'; end if;
  return coalesce((select jsonb_agg(x order by x->>'created_at' desc) from (
    select jsonb_build_object(
      'id', r.id, 'ref', r.ref, 'status', r.status::text, 'created_at', r.created_at,
      'name', p.full_name, 'phone', p.phone, 'member_no', p.member_no,
      'business', r.eligibility->>'business', 'location', r.eligibility->>'location', 'officer', r.eligibility->>'lead',
      'plan', r.plan_code, 'amount_minor', r.requested_total_minor, 'sale_price_minor', r.sale_price_minor,
      'registration_unpaid', public.registration_unpaid(r.member_id),
      'upfront', (select jsonb_build_object('id', f.id, 'amount_minor', f.amount_minor, 'status', f.status::text, 'reference', f.reference) from public.member_fees f where f.request_id = r.id and f.kind = 'upfront'),
      'registration', (select jsonb_build_object('id', f.id, 'amount_minor', f.amount_minor, 'status', f.status::text) from public.member_fees f
        where f.member_id = r.member_id and f.kind = 'registration' order by (f.status::text = 'due') desc, f.created_at desc limit 1),
      'contract', (select jsonb_build_object('id', c.id, 'status', c.status::text, 'link_sent', exists (select 1 from public.sms_outbox s where s.source_type = 'sign_link' and s.source_id = c.id::text))
        from public.contracts c where c.request_id = r.id and c.kind = 'murabaha' and c.status <> 'void' limit 1),
      'payout_ref', r.supplier_payment_ref) as x
    from public.stock_requests r join public.profiles p on p.id = r.member_id
    where r.express and (r.eligibility->>'source' = 'new_client' or r.created_at > now() - interval '14 days')
      and (r.status::text in ('requested', 'accepted')
        or (r.status::text in ('supplier_paid', 'delivered') and exists (select 1 from public.contracts c where c.request_id = r.id and c.kind = 'murabaha' and c.status = 'pending')))
      and (public.is_admin() or r.entered_by = auth.uid() or public.member_officer(r.member_id) = auth.uid())
  ) s), '[]'::jsonb);
end;
$$;

revoke all on function public.send_sign_link(uuid), public.officer_new_client(text, text, text, text, bigint, text, text), public.approve_client_order(uuid), public.new_client_queue() from public, anon;
grant execute on function public.send_sign_link(uuid), public.officer_new_client(text, text, text, text, bigint, text, text), public.approve_client_order(uuid), public.new_client_queue() to authenticated;
