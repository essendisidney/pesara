-- 3-month Duka Stock (duka_90): 12 weekly payments, 24% markup, 15% deposit.
-- Earned, not chosen: only clients with a clean record of 3 completed orders qualify,
-- the amount steps up (30k, 60k, 100k) with each 3-month order paid off, and the weekly
-- payment may not be above the largest weekly payment the client has already paid on time.

insert into public.financing_plans (code, product_code, name, weeks, markup_bps, deposit_bps, sort)
values ('duka_90', 'duka_stock', '3 months · 12 weekly payments · 24%', 12, 2400, 1500, 3)
on conflict (code) do nothing;
update public.financing_plans set sort = 4 where code = 'qard_12';

-- Internal check, used by the gate trigger and the staff-facing wrapper.
create or replace function public.duka90_check(p_member uuid, p_exclude uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_completed int;
  v_done90 int;
  v_late boolean;
  v_since timestamptz;
  v_open boolean;
  v_max_weekly bigint;
  v_cap bigint;
  v_book bigint;
  v_book90 bigint;
  v_reasons text[] := '{}';
begin
  select count(*) filter (where status = 'completed'),
         count(*) filter (where status = 'completed' and plan_code = 'duka_90')
    into v_completed, v_done90
  from public.stock_requests where member_id = p_member and product_code = 'duka_stock';

  select exists (
    select 1 from public.stock_instalments i join public.stock_requests r on r.id = i.request_id
    where r.member_id = p_member
      and ((i.paid_at is not null and (i.paid_at at time zone 'Africa/Nairobi')::date > i.due_date + 7)
        or (i.paid_at is null and i.paid_minor < i.amount_minor and (now() at time zone 'Africa/Nairobi')::date > i.due_date + 7))
  ) into v_late;

  select created_at into v_since from public.profiles where id = p_member;

  select exists (
    select 1 from public.stock_requests
    where member_id = p_member and id is distinct from p_exclude
      and status::text in ('offered', 'accepted', 'supplier_paid', 'delivered')
  ) into v_open;

  select coalesce(max(i.amount_minor), 0) into v_max_weekly
  from public.stock_instalments i join public.stock_requests r on r.id = i.request_id
  where r.member_id = p_member and i.paid_at is not null and i.paid_minor >= i.amount_minor
    and (i.paid_at at time zone 'Africa/Nairobi')::date <= i.due_date + 7;

  v_cap := case when v_done90 = 0 then 3000000 when v_done90 = 1 then 6000000 else 10000000 end;

  select coalesce(sum(i.amount_minor - i.paid_minor), 0),
         coalesce(sum(i.amount_minor - i.paid_minor) filter (where r.plan_code = 'duka_90'), 0)
    into v_book, v_book90
  from public.stock_instalments i join public.stock_requests r on r.id = i.request_id
  where r.product_code = 'duka_stock' and r.status::text in ('supplier_paid', 'delivered');

  if v_completed < 3 then
    v_reasons := array_append(v_reasons, format('Needs 3 Duka Stock orders paid off; this client has %s', v_completed));
  end if;
  if v_late then
    v_reasons := array_append(v_reasons, 'A weekly payment was more than 7 days late');
  end if;
  if v_since is null or v_since > now() - interval '3 months' then
    v_reasons := array_append(v_reasons, 'Client must have been with Pesara for 3 months');
  end if;
  if v_open then
    v_reasons := array_append(v_reasons, 'Client already has an open order');
  end if;

  return jsonb_build_object(
    'eligible', cardinality(v_reasons) = 0,
    'reasons', to_jsonb(v_reasons),
    'completed_orders', v_completed,
    'completed_3_month', v_done90,
    'cap_minor', v_cap,
    'max_weekly_minor', v_max_weekly,
    'book_open_minor', v_book,
    'book_3_month_minor', v_book90);
end;
$$;
revoke all on function public.duka90_check(uuid, uuid) from public, anon, authenticated;

-- Staff (and the member themselves) can see whether a client qualifies and for how much.
create or replace function public.duka90_eligibility(p_member uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (public.is_staff() or auth.uid() = p_member) then
    raise exception 'Staff only';
  end if;
  return public.duka90_check(p_member, null);
end;
$$;
revoke all on function public.duka90_eligibility(uuid) from public, anon;
grant execute on function public.duka90_eligibility(uuid) to authenticated;

-- The gate: every route that makes an offer (admin offer, express, new client) passes through here.
create or replace function public.on_duka90_gate()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v jsonb;
  v_weekly bigint;
  v_max bigint;
  v_fit bigint;
begin
  if new.plan_code = 'duka_90' and new.status = 'offered'
     and (tg_op = 'INSERT' or old.status is distinct from 'offered' or old.plan_code is distinct from 'duka_90') then
    v := public.duka90_check(new.member_id, new.id);
    if not (v->>'eligible')::boolean then
      raise exception '3-month Duka Stock not available yet: %', v->'reasons'->>0;
    end if;
    if new.cost_minor > (v->>'cap_minor')::bigint then
      raise exception '3-month Duka Stock for this client is up to KSh %',
        to_char((v->>'cap_minor')::bigint / 100, 'FM999,999,999');
    end if;
    v_weekly := ceil((new.cost_minor - new.deposit_minor + new.markup_minor) / 100.0 / 12) * 100;
    v_max := (v->>'max_weekly_minor')::bigint;
    if v_weekly > v_max then
      -- stock value whose weekly payment fits: cost × 0.85 × 1.24 / 12 <= max weekly
      v_fit := floor(v_max * 12 / (0.85 * 1.24) / 10000) * 10000;
      raise exception 'Weekly payment of KSh % is above the KSh % this client has paid on time. Lower the stock to about KSh %',
        to_char(v_weekly / 100, 'FM999,999,999'), to_char(v_max / 100, 'FM999,999,999'), to_char(v_fit / 100, 'FM999,999,999');
    end if;
    new.eligibility := coalesce(new.eligibility, '{}'::jsonb) || jsonb_build_object('duka_90', v);
  end if;
  return new;
end;
$$;

drop trigger if exists stock_requests_duka90_gate on public.stock_requests;
create trigger stock_requests_duka90_gate
  before insert or update on public.stock_requests
  for each row execute function public.on_duka90_gate();
revoke all on function public.on_duka90_gate() from public, anon, authenticated;
