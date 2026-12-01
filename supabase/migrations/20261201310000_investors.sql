-- Investors: a Mudaraba pool. An investor's capital funds a share of the money still out on stock
-- orders. Each month the stock profit Pesara actually earned is split: the investor's share of the
-- book times the agreed ratio (default 70% to the investor). Write-offs come off capital in the same
-- share. Nothing is guaranteed. Investors sign in read-only and see totals, never member names.
-- Default (for reporting only; Pesara charges no penalties): a payment more than 30 days late, or
-- the order written off.
alter type public.app_role add value if not exists 'investor';

insert into public.ledger_accounts (code, name, type) values
  ('2600', 'Investor Mudaraba capital', 'liability'),
  ('2610', 'Profit owed to investors', 'liability'),
  ('4190', 'Write-offs borne by investors', 'income'),
  ('5400', 'Investors'' share of stock profit', 'expense')
on conflict (code) do nothing;

create table public.investors (
  id uuid primary key default gen_random_uuid(),
  full_name text not null check (length(trim(full_name)) >= 3),
  phone text not null unique check (phone ~ '^254[17][0-9]{8}$'),
  profile_id uuid references public.profiles (id),
  profit_share_pct numeric(5, 2) not null default 70 check (profit_share_pct > 0 and profit_share_pct < 100),
  agreement_ref text,
  status text not null default 'active' check (status in ('active', 'closed')),
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now()
);
create table public.investor_movements (
  id uuid primary key default gen_random_uuid(),
  investor_id uuid not null references public.investors (id),
  kind text not null check (kind in ('capital_in', 'capital_out', 'profit_paid')),
  amount_minor bigint not null check (amount_minor > 0 and amount_minor % 100 = 0),
  reference text not null unique,
  happened_on date not null,
  recorded_by uuid references public.profiles (id),
  created_at timestamptz not null default now()
);
create table public.investor_allocations (
  id uuid primary key default gen_random_uuid(),
  investor_id uuid not null references public.investors (id),
  period date not null check (period = date_trunc('month', period)::date),
  capital_minor bigint not null,
  pool_capital_minor bigint not null,
  book_minor bigint not null,
  portion numeric(9, 6) not null,
  pool_profit_minor bigint not null,
  profit_minor bigint not null,
  loss_minor bigint not null,
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  unique (investor_id, period)
);
create index on public.investor_movements (investor_id);
create index on public.investor_allocations (investor_id);

alter table public.investors enable row level security;
alter table public.investor_movements enable row level security;
alter table public.investor_allocations enable row level security;
revoke all on public.investors, public.investor_movements, public.investor_allocations from anon;
revoke insert, update, delete on public.investors, public.investor_movements, public.investor_allocations from authenticated;
create policy "admins and the investor read" on public.investors for select to authenticated
  using ((select public.is_admin()) or profile_id = (select auth.uid()));
create policy "admins and the investor read" on public.investor_movements for select to authenticated
  using ((select public.is_admin()) or exists (select 1 from public.investors i where i.id = investor_id and i.profile_id = (select auth.uid())));
create policy "admins and the investor read" on public.investor_allocations for select to authenticated
  using ((select public.is_admin()) or exists (select 1 from public.investors i where i.id = investor_id and i.profile_id = (select auth.uid())));

create or replace function public.is_investor() returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.investors where profile_id = auth.uid() and status = 'active');
$$;

-- An investor's number may sign in (invite-only), and becomes an investor account, not a member.
create or replace function public.may_join(p_phone text) returns boolean language sql stable security definer set search_path = '' as $$
  select (select mode from public.join_settings where id = 1) = 'open'
    or exists (select 1 from public.admin_phones where phone = p_phone)
    or exists (select 1 from public.owner_phones where phone = p_phone)
    or exists (select 1 from public.officer_phones where phone = p_phone)
    or exists (select 1 from public.operations_phones where phone = p_phone)
    or exists (select 1 from public.employees where phone = p_phone and status = 'active')
    or exists (select 1 from public.quick_registrations where phone = p_phone)
    or exists (select 1 from public.officer_registrations where phone = p_phone and claimed_by is null and created_at > now() - interval '2 hours')
    or exists (select 1 from public.member_invites where phone = p_phone and expires_at > now())
    or exists (select 1 from public.investors where phone = p_phone and status = 'active');
