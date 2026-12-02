-- Asset Finance and School Fees, and one rules table for every plan that has to be earned.
-- Replaces the duka_90-only gate with plan_rules + plan_check; duka_90 keeps the same rules.

-- ---------- products and plans
update public.financing_products set
  active = true,
  tagline = 'A fridge, freezer, solar kit, shelves or a boda for your business. Pesara pays the dealer. 20% deposit',
  sort = 2
where code = 'asset';

insert into public.financing_products (code, name, tagline, structure, min_minor, max_minor, guarantor_roles,
                                       max_instalments, savings_multiple, requires_3_months, flat_fee_minor, sort, active)
values ('school_fees', 'School Fees', 'Fees paid straight to the school. Pay back weekly over the term. 15% deposit',
        'murabaha', 200000, 5000000, array['chama'], 12, 5, false, null, 3, true)
on conflict (code) do nothing;
update public.financing_products set sort = 4 where code = 'qard';

insert into public.financing_plans (code, product_code, name, weeks, markup_bps, deposit_bps, sort) values
  ('asset_26', 'asset', '6 months · 26 weekly payments · 30%', 26, 3000, 2000, 10),
  ('asset_52', 'asset', '12 months · 52 weekly payments · 50%', 52, 5000, 2000, 11),
  ('school_12', 'school_fees', '1 term · 12 weekly payments · 24%', 12, 2400, 1500, 20)
on conflict (code) do nothing;

-- ---------- rules for earned plans
create table if not exists public.plan_rules (
  plan_code text primary key references public.financing_plans (code),
  label text not null,
  min_completed int not null default 0,          -- Duka Stock orders paid off
  min_member_days int not null default 0,
  caps_minor bigint[] not null,                  -- first order, after one paid off, after two...
  ladder_on text not null check (ladder_on in ('plan', 'product', 'any')),
  weekly_ceiling_bps int,                        -- weekly payment <= this share of the largest weekly paid on time; null = no check
  open_scope text not null check (open_scope in ('any', 'product'))
);
alter table public.plan_rules enable row level security;
create policy "signed-in users read plan rules" on public.plan_rules for select to authenticated using (true);
revoke insert, update, delete on public.plan_rules from anon, authenticated;
grant select on public.plan_rules to authenticated;

insert into public.plan_rules (plan_code, label, min_completed, min_member_days, caps_minor, ladder_on, weekly_ceiling_bps, open_scope) values
  ('duka_90',  '3-month Duka Stock', 3, 90, array[3000000, 6000000, 10000000], 'plan', 10000, 'any'),
  ('asset_26', 'Asset Finance', 2, 60, array[5000000, 15000000, 30000000], 'product', 15000, 'product'),
  ('asset_52', 'Asset Finance', 2, 60, array[5000000, 15000000, 30000000], 'product', 15000, 'product'),
  ('school_12', 'School Fees', 0, 0, array[1000000, 3000000, 5000000], 'any', null, 'product')
on conflict (plan_code) do update set label = excluded.label, min_completed = excluded.min_completed,
  min_member_days = excluded.min_member_days, caps_minor = excluded.caps_minor, ladder_on = excluded.ladder_on,
  weekly_ceiling_bps = excluded.weekly_ceiling_bps, open_scope = excluded.open_scope;

-- ---------- the check
create or replace function public.plan_check(p_member uuid, p_plan text, p_exclude uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  ru public.plan_rules;
  pl public.financing_plans;
  v_completed int;
  v_ladder int;
  v_late boolean;
  v_since timestamptz;
  v_open boolean;
  v_max_weekly bigint;
  v_allowed bigint;
  v_cap bigint;
  v_book bigint;
  v_book90 bigint;
  v_reasons text[] := '{}';
begin
  select * into pl from public.financing_plans where code = p_plan;
  select * into ru from public.plan_rules where plan_code = p_plan;
  if ru.plan_code is null then
    return jsonb_build_object('plan', p_plan, 'has_rules', false, 'eligible', true, 'reasons', '[]'::jsonb);
  end if;

  select count(*) into v_completed from public.stock_requests
  where member_id = p_member and product_code = 'duka_stock' and status = 'completed';

  select count(*) into v_ladder from public.stock_requests
  where member_id = p_member and status = 'completed'
    and case ru.ladder_on when 'plan' then plan_code = p_plan
                          when 'product' then product_code = pl.product_code
                          else true end;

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
      and (ru.open_scope = 'any' or product_code = pl.product_code)
  ) into v_open;

  select coalesce(max(i.amount_minor), 0) into v_max_weekly
  from public.stock_instalments i join public.stock_requests r on r.id = i.request_id
  where r.member_id = p_member and i.paid_at is not null and i.paid_minor >= i.amount_minor
    and (i.paid_at at time zone 'Africa/Nairobi')::date <= i.due_date + 7;
  v_allowed := case when ru.weekly_ceiling_bps is null then null
                    else floor(v_max_weekly * ru.weekly_ceiling_bps / 10000.0 / 100) * 100 end;

  v_cap := ru.caps_minor[least(v_ladder + 1, cardinality(ru.caps_minor))];

  select coalesce(sum(i.amount_minor - i.paid_minor), 0),
         coalesce(sum(i.amount_minor - i.paid_minor) filter (where r.plan_code = 'duka_90'), 0)
    into v_book, v_book90
  from public.stock_instalments i join public.stock_requests r on r.id = i.request_id
  where r.product_code = 'duka_stock' and r.status::text in ('supplier_paid', 'delivered');

  if v_completed < ru.min_completed then
    v_reasons := array_append(v_reasons, format('Needs %s Duka Stock orders paid off; this client has %s', ru.min_completed, v_completed));
  end if;
  if v_late then
    v_reasons := array_append(v_reasons, 'A weekly payment was more than 7 days late');
  end if;
  if ru.min_member_days > 0 and (v_since is null or v_since > now() - make_interval(days => ru.min_member_days)) then
    v_reasons := array_append(v_reasons, format('Client must have been with Pesara for %s months', round(ru.min_member_days / 30.0)));
  end if;
  if v_open then
    v_reasons := array_append(v_reasons, case when ru.open_scope = 'any' then 'Client already has an open order'
                                              else format('Client already has an open %s order', ru.label) end);
  end if;

  return jsonb_build_object(
    'plan', p_plan,
    'has_rules', true,
    'label', ru.label,
    'eligible', cardinality(v_reasons) = 0,
    'reasons', to_jsonb(v_reasons),
    'completed_orders', v_completed,
    'completed_3_month', v_ladder,
    'completed_ladder', v_ladder,
    'cap_minor', v_cap,
    'max_weekly_minor', v_allowed,
    'book_open_minor', v_book,
    'book_3_month_minor', v_book90);
