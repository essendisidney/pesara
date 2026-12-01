-- Security self-check: runs inside the database every day at 06:20 Nairobi (and on demand), records what
-- it finds, and texts the owner when something critical turns up. It needs no person and no outside service.

create table public.security_checks (
  id bigint generated always as identity primary key,
  run_at timestamptz not null default now(),
  critical int not null,
  warnings int not null,
  findings jsonb not null
);
alter table public.security_checks enable row level security;
create policy "admins read security checks" on public.security_checks for select to authenticated using ((select public.is_admin()));

create or replace function public.security_selfcheck()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  f jsonb := '[]'::jsonb;
  x record;
  v_crit int;
  v_warn int;
  v_out jsonb;
  -- Functions anyone on the internet may call: the money-free helpers and the guarantor signing link.
  allow_anon text[] := array['contract_by_token', 'send_code_by_token', 'sign_by_token', 'ksh', 'maintenance_fee_minor', 'nairobi_today'];
begin
  if auth.uid() is not null and not public.is_admin() then raise exception 'Admins only'; end if;

  -- CRITICAL: data exposure
  for x in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity loop
    f := f || jsonb_build_object('level', 'critical', 'check', 'Table without row-level security', 'detail', x.relname);
  end loop;
  for x in select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and has_function_privilege('anon', p.oid, 'execute') and not (p.proname = any (allow_anon)) loop
    f := f || jsonb_build_object('level', 'critical', 'check', 'Function callable without signing in', 'detail', x.proname);
  end loop;
  for x in select id from storage.buckets where public loop
    f := f || jsonb_build_object('level', 'critical', 'check', 'Public storage bucket', 'detail', x.id);
  end loop;
  for x in select r.rolname from pg_roles r where r.rolname in ('anon', 'authenticated')
           and (has_table_privilege(r.rolname, 'public.journal_lines', 'INSERT') or has_table_privilege(r.rolname, 'public.journal_lines', 'UPDATE')
                or has_table_privilege(r.rolname, 'public.journal_lines', 'DELETE')) loop
    f := f || jsonb_build_object('level', 'critical', 'check', 'Books writable directly', 'detail', x.rolname);
  end loop;

  -- CRITICAL: money and records
  if (select coalesce(sum(debit_minor), 0) <> coalesce(sum(credit_minor), 0) from public.journal_lines) then
    f := f || jsonb_build_object('level', 'critical', 'check', 'Books do not balance',
      'detail', (select (sum(debit_minor) - sum(credit_minor))::text from public.journal_lines));
  end if;
  for x in select entry_id from public.journal_lines group by entry_id having sum(debit_minor) <> sum(credit_minor) limit 5 loop
    f := f || jsonb_build_object('level', 'critical', 'check', 'Unbalanced journal entry', 'detail', x.entry_id::text);
  end loop;
  for x in select id from public.contracts where encode(sha256(convert_to(body, 'UTF8')), 'hex') <> body_sha256 limit 5 loop
    f := f || jsonb_build_object('level', 'critical', 'check', 'Contract text does not match its fingerprint', 'detail', x.id::text);
  end loop;
  for x in
    select p.full_name, p.member_no,
      coalesce((select sum(l.debit_minor - l.credit_minor) from public.journal_lines l join public.ledger_accounts a on a.id = l.account_id where a.owner_id = p.id), 0) as books,
      coalesce((select sum(r.sale_price_minor - r.paid_minor) from public.stock_requests r where r.member_id = p.id and r.status::text in ('supplier_paid', 'delivered')), 0) as owed
    from public.profiles p where exists (select 1 from public.stock_requests r where r.member_id = p.id and r.status::text in ('supplier_paid', 'delivered', 'completed', 'written_off'))
  loop
    if x.books <> x.owed then
      f := f || jsonb_build_object('level', 'critical', 'check', 'Member account does not match what they owe',
        'detail', coalesce(x.full_name, x.member_no) || ': books ' || public.ksh(x.books) || ', orders ' || public.ksh(x.owed));
    end if;
  end loop;
  for x in select p.full_name, p.phone, p.role::text as role from public.profiles p
           where p.role::text = 'admin' and not exists (select 1 from public.admin_phones a where a.phone = p.phone) loop
    f := f || jsonb_build_object('level', 'critical', 'check', 'Admin account not on the admin list', 'detail', coalesce(x.full_name, x.phone));
  end loop;

  -- WARNINGS: things a person should look at
  for x in select a.action, count(*) as n from public.audit_log a where a.action like 'owner_override.%' and a.created_at > now() - interval '24 hours' group by a.action loop
    f := f || jsonb_build_object('level', 'warning', 'check', 'Owner overrides in the last 24 hours', 'detail', x.action || ' × ' || x.n);
  end loop;
  if (select coalesce(sum(cost_minor), 0) from public.stock_requests where supplier_paid_at > now() - interval '24 hours') > 10000000 then
    f := f || jsonb_build_object('level', 'warning', 'check', 'Large payouts in the last 24 hours',
      'detail', public.ksh((select sum(cost_minor) from public.stock_requests where supplier_paid_at > now() - interval '24 hours')));
  end if;
  for x in select id, code_attempts from public.contracts where status = 'pending' and code_attempts >= 3 loop
    f := f || jsonb_build_object('level', 'warning', 'check', 'Repeated wrong signing codes', 'detail', x.id::text || ' (' || x.code_attempts || ' wrong)');
  end loop;
  for x in select phone, count(*) as n from public.sms_outbox where source_type = 'contract_code' and created_at > now() - interval '24 hours'
           group by phone having count(*) > 8 loop
    f := f || jsonb_build_object('level', 'warning', 'check', 'Many signing codes sent to one phone', 'detail', x.phone || ' × ' || x.n);
  end loop;
  if exists (select 1 from public.sms_outbox where status <> 'sent' and created_at < now() - interval '2 hours') then
    f := f || jsonb_build_object('level', 'warning', 'check', 'SMS not sent after 2 hours',
      'detail', (select count(*)::text from public.sms_outbox where status <> 'sent' and created_at < now() - interval '2 hours'));
  end if;
  for x in select mpesa_ref, submitted_at from public.remittances where status = 'pending' and submitted_at < now() - interval '3 days' loop
    f := f || jsonb_build_object('level', 'warning', 'check', 'Collection unconfirmed for 3+ days', 'detail', x.mpesa_ref);
  end loop;
  for x in select r.ref from public.stock_requests r where r.status::text in ('supplier_paid', 'delivered')
           and r.created_at >= coalesce((select contracts_required_from from public.express_settings), 'infinity')
           and not exists (select 1 from public.contracts c where c.request_id = r.id and c.kind = 'murabaha' and c.status = 'signed') loop
    f := f || jsonb_build_object('level', 'warning', 'check', 'Paid out without a signed agreement', 'detail', x.ref);
  end loop;
  for x in select p.full_name, p.phone, p.role::text as role from public.profiles p
           where p.role::text in ('admin', 'operations', 'officer') and p.created_at > now() - interval '24 hours' loop
    f := f || jsonb_build_object('level', 'warning', 'check', 'New staff account', 'detail', coalesce(x.full_name, x.phone) || ' (' || x.role || ')');
  end loop;

  select count(*) filter (where e->>'level' = 'critical'), count(*) filter (where e->>'level' = 'warning')
    into v_crit, v_warn from jsonb_array_elements(f) e;
  insert into public.security_checks (critical, warnings, findings) values (v_crit, v_warn, f);
  v_out := jsonb_build_object('critical', v_crit, 'warnings', v_warn, 'findings', f);

  -- Text the owner once a day when something critical is found.
  if v_crit > 0 then
    insert into public.sms_outbox (phone, message, source_type, source_id)
    select o.phone, left('Pesara SECURITY: ' || v_crit || ' critical issue(s): '
      || (select string_agg(e->>'check' || ' (' || (e->>'detail') || ')', '; ') from jsonb_array_elements(f) e where e->>'level' = 'critical')
      || '. Open Admin to review.', 450), 'security_alert', o.phone || ':' || public.nairobi_today()::text
    from public.owner_phones o
    where not exists (select 1 from public.sms_outbox s where s.source_type = 'security_alert' and s.source_id = o.phone || ':' || public.nairobi_today()::text);
  end if;
  return v_out;
end;
$$;
revoke execute on function public.security_selfcheck() from public, anon;
grant execute on function public.security_selfcheck() to authenticated;

do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('pesara-security-daily', '20 3 * * *', 'select public.security_selfcheck()');
  end if;
end $$;
