-- Making sure the numbers add up.
-- 1. Money paid into the old GAB (Jameiyah) account was booked to 1200, which is also the parent of the
--    member accounts, so it looked like money members owe. It gets its own account, 1250.
-- 2. Member account names that were left blank get the member's name.
-- 3. The KSh 200 monthly fee only builds up for people who have actually joined (registration paid or
--    waived, or approved), not for a number that signed in once and never registered.
-- 4. The daily self-check now proves the sums: orders against their weekly payments and receipts,
--    collections against their lines, deferred profit, fee income and every payslip.

insert into public.ledger_accounts (code, name, type)
values ('1250', 'Collections held in the old GAB account (Jameiyah)', 'asset')
on conflict (code) do nothing;
update public.ledger_accounts set name = 'Member accounts (parent)' where code = '1200';

do $$
declare
  v_gab bigint;
  d text := pg_get_functiondef('public.review_remittance(uuid, boolean, text)'::regprocedure);
begin
  -- New collections paid to GAB go to 1250.
  if position($q$'account_code', '1200', 'debit_minor', v_gab$q$ in d) > 0 then
    execute replace(d, $q$'account_code', '1200', 'debit_minor', v_gab$q$, $q$'account_code', '1250', 'debit_minor', v_gab$q$);
  end if;
  -- Move what is already there.
  select coalesce(sum(l.debit_minor - l.credit_minor), 0) into v_gab
    from public.journal_lines l join public.ledger_accounts a on a.id = l.account_id where a.code = '1200';
  if v_gab > 0 then
    perform public.post_journal_entry('adjustment', 'gab-reclass-2026-12-01',
      'Reclassify collections paid into the old GAB (Jameiyah) account from 1200 to 1250',
      jsonb_build_array(jsonb_build_object('account_code', '1250', 'debit_minor', v_gab),
                        jsonb_build_object('account_code', '1200', 'credit_minor', v_gab)));
  end if;
end $$;

do $$
declare d text;
begin
  select pg_get_functiondef(p.oid) into d from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'admin_overview' limit 1;
  if d is not null and position($q$'gab_minor', coalesce((select amount from bal where code = '1200'), 0)$q$ in d) > 0 then
    execute replace(d, $q$'gab_minor', coalesce((select amount from bal where code = '1200'), 0)$q$, $q$'gab_minor', coalesce((select amount from bal where code = '1250'), 0)$q$);
  end if;
end $$;

update public.ledger_accounts a set name = 'Member account ' || p.member_no || ' · ' || p.full_name
from public.profiles p
where a.owner_id = p.id and p.full_name is not null and a.name <> 'Member account ' || p.member_no || ' · ' || p.full_name;

do $$
declare d text := pg_get_functiondef('public.accrue_maintenance(uuid)'::regprocedure);
begin
  if position('only people who have joined' in d) > 0 then return; end if;
  d := replace(d, $q$and p.status::text in ('pending_kyc', 'under_review', 'active')$q$,
    $q$and p.status::text in ('pending_kyc', 'under_review', 'active')
      -- only people who have joined: approved, or registration paid or waived, or paid to a field officer
      and (p.status::text in ('under_review', 'active')
           or exists (select 1 from public.member_fees f where f.member_id = p.id and f.kind = 'registration' and f.status::text in ('paid', 'waived'))
           or exists (select 1 from public.remittance_lines l where l.member_id = p.id and l.item = 'registration')
           or exists (select 1 from public.stock_requests r where r.member_id = p.id))$q$);
  if position('only people who have joined' in d) = 0 then raise exception 'accrue_maintenance patch failed'; end if;
  execute d;
end $$;

-- The fee starts building up the moment someone joins, not only at the nightly run.
create or replace function public.on_member_joined_maintenance()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'profiles' then
    if new.status::text in ('under_review', 'active') and old.status::text is distinct from new.status::text then
      perform public.accrue_maintenance(new.id);
    end if;
  elsif new.kind = 'registration' and new.status::text in ('paid', 'waived') then
    perform public.accrue_maintenance(new.member_id);
  end if;
  return new;
end;
$$;
revoke execute on function public.on_member_joined_maintenance() from public, anon, authenticated;
drop trigger if exists profiles_joined_maintenance on public.profiles;
create trigger profiles_joined_maintenance after update of status on public.profiles
  for each row execute function public.on_member_joined_maintenance();
drop trigger if exists fees_joined_maintenance on public.member_fees;
create trigger fees_joined_maintenance after insert or update of status on public.member_fees
  for each row when (new.kind = 'registration') execute function public.on_member_joined_maintenance();

update public.member_fees f set status = 'waived', waive_reason = 'Not a member yet: never registered'
where f.kind = 'maintenance' and f.status::text = 'due'
  and exists (select 1 from public.profiles p where p.id = f.member_id and p.status::text = 'pending_kyc')
  and not exists (select 1 from public.member_fees r where r.member_id = f.member_id and r.kind = 'registration' and r.status::text in ('paid', 'waived'))
  and not exists (select 1 from public.remittance_lines l where l.member_id = f.member_id and l.item = 'registration')
  and not exists (select 1 from public.stock_requests r where r.member_id = f.member_id);

