-- Profit and break-even count staff pay from the payroll list. For a month with a payroll run posted
-- to the books (account 5300), the posted figure is used instead, so pay is never counted twice.

create or replace function public.staff_cost_for_month(p_month date, p_full boolean default false) returns bigint
language sql stable security definer set search_path = '' as $$
  -- Pay plus allowance for everyone employed in the month, by the days they were employed
  -- (p_full: the whole month for everyone employed now, for planning).
  with m as (select date_trunc('month', p_month)::date s, (date_trunc('month', p_month) + interval '1 month' - interval '1 day')::date e)
  select coalesce(sum(
    case when p_full then (x.basic_salary_minor + x.allowance_minor)
    else round((x.basic_salary_minor + x.allowance_minor)
      * greatest(0, least(coalesce(x.end_date, m.e), m.e) - greatest(coalesce(x.start_date, m.s), m.s) + 1)::numeric
      / (m.e - m.s + 1)) end), 0)::bigint
  from public.employees x, m
  where case when p_full then x.status = 'active' and (x.end_date is null or x.end_date >= current_date)
        else coalesce(x.start_date, m.s) <= m.e and (x.end_date is null or x.end_date >= m.s) end;
$$;
revoke execute on function public.staff_cost_for_month(date, boolean) from public, anon, authenticated;

do $$
declare d text;
begin
  d := pg_get_functiondef('public.report_build_business_health()'::regprocedure);
  if position('salaries_minor' in d) > 0 then return; end if;
  d := replace(d, '      ''fixed_minor'', v_fixed,
      ''lent_minor''', '      ''fixed_minor'', v_fixed,
      ''salaries_minor'', case when coalesce((select amt from lines where m = mo.m and code = ''5300''), 0) <> 0 then 0
                           when mo.m > v_month then 0 else public.staff_cost_for_month(mo.m) end,
      ''lent_minor''');
  d := replace(d, '- (x->>''sms_minor'')::bigint - (x->>''fixed_minor'')::bigint)',
                  '- (x->>''sms_minor'')::bigint - (x->>''fixed_minor'')::bigint - (x->>''salaries_minor'')::bigint)');
  d := replace(d, '  v_monthly_cost := v_fixed + v_facil_avg',
                  '  v_monthly_cost := v_fixed + public.staff_cost_for_month(v_month, true) + v_facil_avg');
  d := replace(d, '''title'', ''Running costs not entered'',
      ''detail'', ''Add rent, salaries, data and transport below so profit and break-even are real.''',
                  '''title'', ''Rent, data and transport not entered'',
      ''detail'', ''Salaries come from the payroll list. Add rent, data, transport and other monthly costs below so profit and break-even are real.''');
  d := replace(d, '''fixed_minor'', v_fixed, ''facilitation_avg_minor''',
                  '''fixed_minor'', v_fixed, ''salaries_minor'', public.staff_cost_for_month(v_month, true), ''facilitation_avg_minor''');
  if (length(d) - length(replace(d, 'salaries_minor', ''))) / length('salaries_minor') <> 3
     or position('staff_cost_for_month(v_month, true) + v_facil_avg' in d) = 0
     or position('Salaries come from the payroll list' in d) = 0 then
    raise exception 'business health patch failed';
  end if;
  execute d;
end $$;

-- Staff changes change profit, so cached reports are cleared.
drop trigger if exists employees_clear_reports on public.employees;
create trigger employees_clear_reports after insert or update or delete on public.employees
  for each statement execute function public.report_cache_clear();
