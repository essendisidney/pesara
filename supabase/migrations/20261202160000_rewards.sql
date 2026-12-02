-- Rewards, paid as money off the processing fee (never the sale price, so the Murabaha price is untouched):
--  * On-time streak: every 8 weekly payments in a row paid by their due date = half off the next processing fee.
--  * Referral: when a client someone referred fully repays their first order, the referrer's next fee is waived.
-- A credit is used automatically when the member's next order is offered, and given back if that order is
-- then cancelled, rejected, declined or expires.

alter table public.stock_instalments add column if not exists paid_at timestamptz;
alter table public.profiles add column if not exists referred_by uuid references public.profiles (id);

create table if not exists public.fee_credits (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.profiles (id),
  kind text not null check (kind in ('streak', 'referral')),
  percent_bps int not null check (percent_bps between 1 and 10000),
  reason text not null,
  source_id text not null,
  created_at timestamptz not null default now(),
  used_request uuid references public.stock_requests (id),
  used_at timestamptz,
  used_minor bigint,
  unique (kind, source_id)
);
alter table public.fee_credits enable row level security;
drop policy if exists "own or staff read credits" on public.fee_credits;
create policy "own or staff read credits" on public.fee_credits for select to authenticated
  using (member_id = (select auth.uid()) or (select public.is_officer()));
revoke insert, update, delete on public.fee_credits from anon, authenticated;
create index if not exists fee_credits_member_idx on public.fee_credits (member_id) where used_request is null;

