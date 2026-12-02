-- Field officer leaderboard for a month: new clients, stock paid out, repayments collected, the share of
-- weekly payments due so far that are fully paid, and what is late. Staff (officers, operations, admins) see it.
create or replace function public.officer_leaderboard(p_month date default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_start date := date_trunc('month', coalesce(p_month, public.nairobi_today()))::date;
  v_end date := (date_trunc('month', coalesce(p_month, public.nairobi_today())) + interval '1 month')::date;
  v_today date := public.nairobi_today();
  res jsonb;
begin
  if not public.is_officer() then raise exception 'Staff only'; end if;
  with o as (
    select p.id, p.full_name from public.profiles p where p.role::text = 'officer'
  ), book as (
    select r.*, coalesce(r.entered_by, public.member_officer(r.member_id)) as officer_id from public.stock_requests r
  ), per as (
    select o.id, o.full_name,
      (select count(*) from public.profiles c where c.registered_by = o.id and c.created_at >= v_start and c.created_at < v_end) as new_clients,
      (select count(*) from public.profiles c where c.registered_by = o.id) as clients,
      (select coalesce(sum(b.cost_minor), 0) from book b where b.officer_id = o.id and b.supplier_paid_at >= v_start and b.supplier_paid_at < v_end) as lent_minor,
      (select count(*) from book b where b.officer_id = o.id and b.supplier_paid_at >= v_start and b.supplier_paid_at < v_end) as orders,
      (select coalesce(sum(s.amount_minor), 0) from public.stock_payments s join book b on b.id = s.request_id
         where b.officer_id = o.id and s.received_at >= v_start and s.received_at < v_end) as collected_minor,
      (select count(*) from public.stock_instalments i join book b on b.id = i.request_id
         where b.officer_id = o.id and i.due_date >= v_start and i.due_date < least(v_end, v_today + 1)
           and b.status::text in ('supplier_paid', 'delivered', 'completed', 'written_off')) as due_n,
      (select count(*) from public.stock_instalments i join book b on b.id = i.request_id
         where b.officer_id = o.id and i.due_date >= v_start and i.due_date < least(v_end, v_today + 1) and i.paid_minor >= i.amount_minor
           and b.status::text in ('supplier_paid', 'delivered', 'completed', 'written_off')) as paid_n,
      (select coalesce(sum(i.amount_minor - i.paid_minor), 0) from public.stock_instalments i join book b on b.id = i.request_id
         where b.officer_id = o.id and i.due_date < v_today and i.paid_minor < i.amount_minor and b.status::text in ('supplier_paid', 'delivered')) as late_minor,
      (select coalesce(sum(b.sale_price_minor - b.paid_minor), 0) from book b where b.officer_id = o.id and b.status::text in ('supplier_paid', 'delivered')) as book_minor
    from o
  )
  select jsonb_build_object('month', v_start, 'officers', coalesce(jsonb_agg(jsonb_build_object(
      'officer_id', id, 'name', full_name, 'is_me', id = auth.uid(), 'new_clients', new_clients, 'clients', clients,
      'orders', orders, 'lent_minor', lent_minor, 'collected_minor', collected_minor,
      'on_time_pct', case when due_n > 0 then round(100.0 * paid_n / due_n) end, 'due_count', due_n,
      'late_minor', late_minor, 'book_minor', book_minor)
    order by collected_minor desc, (case when due_n > 0 then paid_n::numeric / due_n else 1 end) desc, lent_minor desc, new_clients desc), '[]'::jsonb))
  into res from per;
  return res;
end;
$$;
revoke execute on function public.officer_leaderboard(date) from public, anon;
grant execute on function public.officer_leaderboard(date) to authenticated;
