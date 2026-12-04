-- Savings, the Shariah way:
-- 1. A member can pay an order's upfront (deposit and processing fee) from her own savings. She taps it herself.
-- 2. New agreements carry a savings pledge (rahn). For an order signed with it: when a weekly payment is 7 days
--    late Pesara sends a warning SMS; if it is still unpaid 7 days after the warning, Pesara takes from her savings
--    only the amount overdue, never more, with no charge added. Whatever is left stays hers.

-- ---------- 1. upfront from savings: the member's own choice
create or replace function public.pay_upfront_from_savings(p_fee uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  f public.member_fees;
  pos jsonb;
  v_free bigint;
  v_lines jsonb;
  v_ref text;
  v_phone text;
begin
  select * into f from public.member_fees where id = p_fee for update;
  if f.id is null or f.kind <> 'upfront' or f.status <> 'due' then raise exception 'This upfront payment is not waiting'; end if;
  if f.member_id is distinct from auth.uid() then raise exception 'Only the member can choose to pay from her savings'; end if;
  if exists (select 1 from public.payment_claims where fee_id = p_fee and status = 'pending') then
    raise exception 'An M-Pesa payment for this is already waiting to be checked';
  end if;
  pos := public.savings_position(f.member_id);
  v_free := (pos->>'balance_minor')::bigint - (pos->>'pending_withdrawal_minor')::bigint;
  if f.amount_minor > v_free then
    raise exception 'Your savings are KSh %, not enough for the KSh % upfront', to_char(greatest(v_free, 0) / 100, 'FM999,999,999'),
      to_char(f.amount_minor / 100, 'FM999,999,999');
  end if;
  v_ref := 'SAV' || upper(substr(replace(f.id::text, '-', ''), 1, 7));
  select jsonb_build_array(jsonb_build_object('account_code', '2300', 'debit_minor', f.amount_minor))
         || jsonb_agg(jsonb_build_object('account_code', b->>'account_code', 'credit_minor', (b->>'amount_minor')::bigint))
    into v_lines from jsonb_array_elements(f.breakdown) b;
  perform public.post_journal_internal('fee_payment', f.id::text, 'Upfront paid from savings ' || v_ref, v_lines);
  insert into public.savings_deposits (member_id, amount_minor, reference, kind, recorded_by)
  values (f.member_id, -f.amount_minor, v_ref, 'upfront', auth.uid());
  update public.member_fees set status = 'paid', method = 'savings', reference = v_ref, paid_at = now() where id = f.id;
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'fee.paid_from_savings', 'member_fee', f.id::text, jsonb_build_object('amount_minor', f.amount_minor));
  select phone into v_phone from public.profiles where id = f.member_id;
  insert into public.sms_outbox (phone, message, source_type, source_id)
  values (v_phone, 'Pesara: you paid ' || public.ksh(f.amount_minor) || ' upfront (deposit and fee) from your savings. Savings left: '
    || public.ksh((pos->>'balance_minor')::bigint - f.amount_minor) || '.', 'upfront_from_savings', f.id::text);
end $$;
revoke all on function public.pay_upfront_from_savings(uuid) from public, anon;
grant execute on function public.pay_upfront_from_savings(uuid) to authenticated;

-- ---------- 2. the pledge clause in every active agreement (new versions; signed agreements keep their text)
do $do$
declare
  t record;
  v_who text;
  v_clause text;
  v_sw text := E'\nAkiba yako iliyo Pesara ni dhamana ya bei hii. Ukichelewa siku 7, utapata SMS ya onyo. Usipolipa ndani ya siku 7 baada ya onyo, Pesara itachukua kutoka kwa akiba yako kiasi kilichochelewa tu, bila nyongeza yoyote. Akiba inayobaki ni yako.';
  v_body text;
  v_version text;
