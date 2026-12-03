-- Finance end to end: KCB statement matching, book corrections, payments with no member yet, month-end close.
-- All of it admin-only (finance). The ledger stays append-only: every fix is a new, balanced entry.

-- ---------------------------------------------------------------- 1. KCB statement
create table if not exists public.bank_statement_lines (
  id bigint generated always as identity primary key,
  account text not null default 'kcb' check (account = 'kcb'),
  txn_date date not null,
  description text not null check (length(description) <= 500),
  ref text check (ref is null or length(ref) <= 80),
  money_in_minor bigint not null default 0 check (money_in_minor >= 0),
  money_out_minor bigint not null default 0 check (money_out_minor >= 0),
  balance_minor bigint,
  line_key text not null unique,
  status text not null default 'unmatched' check (status in ('unmatched', 'matched', 'posted', 'ignored')),
  entry_id uuid references public.journal_entries (id),
  note text check (note is null or length(note) <= 300),
  imported_by uuid references public.profiles (id),
  imported_at timestamptz not null default now(),
  resolved_by uuid references public.profiles (id),
  resolved_at timestamptz,
  check ((money_in_minor > 0) <> (money_out_minor > 0))
);
create index if not exists bank_statement_lines_date_idx on public.bank_statement_lines (txn_date);
create index if not exists bank_statement_lines_status_idx on public.bank_statement_lines (status);

create table if not exists public.bank_line_matches (
  statement_line_id bigint not null references public.bank_statement_lines (id),
  journal_line_id bigint not null unique references public.journal_lines (id),
  primary key (statement_line_id, journal_line_id)
);

alter table public.bank_statement_lines enable row level security;
alter table public.bank_line_matches enable row level security;
drop policy if exists bank_statement_admin_read on public.bank_statement_lines;
create policy bank_statement_admin_read on public.bank_statement_lines for select to authenticated using (public.is_admin());
drop policy if exists bank_matches_admin_read on public.bank_line_matches;
create policy bank_matches_admin_read on public.bank_line_matches for select to authenticated using (public.is_admin());
revoke insert, update, delete on public.bank_statement_lines, public.bank_line_matches from anon, authenticated;

-- Codes on a statement line: M-Pesa codes (UL3QJ4VAWW) and bank refs (BAFKAFCBBVCF16): letters and digits, 10+ long.
create or replace function public.statement_tokens(p text) returns text[]
language sql immutable set search_path to '' as $$
  select coalesce(array_agg(distinct m[1]), '{}') from regexp_matches(upper(coalesce(p, '')), '([A-Z0-9]{10,})', 'g') m
  where m[1] ~ '[A-Z]' and m[1] ~ '[0-9]';
$$;

-- Match unmatched statement lines to KCB (1100) ledger lines. First by code (one M-Pesa payment can be booked
-- as several entries, e.g. registration + upfront, so the lines carrying the code must add up to the amount);
-- then by amount and date (within 3 days) when exactly one ledger line fits.
create or replace function public.match_bank_statement() returns int
language plpgsql security definer set search_path to '' as $$
declare
  s record; v_bank uuid; v_ids bigint[]; v_sum bigint; v_n int := 0; v_tok text[];
begin
  if auth.uid() is not null and not public.is_admin() then raise exception 'Finance only'; end if;
  select id into v_bank from public.ledger_accounts where code = '1100' and owner_id is null;
  for s in select * from public.bank_statement_lines where status = 'unmatched' order by txn_date, id loop
    v_tok := public.statement_tokens(s.description || ' ' || coalesce(s.ref, ''));
    v_ids := null;
    if array_length(v_tok, 1) > 0 then
      select array_agg(l.id), sum(case when s.money_in_minor > 0 then l.debit_minor else l.credit_minor end)
        into v_ids, v_sum
      from public.journal_lines l join public.journal_entries e on e.id = l.entry_id
      where l.account_id = v_bank
        and not exists (select 1 from public.bank_line_matches m where m.journal_line_id = l.id)
        and (case when s.money_in_minor > 0 then l.debit_minor else l.credit_minor end) > 0
        and (exists (select 1 from unnest(v_tok) t where upper(coalesce(e.memo, '')) like '%' || t || '%' or upper(e.source_id) like '%' || t || '%')
             or (e.source_type = 'stock_supplier_payment' and exists (select 1 from public.stock_requests r
                   where r.id::text = e.source_id and upper(coalesce(r.supplier_payment_ref, '')) = any (v_tok))));
      if v_ids is null or v_sum <> greatest(s.money_in_minor, s.money_out_minor) then v_ids := null; end if;
    end if;
    if v_ids is null then
      select array_agg(x.id) into v_ids from (
        select l.id from public.journal_lines l join public.journal_entries e on e.id = l.entry_id
        where l.account_id = v_bank
          and not exists (select 1 from public.bank_line_matches m where m.journal_line_id = l.id)
          and (case when s.money_in_minor > 0 then l.debit_minor else l.credit_minor end) = greatest(s.money_in_minor, s.money_out_minor)
          and abs((e.posted_at at time zone 'Africa/Nairobi')::date - s.txn_date) <= 3
          -- A code on either side that does not agree means it is not the same money.
          and (coalesce(array_length(v_tok, 1), 0) = 0 or coalesce(array_length(public.statement_tokens(e.memo), 1), 0) = 0)
      ) x having count(*) = 1;
    end if;
    if v_ids is not null then
      insert into public.bank_line_matches (statement_line_id, journal_line_id) select s.id, unnest(v_ids);
      update public.bank_statement_lines set status = 'matched' where id = s.id;
      v_n := v_n + 1;
    end if;
  end loop;
  return v_n;
