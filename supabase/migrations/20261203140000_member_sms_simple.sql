-- Members get short SMS in their language (Kiswahili unless they chose English),
-- one "pay this to start" total when an order is approved, and a thank-you receipt
-- with what is left after every payment.

alter table public.profiles alter column language set default 'sw';

create or replace function public.member_sw(p_member uuid) returns boolean
language sql stable security definer set search_path to '' as $$
  select coalesce((select language from public.profiles where id = p_member), 'sw') <> 'en';
$$;
revoke all on function public.member_sw(uuid) from public, anon, authenticated;

-- 1. Approval SMS: one total to start (deposit, fee, registration, maintenance), in the member's language.
do $m$
declare d text := pg_get_functiondef('public.approve_client_order(uuid)'::regprocedure);
        old text := $o$  select p.phone, 'Pesara ' || r.ref || ': stock of ' || public.ksh(r.cost_minor) || ' approved. Price ' || public.ksh(r.sale_price_minor) || ', '
    || r.instalment_count || ' weekly payments of ' || public.ksh(v_base_sh * 100) || ' from ' || to_char(v_first, 'DD Mon') || '. Upfront: '
    || public.ksh(coalesce(v_upfront, 0)) || ' to Paybill ' || (select paybill || coalesce(' Acc ' || account_no, '') from public.payment_settings) || '. No extra charge for paying late.',$o$;
        new text := $n$  select p.phone, case when public.member_sw(p.id)
    then 'Pesara ' || r.ref || ': stock ya ' || public.ksh(r.cost_minor) || ' imekubaliwa. Bei ' || public.ksh(r.sale_price_minor) || ', malipo '
      || r.instalment_count || ' ya ' || public.ksh(v_base_sh * 100) || ' kila wiki kuanzia ' || to_char(v_first, 'DD/MM') || '. Kuanza lipa '
      || public.ksh(coalesce((select sum(f.amount_minor) from public.member_fees f where f.member_id = r.member_id and f.status = 'due'), coalesce(v_upfront, 0)))
      || ' Paybill ' || (select paybill || coalesce(' Akaunti ' || account_no, '') from public.payment_settings) || '. Hakuna riba wala faini.'
    else 'Pesara ' || r.ref || ': stock of ' || public.ksh(r.cost_minor) || ' approved. Price ' || public.ksh(r.sale_price_minor) || ', '
      || r.instalment_count || ' weekly payments of ' || public.ksh(v_base_sh * 100) || ' from ' || to_char(v_first, 'DD Mon') || '. To start, pay '
      || public.ksh(coalesce((select sum(f.amount_minor) from public.member_fees f where f.member_id = r.member_id and f.status = 'due'), coalesce(v_upfront, 0)))
      || ' to Paybill ' || (select paybill || coalesce(' Acc ' || account_no, '') from public.payment_settings) || '. No interest, no late fees.' end,$n$;
begin
  if position(old in d) = 0 then raise exception 'approve_client_order: SMS text not found'; end if;
  execute replace(d, old, new);
end $m$;