-- Record when each weekly payment became fully paid.
do $$
declare d text;
begin
  d := pg_get_functiondef('public.record_stock_payment(uuid,bigint,text,text)'::regprocedure);
  if position('paid_at = case' in d) = 0 then
    d := replace(d, 'update public.stock_instalments set paid_minor = paid_minor + v_take where id = inst.id;',
      'update public.stock_instalments set paid_minor = paid_minor + v_take,
      paid_at = case when paid_minor + v_take >= amount_minor then now() else paid_at end where id = inst.id;');
    if position('paid_at = case' in d) = 0 then raise exception 'record_stock_payment paid_at patch failed'; end if;
    execute d;
  end if;
end $$;

-- Weekly payments in a row paid on or before their due day, counting back from the latest one due.
create or replace function public.member_streak(p_member uuid) returns int
language plpgsql stable security definer set search_path = '' as $$
declare n int := 0; x record; v_today date := public.nairobi_today();
begin
  for x in
    select i.due_date, i.paid_at from public.stock_instalments i join public.stock_requests r on r.id = i.request_id
    where r.member_id = p_member and r.status::text in ('supplier_paid', 'delivered', 'completed', 'written_off')
      and (i.due_date < v_today or i.paid_at is not null)
    order by i.due_date desc, i.seq desc
  loop
    exit when x.paid_at is null or (x.paid_at at time zone 'Africa/Nairobi')::date > x.due_date;
    n := n + 1;
  end loop;
  return n;
end;
$$;
revoke execute on function public.member_streak(uuid) from public, anon, authenticated;

create or replace function public.on_instalment_paid_streak() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_member uuid; v_n int; v_top bigint;
begin
  if new.paid_at is null or old.paid_at is not null then return null; end if;
  select r.member_id into v_member from public.stock_requests r join public.profiles p on p.id = r.member_id
  where r.id = new.request_id and p.role::text = 'member';
  if v_member is null then return null; end if;
  v_n := public.member_streak(v_member);
  -- One reward per streak milestone, keyed by the latest payment in the streak, so paying several weeks at once gives one reward.
  select i.id into v_top from public.stock_instalments i join public.stock_requests r on r.id = i.request_id
  where r.member_id = v_member and r.status::text in ('supplier_paid', 'delivered', 'completed', 'written_off')
    and (i.due_date < public.nairobi_today() or i.paid_at is not null)
  order by i.due_date desc, i.seq desc limit 1;
  if v_n > 0 and v_n % 8 = 0 then
    insert into public.fee_credits (member_id, kind, percent_bps, reason, source_id)
    values (v_member, 'streak', 5000, v_n || ' weekly payments on time in a row', v_member::text || ':' || v_n || ':' || v_top)
    on conflict do nothing;
  end if;
  return null;
end;
$$;
revoke execute on function public.on_instalment_paid_streak() from public, anon, authenticated;
drop trigger if exists stock_instalments_streak on public.stock_instalments;
create trigger stock_instalments_streak after update of paid_at on public.stock_instalments
  for each row execute function public.on_instalment_paid_streak();

create or replace function public.on_order_completed_referral() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_ref uuid; v_name text;
begin
  if new.status::text <> 'completed' or old.status::text = 'completed' then return null; end if;
  if exists (select 1 from public.stock_requests x where x.member_id = new.member_id and x.status::text = 'completed' and x.id <> new.id) then return null; end if;
  select p.referred_by, p.full_name into v_ref, v_name from public.profiles p where p.id = new.member_id;
  if v_ref is null or not exists (select 1 from public.profiles where id = v_ref and role::text = 'member') then return null; end if;
  insert into public.fee_credits (member_id, kind, percent_bps, reason, source_id)
  values (v_ref, 'referral', 10000, 'Referred ' || coalesce(split_part(v_name, ' ', 1), 'a client') || ', who repaid their first order', new.member_id::text)
  on conflict do nothing;
  return null;
end;
$$;
revoke execute on function public.on_order_completed_referral() from public, anon, authenticated;
drop trigger if exists stock_requests_referral on public.stock_requests;
create trigger stock_requests_referral after update of status on public.stock_requests
  for each row execute function public.on_order_completed_referral();

-- Use a credit when the order is offered; give it back if the order does not go ahead.
do $$
declare d text;
begin
  d := pg_get_functiondef('public.on_request_fees()'::regprocedure);
  if position('fee_credits' in d) > 0 then return; end if;
  d := replace(d, '  v_reg bigint := 0;', '  v_reg bigint := 0;
  v_credit uuid;
  v_bps int;
  v_off bigint;');
  d := replace(d, '    if new.processing_fee_minor is null then raise exception ''No processing fee covers this amount''; end if;
  end if;', '    if new.processing_fee_minor is null then raise exception ''No processing fee covers this amount''; end if;
    select id, percent_bps into v_credit, v_bps from public.fee_credits
    where member_id = new.member_id and used_request is null order by percent_bps desc, created_at limit 1 for update;
    if v_credit is not null and new.processing_fee_minor > 0 then
      v_off := least(new.processing_fee_minor, round(new.processing_fee_minor * v_bps / 10000.0 / 100) * 100);
      new.processing_fee_minor := new.processing_fee_minor - v_off;
      update public.fee_credits set used_request = new.id, used_at = now(), used_minor = v_off where id = v_credit;
    end if;
  end if;
  if new.status::text in (''declined'', ''rejected'', ''cancelled'', ''expired'') and old.status::text in (''requested'', ''offered'', ''accepted'') then
    update public.fee_credits set used_request = null, used_at = null, used_minor = null where used_request = new.id;
  end if;');
  if position('fee_credits' in d) = 0 or position('v_credit uuid;' in d) = 0 then raise exception 'on_request_fees credit patch failed'; end if;
  execute d;
end $$;

-- An officer (for a client they registered) or an admin records who referred a client.
create or replace function public.set_referrer(p_member uuid, p_referrer_phone text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_ref uuid; v_phone text := '254' || right(regexp_replace(coalesce(p_referrer_phone, ''), '\D', '', 'g'), 9);
begin
  if not public.is_officer() then raise exception 'Field officers only'; end if;
  if not exists (select 1 from public.profiles where id = p_member and (registered_by = auth.uid() or public.is_admin() or public.is_operations())) then
    raise exception 'You can only do this for clients you registered';
  end if;
  select id into v_ref from public.profiles where phone = v_phone and role::text = 'member';
  if v_ref is null then raise exception 'That number is not a Pesara member'; end if;
  if v_ref = p_member then raise exception 'A client cannot refer themselves'; end if;
  if exists (select 1 from public.profiles where id = p_member and referred_by is not null) then raise exception 'This client already has a referrer'; end if;
  update public.profiles set referred_by = v_ref where id = p_member;
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'member.referrer_set', 'profile', p_member::text, jsonb_build_object('referred_by', v_ref));
end;
$$;
revoke execute on function public.set_referrer(uuid, text) from public, anon;
grant execute on function public.set_referrer(uuid, text) to authenticated;

-- What a member sees: their streak, how far to the next reward, credits waiting, and people they referred.
create or replace function public.my_rewards() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'streak', public.member_streak(auth.uid()),
    'to_next', 8 - (public.member_streak(auth.uid()) % 8),
    'credits', coalesce((select jsonb_agg(jsonb_build_object('kind', kind, 'percent', percent_bps / 100, 'reason', reason, 'created_at', created_at) order by created_at)
                         from public.fee_credits where member_id = auth.uid() and used_request is null), '[]'::jsonb),
    'used', coalesce((select sum(used_minor) from public.fee_credits where member_id = auth.uid() and used_request is not null), 0),
    'referred', (select count(*) from public.profiles where referred_by = auth.uid()));
$$;
revoke execute on function public.my_rewards() from public, anon;
grant execute on function public.my_rewards() to authenticated;
