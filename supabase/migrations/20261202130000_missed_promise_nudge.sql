-- When a client's promise to pay passes without a payment, the officer who recorded it gets an SMS
-- the next morning, inside the daily reminder run (08:10 Nairobi). One SMS per promise.
do $$
declare d text;
begin
  d := pg_get_functiondef('public.queue_repayment_reminders(date)'::regprocedure);
  if position('promise_missed' in d) > 0 then return; end if;
  d := replace(d, '  v_officer int := 0;', '  v_officer int := 0;
  v_prom int := 0;');
  d := replace(d, '  return jsonb_build_object(''members'', v_member, ''maintenance'', v_maint, ''officers'', v_officer);',
'  for r in
    select pp.id, pp.promised_for, pp.amount_minor, o.ref, m.full_name, m.phone as member_phone, op.phone as officer_phone
    from public.payment_promises pp
    join public.stock_requests o on o.id = pp.request_id
    join public.profiles m on m.id = pp.member_id
    join public.profiles op on op.id = pp.created_by
    where pp.promised_for = v_today - 1
      and o.status in (''supplier_paid'', ''delivered'')
      and op.role::text in (''officer'', ''admin'', ''operations'')
      and not exists (select 1 from public.stock_payments s where s.request_id = o.id and s.received_at >= pp.created_at)
      and not exists (select 1 from public.remittance_lines x join public.remittances rm on rm.id = x.remittance_id
                      where x.request_id = o.id and x.item = ''repayment'' and rm.submitted_at >= pp.created_at and rm.status <> ''rejected'')
      and not exists (select 1 from public.payment_promises later where later.request_id = pp.request_id and later.created_at > pp.created_at)
  loop
    continue when exists (select 1 from public.sms_outbox where source_type = ''promise_missed'' and source_id = r.id::text);
    insert into public.sms_outbox (phone, message, source_type, source_id)
    values (r.officer_phone, left(''Pesara: '' || coalesce(r.full_name, r.member_phone) || '' ('' || r.ref || '') promised to pay ''
      || coalesce(public.ksh(r.amount_minor) || '' '', '''') || ''on '' || to_char(r.promised_for, ''Dy DD Mon'')
      || '' and nothing has come in. Call them today and record a new promise in the app.'', 320),
      ''promise_missed'', r.id::text);
    v_prom := v_prom + 1;
  end loop;

  return jsonb_build_object(''members'', v_member, ''maintenance'', v_maint, ''officers'', v_officer, ''missed_promises'', v_prom);');
  if position('promise_missed' in d) = 0 or position('v_prom int := 0;' in d) = 0 then raise exception 'reminder patch failed'; end if;
  execute d;
end $$;
