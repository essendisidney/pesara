-- Finance "Needs you": only orders whose agreement is signed are ready to pay out.
do $m$
declare d text := pg_get_functiondef('public.finance_today()'::regprocedure);
begin
  d := replace(d, $a$where r.status::text = 'accepted')$a$,
    $a$where r.status::text = 'accepted' and exists (select 1 from public.contracts c where c.request_id = r.id and c.kind = 'murabaha' and c.status = 'signed'))$a$);
  d := replace(d, $a$where r.status::text = 'accepted'), 0)$a$,
    $a$where r.status::text = 'accepted' and exists (select 1 from public.contracts c where c.request_id = r.id and c.kind = 'murabaha' and c.status = 'signed')), 0)$a$);
  execute d;
end $m$;
