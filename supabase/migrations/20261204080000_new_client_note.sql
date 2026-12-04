-- Finance sees the officer's note (including the M-Pesa code the client already paid with) on each new client.
do $$
declare d text := pg_get_functiondef('public.new_client_queue'::regproc);
  k text := '''location'', r.eligibility->>''location'',';
begin
  if position(k in d) = 0 then raise exception 'new_client_queue changed; update this migration'; end if;
  execute replace(d, k, k || ' ''note'', r.eligibility->>''note'',');
end $$;