begin
  for t in select * from public.contract_templates where kind = 'murabaha' and active and position('SAVINGS AS SECURITY' in body) = 0 loop
    v_who := case when position('The Rider signs' in t.body) > 0 then 'Rider' when position('The Parent signs' in t.body) > 0 then 'Parent' else 'Buyer' end;
    v_clause := 'SAVINGS AS SECURITY (RAHN)' || E'\n'
      || 'The ' || v_who || ' pledges any savings they hold with Pesara as security for this price. If a weekly payment is 7 days late, '
      || 'Pesara will send an SMS warning. If it is still unpaid 7 days after that warning, Pesara may take from those savings only '
      || 'the amount that is overdue, never more, and will tell the ' || v_who || ' by SMS what was taken and what savings are left. '
      || 'No charge or profit is added. Savings above what is overdue stay the ' || v_who || '''s, and this pledge ends when the price is fully paid.'
      || E'\n\n';
    if position('KWA UFUPI' in t.body) = 0 then raise exception 'Template % has no summary', t.version; end if;
    v_body := replace(t.body, 'KWA UFUPI', v_clause || 'KWA UFUPI');
    v_body := v_body || v_sw;
    v_version := regexp_replace(t.version, '-v([0-9]+)$', '') || '-v' || (coalesce(substring(t.version from '-v([0-9]+)$')::int, 1) + 1);
    update public.contract_templates set active = false where version = t.version;
    insert into public.contract_templates (kind, product_code, version, body, active)
    values (t.kind, t.product_code, v_version, v_body, true);
  end loop;
end $do$;

-- An order is pledged when its signed agreement carries the clause.
create or replace function public.order_savings_pledged(p_request uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.contracts c where c.request_id = p_request and c.kind = 'murabaha'
                 and c.status = 'signed' and position('SAVINGS AS SECURITY' in c.body) > 0)
$$;
revoke all on function public.order_savings_pledged(uuid) from public, anon;
grant execute on function public.order_savings_pledged(uuid) to authenticated;

-- ---------- 3. warn, then take only what is overdue
create table if not exists public.savings_pledge_notices (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.stock_requests (id),
  warned_at timestamptz not null default now(),
  overdue_minor bigint not null,
  taken_at timestamptz,
  taken_minor bigint,
  closed_at timestamptz
);
create unique index if not exists savings_pledge_notices_open on public.savings_pledge_notices (request_id)
  where taken_at is null and closed_at is null;
alter table public.savings_pledge_notices enable row level security;
drop policy if exists "staff read pledge notices" on public.savings_pledge_notices;
create policy "staff read pledge notices" on public.savings_pledge_notices for select to authenticated using (public.is_staff());
revoke insert, update, delete on public.savings_pledge_notices from anon, authenticated;

create or replace function public.run_savings_pledges()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  r record;
  n public.savings_pledge_notices;
  pos jsonb;
  v_free bigint;
  v_overdue bigint;
  v_oldest date;
  v_amt bigint;
  v_ref text;
  v_phone text;
  v_warned int := 0;
  v_taken int := 0;
begin
  if auth.uid() is not null and not public.is_admin() then raise exception 'Admins only'; end if;
  for r in select s.* from public.stock_requests s
            where s.status::text in ('supplier_paid', 'delivered') and public.order_savings_pledged(s.id) loop
    select coalesce(sum(i.amount_minor - i.paid_minor), 0), min(i.due_date) into v_overdue, v_oldest
      from public.stock_instalments i
     where i.request_id = r.id and i.paid_minor < i.amount_minor and i.due_date < public.nairobi_today();
    select * into n from public.savings_pledge_notices x where x.request_id = r.id and x.taken_at is null and x.closed_at is null;
    if v_overdue = 0 then
      if n.id is not null then update public.savings_pledge_notices set closed_at = now() where id = n.id; end if;
      continue;
    end if;
    pos := public.savings_position(r.member_id);
    v_free := (pos->>'balance_minor')::bigint - (pos->>'pending_withdrawal_minor')::bigint;
    if v_free <= 0 then continue; end if;
    select phone into v_phone from public.profiles where id = r.member_id;

    if n.id is null then
      if v_oldest > public.nairobi_today() - 7 then continue; end if;
      insert into public.savings_pledge_notices (request_id, overdue_minor) values (r.id, v_overdue);
      insert into public.sms_outbox (phone, message, source_type, source_id)
      values (v_phone, 'Pesara ' || r.ref || ': ' || public.ksh(v_overdue) || ' is late. Please pay within 7 days. '
        || 'If not, as your agreement says, Pesara will take ' || public.ksh(least(v_overdue, v_free))
        || ' from your savings. Nothing extra is added.', 'savings_pledge_warning', r.id::text);
      v_warned := v_warned + 1;
    elsif n.warned_at <= now() - interval '7 days' then
      v_amt := least(v_free, v_overdue, r.sale_price_minor - r.paid_minor);
      v_amt := v_amt - v_amt % 100;
      if v_amt <= 0 then continue; end if;
      v_ref := 'SAVD' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
      perform public.record_stock_payment(r.id, v_amt, v_ref, 'savings');
      insert into public.savings_deposits (member_id, amount_minor, reference, kind, recorded_by)
      values (r.member_id, -v_amt, v_ref, 'applied_to_debt', null);
      update public.savings_pledge_notices set taken_at = now(), taken_minor = v_amt where id = n.id;
      insert into public.audit_log (actor_id, action, target_type, target_id, details)
      values (null, 'savings.applied_to_debt', 'stock_request', r.id::text, jsonb_build_object('amount_minor', v_amt, 'ref', v_ref));
      insert into public.sms_outbox (phone, message, source_type, source_id)
      values (v_phone, 'Pesara ' || r.ref || ': ' || public.ksh(v_amt) || ' was taken from your savings for the late payment, '
        || 'as your agreement says. Savings left: ' || public.ksh((pos->>'balance_minor')::bigint - v_amt) || '. No charge was added.',
        'savings_applied', r.id::text);
      v_taken := v_taken + 1;
    end if;
  end loop;
  return jsonb_build_object('warned', v_warned, 'taken', v_taken);
end $$;
revoke all on function public.run_savings_pledges() from public, anon, authenticated;

-- Finance no longer applies savings by hand: the agreed steps above do it.
create or replace function public.apply_savings_to_debt(p_request uuid)
returns bigint language plpgsql security definer set search_path = '' as $$
begin
  raise exception 'Savings cover late payments only for orders signed with the savings pledge, after a warning SMS. The app does this each morning';
end $$;

-- Every morning at 09:20 Nairobi, after the payment reminders.
do $do$ begin
  if exists (select 1 from pg_namespace where nspname = 'cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'pesara-savings-pledges';
    perform cron.schedule('pesara-savings-pledges', '20 6 * * *', 'select public.run_savings_pledges()');
  end if;
end $do$;