$$;

create or replace function public.investor_role_from_list() returns trigger language plpgsql security definer set search_path = '' as $$
declare i public.investors;
begin
  select * into i from public.investors where phone = new.phone and status = 'active';
  if i.id is not null and new.role::text = 'member' then
    new.role := 'investor';
    new.status := 'active';
    new.full_name := coalesce(new.full_name, i.full_name);
  end if;
  return new;
end;
$$;
create trigger profiles_investor_role before insert on public.profiles for each row execute function public.investor_role_from_list();

create or replace function public.investor_link_profile() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.investors set profile_id = new.id where phone = new.phone and profile_id is null;
  return new;
end;
$$;
create trigger profiles_investor_link after insert on public.profiles for each row execute function public.investor_link_profile();

-- Money still out on orders, cost basis (receivable less profit not yet earned), at the start of p_before.
create or replace function public.investor_book_minor(p_before date) returns bigint language sql stable security definer set search_path = '' as $$
  select coalesce(sum(case when a.code like '1200-%' then l.debit_minor - l.credit_minor
                           when a.code = '2100' then -(l.credit_minor - l.debit_minor) else 0 end), 0)::bigint
  from public.journal_lines l join public.journal_entries e on e.id = l.entry_id join public.ledger_accounts a on a.id = l.account_id
  where (a.code like '1200-%' or a.code = '2100') and (e.posted_at at time zone 'Africa/Nairobi')::date < p_before;
$$;

-- An investor's capital at the start of p_before: paid in, less taken out, less losses allocated before then.
create or replace function public.investor_capital_minor(p_investor uuid, p_before date) returns bigint language sql stable security definer set search_path = '' as $$
  select (coalesce((select sum(case when kind = 'capital_in' then amount_minor when kind = 'capital_out' then -amount_minor else 0 end)
                    from public.investor_movements where investor_id = p_investor and happened_on < p_before), 0)
        - coalesce((select sum(loss_minor) from public.investor_allocations where investor_id = p_investor and period < p_before), 0))::bigint;
$$;

create or replace function public.save_investor(p_id uuid, p_name text, p_phone text, p_share_pct numeric, p_agreement_ref text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_profile uuid;
begin
  if not public.is_admin() then raise exception 'Only admins can add investors'; end if;
  if p_phone !~ '^254[17][0-9]{8}$' then raise exception 'Enter the investor''s phone as 2547XXXXXXXX'; end if;
  if length(trim(coalesce(p_name, ''))) < 3 then raise exception 'Enter the investor''s full name'; end if;
  if p_share_pct is null or p_share_pct <= 0 or p_share_pct >= 100 then raise exception 'The investor''s share of profit must be between 1 and 99 percent'; end if;
  select id into v_profile from public.profiles where phone = p_phone;
  if p_id is null then
    insert into public.investors (full_name, phone, profile_id, profit_share_pct, agreement_ref, created_by)
    values (trim(p_name), p_phone, v_profile, p_share_pct, nullif(trim(coalesce(p_agreement_ref, '')), ''), auth.uid()) returning id into v_id;
  else
    update public.investors set full_name = trim(p_name), profit_share_pct = p_share_pct, agreement_ref = nullif(trim(coalesce(p_agreement_ref, '')), ''),
      profile_id = coalesce(profile_id, v_profile)
    where id = p_id returning id into v_id;
    if v_id is null then raise exception 'Investor not found'; end if;
  end if;
  -- An existing plain member with no orders becomes an investor account; staff keep their role.
  update public.profiles p set role = 'investor', status = 'active', full_name = coalesce(p.full_name, trim(p_name))
  where p.id = v_profile and p.role::text = 'member' and not exists (select 1 from public.stock_requests r where r.member_id = p.id);
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'investor.saved', 'investor', v_id::text, jsonb_build_object('name', trim(p_name), 'phone', p_phone, 'share_pct', p_share_pct));
  return v_id;
end;
$$;

