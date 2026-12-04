-- Owner view: the day's numbers, what waits on the owner, and one list of risks. Owner only.
create or replace function public.owner_board()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare ft jsonb; me uuid := auth.uid();
begin
  if not public.is_owner() then raise exception 'Owner only'; end if;
  ft := public.finance_today();
  return jsonb_build_object(
    'in_minor', ft->'in_minor', 'out_minor', ft->'out_minor', 'book_minor', ft->'book_minor',
    'late_clients', ft->'late_clients', 'late_minor', ft->'late_minor', 'owed_to_staff_minor', ft->'owed_to_staff_minor',
    'second', (select count(*) from public.payment_claims c where c.status::text = 'pending' and c.first_approved_by is not null and c.first_approved_by <> me)
            + (select count(*) from public.remittances r where r.status::text = 'pending' and r.first_approved_by is not null and r.first_approved_by <> me),
    'new_clients', (select count(*) from public.stock_requests r where r.status::text = 'requested' and r.express),
    'signins', (select count(*) from public.signin_attempts s where s.status = 'open' and not public.may_join(s.phone)),
    'complaints', (select count(*) from public.complaints c where coalesce(c.status::text, 'open') not in ('resolved', 'closed')),
    'unsigned_paid', (select count(*) from public.stock_requests r where r.status::text in ('supplier_paid', 'delivered')
       and exists (select 1 from public.contracts c where c.request_id = r.id and c.kind = 'murabaha' and c.status::text = 'pending')));
end $$;
revoke all on function public.owner_board() from public, anon;
grant execute on function public.owner_board() to authenticated;
