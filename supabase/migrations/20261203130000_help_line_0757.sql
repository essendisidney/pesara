-- Pesara's help line is 0757 241 992 in every message to members.
do $m$
declare r record; d text;
begin
  for r in select p.oid from pg_proc p join pg_namespace n on n.oid=p.pronamespace
           where n.nspname='public' and p.prokind='f' and p.prosrc like '%Call 0722 210 711%' loop
    d := replace(pg_get_functiondef(r.oid), 'Call 0722 210 711', 'Call 0757 241 992');
    execute d;
  end loop;
end $m$;
