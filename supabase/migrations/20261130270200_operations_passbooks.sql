-- Issuing Passbook numbers is an operations task too.
do $$
declare d text;
begin
  d := pg_get_functiondef('public.set_passbook_no(uuid,text)'::regprocedure);
  d := replace(d, 'public.is_admin()', 'public.is_staff()');
  execute d;
end $$;
