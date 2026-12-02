-- Fixed investment rules, so no investor is a one-off deal:
-- minimum KSh 50,000 for staff and KSh 100,000 for everyone else, top-ups in KSh 50,000 steps,
-- a fixed 6- or 12-month term before capital can come out, 30% of profit to investors by default,
-- and a pool cap (KSh 2M, at most 20 investors) to keep it small and by invitation.
create table public.investment_rules (
  id int primary key default 1 check (id = 1),
  min_staff_minor bigint not null default 5000000,
  min_other_minor bigint not null default 10000000,
  step_minor bigint not null default 5000000,
  pool_cap_minor bigint not null default 200000000,
  max_investors int not null default 20,
  default_share_pct numeric(5, 2) not null default 30
);
insert into public.investment_rules (id) values (1) on conflict do nothing;
alter table public.investment_rules enable row level security;
revoke all on public.investment_rules from anon;
revoke insert, update, delete on public.investment_rules from authenticated;
create policy "staff read investment rules" on public.investment_rules for select to authenticated using ((select public.is_admin()) or (select public.is_investor()));

alter table public.investors alter column profit_share_pct set default 30;
alter table public.investors add column term_months int not null default 6 check (term_months in (6, 12));
alter table public.investors add column first_in_on date;

-- Is this investor Pesara staff? (Active employee, or a staff role.)
create or replace function public.investor_is_staff(p_phone text) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.employees where phone = p_phone and status = 'active')
      or exists (select 1 from public.profiles where phone = p_phone and role::text in ('admin', 'operations', 'officer'));
$$;
revoke execute on function public.investor_is_staff(text) from public, anon, authenticated;

-- The date an investor's capital can first be taken out.
create or replace function public.investor_matures_on(p_investor uuid) returns date language sql stable security definer set search_path = '' as $$
  select (i.first_in_on + make_interval(months => i.term_months))::date from public.investors i where i.id = p_investor;
$$;
revoke execute on function public.investor_matures_on(uuid) from public, anon;
grant execute on function public.investor_matures_on(uuid) to authenticated;

do $$
declare d text;
begin
  d := pg_get_functiondef('public.record_investor_money(uuid,text,bigint,text,date)'::regprocedure);
  if position($a$  if p_kind = 'capital_in' and i.status <> 'active' then raise exception 'This investor is closed'; end if;$a$ in d) = 0 then
    raise exception 'record_investor_money: anchor not found'; end if;
  d := replace(d, $a$  if p_kind = 'capital_in' and i.status <> 'active' then raise exception 'This investor is closed'; end if;$a$,
$b$  if p_kind = 'capital_in' and i.status <> 'active' then raise exception 'This investor is closed'; end if;
  -- Investment rules: fixed minimums, fixed steps, a pool cap, and no capital out before the term ends.
  declare r public.investment_rules; v_cap bigint; v_pool bigint; v_min bigint;
  begin
    select * into r from public.investment_rules where id = 1;
    if p_kind = 'capital_in' then
      v_cap := public.investor_capital_minor(i.id, v_today + 1);
      v_min := case when public.investor_is_staff(i.phone) then r.min_staff_minor else r.min_other_minor end;
      if v_cap = 0 and p_amount_minor < v_min then
        raise exception 'The first investment must be at least KSh % (% investor)', to_char(v_min / 100, 'FM999,999,990'),
          case when public.investor_is_staff(i.phone) then 'staff' else 'non-staff' end; end if;
      if p_amount_minor % r.step_minor <> 0 then
        raise exception 'Investments go in steps of KSh %', to_char(r.step_minor / 100, 'FM999,999,990'); end if;
      select coalesce(sum(greatest(public.investor_capital_minor(id, v_today + 1), 0)), 0) into v_pool from public.investors where status = 'active';
      if v_pool + p_amount_minor > r.pool_cap_minor then
        raise exception 'This would take the investor pool above its cap of KSh %', to_char(r.pool_cap_minor / 100, 'FM999,999,990'); end if;
    end if;
    if p_kind = 'capital_out' and i.first_in_on is not null and v_today < (i.first_in_on + make_interval(months => i.term_months))::date then
      if not public.is_owner() then
        raise exception 'Capital can come out from %, when the % month term ends. Early exit needs the owner, with 3 months'' notice',
          to_char((i.first_in_on + make_interval(months => i.term_months))::date, 'DD Mon YYYY'), i.term_months; end if;
      insert into public.audit_log (actor_id, action, target_type, target_id, details)
      values (auth.uid(), 'owner_override.early_capital_out', 'investor', i.id::text, jsonb_build_object('amount_minor', p_amount_minor));
    end if;
  end;$b$);
  -- The term starts on the first money in.
  if position($a$  insert into public.investor_movements (investor_id, kind, amount_minor, reference, happened_on, recorded_by)$a$ in d) = 0 then
    raise exception 'record_investor_money: insert anchor not found'; end if;
  d := replace(d, $a$  insert into public.investor_movements (investor_id, kind, amount_minor, reference, happened_on, recorded_by)$a$,
$b$  if p_kind = 'capital_in' and i.first_in_on is null then update public.investors set first_in_on = p_date where id = i.id; end if;
  insert into public.investor_movements (investor_id, kind, amount_minor, reference, happened_on, recorded_by)$b$);
  execute d;
end $$;

-- New investors: at most 20 active, and the share defaults to the rule (30%).
do $$
declare d text;
begin
  d := pg_get_functiondef('public.save_investor(uuid,text,text,numeric,text)'::regprocedure);
  if position($a$  if p_id is null then
    insert into public.investors$a$ in d) = 0 then raise exception 'save_investor: anchor not found'; end if;
  d := replace(d, $a$  if p_id is null then
    insert into public.investors$a$, $b$  if p_id is null and (select count(*) from public.investors where status = 'active') >= (select max_investors from public.investment_rules where id = 1) then
    raise exception 'The investor pool is full (% investors). Close one first or raise the limit', (select max_investors from public.investment_rules where id = 1); end if;
  if p_id is null then
    insert into public.investors$b$);
  execute d;
end $$;
