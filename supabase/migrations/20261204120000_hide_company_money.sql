-- Operations staff see collections and late money, not the size of the company.
-- Company totals (owed to Pesara, paid out, pipeline, cash, income) go to admins only.
-- Each function keeps its name; the full version is renamed and only the wrapper can call it.

-- ---------- finance_today: drop the book and money-out totals for non-admins
do $do$ begin
  if to_regprocedure('public.finance_today_all()') is null then
    alter function public.finance_today() rename to finance_today_all;
  end if;
end $do$;
revoke all on function public.finance_today_all() from public, anon, authenticated;

create or replace function public.finance_today() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v jsonb := public.finance_today_all();
begin
  if not public.is_admin() then
    v := v - array['book_minor', 'approve_minor', 'payout_minor', 'withdrawals_minor'];
  end if;
  return v;
end $$;
revoke all on function public.finance_today() from public, anon;
grant execute on function public.finance_today() to authenticated;

-- ---------- admin_overview (already a wrapper since 20261203040000): the stock book too
create or replace function public.admin_overview() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v jsonb := public.admin_overview_all();
begin
  if not public.is_admin() then
    v := v - array['kcb_minor', 'gab_minor', 'books_minor', 'markup_minor', 'processing_minor', 'maintenance_minor',
                   'registration_minor', 'savings_minor', 'deposits_held_minor', 'stock_outstanding_minor'];
  end if;
  return v;
end $$;
revoke all on function public.admin_overview() from public, anon;
grant execute on function public.admin_overview() to authenticated;

-- ---------- performance_report: late shares as percentages, no total owed
do $do$ begin
  if to_regprocedure('public.performance_report_all(integer)') is null then
    alter function public.performance_report(integer) rename to performance_report_all;
  end if;
end $do$;
revoke all on function public.performance_report_all(integer) from public, anon, authenticated;

create or replace function public.performance_report(p_weeks integer default 8) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v jsonb := public.performance_report_all(p_weeks); r jsonb; tot numeric;
begin
  if public.is_admin() or v is null then return v; end if;
  r := v->'repayment';
  tot := coalesce((r->>'portfolio_minor')::numeric, 0);
  r := (r - 'portfolio_minor') || jsonb_build_object(
    'par1_share', case when tot > 0 then round((r->>'par1_minor')::numeric * 100 / tot) end,
    'par7_share', case when tot > 0 then round((r->>'par7_minor')::numeric * 100 / tot) end,
    'par30_share', case when tot > 0 then round((r->>'par30_minor')::numeric * 100 / tot) end);
  return jsonb_set(v, '{repayment}', r);
end $$;
revoke all on function public.performance_report(integer) from public, anon;
grant execute on function public.performance_report(integer) to authenticated;

-- ---------- admin_scorecard: shares instead of totals
do $do$ begin
  if to_regprocedure('public.admin_scorecard_all()') is null then
    alter function public.admin_scorecard() rename to admin_scorecard_all;
  end if;
end $do$;
revoke all on function public.admin_scorecard_all() from public, anon, authenticated;

create or replace function public.admin_scorecard() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v jsonb := public.admin_scorecard_all(); g numeric; wo numeric;
begin
  if public.is_admin() or v is null then return v; end if;
  g := coalesce((v->'portfolio'->>'gross_minor')::numeric, 0);
  wo := coalesce((v->'quality'->>'written_off_12m_minor')::numeric, 0);
  v := v || jsonb_build_object('shares', jsonb_build_object(
    'par1', case when g > 0 then (v->'quality'->>'par1_minor')::numeric * 100 / g end,
    'par7', case when g > 0 then (v->'quality'->>'par7_minor')::numeric * 100 / g end,
    'par30', case when g > 0 then (v->'quality'->>'par30_minor')::numeric * 100 / g end,
    'wo', case when g + wo > 0 then wo * 100 / (g + wo) end,
    'top5', case when g > 0 then (v->'productivity'->>'top5_minor')::numeric * 100 / g end));
  v := jsonb_set(v, '{portfolio}', (v->'portfolio') - array['gross_minor', 'cost_out_minor', 'funded_all_minor']);
  v := jsonb_set(v, '{quality}', (v->'quality') - 'written_off_12m_minor');
  v := jsonb_set(v, '{growth}', (v->'growth') - array['funded_mtd_minor', 'pipeline_minor']);
  v := jsonb_set(v, '{productivity}', (v->'productivity') - 'top5_minor');
  return v;
end $$;
revoke all on function public.admin_scorecard() from public, anon;
grant execute on function public.admin_scorecard() to authenticated;
