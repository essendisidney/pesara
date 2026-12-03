-- Who sees and does what.
-- 1. IT sees counts, not money: the IT desk moves to the operations role.
-- 2. Field officers see only the members they registered.
-- 3. Money records can't be deleted, and nobody can wipe a table.

-- 1. IT desk -> operations role (keeps desk 'it'), and its Home shows the operations jobs.
update public.profiles set role = 'operations' where role::text = 'admin' and desk = 'it';
insert into public.audit_log (actor_id, action, target_type, target_id, details)
select null, 'staff.role', 'profile', id::text, jsonb_build_object('role', 'operations', 'why', 'IT desk sees counts, not money')
from public.profiles where role::text = 'operations' and desk = 'it';

do $$
declare d text := pg_get_functiondef('public.desk_today'::regproc);
begin
  if position('if public.is_owner() or v_desk = ''it'' then v_desk := ''owner''; end if;' in d) = 0 then
    raise exception 'desk_today changed; update this migration';
  end if;
  execute replace(d, 'if public.is_owner() or v_desk = ''it'' then v_desk := ''owner''; end if;',
                     'if public.is_owner() then v_desk := ''owner''; elsif v_desk = ''it'' then v_desk := ''operations''; end if;');
end $$;

-- 2. Officers: only their own members. Staff and the member themself still see everything they did.
create or replace function public.can_see_member(p_member uuid) returns boolean
language sql stable security definer set search_path to '' as $$
  select p_member = auth.uid()
      or public.is_staff()
      or (public.is_officer() and exists (select 1 from public.profiles m where m.id = p_member and m.registered_by = auth.uid()));
$$;
revoke all on function public.can_see_member(uuid) from public, anon;
grant execute on function public.can_see_member(uuid) to authenticated;

drop policy if exists "own or staff read" on public.business_checks;
create policy "own or staff read" on public.business_checks for select to authenticated using ((select public.can_see_member(member_id)));
drop policy if exists "own or staff read" on public.chama_savings_checks;
create policy "own or staff read" on public.chama_savings_checks for select to authenticated using ((select public.can_see_member(member_id)));
drop policy if exists "staff or signer read contracts" on public.contracts;
create policy "staff or signer read contracts" on public.contracts for select to authenticated using ((select public.can_see_member(member_id)));
drop policy if exists "own or staff read credits" on public.fee_credits;
create policy "own or staff read credits" on public.fee_credits for select to authenticated using ((select public.can_see_member(member_id)));
drop policy if exists "staff and own read" on public.payment_promises;
create policy "staff and own read" on public.payment_promises for select to authenticated using ((select public.can_see_member(member_id)));
drop policy if exists "staff read notes" on public.order_notes;
create policy "staff read notes" on public.order_notes for select to authenticated
  using (exists (select 1 from public.stock_requests r where r.id = order_notes.request_id and (select public.can_see_member(r.member_id))) and (select public.is_officer()));
drop policy if exists "staff or owner read receipts" on public.order_receipts;
create policy "staff or owner read receipts" on public.order_receipts for select to authenticated
  using (exists (select 1 from public.stock_requests r where r.id = order_receipts.request_id and (select public.can_see_member(r.member_id))));

-- 3. Money records are never deleted (mistakes are reversed), and no one can empty a table.
create or replace function public.block_delete() returns trigger
language plpgsql set search_path to '' as $$
begin
  raise exception 'Money records cannot be deleted. Reverse it instead.';
end $$;

do $$
declare t text;
begin
  foreach t in array array['remittances', 'payment_claims', 'member_fees', 'stock_requests', 'stock_instalments', 'bank_receipts'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_no_delete', t);
    execute format('create trigger %I before delete on public.%I for each row execute function public.block_delete()', t || '_no_delete', t);
  end loop;
  for t in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' loop
    execute format('revoke truncate on public.%I from anon, authenticated', t);
  end loop;
end $$;

-- Views: signed-in members only, and no truncate.
revoke all on public.member_activity, public.member_savings from anon;
revoke truncate on public.member_activity, public.member_savings from authenticated;
