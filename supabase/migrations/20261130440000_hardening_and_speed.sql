-- Security and speed pass (from the Supabase advisors).
-- 1. Trigger functions and internal helpers can no longer be called through the API.
-- 2. member_hold_reason only answers for the member herself or staff.
-- 3. Row-level security policies evaluate auth.uid() and the role checks once per query instead of
--    once per row (wrapped in a sub-select), which keeps list screens fast as the data grows.
-- 4. Every foreign key gets an index.

-- 1 ------------------------------------------------------------------------------------------
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and (p.prorettype = 'trigger'::regtype
           or p.proname in ('maintenance_start', 'member_officer', 'post_journal_internal', 'claim_sms_batch',
                            'assert_not_own', 'log_stock', 'open_member_account', 'member_account_code'))
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
  end loop;
end $$;
grant execute on function public.claim_sms_batch(int) to service_role;

-- 2 ------------------------------------------------------------------------------------------
do $$
declare d text;
begin
  d := pg_get_functiondef('public.member_hold_reason(uuid)'::regprocedure);
  d := replace(d, $a$begin
  if not exists (select 1 from public.profiles where id = p_member and status = 'active') then$a$,
                  $b$begin
  if auth.uid() is not null and auth.uid() <> p_member and not public.is_officer() then raise exception 'Not allowed'; end if;
  if not exists (select 1 from public.profiles where id = p_member and status = 'active') then$b$);
  if position('Not allowed' in d) = 0 then raise exception 'member_hold_reason patch failed'; end if;
  execute d;
end $$;

-- 3 ------------------------------------------------------------------------------------------
do $$
declare
  p record;
  q text;
  c text;
  fn text;
begin
  for p in select schemaname, tablename, policyname, qual, with_check from pg_policies where schemaname = 'public' loop
    q := p.qual;
    c := p.with_check;
    foreach fn in array array['auth.uid()', 'public.is_admin()', 'public.is_staff()', 'public.is_officer()', 'public.is_operations()',
                              'is_admin()', 'is_staff()', 'is_officer()', 'is_operations()'] loop
      -- wrap bare calls; leave ones already inside "( SELECT ...)" alone
      if q is not null and position('SELECT ' || fn in q) = 0 then
        q := regexp_replace(q, '(?<![.A-Za-z_])' || regexp_replace(fn, '([().])', '\\\1', 'g'), '(select ' || fn || ')', 'g');
      end if;
      if c is not null and position('SELECT ' || fn in c) = 0 then
        c := regexp_replace(c, '(?<![.A-Za-z_])' || regexp_replace(fn, '([().])', '\\\1', 'g'), '(select ' || fn || ')', 'g');
      end if;
    end loop;
    if q is distinct from p.qual then
      execute format('alter policy %I on %I.%I using (%s)', p.policyname, p.schemaname, p.tablename, q);
    end if;
    if c is distinct from p.with_check then
      execute format('alter policy %I on %I.%I with check (%s)', p.policyname, p.schemaname, p.tablename, c);
    end if;
  end loop;
end $$;

-- 4 ------------------------------------------------------------------------------------------
do $$
declare r record;
begin
  for r in
    select c.conrelid::regclass as tbl, a.attname as col, c.conname
    from pg_constraint c
    join pg_namespace n on n.oid = (select relnamespace from pg_class where oid = c.conrelid)
    join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
    where c.contype = 'f' and n.nspname = 'public' and array_length(c.conkey, 1) = 1
      and not exists (select 1 from pg_index i where i.indrelid = c.conrelid and i.indkey[0] = c.conkey[1])
  loop
    execute format('create index if not exists %I on %s (%I)', left(r.conname || '_idx', 63), r.tbl, r.col);
  end loop;
end $$;
