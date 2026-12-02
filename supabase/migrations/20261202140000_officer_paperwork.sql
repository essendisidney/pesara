-- Paperwork an officer still owes on their clients' orders: the signed Murabaha agreement and the
-- wholesaler receipt (both needed for the Shariah audit). Admins and operations see every order.
create or replace function public.officer_paperwork() returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when not public.is_officer() then null else coalesce(jsonb_agg(x order by x->>'paid_at' nulls last), '[]'::jsonb) end
  from (
    select jsonb_build_object(
      'request_id', r.id, 'ref', r.ref, 'status', r.status::text, 'member_name', p.full_name, 'member_phone', p.phone,
      'cost_minor', r.cost_minor, 'paid_at', r.supplier_paid_at,
      'signed', exists (select 1 from public.contracts c where c.request_id = r.id and c.kind = 'murabaha' and c.status = 'signed'),
      'link_sent_at', (select max(s.created_at) from public.sms_outbox s join public.contracts c on c.id::text = s.source_id
                       where c.request_id = r.id and s.source_type = 'sign_link'),
      'receipt', exists (select 1 from public.order_receipts o where o.request_id = r.id)) x
    from public.stock_requests r join public.profiles p on p.id = r.member_id
    where r.status::text in ('accepted', 'supplier_paid', 'delivered')
      and (public.is_admin() or public.is_operations() or p.registered_by = auth.uid() or r.entered_by = auth.uid())
      and (not exists (select 1 from public.contracts c where c.request_id = r.id and c.kind = 'murabaha' and c.status = 'signed')
           or (r.supplier_paid_at is not null and not exists (select 1 from public.order_receipts o where o.request_id = r.id)))
    limit 300
  ) t;
$$;
revoke execute on function public.officer_paperwork() from public, anon;
grant execute on function public.officer_paperwork() to authenticated;