-- 2. Reminders in the member's language.
do $m$
declare d text := pg_get_functiondef('public.queue_repayment_reminders(date)'::regprocedure);
  procedure_parts text[][] := array[
    [$o$      v_msg := 'Pesara ' || r.ref || ': ' || public.ksh(r.late_amt) || ' was due on ' || to_char(r.next_due, 'DD Mon')
        || ' and is still unpaid. There is no extra charge. Please pay to ' || v_pay || ', or call your officer if you need a new plan.';$o$,
     $n$      v_msg := case when public.member_sw(r.member_id)
        then 'Pesara ' || r.ref || ': ' || public.ksh(r.late_amt) || ' ilitakiwa ' || to_char(r.next_due, 'DD/MM') || ' bado haijalipwa. Hakuna faini. Lipa '
          || replace(v_pay, ' Acc ', ' Akaunti ') || ' au mpigie afisa wako kupanga upya.'
        else 'Pesara ' || r.ref || ': ' || public.ksh(r.late_amt) || ' was due on ' || to_char(r.next_due, 'DD Mon')
          || ' and is still unpaid. There is no extra charge. Please pay to ' || v_pay || ', or call your officer if you need a new plan.' end;$n$],
    [$o$      v_msg := 'Pesara ' || r.ref || ': your weekly payment of ' || public.ksh(r.next_amt) || ' is due tomorrow. Pay to ' || v_pay || '. Asante.';$o$,
     $n$      v_msg := case when public.member_sw(r.member_id)
        then 'Pesara ' || r.ref || ': malipo yako ya wiki ' || public.ksh(r.next_amt) || ' ni kesho. Lipa ' || replace(v_pay, ' Acc ', ' Akaunti ') || '. Asante.'
        else 'Pesara ' || r.ref || ': your weekly payment of ' || public.ksh(r.next_amt) || ' is due tomorrow. Pay to ' || v_pay || '. Asante.' end;$n$],
    [$o$      v_msg := 'Pesara ' || r.ref || ': your weekly payment of ' || public.ksh(r.next_amt) || ' is due today. Pay to ' || v_pay || '. Ignore this if you have paid.';$o$,
     $n$      v_msg := case when public.member_sw(r.member_id)
        then 'Pesara ' || r.ref || ': malipo yako ya wiki ' || public.ksh(r.next_amt) || ' ni leo. Lipa ' || replace(v_pay, ' Acc ', ' Akaunti ') || '. Kama umelipa, asante.'
        else 'Pesara ' || r.ref || ': your weekly payment of ' || public.ksh(r.next_amt) || ' is due today. Pay to ' || v_pay || '. Ignore this if you have paid.' end;$n$],
    [$o$    select o.id, o.ref, p.phone,$o$, $n$    select o.id, o.ref, p.phone, o.member_id,$n$],
    [$o$      values (r.phone, 'Pesara: your monthly maintenance ' || case when r.months > 1 then 'for ' || r.months || ' months, ' || public.ksh(r.owed) else 'of ' || public.ksh(r.owed) end
        || ', is due by the 5th. Pay to ' || v_pay || '. New stock orders wait until it is paid. No penalty is ever added.',$o$,
     $n$      values (r.phone, case when public.member_sw(r.id)
        then 'Pesara: ada ya mwezi ' || public.ksh(r.owed) || ' inatakiwa kufikia tarehe 5. Lipa ' || replace(v_pay, ' Acc ', ' Akaunti ') || '. Hakuna faini.'
        else 'Pesara: your monthly maintenance ' || case when r.months > 1 then 'for ' || r.months || ' months, ' || public.ksh(r.owed) else 'of ' || public.ksh(r.owed) end
        || ', is due by the 5th. Pay to ' || v_pay || '. New stock orders wait until it is paid. No penalty is ever added.' end,$n$]];
  i int;
begin
  for i in 1 .. array_length(procedure_parts, 1) loop
    if position(procedure_parts[i][1] in d) = 0 then raise exception 'queue_repayment_reminders: part % not found', i; end if;
    d := replace(d, procedure_parts[i][1], procedure_parts[i][2]);
  end loop;
  execute d;
end $m$;

-- 3. A thank-you receipt after every stock payment, sent once the payment is fully posted.
create or replace function public.sms_payment_receipt() returns trigger
language plpgsql security definer set search_path to '' as $$
declare r record; v_left bigint; v_next record; v_msg text; v_sw boolean;
begin
  select o.id, o.ref, o.member_id, p.phone into r
  from public.stock_requests o join public.profiles p on p.id = o.member_id where o.id = new.request_id;
  if r.phone is null then return null; end if;
  v_sw := public.member_sw(r.member_id);
  select coalesce(sum(amount_minor - paid_minor), 0) into v_left from public.stock_instalments where request_id = r.id and paid_minor < amount_minor;
  select due_date, amount_minor - paid_minor as amt into v_next from public.stock_instalments
    where request_id = r.id and paid_minor < amount_minor order by seq limit 1;
  if v_left <= 0 then
    v_msg := case when v_sw then 'Pesara ' || r.ref || ': tumepokea ' || public.ksh(new.amount_minor) || '. Umemaliza kulipa, hongera! Unaweza kuagiza stock tena.'
                  else 'Pesara ' || r.ref || ': we received ' || public.ksh(new.amount_minor) || '. You have paid in full, well done! You can order stock again.' end;
  else
    v_msg := case when v_sw then 'Pesara ' || r.ref || ': tumepokea ' || public.ksh(new.amount_minor) || ', asante! Imebaki ' || public.ksh(v_left)
                    || coalesce('. Malipo yajayo ' || public.ksh(v_next.amt) || ' tarehe ' || to_char(v_next.due_date, 'DD/MM'), '') || '.'
                  else 'Pesara ' || r.ref || ': we received ' || public.ksh(new.amount_minor) || ', thank you! ' || public.ksh(v_left) || ' left'
                    || coalesce('. Next ' || public.ksh(v_next.amt) || ' on ' || to_char(v_next.due_date, 'DD Mon'), '') || '.' end;
  end if;
  insert into public.sms_outbox (phone, message, source_type, source_id)
  select r.phone, v_msg, 'payment_receipt', new.id::text
  where not exists (select 1 from public.sms_outbox where source_type = 'payment_receipt' and source_id = new.id::text);
  return null;
end $$;
revoke all on function public.sms_payment_receipt() from public, anon, authenticated;

drop trigger if exists stock_payments_receipt_sms on public.stock_payments;
create constraint trigger stock_payments_receipt_sms after insert on public.stock_payments
  deferrable initially deferred for each row execute function public.sms_payment_receipt();