end $$;
revoke all on function public.match_bank_statement() from public, anon;
grant execute on function public.match_bank_statement() to authenticated;

-- p_lines: [{"date": "2026-12-03", "description": "...", "ref": "...", "in_minor": 0, "out_minor": 385000, "balance_minor": 123400}, ...]
create or replace function public.import_bank_statement(p_lines jsonb) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare x jsonb; v_added int := 0; v_dup int := 0; v_bad int := 0; v_in bigint; v_out bigint; v_date date; v_desc text; v_key text;
begin
  if not public.is_admin() then raise exception 'Finance only'; end if;
  if jsonb_typeof(coalesce(p_lines, 'null'::jsonb)) <> 'array' or jsonb_array_length(p_lines) = 0 then raise exception 'No statement lines found'; end if;
  if jsonb_array_length(p_lines) > 2000 then raise exception 'Up to 2,000 lines at a time'; end if;
  for x in select * from jsonb_array_elements(p_lines) loop
    begin
      v_date := (x->>'date')::date;
      v_in := coalesce(nullif(x->>'in_minor', '')::bigint, 0);
      v_out := coalesce(nullif(x->>'out_minor', '')::bigint, 0);
      v_desc := left(trim(coalesce(x->>'description', '')), 500);
    exception when others then v_bad := v_bad + 1; continue;
    end;
    if v_date is null or v_date > public.nairobi_today() + 1 or ((v_in > 0) = (v_out > 0)) or v_in < 0 or v_out < 0 then v_bad := v_bad + 1; continue; end if;
    v_key := md5(concat_ws('|', v_date, upper(v_desc), upper(coalesce(x->>'ref', '')), v_in, v_out, coalesce(x->>'balance_minor', '')));
    insert into public.bank_statement_lines (txn_date, description, ref, money_in_minor, money_out_minor, balance_minor, line_key, imported_by)
    values (v_date, coalesce(nullif(v_desc, ''), '(no description)'), nullif(left(trim(coalesce(x->>'ref', '')), 80), ''), v_in, v_out,
            nullif(x->>'balance_minor', '')::bigint, v_key, auth.uid())
    on conflict (line_key) do nothing;
    if found then v_added := v_added + 1; else v_dup := v_dup + 1; end if;
  end loop;
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'bank.statement_import', 'bank_statement', 'kcb', jsonb_build_object('added', v_added, 'duplicates', v_dup, 'skipped', v_bad));
  return jsonb_build_object('added', v_added, 'already_had', v_dup, 'skipped', v_bad, 'matched', public.match_bank_statement());
end $$;
revoke all on function public.import_bank_statement(jsonb) from public, anon;
grant execute on function public.import_bank_statement(jsonb) to authenticated;

-- Book balance of an account at the end of a day (company accounts only).
create or replace function public.book_balance(p_code text, p_on date) returns bigint
language sql stable security definer set search_path to '' as $$
  select coalesce(sum(l.debit_minor - l.credit_minor), 0)
  from public.journal_lines l join public.ledger_accounts a on a.id = l.account_id join public.journal_entries e on e.id = l.entry_id
  where a.code = p_code and a.owner_id is null and (e.posted_at at time zone 'Africa/Nairobi')::date <= p_on;
$$;
revoke all on function public.book_balance(text, date) from public, anon, authenticated;

