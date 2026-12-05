-- Weekly security review, 5 Dec 2026.
-- 1. Five security-definer functions added this week pinned search_path to `public`
--    instead of an empty path. Every name in their bodies is already schema-qualified,
--    so an empty search_path changes nothing except closing the search-path hijack route.
alter function public.admin_overview() set search_path = '';
alter function public.owner_board() set search_path = '';
alter function public.money_in_by_day() set search_path = '';
alter function public.order_weekly_minor(public.stock_requests) set search_path = '';
alter function public.check_order_limits() set search_path = '';

-- 2. Bring into the repo the lock on internal money helpers that was applied to the live
--    database on 3 Dec (migration lock_internal_money_helpers) but never merged to main.
--    Same statements; harmless to run again. Callers are SECURITY DEFINER and keep working.
revoke execute on function public.investor_book_minor(date) from public, anon, authenticated;
revoke execute on function public.investor_capital_minor(uuid, date) from public, anon, authenticated;
revoke execute on function public.investor_matures_on(uuid) from public, anon, authenticated;
revoke execute on function public.payroll_calc(bigint) from public, anon, authenticated;
revoke execute on function public.gross_for_net(bigint) from public, anon, authenticated;
grant execute on function public.investor_book_minor(date) to service_role;
grant execute on function public.investor_capital_minor(uuid, date) to service_role;
grant execute on function public.investor_matures_on(uuid) to service_role;
grant execute on function public.payroll_calc(bigint) to service_role;
grant execute on function public.gross_for_net(bigint) to service_role;
