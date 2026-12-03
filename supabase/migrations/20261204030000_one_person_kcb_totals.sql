-- 1. Two phone accounts of one person count as one person for approvals.
--    The maker and the checker must be different people, not just different accounts.
-- 2. At a glance shows KCB money in and out since we started, and the KCB balance in the books.

alter table public.profiles add column if not exists person_id uuid references public.profiles(id);

-- Jamila's Airtel line is the same person as her main line.
update public.profiles a set person_id = m.id
  from public.profiles m
 where a.full_name = 'Jamila Sophia (Airtel line)' and m.full_name = 'Jamila Sophia' and a.person_id is null;

create or replace function public.same_person(a uuid, b uuid) returns boolean
language sql stable security definer set search_path to '' as $$
  select a is not null and b is not null and (a = b or exists (
    select 1 from public.profiles pa, public.profiles pb
     where pa.id = a and pb.id = b and coalesce(pa.person_id, pa.id) = coalesce(pb.person_id, pb.id)));
$$;
revoke all on function public.same_person(uuid, uuid) from public, anon;
grant execute on function public.same_person(uuid, uuid) to authenticated;

-- Blocks a decision when the person deciding made the record (on any of their accounts).
-- Arguments: the columns that hold who made it.
create or replace function public.block_same_person() returns trigger
language plpgsql security definer set search_path to '' as $$
declare me uuid := auth.uid(); c text; v_old jsonb := to_jsonb(old); v_new jsonb := to_jsonb(new);
begin
  if me is null then return new; end if;
  if v_new->>'status' is not distinct from v_old->>'status'
     and v_new->>'first_approved_by' is not distinct from v_old->>'first_approved_by' then
    return new;
  end if;
  foreach c in array tg_argv loop
    if me <> (v_old->>c)::uuid and public.same_person(me, (v_old->>c)::uuid) then
      raise exception 'You made this one on your other number. Someone else has to approve it.';
    end if;
  end loop;
  return new;
end $$;

drop trigger if exists payment_claims_one_person on public.payment_claims;
create trigger payment_claims_one_person before update on public.payment_claims
  for each row execute function public.block_same_person('submitted_by', 'first_approved_by');
drop trigger if exists remittances_one_person on public.remittances;
create trigger remittances_one_person before update on public.remittances
  for each row execute function public.block_same_person('entered_by', 'first_approved_by');
drop trigger if exists savings_withdrawals_one_person on public.savings_withdrawals;
create trigger savings_withdrawals_one_person before update on public.savings_withdrawals
  for each row execute function public.block_same_person('requested_by');
drop trigger if exists leave_requests_one_person on public.leave_requests;
create trigger leave_requests_one_person before update on public.leave_requests
  for each row execute function public.block_same_person('requested_by');
drop trigger if exists payroll_runs_one_person on public.payroll_runs;
create trigger payroll_runs_one_person before update on public.payroll_runs
  for each row execute function public.block_same_person('created_by');
drop trigger if exists stock_requests_one_person on public.stock_requests;
create trigger stock_requests_one_person before update on public.stock_requests
  for each row execute function public.block_same_person('entered_by');

-- 2. KCB totals since we started.
do $$
declare d text := pg_get_functiondef('public.at_a_glance'::regproc);
  k text := 'jsonb_build_object(''label'', ''Paid out'', ''value'', a_paid, ''money'', true),';
begin
  if position(k in d) = 0 then raise exception 'at_a_glance changed; update this migration'; end if;
  execute replace(d, k,
    'jsonb_build_object(''label'', ''Into KCB'', ''value'', (select coalesce(sum(l.debit_minor), 0) from public.journal_lines l join public.ledger_accounts a on a.id = l.account_id where a.code = ''1100'' and a.owner_id is null), ''money'', true),
      jsonb_build_object(''label'', ''Out of KCB'', ''value'', (select coalesce(sum(l.credit_minor), 0) from public.journal_lines l join public.ledger_accounts a on a.id = l.account_id where a.code = ''1100'' and a.owner_id is null), ''money'', true),
      jsonb_build_object(''label'', ''In KCB now'', ''value'', (select coalesce(sum(l.debit_minor - l.credit_minor), 0) from public.journal_lines l join public.ledger_accounts a on a.id = l.account_id where a.code = ''1100'' and a.owner_id is null), ''money'', true),
      ' || k);
end $$;
