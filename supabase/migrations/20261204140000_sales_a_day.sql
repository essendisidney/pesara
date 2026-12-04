-- Sales a day for every shop, so the weekly limit (30% of a week's sales) actually runs.
-- New clients: the officer enters it on the New client screen. Existing clients with none: the next order
-- asks for it first, and the officer's Today list shows who is missing it.

-- ---------- set it: an officer for a client, or a member for their own shop
create or replace function public.set_daily_sales(p_member uuid, p_daily_minor bigint)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not (public.is_officer() or p_member = auth.uid()) then raise exception 'Field officers only'; end if;
  if p_daily_minor is null or p_daily_minor < 10000 or p_daily_minor % 100 <> 0 then
    raise exception 'Enter sales a day in whole shillings, KSh 100 or more';
  end if;
  if p_daily_minor > 100000000 then raise exception 'That is more than KSh 1,000,000 a day. Check the figure'; end if;
  update public.dukas set daily_sales_minor = p_daily_minor, updated_at = now() where owner_id = p_member;
  if not found then raise exception 'This client has no duka details yet'; end if;
end $$;
revoke all on function public.set_daily_sales(uuid, bigint) from public, anon;
grant execute on function public.set_daily_sales(uuid, bigint) to authenticated;

-- ---------- new clients: sales a day comes with the first order
do $do$
declare d text;
  a1 text := 'p_note text DEFAULT NULL::text)';
  a2 text := $a$    values (v_member, left(trim(p_name), 40) || ' ' || left(trim(p_business), 30), trim(p_business), 'Mombasa', trim(p_town), 0, 0) returning id into v_duka;
  end if;$a$;
begin
  if to_regprocedure('public.officer_new_client(text,text,text,text,bigint,text,text)') is null then return; end if; -- already done
  d := pg_get_functiondef('public.officer_new_client(text,text,text,text,bigint,text,text)'::regprocedure);
  if position(a1 in d) = 0 or position(a2 in d) = 0 then raise exception 'officer_new_client changed; update this migration'; end if;
  d := replace(d, a1, 'p_note text DEFAULT NULL::text, p_daily_sales_minor bigint DEFAULT NULL::bigint)');
  d := replace(d, a2, $b$    values (v_member, left(trim(p_name), 40) || ' ' || left(trim(p_business), 30), trim(p_business), 'Mombasa', trim(p_town), 0,
            coalesce(p_daily_sales_minor, 0)) returning id into v_duka;
  elsif p_daily_sales_minor is not null then
    update public.dukas set daily_sales_minor = p_daily_sales_minor, updated_at = now() where id = v_duka;
  end if;$b$);
  d := replace(d, $c$  if length(trim(coalesce(p_town, ''))) < 2 then raise exception 'Enter where the business is'; end if;$c$,
    $c$  if length(trim(coalesce(p_town, ''))) < 2 then raise exception 'Enter where the business is'; end if;
  if p_daily_sales_minor is not null and (p_daily_sales_minor < 10000 or p_daily_sales_minor % 100 <> 0 or p_daily_sales_minor > 100000000) then
    raise exception 'Enter sales a day in whole shillings, KSh 100 or more';
  end if;$c$);
  execute d;
  drop function public.officer_new_client(text, text, text, text, bigint, text, text);
end $do$;
revoke all on function public.officer_new_client(text, text, text, text, bigint, text, text, bigint) from public, anon;
grant execute on function public.officer_new_client(text, text, text, text, bigint, text, text, bigint) to authenticated;

-- ---------- officers see each client's sales a day
create or replace function public.my_client_locations()
returns jsonb language sql stable security definer set search_path = '' as $$
  select case when not public.is_officer() then null else coalesce(jsonb_agg(jsonb_build_object(
    'member_id', p.id, 'phone', p.phone, 'name', p.full_name, 'duka', d.name, 'town', d.town, 'lat', d.lat, 'lng', d.lng,
    'daily_sales_minor', d.daily_sales_minor, 'no_shop', d.business_type = 'No shop')), '[]'::jsonb) end
  from public.profiles p join public.dukas d on d.owner_id = p.id
  where (public.is_admin() or public.is_operations() or p.registered_by = auth.uid()
         or exists (select 1 from public.stock_requests r where r.member_id = p.id and r.entered_by = auth.uid()));
$$;

do $do$
declare d text := pg_get_functiondef('public.officer_find_member(text)'::regprocedure);
  a text := $a$'main_supplier', d.main_supplier)$a$;
begin
  if position('daily_sales_minor' in d) > 0 then return; end if;
  if position(a in d) = 0 then raise exception 'officer_find_member changed; update this migration'; end if;
  execute replace(d, a, $b$'main_supplier', d.main_supplier, 'daily_sales_minor', d.daily_sales_minor)$b$);
end $do$;

-- ---------- the order check: a shop order from the app needs sales a day first (staff orders are paid from salary, so not them)
do $do$
declare d text := pg_get_functiondef('public.check_order_limits()'::regprocedure);
  a text := $a$  if coalesce(v_daily, 0) > 0 then$a$;
begin
  if position('needs the client''s sales a day' in d) > 0 then return; end if;
  if position(a in d) = 0 then raise exception 'check_order_limits changed; update this migration'; end if;
  execute replace(d, a, $b$  -- Orders made in the app (someone signed in) need the shop's sales a day; School Fees can use income instead.
  if coalesce(v_daily, 0) = 0 and new.product_code <> 'school_fees' and auth.uid() is not null
     and not exists (select 1 from public.profiles x where x.id = new.member_id and x.role::text in ('admin', 'operations', 'officer')) then
    raise exception 'This order needs the client''s sales a day first. Ask them what they sell on a normal day.';
  end if;
  if coalesce(v_daily, 0) > 0 then$b$);
end $do$;