-- Self-check: the sums.
do $$
declare d text := pg_get_functiondef('public.security_selfcheck()'::regprocedure);
begin
  if position('Order weekly payments do not add up' in d) > 0 then return; end if;
  d := replace(d, $r$  select count(*) filter (where e->>'level' = 'critical'), count(*) filter (where e->>'level' = 'warning')$r$,
$r$  -- Orders: weekly payments add up to the price, and what is marked paid matches the money received.
  for x in select r.ref, r.sale_price_minor, r.paid_minor,
             coalesce((select sum(amount_minor) from public.stock_instalments i where i.request_id = r.id), 0) as inst,
             coalesce((select sum(paid_minor) from public.stock_instalments i where i.request_id = r.id), 0) as inst_paid,
             coalesce((select sum(amount_minor) from public.stock_payments s where s.request_id = r.id), 0) as received
           from public.stock_requests r where r.status::text in ('supplier_paid', 'delivered', 'completed') loop
    if x.inst <> x.sale_price_minor then
      f := f || jsonb_build_object('level', 'critical', 'check', 'Order weekly payments do not add up', 'detail', x.ref || ': plan ' || public.ksh(x.inst) || ', price ' || public.ksh(x.sale_price_minor));
    end if;
    if x.inst_paid <> x.paid_minor or x.received <> x.paid_minor then
      f := f || jsonb_build_object('level', 'critical', 'check', 'Order payments do not match', 'detail', x.ref || ': marked paid ' || public.ksh(x.paid_minor)
        || ', weekly ' || public.ksh(x.inst_paid) || ', received ' || public.ksh(x.received));
    end if;
  end loop;
  -- Field collections: the amount equals the members' lines and the M-Pesa payments.
  for x in select r.mpesa_ref, r.amount_minor,
             coalesce((select sum(amount_minor) from public.remittance_lines l where l.remittance_id = r.id), 0) as lines,
             (select sum(amount_minor) from public.remittance_payments p where p.remittance_id = r.id) as pays
           from public.remittances r where r.status = 'confirmed' loop
    if x.lines <> x.amount_minor or (x.pays is not null and x.pays <> x.amount_minor) then
      f := f || jsonb_build_object('level', 'critical', 'check', 'Collection does not add up', 'detail', x.mpesa_ref || ': ' || public.ksh(x.amount_minor)
        || ', members ' || public.ksh(x.lines) || coalesce(', payments ' || public.ksh(x.pays), ''));
    end if;
  end loop;
  -- Deferred profit equals the profit on open orders not yet earned.
  declare v_def bigint; v_open bigint;
  begin
    select coalesce(sum(l.credit_minor - l.debit_minor), 0) into v_def from public.journal_lines l join public.ledger_accounts a on a.id = l.account_id where a.code = '2100';
    select coalesce(sum(markup_minor - profit_recognised_minor), 0) into v_open from public.stock_requests where status::text in ('supplier_paid', 'delivered', 'completed');
    if v_def <> v_open and not exists (select 1 from public.stock_requests where status::text = 'written_off') then
      f := f || jsonb_build_object('level', 'critical', 'check', 'Deferred profit does not match the orders', 'detail', 'books ' || public.ksh(v_def) || ', orders ' || public.ksh(v_open));
    end if;
  end;
  -- Fee income equals the fees recorded (paid in the app or collected by officers).
  declare v_books bigint; v_recs bigint;
  begin
    select coalesce(sum(l.credit_minor - l.debit_minor), 0) into v_books from public.journal_lines l join public.ledger_accounts a on a.id = l.account_id where a.code in ('4100', '4110', '4120', '4130');
    select coalesce((select sum((b->>'amount_minor')::bigint) from public.member_fees m, jsonb_array_elements(m.breakdown) b
                      where m.status::text = 'paid' and b->>'account_code' in ('4100', '4110', '4120', '4130')
                        -- fees that came from an officer's collection are counted once, from the collection
                        and not exists (select 1 from public.remittance_lines l join public.remittances r on r.id = l.remittance_id
                                        where l.member_id = m.member_id and m.reference like r.mpesa_ref || '%')), 0)
         + coalesce((select sum(l.amount_minor) from public.remittance_lines l join public.remittances r on r.id = l.remittance_id
                      where r.status = 'confirmed' and l.item in ('registration', 'passbook', 'maintenance')), 0)
      into v_recs;
    if v_books <> v_recs then
      f := f || jsonb_build_object('level', 'warning', 'check', 'Fee income and fee records differ', 'detail', 'books ' || public.ksh(v_books) || ', records ' || public.ksh(v_recs));
    end if;
  end;
  -- Every payslip adds up.
  for x in select ps.period, e.full_name from public.payslips ps join public.employees e on e.id = ps.employee_id
           where ps.gross_minor <> ps.basic_minor + ps.allowance_minor
              or ps.net_minor <> ps.gross_minor - ps.nssf_minor - ps.shif_minor - ps.ahl_minor - ps.paye_minor - ps.deductions_minor
              or ps.net_minor < 0 loop
    f := f || jsonb_build_object('level', 'critical', 'check', 'Payslip does not add up', 'detail', x.full_name || ' ' || to_char(x.period, 'Mon YYYY'));
  end loop;

  select count(*) filter (where e->>'level' = 'critical'), count(*) filter (where e->>'level' = 'warning')$r$);
  if position('Order weekly payments do not add up' in d) = 0 then raise exception 'selfcheck patch failed'; end if;
  execute d;
end $$;