create or replace function public.record_investor_money(p_investor uuid, p_kind text, p_amount_minor bigint, p_reference text, p_date date)
returns uuid language plpgsql security definer set search_path = '' as $$
declare i public.investors; v_id uuid; v_lines jsonb; v_today date := public.nairobi_today(); v_owed bigint;
begin
  if not public.is_admin() then raise exception 'Only admins can record investor money'; end if;
  select * into i from public.investors where id = p_investor for update;
  if i.id is null then raise exception 'Investor not found'; end if;
  if i.profile_id = auth.uid() and not public.is_owner() then raise exception 'This is your own investment, so another admin must record it'; end if;
  if p_kind not in ('capital_in', 'capital_out', 'profit_paid') then raise exception 'Choose money in, capital returned or profit paid'; end if;
  if p_amount_minor is null or p_amount_minor <= 0 or p_amount_minor % 100 <> 0 then raise exception 'Enter the amount in whole shillings'; end if;
  if length(trim(coalesce(p_reference, ''))) < 4 then raise exception 'Enter the bank or M-Pesa reference'; end if;
  if p_date is null or p_date > v_today then raise exception 'The date cannot be in the future'; end if;
  if p_kind = 'capital_in' and i.status <> 'active' then raise exception 'This investor is closed'; end if;
  if p_kind = 'capital_out' and p_amount_minor > public.investor_capital_minor(i.id, v_today + 1) then
    raise exception 'That is more than the investor''s capital'; end if;
  if p_kind = 'profit_paid' then
    v_owed := coalesce((select sum(profit_minor) from public.investor_allocations where investor_id = i.id), 0)
            - coalesce((select sum(amount_minor) from public.investor_movements where investor_id = i.id and kind = 'profit_paid'), 0);
    if p_amount_minor > v_owed then raise exception 'Only KSh % of profit is owed to this investor', to_char(v_owed / 100.0, 'FM999,999,990.00'); end if;
  end if;
  insert into public.investor_movements (investor_id, kind, amount_minor, reference, happened_on, recorded_by)
  values (i.id, p_kind, p_amount_minor, upper(trim(p_reference)), p_date, auth.uid()) returning id into v_id;
  v_lines := case p_kind
    when 'capital_in' then jsonb_build_array(jsonb_build_object('account_code', '1100', 'debit_minor', p_amount_minor), jsonb_build_object('account_code', '2600', 'credit_minor', p_amount_minor))
    when 'capital_out' then jsonb_build_array(jsonb_build_object('account_code', '2600', 'debit_minor', p_amount_minor), jsonb_build_object('account_code', '1100', 'credit_minor', p_amount_minor))
    else jsonb_build_array(jsonb_build_object('account_code', '2610', 'debit_minor', p_amount_minor), jsonb_build_object('account_code', '1100', 'credit_minor', p_amount_minor)) end;
  perform public.post_journal_entry('investor_' || p_kind, v_id::text,
    i.full_name || ': ' || case p_kind when 'capital_in' then 'capital in' when 'capital_out' then 'capital returned' else 'profit paid' end || ' ' || upper(trim(p_reference)), v_lines);
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'investor.' || p_kind, 'investor', i.id::text, jsonb_build_object('amount_minor', p_amount_minor, 'reference', p_reference, 'date', p_date));
  return v_id;
end;
$$;

-- Close a finished month: each investor's share of the book at month end, times the stock profit earned
-- that month and their ratio; write-offs that month come off their capital in the same share.
create or replace function public.allocate_investor_profit(p_month date) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_start date := date_trunc('month', p_month)::date;
  v_next date := (date_trunc('month', p_month) + interval '1 month')::date;
  v_book bigint; v_pool bigint := 0; v_profit bigint; v_loss bigint; v_base bigint;
  x record; v_portion numeric; v_share bigint; v_lost bigint; v_cap bigint; out jsonb := '[]'::jsonb; v_lines jsonb;