end;
$$;
revoke all on function public.plan_check(uuid, text, uuid) from public, anon, authenticated;

create or replace function public.plan_eligibility(p_member uuid, p_plan text)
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
  return public.plan_check(p_member, p_plan, null);
end;
$$;
revoke all on function public.plan_eligibility(uuid, text) from public, anon;
grant execute on function public.plan_eligibility(uuid, text) to authenticated;

-- Older names, kept so the app and tests that call them keep working.
create or replace function public.duka90_check(p_member uuid, p_exclude uuid default null)
returns jsonb language sql stable security definer set search_path = ''
as $$ select public.plan_check(p_member, 'duka_90', p_exclude) $$;
revoke all on function public.duka90_check(uuid, uuid) from public, anon, authenticated;

create or replace function public.duka90_eligibility(p_member uuid)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  if not (public.is_staff() or auth.uid() = p_member) then raise exception 'Staff only'; end if;
  return public.plan_check(p_member, 'duka_90', null);
end;
$$;

-- ---------- the gate, for every earned plan and every offer route
create or replace function public.on_plan_gate()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v jsonb;
  pl public.financing_plans;
  v_weekly bigint;
  v_max bigint;
  v_fit bigint;
begin
  if new.plan_code is not null and new.status = 'offered'
     and (tg_op = 'INSERT' or old.status is distinct from 'offered' or old.plan_code is distinct from new.plan_code)
     and exists (select 1 from public.plan_rules where plan_code = new.plan_code) then
    v := public.plan_check(new.member_id, new.plan_code, new.id);
    select * into pl from public.financing_plans where code = new.plan_code;
    if not (v->>'eligible')::boolean then
      raise exception '% not available yet: %', v->>'label', v->'reasons'->>0;
    end if;
    if new.cost_minor > (v->>'cap_minor')::bigint then
      raise exception '% for this client is up to KSh %', v->>'label',
        to_char((v->>'cap_minor')::bigint / 100, 'FM999,999,999');
    end if;
    if v->>'max_weekly_minor' is not null then
      v_weekly := ceil((new.cost_minor - new.deposit_minor + new.markup_minor) / 100.0 / pl.weeks) * 100;
      v_max := (v->>'max_weekly_minor')::bigint;
      if v_weekly > v_max then
        v_fit := floor(v_max * pl.weeks / ((1 - pl.deposit_bps / 10000.0) * (1 + pl.markup_bps / 10000.0)) / 10000) * 10000;
        raise exception 'Weekly payment of KSh % is above the KSh % this client can take on, based on what they have paid on time. Lower the amount to about KSh %',
          to_char(v_weekly / 100, 'FM999,999,999'), to_char(v_max / 100, 'FM999,999,999'), to_char(v_fit / 100, 'FM999,999,999');
      end if;
    end if;
    new.eligibility := coalesce(new.eligibility, '{}'::jsonb) || jsonb_build_object(new.plan_code, v);
  end if;
  return new;
end;
$$;
revoke all on function public.on_plan_gate() from public, anon, authenticated;

drop trigger if exists stock_requests_duka90_gate on public.stock_requests;
drop function if exists public.on_duka90_gate();
drop trigger if exists stock_requests_plan_gate on public.stock_requests;
create trigger stock_requests_plan_gate
  before insert or update on public.stock_requests
  for each row execute function public.on_plan_gate();
