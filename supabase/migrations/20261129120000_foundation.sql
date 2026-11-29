-- Pesara foundation: members, roles, an append-only ledger and an audit log.
-- Money is stored in minor units (cents) as bigint. Never floats.

create type public.app_role as enum ('member', 'admin');
create type public.member_status as enum ('pending_kyc', 'under_review', 'active', 'suspended', 'rejected');

-- ---------------------------------------------------------------- members
create table public.profiles (
  id uuid primary key references auth.users (id) on delete restrict,
  phone text not null unique,
  full_name text,
  role public.app_role not null default 'member',
  status public.member_status not null default 'pending_kyc',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Phone numbers that become admins when they first sign in.
create table public.admin_phones (
  phone text primary key
);
insert into public.admin_phones (phone) values ('254722210711');

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin' and status = 'active'
  );
$$;

-- A profile is created for every new sign-in.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  is_admin_phone boolean;
begin
  if new.phone is null or new.phone = '' then
    raise exception 'Pesara accounts must sign in with a phone number';
  end if;
  select exists (select 1 from public.admin_phones where phone = new.phone) into is_admin_phone;
  insert into public.profiles (id, phone, role, status)
  values (
    new.id,
    new.phone,
    case when is_admin_phone then 'admin'::public.app_role else 'member'::public.app_role end,
    case when is_admin_phone then 'active'::public.member_status else 'pending_kyc'::public.member_status end
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger profiles_touch before update on public.profiles
  for each row execute function public.touch_updated_at();

alter table public.profiles enable row level security;
alter table public.admin_phones enable row level security;

create policy "members read own profile, admins read all" on public.profiles
  for select to authenticated
  using (id = auth.uid() or public.is_admin());

create policy "members update own profile" on public.profiles
  for update to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

-- Members may change only their name. Role and status change through admin functions.
revoke insert, update, delete on public.profiles from anon, authenticated;
grant update (full_name) on public.profiles to authenticated;
revoke all on public.admin_phones from anon, authenticated;

-- ---------------------------------------------------------------- audit log
create table public.audit_log (
  id bigint generated always as identity primary key,
  actor_id uuid references public.profiles (id),
  action text not null,
  target_type text not null,
  target_id text,
  details jsonb not null default '{}',
  created_at timestamptz not null default now()
);

alter table public.audit_log enable row level security;
create policy "admins read audit log" on public.audit_log
  for select to authenticated using (public.is_admin());
revoke insert, update, delete on public.audit_log from anon, authenticated;

-- ---------------------------------------------------------------- ledger
create type public.account_type as enum ('asset', 'liability', 'equity', 'income', 'expense');

create table public.ledger_accounts (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  type public.account_type not null,
  owner_id uuid references public.profiles (id),
  created_at timestamptz not null default now()
);

create table public.journal_entries (
  id uuid primary key default gen_random_uuid(),
  source_type text not null,
  source_id text not null,
  memo text not null,
  posted_by uuid references public.profiles (id),
  posted_at timestamptz not null default now(),
  -- The same business event can never be posted twice.
  unique (source_type, source_id)
);

create table public.journal_lines (
  id bigint generated always as identity primary key,
  entry_id uuid not null references public.journal_entries (id),
  account_id uuid not null references public.ledger_accounts (id),
  debit_minor bigint not null default 0 check (debit_minor >= 0),
  credit_minor bigint not null default 0 check (credit_minor >= 0),
  check ((debit_minor > 0) <> (credit_minor > 0))
);

create index on public.journal_lines (entry_id);
create index on public.journal_lines (account_id);

-- Ledger rows are never edited or deleted. Mistakes are fixed with a reversing entry.
create or replace function public.block_ledger_changes()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'The ledger is append-only. Post a reversing entry instead.';
end;
$$;

create trigger journal_entries_append_only before update or delete on public.journal_entries
  for each row execute function public.block_ledger_changes();
create trigger journal_lines_append_only before update or delete on public.journal_lines
  for each row execute function public.block_ledger_changes();
create trigger audit_log_append_only before update or delete on public.audit_log
  for each row execute function public.block_ledger_changes();

-- Post a balanced entry. lines: [{"account_code": "...", "debit_minor": 0, "credit_minor": 0}, ...]
-- Returns the existing entry id if this source was already posted (safe to retry).
create or replace function public.post_journal_entry(
  p_source_type text,
  p_source_id text,
  p_memo text,
  p_lines jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_entry uuid;
  v_debits bigint;
  v_credits bigint;
  v_line jsonb;
  v_account uuid;
begin
  if auth.uid() is not null and not public.is_admin() then
    raise exception 'Only admins can post to the ledger';
  end if;

  select id into v_entry from public.journal_entries
  where source_type = p_source_type and source_id = p_source_id;
  if v_entry is not null then
    return v_entry;
  end if;

  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) < 2 then
    raise exception 'An entry needs at least two lines';
  end if;

  select coalesce(sum((l->>'debit_minor')::bigint), 0), coalesce(sum((l->>'credit_minor')::bigint), 0)
  into v_debits, v_credits
  from jsonb_array_elements(p_lines) l;

  if v_debits <> v_credits or v_debits = 0 then
    raise exception 'Entry does not balance: debits % credits %', v_debits, v_credits;
  end if;

  insert into public.journal_entries (source_type, source_id, memo, posted_by)
  values (p_source_type, p_source_id, p_memo, auth.uid())
  returning id into v_entry;

  for v_line in select * from jsonb_array_elements(p_lines) loop
    select id into v_account from public.ledger_accounts where code = v_line->>'account_code';
    if v_account is null then
      raise exception 'Unknown ledger account %', v_line->>'account_code';
    end if;
    insert into public.journal_lines (entry_id, account_id, debit_minor, credit_minor)
    values (
      v_entry,
      v_account,
      coalesce((v_line->>'debit_minor')::bigint, 0),
      coalesce((v_line->>'credit_minor')::bigint, 0)
    );
  end loop;

  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'ledger.post', 'journal_entry', v_entry::text,
          jsonb_build_object('source_type', p_source_type, 'source_id', p_source_id, 'amount_minor', v_debits));

  return v_entry;
end;
$$;

revoke execute on function public.post_journal_entry(text, text, text, jsonb) from public, anon;
grant execute on function public.post_journal_entry(text, text, text, jsonb) to authenticated;

alter table public.ledger_accounts enable row level security;
alter table public.journal_entries enable row level security;
alter table public.journal_lines enable row level security;

create policy "admins read accounts" on public.ledger_accounts for select to authenticated using (public.is_admin());
create policy "admins read entries" on public.journal_entries for select to authenticated using (public.is_admin());
create policy "admins read lines" on public.journal_lines for select to authenticated using (public.is_admin());
revoke insert, update, delete on public.ledger_accounts, public.journal_entries, public.journal_lines from anon, authenticated;

-- Starting chart of accounts. More are added as products go live.
insert into public.ledger_accounts (code, name, type) values
  ('1000', 'M-Pesa Paybill (KCB)', 'asset'),
  ('1100', 'KCB current account', 'asset'),
  ('1200', 'Stock financing receivable', 'asset'),
  ('2000', 'Supplier payables', 'liability'),
  ('3000', 'Owner equity', 'equity'),
  ('4000', 'Stock financing profit', 'income'),
  ('4100', 'Service fees', 'income'),
  ('5000', 'SMS and payment costs', 'expense');
