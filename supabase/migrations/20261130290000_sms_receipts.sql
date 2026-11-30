-- SMS receipts. When finance confirms money, each member gets an SMS saying what was received,
-- and the field officer gets one for the whole collection. Messages queue in sms_outbox and the
-- sms-outbox edge function sends them through Taifa.

create table public.sms_outbox (
  id bigint generated always as identity primary key,
  phone text not null check (phone ~ '^254[17][0-9]{8}$'),
  message text not null check (length(message) between 1 and 480),
  source_type text not null,
  source_id text not null,
  status text not null default 'pending' check (status in ('pending', 'sent', 'failed')),
  attempts int not null default 0,
  last_error text,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index on public.sms_outbox (status) where status = 'pending';
alter table public.sms_outbox enable row level security;
create policy "admins read" on public.sms_outbox for select to authenticated using (public.is_admin());
revoke all on public.sms_outbox from anon, authenticated;
grant select on public.sms_outbox to authenticated;

create or replace function public.ksh(p_minor numeric)
returns text
language sql
immutable
set search_path = ''
as $$ select 'KSh ' || to_char(trunc(p_minor / 100), 'FM999,999,990') $$;

create or replace function public.on_remittance_confirmed_sms()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  m record;
  v_officer_phone text;
  v_saved bigint;
begin
  if new.status <> 'confirmed' or old.status = 'confirmed' then return new; end if;

  for m in
    select coalesce(p.phone, l.member_phone) as phone, l.member_id, l.member_phone,
           coalesce(p.full_name, l.member_name) as name,
           sum(l.amount_minor) as total,
           string_agg(case l.item when 'registration' then 'registration ' when 'passbook' then 'Passbook ' else 'savings ' end
                      || public.ksh(l.amount_minor), ', ' order by l.id) as items
    from public.remittance_lines l left join public.profiles p on p.id = l.member_id
    where l.remittance_id = new.id
    group by 1, 2, 3, 4
  loop
    continue when m.phone is null;
    v_saved := case when m.member_id is not null
      then (select coalesce(sum(amount_minor), 0) from public.savings_deposits where member_id = m.member_id)
      else (select coalesce(sum(x.amount_minor), 0) from public.remittance_lines x join public.remittances r on r.id = x.remittance_id
            where x.member_id is null and x.member_phone = m.member_phone and x.item = 'savings' and r.status = 'confirmed') end;
    insert into public.sms_outbox (phone, message, source_type, source_id)
    values (m.phone,
      'Pesara: we have received ' || public.ksh(m.total) || ' for ' || coalesce(split_part(m.name, ' ', 1), 'you') || ' (' || m.items || '). '
      || 'Ref ' || new.mpesa_ref || '.' || case when v_saved > 0 then ' Savings now ' || public.ksh(v_saved) || '.' else '' end
      || ' Questions? Talk to your field officer.',
      'remittance', new.id::text);
  end loop;

  v_officer_phone := coalesce((select phone from public.profiles where id = new.officer_id), new.officer_phone);
  if v_officer_phone is not null then
    insert into public.sms_outbox (phone, message, source_type, source_id)
    values (v_officer_phone,
      'Pesara: your collection of ' || public.ksh(new.amount_minor) || ' (ref ' || new.mpesa_ref || ') is confirmed. Asante.',
      'remittance', new.id::text);
  end if;
  return new;
end;
$$;
create trigger remittances_confirmed_sms after update of status on public.remittances
  for each row execute function public.on_remittance_confirmed_sms();

create or replace function public.on_claim_confirmed_sms()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_phone text;
begin
  if new.status <> 'confirmed' or old.status = 'confirmed' then return new; end if;
  select phone into v_phone from public.profiles where id = new.member_id;
  if v_phone is not null then
    insert into public.sms_outbox (phone, message, source_type, source_id)
    values (v_phone, 'Pesara: we have received your payment of ' || public.ksh(new.amount_minor) || ' (ref ' || new.mpesa_ref || '). Asante.',
      'payment_claim', new.id::text);
  end if;
  return new;
end;
$$;
create trigger payment_claims_confirmed_sms after update of status on public.payment_claims
  for each row execute function public.on_claim_confirmed_sms();

revoke execute on function public.on_remittance_confirmed_sms() from public, anon, authenticated;
revoke execute on function public.on_claim_confirmed_sms() from public, anon, authenticated;
