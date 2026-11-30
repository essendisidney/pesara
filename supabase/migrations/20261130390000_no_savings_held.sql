-- Pesara does not hold member savings. The CBK Non-Deposit Taking Credit Providers Regulations,
-- 2026 (LN 191) prohibit savings products, including lock savings, for credit providers.
-- From now on:
--  * collections cannot include savings; members save with their chama or a licensed bank/SACCO;
--  * officers record a member's chama savings as confirmed by the treasurer (the treasurer gets an
--    SMS), and that record, the member's repayment history and the chama guarantee set her limit;
--  * nothing is locked, used for orders or applied to debts. Any savings already received are
--    simply refunded through the existing withdrawal step.

alter table public.express_settings
  add column accept_savings boolean not null default false,
  add column third_cap_minor bigint not null default 3000000,
  add column third_after int not null default 2,
  add column chama_check_days int not null default 90;
-- Limits grow with orders paid off: KSh 5,000 first, then 15,000, 30,000 after 2, 50,000 after 4.
update public.express_settings set first_cap_minor = 500000, second_cap_minor = 1500000, third_cap_minor = 3000000,
  third_after = 2, top_cap_minor = 5000000, top_after = 4, updated_at = now();

create or replace function public.block_new_savings()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.item = 'savings' and not (select accept_savings from public.express_settings) then
    raise exception 'Pesara does not take savings. Members keep their savings with their chama or a bank';
  end if;
  return new;
end;
$$;
create trigger remittance_lines_no_savings before insert on public.remittance_lines
  for each row execute function public.block_new_savings();

-- Chama savings as confirmed by the treasurer. Pesara records the figure; the money stays with the chama.
create table public.chama_savings_checks (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.profiles (id),
  amount_minor bigint not null check (amount_minor >= 0 and amount_minor % 100 = 0),
  chama_name text not null check (length(chama_name) between 2 and 80),
  treasurer_name text not null check (length(treasurer_name) between 3 and 80),
  treasurer_phone text not null check (treasurer_phone ~ '^254[17][0-9]{8}$'),
  checked_by uuid not null references public.profiles (id),
  checked_at timestamptz not null default now()
);
create index on public.chama_savings_checks (member_id, checked_at desc);
alter table public.chama_savings_checks enable row level security;
create policy "own or staff read" on public.chama_savings_checks for select to authenticated
  using (member_id = auth.uid() or public.is_officer());
revoke all on public.chama_savings_checks from anon, authenticated;
grant select on public.chama_savings_checks to authenticated;