begin
  if not public.is_admin() then raise exception 'Only admins can share out investor profit'; end if;
  if v_next > date_trunc('month', public.nairobi_today())::date then raise exception 'A month can be shared out only after it ends'; end if;
  if exists (select 1 from public.investor_allocations where period = v_start) then raise exception 'This month has already been shared out'; end if;
  v_book := public.investor_book_minor(v_next);
  select coalesce(sum(l.credit_minor - l.debit_minor) filter (where a.code = '4000'), 0), coalesce(sum(l.debit_minor - l.credit_minor) filter (where a.code = '5200'), 0)
  into v_profit, v_loss
  from public.journal_lines l join public.journal_entries e on e.id = l.entry_id join public.ledger_accounts a on a.id = l.account_id
  where a.code in ('4000', '5200') and (e.posted_at at time zone 'Africa/Nairobi')::date >= v_start and (e.posted_at at time zone 'Africa/Nairobi')::date < v_next;
  select coalesce(sum(greatest(public.investor_capital_minor(id, v_next), 0)), 0) into v_pool from public.investors where status = 'active';
  v_base := greatest(v_book, v_pool);
  for x in select id, full_name, profit_share_pct, greatest(public.investor_capital_minor(id, v_next), 0) as cap from public.investors where status = 'active' order by created_at loop
    v_cap := x.cap;
    continue when v_cap <= 0;
    v_portion := case when v_base > 0 then v_cap::numeric / v_base else 0 end;
    v_share := round(greatest(v_profit, 0) * v_portion * x.profit_share_pct / 100);
    v_lost := least(round(greatest(v_loss, 0) * v_portion), v_cap);
    insert into public.investor_allocations (investor_id, period, capital_minor, pool_capital_minor, book_minor, portion, pool_profit_minor, profit_minor, loss_minor, created_by)
    values (x.id, v_start, v_cap, v_pool, v_book, round(v_portion, 6), v_profit, v_share, v_lost, auth.uid());
    v_lines := '[]'::jsonb;
    if v_share > 0 then v_lines := v_lines || jsonb_build_array(jsonb_build_object('account_code', '5400', 'debit_minor', v_share), jsonb_build_object('account_code', '2610', 'credit_minor', v_share)); end if;
    if v_lost > 0 then v_lines := v_lines || jsonb_build_array(jsonb_build_object('account_code', '2600', 'debit_minor', v_lost), jsonb_build_object('account_code', '4190', 'credit_minor', v_lost)); end if;
    if jsonb_array_length(v_lines) > 0 then
      perform public.post_journal_entry('investor_allocation', x.id::text || ':' || v_start, x.full_name || ': share of ' || to_char(v_start, 'Mon YYYY') || ' stock profit', v_lines);
    end if;
    out := out || jsonb_build_array(jsonb_build_object('name', x.full_name, 'capital_minor', v_cap, 'portion', round(v_portion, 6), 'profit_minor', v_share, 'loss_minor', v_lost));
  end loop;
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'investor.profit_shared', 'month', v_start::text, jsonb_build_object('book_minor', v_book, 'pool_minor', v_pool, 'profit_minor', v_profit, 'loss_minor', v_loss));
  return jsonb_build_object('month', v_start, 'book_minor', v_book, 'pool_minor', v_pool, 'profit_minor', v_profit, 'loss_minor', v_loss, 'investors', out);
end;
$$;