create or replace function public.bank_reconciliation(p_from date default null, p_to date default null) returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare v_from date; v_to date; v_bank uuid; v_last record;
begin
  if not public.is_admin() then raise exception 'Finance only'; end if;
  select id into v_bank from public.ledger_accounts where code = '1100' and owner_id is null;
  v_from := coalesce(p_from, (select min(txn_date) from public.bank_statement_lines), public.nairobi_today() - 30);
  v_to := coalesce(p_to, (select max(txn_date) from public.bank_statement_lines), public.nairobi_today());
  select * into v_last from public.bank_statement_lines where txn_date <= v_to and balance_minor is not null order by txn_date desc, id desc limit 1;
  return jsonb_build_object(
    'from', v_from, 'to', v_to,
    'statement_balance_minor', v_last.balance_minor, 'statement_balance_date', v_last.txn_date,
    'book_balance_minor', public.book_balance('1100', coalesce(v_last.txn_date, v_to)),
    'counts', (select jsonb_object_agg(status, n) from (select status, count(*) n from public.bank_statement_lines where txn_date between v_from and v_to group by status) c),
    'to_sort', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'date', s.txn_date, 'description', s.description, 'ref', s.ref,
        'in_minor', s.money_in_minor, 'out_minor', s.money_out_minor) order by s.txn_date, s.id)
      from public.bank_statement_lines s where s.status = 'unmatched' and s.txn_date between v_from and v_to), '[]'::jsonb),
    'books_only', coalesce((select jsonb_agg(jsonb_build_object('line_id', l.id, 'date', (e.posted_at at time zone 'Africa/Nairobi')::date, 'memo', e.memo,
        'in_minor', l.debit_minor, 'out_minor', l.credit_minor) order by e.posted_at)
      from public.journal_lines l join public.journal_entries e on e.id = l.entry_id
      where l.account_id = v_bank and (e.posted_at at time zone 'Africa/Nairobi')::date between v_from and v_to
        and not exists (select 1 from public.bank_line_matches m where m.journal_line_id = l.id)), '[]'::jsonb));
end $$;
revoke all on function public.bank_reconciliation(date, date) from public, anon;
grant execute on function public.bank_reconciliation(date, date) to authenticated;

-- Sort a statement line the app could not match:
--   member_unknown  money in from a member we cannot name yet   -> Dr 1100, Cr 2800 (goes to "No member yet")
--   account         post against a chosen account (bank charge, cost, owner money ...)
--   match           tie it to a ledger line already booked (a books-only line)
--   ignore          leave it out, with a reason
create or replace function public.resolve_statement_line(p_line bigint, p_action text, p_account_code text default null,
  p_journal_line bigint default null, p_note text default null) returns void
language plpgsql security definer set search_path to '' as $$
declare s public.bank_statement_lines; v_amt bigint; v_entry uuid; v_acct public.ledger_accounts; v_bank uuid;
begin
  if not public.is_admin() then raise exception 'Finance only'; end if;
  select * into s from public.bank_statement_lines where id = p_line for update;
  if s.id is null then raise exception 'Statement line not found'; end if;
  if s.status <> 'unmatched' then raise exception 'This line is already sorted'; end if;
  v_amt := greatest(s.money_in_minor, s.money_out_minor);
  select id into v_bank from public.ledger_accounts where code = '1100' and owner_id is null;

  if p_action = 'member_unknown' then
    if s.money_in_minor = 0 then raise exception 'Only money in can be a member payment'; end if;
    v_entry := public.post_journal_entry('bank_statement', s.id::text,
      left('KCB ' || to_char(s.txn_date, 'DD Mon YYYY') || ': ' || s.description || '. Member not yet known', 300),
      jsonb_build_array(jsonb_build_object('account_code', '1100', 'debit_minor', v_amt), jsonb_build_object('account_code', '2800', 'credit_minor', v_amt)));
    update public.bank_statement_lines set status = 'matched', entry_id = v_entry, note = nullif(trim(coalesce(p_note, '')), ''), resolved_by = auth.uid(), resolved_at = now() where id = s.id;
    insert into public.bank_line_matches (statement_line_id, journal_line_id)
      select s.id, l.id from public.journal_lines l where l.entry_id = v_entry and l.account_id = v_bank;
  elsif p_action = 'account' then
    select * into v_acct from public.ledger_accounts where code = p_account_code and owner_id is null;
    if v_acct.id is null or v_acct.code in ('1100', '1200') then raise exception 'Choose an account'; end if;
    if length(trim(coalesce(p_note, ''))) < 3 then raise exception 'Say what it was'; end if;
    v_entry := public.post_journal_entry('bank_statement', s.id::text,
      left('KCB ' || to_char(s.txn_date, 'DD Mon YYYY') || ': ' || trim(p_note) || ' (' || s.description || ')', 300),
      case when s.money_in_minor > 0
        then jsonb_build_array(jsonb_build_object('account_code', '1100', 'debit_minor', v_amt), jsonb_build_object('account_code', v_acct.code, 'credit_minor', v_amt))
        else jsonb_build_array(jsonb_build_object('account_code', v_acct.code, 'debit_minor', v_amt), jsonb_build_object('account_code', '1100', 'credit_minor', v_amt)) end);
    update public.bank_statement_lines set status = 'matched', entry_id = v_entry, note = trim(p_note), resolved_by = auth.uid(), resolved_at = now() where id = s.id;
    insert into public.bank_line_matches (statement_line_id, journal_line_id)
      select s.id, l.id from public.journal_lines l where l.entry_id = v_entry and l.account_id = v_bank;
  elsif p_action = 'match' then
    if not exists (select 1 from public.journal_lines l where l.id = p_journal_line and l.account_id = v_bank
                   and (case when s.money_in_minor > 0 then l.debit_minor else l.credit_minor end) = v_amt) then
      raise exception 'That booking is not the same amount on the same side';
    end if;
    if exists (select 1 from public.bank_line_matches m where m.journal_line_id = p_journal_line) then raise exception 'That booking is already matched'; end if;
    insert into public.bank_line_matches (statement_line_id, journal_line_id) values (s.id, p_journal_line);
    update public.bank_statement_lines set status = 'matched', note = nullif(trim(coalesce(p_note, '')), ''), resolved_by = auth.uid(), resolved_at = now() where id = s.id;
  elsif p_action = 'ignore' then
    if length(trim(coalesce(p_note, ''))) < 5 then raise exception 'Give a reason to leave it out'; end if;
    update public.bank_statement_lines set status = 'ignored', note = trim(p_note), resolved_by = auth.uid(), resolved_at = now() where id = s.id;
  else
    raise exception 'Unknown action';
  end if;
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'bank.statement_' || p_action, 'bank_statement_line', s.id::text,
          jsonb_build_object('amount_minor', v_amt, 'account', p_account_code, 'note', p_note));
