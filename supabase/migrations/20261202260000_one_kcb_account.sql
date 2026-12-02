-- Paybill 522533 (Acc 8170860) settles into the same KCB current account (...8931) that payouts leave from.
-- M-Pesa payments now post to 1100, so the books show one bank balance that matches the KCB statement.
do $$
declare d text;
begin
  d := pg_get_functiondef('public.record_fee_payment(uuid,bigint,text,text)'::regprocedure);
  if position($a$when 'mpesa' then '1000'$a$ in d) = 0 then raise exception 'record_fee_payment: pattern not found'; end if;
  execute replace(d, $a$when 'mpesa' then '1000'$a$, $b$when 'mpesa' then '1100'$b$);
end $$;

do $$
declare d text; f regprocedure;
begin
  select p.oid::regprocedure into f from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'record_stock_payment' limit 1;
  d := pg_get_functiondef(f);
  if position($a$when 'mpesa' then '1000'$a$ in d) = 0 then raise exception 'record_stock_payment: pattern not found'; end if;
  execute replace(d, $a$when 'mpesa' then '1000'$a$, $b$when 'mpesa' then '1100'$b$);
end $$;

update public.ledger_accounts set name = 'M-Pesa Paybill (KCB) - closed, Paybill 522533 settles into 1100'
where code = '1000';