create or replace function public.record_chama_savings(p_member uuid, p_amount_minor bigint, p_chama text, p_treasurer_name text, p_treasurer_phone text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_name text;
  v_phone text;
begin
  if not public.is_officer() then raise exception 'Field officers only'; end if;
  if p_member = auth.uid() then raise exception 'You cannot record your own savings'; end if;
  select coalesce(full_name, phone), phone into v_name, v_phone from public.profiles where id = p_member;
  if v_name is null then raise exception 'Member not found'; end if;
  if p_amount_minor is null or p_amount_minor < 0 or p_amount_minor % 100 <> 0 then raise exception 'Enter the savings in whole shillings'; end if;
  if length(trim(coalesce(p_chama, ''))) < 2 then raise exception 'Enter the chama name'; end if;
  if length(trim(coalesce(p_treasurer_name, ''))) < 3 or coalesce(p_treasurer_phone, '') !~ '^254[17][0-9]{8}$' then
    raise exception 'Enter the treasurer''s full name and phone';
  end if;
  if p_treasurer_phone = v_phone then raise exception 'The treasurer must be someone else'; end if;
  insert into public.chama_savings_checks (member_id, amount_minor, chama_name, treasurer_name, treasurer_phone, checked_by)
  values (p_member, p_amount_minor, trim(p_chama), trim(p_treasurer_name), p_treasurer_phone, auth.uid())
  returning id into v_id;
  insert into public.sms_outbox (phone, message, source_type, source_id)
  values (p_treasurer_phone, 'Pesara: our field officer recorded that ' || left(v_name, 40) || ' has ' || public.ksh(p_amount_minor)
    || ' saved in ' || left(trim(p_chama), 40) || '. If this is wrong, please tell Pesara. The savings stay with your chama.',
    'chama_savings_check', v_id::text);
  return v_id;
end;
$$;
revoke execute on function public.record_chama_savings(uuid, bigint, text, text, text) from public, anon;
grant execute on function public.record_chama_savings(uuid, bigint, text, text, text) to authenticated;

-- Limit: 5x treasurer-confirmed chama savings, capped by repayment record.
create or replace function public.express_limit(p_member uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  s public.express_settings;
  p public.financing_products;
  c public.chama_savings_checks;
  v_savings bigint;
  v_done int;
  v_cap bigint;
  v_limit bigint;
  v_hold text;
begin
  if not (public.is_officer() or auth.uid() = p_member) then raise exception 'Not allowed'; end if;
  select * into s from public.express_settings;
  select * into p from public.financing_products where code = 'duka_stock';
  select * into c from public.chama_savings_checks where member_id = p_member
    and checked_at > now() - make_interval(days => s.chama_check_days) order by checked_at desc limit 1;
  v_savings := coalesce(c.amount_minor, 0);
  v_done := (select count(*) from public.stock_requests where member_id = p_member and product_code = 'duka_stock' and status = 'completed');
  v_cap := case when v_done >= s.top_after then s.top_cap_minor when v_done >= s.third_after then s.third_cap_minor
                when v_done >= 1 then s.second_cap_minor else s.first_cap_minor end;
  v_limit := (least(p.savings_multiple * v_savings, v_cap, p.max_minor) / 100) * 100;
  v_hold := public.member_hold_reason(p_member);
  if v_hold is null and exists (select 1 from public.profiles where id = p_member and role::text in ('admin', 'operations', 'officer')) then
    v_hold := 'Staff orders use the staff plan';
  end if;
  if v_hold is null and exists (select 1 from public.stock_requests where member_id = p_member and product_code = 'duka_stock'
                                and status in ('requested', 'offered', 'accepted', 'supplier_paid', 'delivered')) then
    v_hold := 'Has an open Duka Stock order. Finish it first';
  end if;
  if v_hold is null and c.id is null then
    v_hold := 'Record her chama savings, confirmed by the treasurer';
  end if;
  if v_hold is null and v_limit < p.min_minor then
    v_hold := 'Chama savings too low. KSh ' || to_char(ceil(p.min_minor / p.savings_multiple / 100.0), 'FM999,999') || ' saved unlocks the first order';
  end if;
  return jsonb_build_object('limit_minor', case when v_hold is null then v_limit else 0 end, 'savings_minor', v_savings,
    'chama_name', c.chama_name, 'treasurer_name', c.treasurer_name, 'checked_at', c.checked_at,
    'orders_completed', v_done, 'cap_minor', v_cap, 'savings_multiple', p.savings_multiple, 'hold', v_hold);
end;
$$;

-- Nothing is locked any more; any old balance can be refunded in full.
create or replace function public.savings_position(p_member uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_balance bigint;
begin
  if not (public.is_officer() or auth.uid() = p_member or auth.uid() is null) then raise exception 'Not allowed'; end if;
  v_balance := coalesce((select sum(amount_minor) from public.savings_deposits where member_id = p_member), 0);
  return jsonb_build_object('balance_minor', v_balance, 'locked_minor', 0, 'available_minor', greatest(v_balance, 0),
    'pending_withdrawal_minor', coalesce((select sum(amount_minor) from public.savings_withdrawals
                                          where member_id = p_member and status = 'requested'), 0));
end;
$$;

create or replace function public.pay_upfront_from_savings(p_fee uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  raise exception 'Pesara no longer uses savings for orders. The member pays the upfront by M-Pesa';
end;
$$;
create or replace function public.apply_savings_to_debt(p_request uuid)
returns bigint language plpgsql security definer set search_path = '' as $$
begin
  raise exception 'Pesara no longer holds savings, so there are none to apply. Follow up with the member and guarantor';
end;
$$;
revoke execute on function public.pay_upfront_from_savings(uuid) from public, anon, authenticated;
revoke execute on function public.apply_savings_to_debt(uuid) from public, anon, authenticated;

create or replace function public.on_order_completed_sms()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_phone text;
begin
  if new.status = 'completed' and old.status is distinct from 'completed' and new.product_code = 'duka_stock' then
    select phone into v_phone from public.profiles where id = new.member_id;
    insert into public.sms_outbox (phone, message, source_type, source_id)
    values (v_phone, 'Pesara ' || new.ref || ' is fully paid. Asante! Paying on time raises how much stock you can order next time. Talk to your officer.',
      'order_completed', new.id::text);
  end if;
  return new;
end;
$$;

do $$
declare d text;
begin
  d := pg_get_functiondef('public.officer_find_member(text)'::regprocedure);
  d := replace(d, $a$    'savings', public.savings_position(m.id),$a$,
                  $b$    'savings', public.savings_position(m.id),
    'chama', (select jsonb_build_object('chama_name', x.chama_name, 'treasurer_name', x.treasurer_name, 'treasurer_phone', x.treasurer_phone,
                                        'amount_minor', x.amount_minor, 'checked_at', x.checked_at)
              from public.chama_savings_checks x where x.member_id = m.id order by x.checked_at desc limit 1),$b$);
  if position('chama_savings_checks' in d) = 0 then raise exception 'officer_find_member patch failed'; end if;
  execute d;
end $$;