end $$;
revoke all on function public.resolve_statement_line(bigint, text, text, bigint, text) from public, anon;
grant execute on function public.resolve_statement_line(bigint, text, text, bigint, text) to authenticated;

-- ---------------------------------------------------------------- 2. Book corrections
-- A balanced entry on company accounts, with a reason. Never on member accounts (those change through payments).
create or replace function public.book_correction(p_memo text, p_lines jsonb) returns uuid
language plpgsql security definer set search_path to '' as $$
declare x jsonb; v_entry uuid;
begin
  if not public.is_admin() then raise exception 'Finance only'; end if;
  if length(trim(coalesce(p_memo, ''))) < 10 then raise exception 'Explain the correction in a sentence'; end if;
  if jsonb_typeof(coalesce(p_lines, 'null'::jsonb)) <> 'array' or jsonb_array_length(p_lines) < 2 or jsonb_array_length(p_lines) > 12 then
    raise exception 'A correction needs 2 to 12 lines';
  end if;
  for x in select * from jsonb_array_elements(p_lines) loop
    if not exists (select 1 from public.ledger_accounts a where a.code = x->>'account_code' and a.owner_id is null and a.code <> '1200') then
      raise exception 'Account % cannot be corrected by hand', x->>'account_code';
    end if;
    if coalesce((x->>'debit_minor')::bigint, 0) < 0 or coalesce((x->>'credit_minor')::bigint, 0) < 0
       or (coalesce((x->>'debit_minor')::bigint, 0) > 0) = (coalesce((x->>'credit_minor')::bigint, 0) > 0) then
      raise exception 'Each line is either money in (debit) or money out (credit)';
    end if;
  end loop;
  v_entry := public.post_journal_entry('manual', gen_random_uuid()::text, left(trim(p_memo), 300), p_lines);
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'ledger.correction', 'journal_entry', v_entry::text, jsonb_build_object('memo', p_memo, 'lines', p_lines));
  return v_entry;
end $$;
revoke all on function public.book_correction(text, jsonb) from public, anon;
grant execute on function public.book_correction(text, jsonb) to authenticated;

create or replace function public.reverse_correction(p_entry uuid, p_reason text) returns uuid
language plpgsql security definer set search_path to '' as $$
declare e public.journal_entries; v_lines jsonb; v_new uuid;
begin
  if not public.is_admin() then raise exception 'Finance only'; end if;
  select * into e from public.journal_entries where id = p_entry;
  if e.id is null or e.source_type <> 'manual' then raise exception 'Only hand corrections can be reversed here'; end if;
  if exists (select 1 from public.journal_entries r where r.source_type = 'manual_reversal' and r.source_id = e.id::text) then raise exception 'Already reversed'; end if;
  if length(trim(coalesce(p_reason, ''))) < 5 then raise exception 'Give a reason'; end if;
  select jsonb_agg(jsonb_build_object('account_code', a.code, 'debit_minor', l.credit_minor, 'credit_minor', l.debit_minor))
    into v_lines from public.journal_lines l join public.ledger_accounts a on a.id = l.account_id where l.entry_id = e.id;
  v_new := public.post_journal_entry('manual_reversal', e.id::text, left('Reverses: ' || e.memo || '. ' || trim(p_reason), 300), v_lines);
  return v_new;