-- What an investor sees (their own account), or an admin (the pool, or any investor's account).
create or replace function public.investor_view(p_investor uuid default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_today date := public.nairobi_today();
  v_inv public.investors;
  v_book bigint; v_pool bigint;
  portfolio jsonb; risk jsonb; vintages jsonb; account jsonb := null; pool jsonb;
begin
  if public.is_admin() then
    if p_investor is not null then select * into v_inv from public.investors where id = p_investor; end if;
  elsif public.is_investor() then
    select * into v_inv from public.investors where profile_id = auth.uid() and status = 'active' limit 1;
  else
    raise exception 'Investors and admins only';
  end if;

  drop table if exists t_iv, t_ivi;
  create temp table t_ivi on commit drop as
    select t.*, (t.paid_at at time zone 'Africa/Nairobi')::date as paid_day from public.instalment_timing() t;
  create temp table t_iv on commit drop as
    select r.id, r.member_id, to_char((r.supplier_paid_at at time zone 'Africa/Nairobi')::date, 'YYYY-MM') as vintage,
      r.cost_minor, r.sale_price_minor, r.paid_minor, r.status::text as status, coalesce(r.written_off_minor, 0) as written_off_minor,
      case when r.status::text in ('supplier_paid', 'delivered') then r.sale_price_minor - r.paid_minor else 0 end as outstanding,
      coalesce((select v_today - min(i.due_date) from t_ivi i where i.request_id = r.id and i.paid_minor < i.amount_minor and i.due_date < v_today
        and r.status::text in ('supplier_paid', 'delivered')), 0) as days_late,
      (select min(i.due_date) from t_ivi i where i.request_id = r.id) as first_due,
      exists (select 1 from t_ivi i where i.request_id = r.id and coalesce(i.paid_day, v_today) - i.due_date > 30) as ever_late30
    from public.stock_requests r
    where r.supplier_paid_at is not null and r.status::text in ('supplier_paid', 'delivered', 'completed', 'written_off');

  select jsonb_build_object(
    'orders', count(*), 'members', count(distinct member_id),
    'repeat_members', (select count(*) from (select member_id from t_iv group by member_id having count(*) > 1) s),
    'disbursed_minor', coalesce(sum(cost_minor), 0), 'financed_minor', coalesce(sum(sale_price_minor), 0),
    'repaid_minor', coalesce(sum(paid_minor), 0), 'outstanding_minor', coalesce(sum(outstanding), 0),
    'avg_order_minor', coalesce(round(avg(cost_minor)), 0),
    'open_orders', count(*) filter (where outstanding > 0), 'completed_orders', count(*) filter (where status = 'completed'))
  into portfolio from t_iv;

  select jsonb_build_object(
    'due_n', (select count(*) from t_ivi where due_date < v_today),
    'on_time_n', (select count(*) from t_ivi where due_date < v_today and paid_day <= due_date),
    'due_minor', (select coalesce(sum(amount_minor), 0) from t_ivi where due_date < v_today),
    'paid_of_due_minor', (select coalesce(sum(least(paid_minor, amount_minor)), 0) from t_ivi where due_date < v_today),
    'par1_minor', coalesce(sum(outstanding) filter (where days_late >= 1), 0),
    'par7_minor', coalesce(sum(outstanding) filter (where days_late > 7), 0),
    'par30_minor', coalesce(sum(outstanding) filter (where days_late > 30), 0),
    'seasoned_orders', count(*) filter (where first_due < v_today - 30),
    'seasoned_financed_minor', coalesce(sum(sale_price_minor) filter (where first_due < v_today - 30), 0),
    'defaulted_orders', count(*) filter (where first_due < v_today - 30 and (ever_late30 or status = 'written_off')),
    'defaulted_financed_minor', coalesce(sum(sale_price_minor) filter (where first_due < v_today - 30 and (ever_late30 or status = 'written_off')), 0),
    'recovered_orders', count(*) filter (where ever_late30 and status = 'completed'),
    'written_off_orders', count(*) filter (where status = 'written_off'),
    'written_off_minor', coalesce(sum(written_off_minor), 0),
    'financed_minor', coalesce(sum(sale_price_minor), 0),
    'first_default_date', (select min(first_due) + 31 from t_iv),
    'default_days', 30)
  into risk from t_iv;

  select coalesce(jsonb_agg(jsonb_build_object(
      'month', vintage, 'orders', n, 'disbursed_minor', disbursed, 'financed_minor', financed, 'repaid_minor', repaid,
      'outstanding_minor', outstanding, 'late30_orders', late30, 'defaulted_minor', defaulted, 'written_off_minor', written_off) order by vintage), '[]'::jsonb)
  into vintages from (
    select vintage, count(*) n, sum(cost_minor) disbursed, sum(sale_price_minor) financed, sum(paid_minor) repaid, sum(outstanding) outstanding,
      count(*) filter (where ever_late30 or status = 'written_off') late30,
      coalesce(sum(outstanding + written_off_minor) filter (where ever_late30 or status = 'written_off'), 0) defaulted,
      sum(written_off_minor) written_off
    from t_iv group by vintage) s;

  v_book := public.investor_book_minor(v_today + 1);
  select coalesce(sum(greatest(public.investor_capital_minor(id, v_today + 1), 0)), 0) into v_pool from public.investors where status = 'active';
  pool := jsonb_build_object('investors', (select count(*) from public.investors where status = 'active'),
    'capital_minor', v_pool, 'book_minor', v_book, 'deployed_minor', least(v_pool, v_book), 'idle_minor', greatest(v_pool - v_book, 0));

  if v_inv.id is not null then
    account := jsonb_build_object(
      'id', v_inv.id, 'name', v_inv.full_name, 'phone', v_inv.phone, 'profit_share_pct', v_inv.profit_share_pct, 'agreement_ref', v_inv.agreement_ref, 'status', v_inv.status,
      'since', (select min(happened_on) from public.investor_movements where investor_id = v_inv.id),
      'capital_in_minor', (select coalesce(sum(amount_minor), 0) from public.investor_movements where investor_id = v_inv.id and kind = 'capital_in'),
      'capital_out_minor', (select coalesce(sum(amount_minor), 0) from public.investor_movements where investor_id = v_inv.id and kind = 'capital_out'),
      'losses_minor', (select coalesce(sum(loss_minor), 0) from public.investor_allocations where investor_id = v_inv.id),
      'capital_minor', public.investor_capital_minor(v_inv.id, v_today + 1),
      'profit_minor', (select coalesce(sum(profit_minor), 0) from public.investor_allocations where investor_id = v_inv.id),
      'profit_paid_minor', (select coalesce(sum(amount_minor), 0) from public.investor_movements where investor_id = v_inv.id and kind = 'profit_paid'),
      'portion_now', case when greatest(v_book, v_pool) > 0 then round(greatest(public.investor_capital_minor(v_inv.id, v_today + 1), 0)::numeric / greatest(v_book, v_pool), 6) else 0 end,
      'annual_return_pct', (select case when count(*) > 0 and avg(capital_minor) > 0 then round(sum(profit_minor)::numeric / avg(capital_minor) * 12 / count(*) * 100, 1) end
        from public.investor_allocations where investor_id = v_inv.id),
      'allocations', coalesce((select jsonb_agg(jsonb_build_object('period', period, 'capital_minor', capital_minor, 'book_minor', book_minor, 'portion', portion,
          'pool_profit_minor', pool_profit_minor, 'profit_minor', profit_minor, 'loss_minor', loss_minor) order by period desc)
        from public.investor_allocations where investor_id = v_inv.id), '[]'::jsonb),
      'movements', coalesce((select jsonb_agg(jsonb_build_object('date', happened_on, 'kind', kind, 'amount_minor', amount_minor, 'reference', reference) order by happened_on desc, created_at desc)
        from public.investor_movements where investor_id = v_inv.id), '[]'::jsonb));
  end if;

  return jsonb_build_object('as_of', v_today, 'admin', public.is_admin(), 'pool', pool, 'portfolio', portfolio, 'risk', risk, 'vintages', vintages, 'account', account,
    'investors', case when public.is_admin() then coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', full_name, 'phone', phone, 'profit_share_pct', profit_share_pct,
      'status', status, 'signed_in', profile_id is not null, 'capital_minor', public.investor_capital_minor(id, v_today + 1)) order by created_at) from public.investors), '[]'::jsonb) end,
    'months_to_share', case when public.is_admin() then coalesce((select jsonb_agg(to_char(m, 'YYYY-MM') order by m) from generate_series(
        coalesce((select date_trunc('month', min(happened_on)) from public.investor_movements), date_trunc('month', v_today)),
        date_trunc('month', v_today) - interval '1 month', interval '1 month') m
      where not exists (select 1 from public.investor_allocations a where a.period = m::date)), '[]'::jsonb) end);
end;
$$;

revoke all on function public.investor_role_from_list(), public.investor_link_profile() from public, anon, authenticated;
revoke all on function public.is_investor(), public.save_investor(uuid, text, text, numeric, text), public.record_investor_money(uuid, text, bigint, text, date),
  public.allocate_investor_profit(date), public.investor_view(uuid), public.investor_book_minor(date), public.investor_capital_minor(uuid, date) from public, anon;
grant execute on function public.is_investor(), public.save_investor(uuid, text, text, numeric, text), public.record_investor_money(uuid, text, bigint, text, date),
  public.allocate_investor_profit(date), public.investor_view(uuid) to authenticated;
