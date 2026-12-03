-- Internal money helpers must not be callable by signed-in members.
-- investor_book_minor / investor_capital_minor / investor_matures_on returned investor
-- money figures to any authenticated user with no role check. payroll_calc and
-- gross_for_net are internal maths used only by pay_calc.
-- Every caller (investor_view, allocate_investor_profit, record_investor_money,
-- pay_calc) is SECURITY DEFINER, so it keeps working through the function owner.
-- pay_calc (staff panel preview) and payroll_pay_date (payslip PDF) stay callable:
-- the app calls them directly and they only do pay maths / return the pay date.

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