end $$;
revoke all on function public.reverse_correction(uuid, text) from public, anon;
grant execute on function public.reverse_correction(uuid, text) to authenticated;

create or replace function public.recent_corrections() returns jsonb
language sql stable security definer set search_path to '' as $$
  select case when not public.is_admin() then null else coalesce(jsonb_agg(x order by x->>'posted_at' desc), '[]'::jsonb) end from (
    select jsonb_build_object('id', e.id, 'memo', e.memo, 'posted_at', e.posted_at, 'by', p.full_name, 'kind', e.source_type,
      'reversed', exists (select 1 from public.journal_entries r where r.source_type = 'manual_reversal' and r.source_id = e.id::text),
      'lines', (select jsonb_agg(jsonb_build_object('code', a.code, 'name', a.name, 'debit_minor', l.debit_minor, 'credit_minor', l.credit_minor) order by l.id)
                from public.journal_lines l join public.ledger_accounts a on a.id = l.account_id where l.entry_id = e.id)) x
    from public.journal_entries e left join public.profiles p on p.id = e.posted_by
    where e.source_type in ('manual', 'manual_reversal', 'adjustment') order by e.posted_at desc limit 40) t;
$$;
revoke all on function public.recent_corrections() from public, anon;
grant execute on function public.recent_corrections() to authenticated;

create or replace function public.company_accounts() returns jsonb
language sql stable security definer set search_path to '' as $$
  select case when not public.is_admin() then null else jsonb_agg(jsonb_build_object('code', a.code, 'name', a.name, 'type', a.type,
    'balance_minor', (select coalesce(sum(l.debit_minor - l.credit_minor), 0) from public.journal_lines l where l.account_id = a.id)) order by a.code) end
  from public.ledger_accounts a where a.owner_id is null and a.code <> '1200';
$$;
revoke all on function public.company_accounts() from public, anon;
grant execute on function public.company_accounts() to authenticated;

-- ---------------------------------------------------------------- 3. Payments with no member yet (account 2800)
create table if not exists public.unmatched_allocations (
  id bigint generated always as identity primary key,
  entry_id uuid not null references public.journal_entries (id),
  amount_minor bigint not null check (amount_minor > 0),
  kind text not null check (kind in ('fee', 'order', 'refund', 'other')),
  target text,
  reference text,
  note text,
  allocated_by uuid references public.profiles (id),
  allocated_at timestamptz not null default now()
);
alter table public.unmatched_allocations enable row level security;
drop policy if exists unmatched_alloc_admin_read on public.unmatched_allocations;
create policy unmatched_alloc_admin_read on public.unmatched_allocations for select to authenticated using (public.is_admin());
revoke insert, update, delete on public.unmatched_allocations from anon, authenticated;

create or replace function public.unmatched_payments() returns jsonb
language sql stable security definer set search_path to '' as $$
  select case when not public.is_admin() then null else coalesce(jsonb_agg(x order by x->>'date'), '[]'::jsonb) end from (
    select jsonb_build_object('entry_id', e.id, 'date', (e.posted_at at time zone 'Africa/Nairobi')::date, 'memo', e.memo,
      'amount_minor', l.credit_minor,
      'left_minor', l.credit_minor - coalesce((select sum(u.amount_minor) from public.unmatched_allocations u where u.entry_id = e.id), 0),
      'account', (select a2.code from public.journal_lines l2 join public.ledger_accounts a2 on a2.id = l2.account_id
                  where l2.entry_id = e.id and l2.debit_minor > 0 order by l2.debit_minor desc limit 1)) x
    from public.journal_entries e join public.journal_lines l on l.entry_id = e.id join public.ledger_accounts a on a.id = l.account_id
    where a.code = '2800' and l.credit_minor > 0
      and l.credit_minor > coalesce((select sum(u.amount_minor) from public.unmatched_allocations u where u.entry_id = e.id), 0)) t;
$$;
revoke all on function public.unmatched_payments() from public, anon;
grant execute on function public.unmatched_payments() to authenticated;

-- Give a no-member payment to its owner. fee/order: book it as that member's payment the normal way (receipt,
-- schedule, SMS), then take the same amount out of 2800 so the money is counted once.
create or replace function public.allocate_unmatched(p_entry uuid, p_kind text, p_target text, p_amount_minor bigint,
  p_reference text default null, p_account_code text default null, p_note text default null) returns void
