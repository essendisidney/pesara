-- Operations sees the admin overview without the company's money (bank balance, income lines, deposits
-- held). Hiding it in the app was not enough: the figures were still returned to anyone with the
-- operations role. The full overview stays for finance; operations gets the same object without them.
alter function public.admin_overview() rename to admin_overview_all;
revoke execute on function public.admin_overview_all() from public, anon, authenticated;

create or replace function public.admin_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v jsonb := public.admin_overview_all();
begin
  if not public.is_admin() then
    v := v - array['kcb_minor', 'gab_minor', 'books_minor', 'markup_minor', 'processing_minor', 'maintenance_minor',
                   'registration_minor', 'savings_minor', 'deposits_held_minor'];
  end if;
  return v;
end;
$$;

revoke execute on function public.admin_overview() from public, anon;
grant execute on function public.admin_overview() to authenticated;

-- Performance advisor: read the signed-in user once per query, not once per row.
drop policy if exists "staff and own read" on public.payment_promises;
create policy "staff and own read" on public.payment_promises for select to authenticated
  using (member_id = (select auth.uid()) or (select public.is_officer()));
