-- 1. One SMS when an order is paid in full. The payment receipt (sent at the end of the same save) already says
--    "paid in full", so the separate "fully paid" message only goes out when the order closed without a payment just now.
create or replace function public.on_order_completed_sms()
returns trigger language plpgsql security definer set search_path to '' as $function$
declare
  v_phone text;
begin
  if new.status = 'completed' and old.status is distinct from 'completed' and new.product_code = 'duka_stock'
     and not exists (select 1 from public.stock_payments p where p.request_id = new.id and p.received_at > now() - interval '10 minutes') then
    select phone into v_phone from public.profiles where id = new.member_id;
    insert into public.sms_outbox (phone, message, source_type, source_id)
    values (v_phone, 'Pesara ' || new.ref || ' is fully paid. Asante! Paying on time raises how much stock you can order next time. Talk to your officer.',
      'order_completed', new.id::text);
  end if;
  return new;
end;
$function$;

do $do$
declare d text := pg_get_functiondef('public.sms_payment_receipt()'::regprocedure);
begin
  if position('raises how much' in d) > 0 then return; end if;
  d := replace(d, $a$Umemaliza kulipa, hongera! Unaweza kuagiza stock tena.$a$,
                  $a$Umemaliza kulipa, hongera! Kulipa kwa wakati kunaongeza stock unayoweza kuagiza. Ongea na afisa wako.$a$);
  d := replace(d, $a$You have paid in full, well done! You can order stock again.$a$,
                  $a$You have paid in full, well done! Paying on time raises how much stock you can order next time. Talk to your officer.$a$);
  if position('raises how much' in d) = 0 then raise exception 'sms_payment_receipt changed; update this migration'; end if;
  execute d;
end $do$;

-- 2. Pesara's track record for the public website: clients only (staff orders are left out), totals only,
--    no names. Returns null until the first client has paid an order in full.
create or replace function public.public_track_record()
returns jsonb language sql stable security definer set search_path = '' as $$
  with clients as (
    select p.id from public.profiles p where p.role::text = 'member'
  ), orders as (
    select r.* from public.stock_requests r join clients c on c.id = r.member_id
    where r.status::text in ('supplier_paid', 'delivered', 'completed')
  ), due as (
    select i.* from public.stock_instalments i join orders o on o.id = i.request_id
    where i.due_date < public.nairobi_today()
  )
  select case when (select count(*) from orders where status::text = 'completed') = 0 then null else jsonb_build_object(
    'as_of', public.nairobi_today(),
    'paid_in_full', (select count(*) from orders where status::text = 'completed'),
    'shops', (select count(distinct member_id) from orders),
    'orders', (select count(*) from orders),
    'on_time_pct', (select case when count(*) = 0 then null
                      else round(100.0 * count(*) filter (where i.paid_minor >= i.amount_minor and i.paid_at::date <= i.due_date) / count(*)) end
                    from due i)
  ) end
$$;
revoke all on function public.public_track_record() from public;
grant execute on function public.public_track_record() to anon, authenticated;

-- The daily security check allows this one function without sign-in: it returns totals only.
do $do$
declare d text := pg_get_functiondef('public.security_selfcheck()'::regprocedure);
begin
  if position('public_track_record' in d) > 0 then return; end if;
  if position('allow_anon text[] := array[' in d) = 0 then raise exception 'security_selfcheck changed; update this migration'; end if;
  execute replace(d, 'allow_anon text[] := array[', 'allow_anon text[] := array[''public_track_record'', ');
end $do$;