language plpgsql security definer set search_path to '' as $$
declare v_credit bigint; v_left bigint; v_bank text; v_method text; v_src text := gen_random_uuid()::text; v_ref text;
begin
  if not public.is_admin() then raise exception 'Finance only'; end if;
  select l.credit_minor into v_credit from public.journal_lines l join public.ledger_accounts a on a.id = l.account_id
   where l.entry_id = p_entry and a.code = '2800' and l.credit_minor > 0;
  if v_credit is null then raise exception 'Payment not found'; end if;
  v_left := v_credit - coalesce((select sum(u.amount_minor) from public.unmatched_allocations u where u.entry_id = p_entry), 0);
  if p_amount_minor is null or p_amount_minor <= 0 or p_amount_minor > v_left then raise exception 'Amount must be between 1 and %', v_left / 100; end if;
  select a.code into v_bank from public.journal_lines l join public.ledger_accounts a on a.id = l.account_id
   where l.entry_id = p_entry and l.debit_minor > 0 order by l.debit_minor desc limit 1;
  v_ref := coalesce(nullif(upper(trim(coalesce(p_reference, ''))), ''), 'NOMEMBER-' || left(p_entry::text, 8));

  if p_kind in ('fee', 'order') then
    v_method := case when v_bank = '1100' then 'mpesa' else 'cash' end;
    if p_kind = 'fee' then
      perform public.record_fee_payment(p_target::uuid, p_amount_minor, v_ref, v_method);
    else
      perform public.record_stock_payment(p_target::uuid, p_amount_minor, v_ref, v_method);
    end if;
    -- Cash lands on 1300; when the money really sits in the old GAB account (1250), move it there.
    if v_bank not in ('1100', '1300') then
      perform public.post_journal_entry('unmatched_reclass', v_src, 'Payment held in ' || v_bank || ', booked as cash: move to ' || v_bank,
        jsonb_build_array(jsonb_build_object('account_code', v_bank, 'debit_minor', p_amount_minor), jsonb_build_object('account_code', '1300', 'credit_minor', p_amount_minor)));
    end if;
    perform public.post_journal_entry('unmatched_allocation', v_src, 'No-member payment now booked to its member (' || v_ref || ')',
      jsonb_build_array(jsonb_build_object('account_code', '2800', 'debit_minor', p_amount_minor), jsonb_build_object('account_code', v_bank, 'credit_minor', p_amount_minor)));
  elsif p_kind = 'refund' then
    if length(trim(coalesce(p_reference, ''))) < 6 then raise exception 'Enter the refund reference'; end if;
    perform public.post_journal_entry('unmatched_allocation', v_src, 'No-member payment refunded to the sender (' || v_ref || ')',
      jsonb_build_array(jsonb_build_object('account_code', '2800', 'debit_minor', p_amount_minor), jsonb_build_object('account_code', v_bank, 'credit_minor', p_amount_minor)));
  elsif p_kind = 'other' then
    if p_account_code is null or not exists (select 1 from public.ledger_accounts a where a.code = p_account_code and a.owner_id is null and a.code not in ('1200', '2800')) then
      raise exception 'Choose an account';
    end if;
    if length(trim(coalesce(p_note, ''))) < 5 then raise exception 'Say what it was'; end if;
    perform public.post_journal_entry('unmatched_allocation', v_src, left('No-member payment: ' || trim(p_note), 300),
      jsonb_build_array(jsonb_build_object('account_code', '2800', 'debit_minor', p_amount_minor), jsonb_build_object('account_code', p_account_code, 'credit_minor', p_amount_minor)));
  else
    raise exception 'Choose fee, order, refund or other';
  end if;

  insert into public.unmatched_allocations (entry_id, amount_minor, kind, target, reference, note, allocated_by)
  values (p_entry, p_amount_minor, p_kind, coalesce(p_target, p_account_code), v_ref, nullif(trim(coalesce(p_note, '')), ''), auth.uid());
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'ledger.unmatched_' || p_kind, 'journal_entry', p_entry::text, jsonb_build_object('amount_minor', p_amount_minor, 'target', p_target, 'ref', v_ref));
end $$;
revoke all on function public.allocate_unmatched(uuid, text, text, bigint, text, text, text) from public, anon;
grant execute on function public.allocate_unmatched(uuid, text, text, bigint, text, text, text) to authenticated;

-- What a member still owes, so finance can pick where a no-member payment goes.
create or replace function public.member_open_items(p_phone text) returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare v_id uuid; v_phone text := public.ke_mobile(p_phone);
begin
  if not public.is_admin() then raise exception 'Finance only'; end if;
  select id into v_id from public.profiles where phone = v_phone;
  if v_id is null then raise exception 'No member with that phone'; end if;
  return jsonb_build_object('member', (select jsonb_build_object('id', p.id, 'name', p.full_name, 'member_no', p.member_no) from public.profiles p where p.id = v_id),
    'fees', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'kind', f.kind, 'amount_minor', f.amount_minor, 'period', f.period) order by f.created_at)
                      from public.member_fees f where f.member_id = v_id and f.status = 'due'), '[]'::jsonb),
    'orders', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'ref', r.ref, 'left_minor', r.sale_price_minor - r.paid_minor) order by r.created_at)
                      from public.stock_requests r where r.member_id = v_id and r.status::text in ('supplier_paid', 'delivered') and r.sale_price_minor > r.paid_minor), '[]'::jsonb));
