-- Two checks on every new order, whichever screen or function creates it:
-- 1. A client who is late on any open order cannot start a new one until they catch up.
-- 2. All weekly payments together (open orders plus the new one) must stay within 30% of a week's sales
--    (the shop's daily sales x 6 days). Skipped when the shop has no daily sales recorded.
create table if not exists public.order_limit_settings (
  id boolean primary key default true check (id),
  weekly_share_bps int not null default 3000 check (weekly_share_bps between 500 and 10000),
  selling_days int not null default 6 check (selling_days between 1 and 7)
);
insert into public.order_limit_settings default values on conflict do nothing;
alter table public.order_limit_settings enable row level security;
create policy "staff read order limits" on public.order_limit_settings for select to authenticated using (public.is_officer());
revoke insert, update, delete, truncate on public.order_limit_settings from anon, authenticated;

-- What one order costs a week: the next unpaid instalment once it has a schedule, otherwise an estimate from its plan.
create or replace function public.order_weekly_minor(r public.stock_requests)
returns bigint language sql stable security definer set search_path = public as $$
  select coalesce(
    (select i.amount_minor from public.stock_instalments i where i.request_id = r.id and i.paid_minor < i.amount_minor order by i.seq limit 1),
    (select ceil(coalesce(r.sale_price_minor, r.requested_total_minor * (10000 + p.markup_bps) / 10000.0)
                 * (10000 - p.deposit_bps) / 10000.0 / greatest(p.weeks, 1))::bigint
       from public.financing_plans p where p.code = r.plan_code),
    0)
$$;
revoke all on function public.order_weekly_minor(public.stock_requests) from public, anon, authenticated;

create or replace function public.check_order_limits()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  s public.order_limit_settings;
  v_late bigint;
  v_daily bigint;
  v_open bigint;
  v_new bigint;
  v_cap bigint;
begin
  select coalesce(sum(i.amount_minor - i.paid_minor), 0) into v_late
    from public.stock_instalments i join public.stock_requests r on r.id = i.request_id
   where r.member_id = new.member_id and r.id <> new.id
     and r.status::text in ('accepted', 'supplier_paid', 'delivered')
     and i.due_date < public.nairobi_today() and i.paid_minor < i.amount_minor;
  if v_late > 0 then
    raise exception 'This client is late by KSh % on another order. They need to catch up before a new order.', to_char(v_late / 100, 'FM999,999,990');
  end if;

  select * into s from public.order_limit_settings;
  select d.daily_sales_minor into v_daily from public.dukas d where d.owner_id = new.member_id;
  if coalesce(v_daily, 0) = 0 or s is null then return new; end if;

  select coalesce(sum(public.order_weekly_minor(r)), 0) into v_open from public.stock_requests r
   where r.member_id = new.member_id and r.id <> new.id
     and r.status::text in ('requested', 'offered', 'accepted', 'supplier_paid', 'delivered');
  if v_open = 0 then return new; end if; -- one order on its own is sized by the plan caps already
  v_new := public.order_weekly_minor(new);
  v_cap := v_daily * s.selling_days * s.weekly_share_bps / 10000;
  if v_open + v_new > v_cap then
    raise exception 'Too much each week: KSh % already plus KSh % for this order is over KSh %, which is % of a week''s sales. Choose a smaller amount.',
      to_char(v_open / 100, 'FM999,999,990'), to_char(v_new / 100, 'FM999,999,990'), to_char(v_cap / 100, 'FM999,999,990'), (s.weekly_share_bps / 100) || '%';
  end if;
  return new;
end $$;
revoke all on function public.check_order_limits() from public, anon, authenticated;

drop trigger if exists stock_requests_order_limits on public.stock_requests;
create trigger stock_requests_order_limits before insert on public.stock_requests
  for each row execute function public.check_order_limits();
