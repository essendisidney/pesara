-- Morning brief: pay out only signed orders, and show the three book-keeping gaps to close.
do $m$
declare d text := pg_get_functiondef('public.send_morning_brief()'::regprocedure);
  o1 text := $o$  select count(*) into v_payout from public.stock_requests where status::text = 'accepted';$o$;
  n1 text := $n$  select count(*) into v_payout from public.stock_requests r where r.status::text = 'accepted'
    and exists (select 1 from public.contracts c where c.request_id = r.id and c.kind = 'murabaha' and c.status = 'signed');$n$;
  o2 text := $o$    || 'Waiting: ' || v_approve || ' to approve, ' || v_payout || ' to pay out, ' || v_checks || ' payments to check';$o$;
  n2 text := $n$    || 'Waiting: ' || v_approve || ' to approve, ' || v_payout || ' to pay out, ' || v_checks || ' payments to check' || chr(10)
    || 'To sign: ' || (select count(*) from public.contracts where kind = 'murabaha' and status = 'pending')
    || '. Not matched to a member: ' || public.ksh(coalesce((select sum(l.credit_minor - l.debit_minor) from public.journal_lines l
         join public.ledger_accounts a on a.id = l.account_id where a.code = '2800'), 0))
    || '. In old GAB: ' || public.ksh(coalesce((select sum(l.debit_minor - l.credit_minor) from public.journal_lines l
         join public.ledger_accounts a on a.id = l.account_id where a.code = '1250'), 0));$n$;
begin
  if position(o1 in d) = 0 or position(o2 in d) = 0 then raise exception 'send_morning_brief: text not found'; end if;
  execute replace(replace(d, o1, n1), o2, n2);
end $m$;