end $$;
revoke all on function public.member_open_items(text) from public, anon;
grant execute on function public.member_open_items(text) to authenticated;

-- ---------------------------------------------------------------- 4. Month-end close
create table if not exists public.closed_months (
  month date primary key check (extract(day from month) = 1),
  closed_by uuid references public.profiles (id),
  closed_at timestamptz not null default now(),
  checks jsonb not null,
  snapshot jsonb not null,
  override_reason text
);
alter table public.closed_months enable row level security;
drop policy if exists closed_months_admin_read on public.closed_months;
create policy closed_months_admin_read on public.closed_months for select to authenticated using (public.is_admin());
revoke insert, update, delete on public.closed_months from anon, authenticated;

create or replace function public.month_end_check(p_month date) returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare
  m date := date_trunc('month', p_month)::date;
  m_end date := (date_trunc('month', p_month) + interval '1 month - 1 day')::date;
  t0 timestamptz; t1 timestamptz;
  checks jsonb := '[]'::jsonb; v_dr bigint; v_cr bigint; v_stmt int; v_open int; v_bal record; v_book bigint; v_n int; v_amt bigint;
begin
  if not public.is_admin() then raise exception 'Finance only'; end if;
  t0 := m::timestamp at time zone 'Africa/Nairobi'; t1 := (m_end + 1)::timestamp at time zone 'Africa/Nairobi';

  select coalesce(sum(debit_minor), 0), coalesce(sum(credit_minor), 0) into v_dr, v_cr from public.journal_lines;
  checks := checks || jsonb_build_object('key', 'balanced', 'ok', v_dr = v_cr, 'hard', true,
    'label', case when v_dr = v_cr then 'The books balance' else 'The books do not balance' end);

  select count(*), count(*) filter (where status = 'unmatched') into v_stmt, v_open from public.bank_statement_lines where txn_date between m and m_end;
  checks := checks || jsonb_build_object('key', 'statement', 'ok', v_stmt > 0, 'hard', true,
    'label', case when v_stmt > 0 then 'KCB statement imported for the month' else 'Import the KCB statement for the month' end);
  checks := checks || jsonb_build_object('key', 'sorted', 'ok', v_stmt > 0 and v_open = 0, 'hard', true,
    'label', case when v_open = 0 then 'Every statement line is sorted' else v_open || ' statement line' || case when v_open = 1 then '' else 's' end || ' still to sort' end);

  select * into v_bal from public.bank_statement_lines where txn_date <= m_end and balance_minor is not null order by txn_date desc, id desc limit 1;
  if v_bal.id is not null then
    v_book := public.book_balance('1100', v_bal.txn_date);
    checks := checks || jsonb_build_object('key', 'kcb_balance', 'ok', v_book = v_bal.balance_minor, 'hard', true,
      'label', case when v_book = v_bal.balance_minor then 'KCB balance agrees with the books'
        else 'KCB says ' || public.ksh(v_bal.balance_minor) || ', the books say ' || public.ksh(v_book) || ' (' || to_char(v_bal.txn_date, 'DD Mon') || ')' end);
  end if;

  select count(*) into v_n from public.payment_claims c where c.status::text = 'pending' and c.submitted_at < t1;
  select v_n + count(*) into v_n from public.remittances x where x.status::text = 'pending' and x.submitted_at < t1;
  checks := checks || jsonb_build_object('key', 'pending', 'ok', v_n = 0, 'hard', false,
    'label', case when v_n = 0 then 'No payments waiting to be confirmed' else v_n || ' payment' || case when v_n = 1 then '' else 's' end || ' still waiting to be confirmed' end);

  v_amt := -public.book_balance('2800', m_end);
  checks := checks || jsonb_build_object('key', 'unmatched', 'ok', v_amt <= 0, 'hard', false,
    'label', case when v_amt <= 0 then 'No payments without a member' else public.ksh(v_amt) || ' paid in with no member named yet' end);

  v_amt := -public.book_balance('2500', m_end);
  checks := checks || jsonb_build_object('key', 'salaries', 'ok', v_amt <= 0, 'hard', false,
    'label', case when v_amt <= 0 then 'No salaries left unpaid' else public.ksh(v_amt) || ' of salaries not yet paid' end);

  return jsonb_build_object('month', m, 'closed', exists (select 1 from public.closed_months c where c.month = m),
    'can_close', m_end < public.nairobi_today() and not exists (select 1 from jsonb_array_elements(checks) c where (c->>'hard')::boolean and not (c->>'ok')::boolean),
    'month_over', m_end < public.nairobi_today(),
    'checks', checks,
    'profit', (select jsonb_build_object(
        'income_minor', coalesce(sum(case when a.type::text = 'income' then l.credit_minor - l.debit_minor end), 0),
        'costs_minor', coalesce(sum(case when a.type::text = 'expense' then l.debit_minor - l.credit_minor end), 0))
      from public.journal_lines l join public.ledger_accounts a on a.id = l.account_id join public.journal_entries e on e.id = l.entry_id
      where a.owner_id is null and e.posted_at >= t0 and e.posted_at < t1));
