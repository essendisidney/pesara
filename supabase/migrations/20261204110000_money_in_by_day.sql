-- Money into KCB for each of the last 7 days (Nairobi dates), for the bars on At a glance. Admins only (money).
create or replace function public.money_in_by_day()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when not public.is_admin() then null else (
    select jsonb_agg(jsonb_build_object('day', d::date, 'in_minor', coalesce((
      select sum(l.debit_minor) from public.journal_lines l
        join public.journal_entries e on e.id = l.entry_id
        join public.ledger_accounts a on a.id = l.account_id
      where a.code = '1100' and (e.posted_at at time zone 'Africa/Nairobi')::date = d::date), 0)) order by d)
    from generate_series(public.nairobi_today() - 6, public.nairobi_today(), interval '1 day') d)
  end
$$;
revoke all on function public.money_in_by_day() from public, anon;
grant execute on function public.money_in_by_day() to authenticated;
