-- Tuning after the first live run:
--  * monthly cost averages use full past months (a half-finished month made costs look too low);
--  * no month-end projection before the 10th (too early to be meaningful);
--  * the "risk sits with a few members" signal needs at least 10 members owing.
do $$
declare d text := pg_get_functiondef('public.business_health()'::regprocedure);
begin
  if position('v_borrowers' in d) > 0 then return; end if;
  d := replace(d, 'v_income_this bigint; v_cost_this bigint; v_days_in int; v_day int;',
                  'v_income_this bigint; v_cost_this bigint; v_days_in int; v_day int; v_borrowers int; v_full_months boolean;');
  d := replace(d, '  select coalesce(round(avg((x->>''facilitation_minor'')::bigint)), 0)',
    '  select exists (select 1 from jsonb_array_elements(v_months) x where (x->>''month'')::date < v_month
      and ((x->>''income_minor'')::bigint <> 0 or (x->>''facilitation_minor'')::bigint <> 0 or (x->>''lent_minor'')::bigint <> 0)) into v_full_months;
  select coalesce(round(avg((x->>''facilitation_minor'')::bigint)), 0)');
  d := replace(d, '  where (x->>''month'')::date >= v_month - interval ''3 months''',
    '  where (x->>''month'')::date >= v_month - interval ''3 months'' and (not v_full_months or (x->>''month'')::date < v_month)');
  d := replace(d, '''projected_month_end_minor'', case when v_day > 0 then',
                  '''projected_month_end_minor'', case when v_day >= 10 then');
  d := replace(d, '         (select p.full_name from per_member pm join public.profiles p on p.id = pm.member_id order by pm.owed desc limit 1)
    into v_outstanding, v_par7, v_par30, v_top5, v_largest, v_largest_name',
    '         (select p.full_name from per_member pm join public.profiles p on p.id = pm.member_id order by pm.owed desc limit 1),
         (select count(*) from per_member)
    into v_outstanding, v_par7, v_par30, v_top5, v_largest, v_largest_name, v_borrowers');
  d := replace(d, 'v_top5::numeric / v_outstanding > 0.5 and v_outstanding > 5000000',
                  'v_top5::numeric / v_outstanding > 0.5 and v_borrowers >= 10');
  d := replace(d, '''top5_minor'', v_top5,', '''top5_minor'', v_top5, ''borrowers'', v_borrowers,');
  if position('v_borrowers >= 10' in d) = 0 or position('v_full_months)' in d) > 0 or position('not v_full_months' in d) = 0
     or position('v_day >= 10' in d) = 0 or position('''borrowers''' in d) = 0 then
    raise exception 'business_health tuning patch did not apply';
  end if;
  execute d;
end $$;