end $$;
revoke all on function public.month_end_check(date) from public, anon;
grant execute on function public.month_end_check(date) to authenticated;

create or replace function public.close_month(p_month date, p_override_reason text default null) returns void
language plpgsql security definer set search_path to '' as $$
declare m date := date_trunc('month', p_month)::date; m_end date := (date_trunc('month', p_month) + interval '1 month - 1 day')::date;
  c jsonb; t1 timestamptz;
begin
  if not public.is_admin() then raise exception 'Finance only'; end if;
  if exists (select 1 from public.closed_months x where x.month = m) then raise exception 'That month is already closed'; end if;
  c := public.month_end_check(m);
  if not (c->>'month_over')::boolean then raise exception 'The month is not over yet'; end if;
  if not (c->>'can_close')::boolean then
    if not public.is_owner() or length(trim(coalesce(p_override_reason, ''))) < 10 then
      raise exception 'Fix the red items first (only the owner can close with a reason)';
    end if;
  end if;
  t1 := (m_end + 1)::timestamp at time zone 'Africa/Nairobi';
  insert into public.closed_months (month, closed_by, checks, snapshot, override_reason)
  values (m, auth.uid(), c->'checks',
    jsonb_build_object('profit', c->'profit',
      'balances', (select jsonb_agg(jsonb_build_object('code', a.code, 'name', a.name,
          'balance_minor', (select coalesce(sum(l.debit_minor - l.credit_minor), 0) from public.journal_lines l join public.journal_entries e on e.id = l.entry_id
                            where l.account_id = a.id and e.posted_at < t1)) order by a.code)
        from public.ledger_accounts a where a.owner_id is null)),
    nullif(trim(coalesce(p_override_reason, '')), ''));
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'ledger.close_month', 'month', m::text, jsonb_build_object('override', p_override_reason));
end $$;
revoke all on function public.close_month(date, text) from public, anon;
grant execute on function public.close_month(date, text) to authenticated;

-- Nothing may be booked into a closed month (entries post at now(), so this guards any back-dating).
create or replace function public.block_closed_month() returns trigger
language plpgsql set search_path to '' as $$
begin
  if exists (select 1 from public.closed_months c where c.month = date_trunc('month', (new.posted_at at time zone 'Africa/Nairobi'))::date) then
    raise exception 'That month is closed. Book the fix in the current month.';
  end if;
  return new;
end $$;
drop trigger if exists journal_entries_closed_month on public.journal_entries;
create trigger journal_entries_closed_month before insert on public.journal_entries for each row execute function public.block_closed_month();
revoke all on function public.block_closed_month() from public, anon, authenticated;
revoke all on function public.statement_tokens(text) from public, anon, authenticated;

-- Finance's Home list gains the books jobs: statement lines to sort, payments with no member, last month to close.
do $$ declare d text := pg_get_functiondef('public.desk_today()'::regprocedure);
  o text := $o$    if coalesce((ft->>'owed_to_staff_minor')::bigint, 0) > 0 then$o$;
  n text := $n$    jobs := jobs || jsonb_build_array(
      jsonb_build_object('key', 'statement', 'label', 'KCB statement lines to sort', 'count', (select count(*) from public.bank_statement_lines s where s.status = 'unmatched'), 'route', '/admin/books?view=bank'),
      jsonb_build_object('key', 'nomember', 'label', 'Payments with no member yet', 'count', jsonb_array_length(coalesce(public.unmatched_payments(), '[]'::jsonb)), 'route', '/admin/books?view=nomember'),
      jsonb_build_object('key', 'close', 'label', 'Close ' || to_char(date_trunc('month', v_today) - interval '1 month', 'FMMonth') || ' in the books',
        'count', case when exists (select 1 from public.closed_months c where c.month = (date_trunc('month', v_today) - interval '1 month')::date) then 0 else -1 end,
        'route', '/admin/books?view=close'));
    if coalesce((ft->>'owed_to_staff_minor')::bigint, 0) > 0 then$n$;
begin
  if position('bank_statement_lines' in d) > 0 then return; end if;
  if position(o in d) = 0 then raise exception 'anchor not found'; end if;
  execute replace(d, o, n);
end $$;
