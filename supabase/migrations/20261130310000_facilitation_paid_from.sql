-- Facilitation is sometimes paid from a team member's own M-Pesa, not the KCB account.
-- Those payments are booked as owed back to staff (2400) instead of reducing KCB (1100).
insert into public.ledger_accounts (code, name, type)
values ('2400', 'Owed to staff for expenses paid personally', 'liability')
on conflict (code) do nothing;

alter table public.facilitation_payments add column paid_from text not null default 'kcb' check (paid_from in ('kcb', 'staff'));

drop function public.record_facilitation(text, date, bigint, text);
create or replace function public.record_facilitation(p_officer_phone text, p_week_start date, p_amount_minor bigint, p_ref text, p_paid_from text default 'kcb')
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ref text := upper(regexp_replace(coalesce(p_ref, ''), '\s', '', 'g'));
  v_week date := date_trunc('week', p_week_start)::date;
  v_id uuid;
begin
  if not public.is_admin() then raise exception 'Only finance can record facilitation payments'; end if;
  if not exists (select 1 from public.officer_phones where phone = p_officer_phone)
     and not exists (select 1 from public.profiles where phone = p_officer_phone and role::text = 'officer') then
    raise exception 'That number is not a field officer';
  end if;
  if v_ref !~ '^[A-Z0-9]{10}$' then raise exception 'The M-Pesa reference has 10 letters and numbers'; end if;
  if p_amount_minor is null or p_amount_minor <= 0 or p_amount_minor % 100 <> 0 then raise exception 'Enter the amount in whole shillings'; end if;
  if p_paid_from not in ('kcb', 'staff') then raise exception 'Choose where the money was paid from'; end if;
  if exists (select 1 from public.facilitation_payments where officer_phone = p_officer_phone and week_start = v_week) then
    raise exception 'This officer has already been paid for that week';
  end if;
  insert into public.facilitation_payments (officer_phone, week_start, amount_minor, mpesa_ref, paid_by, paid_from)
  values (p_officer_phone, v_week, p_amount_minor, v_ref, auth.uid(), p_paid_from) returning id into v_id;
  perform public.post_journal_entry('facilitation', v_id::text, 'Facilitation ' || p_officer_phone || ' week of ' || v_week,
    jsonb_build_array(jsonb_build_object('account_code', '5100', 'debit_minor', p_amount_minor),
                      jsonb_build_object('account_code', case p_paid_from when 'staff' then '2400' else '1100' end, 'credit_minor', p_amount_minor)));
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'facilitation.paid', 'facilitation_payment', v_id::text,
    jsonb_build_object('officer_phone', p_officer_phone, 'week_start', v_week, 'amount_minor', p_amount_minor, 'mpesa_ref', v_ref, 'paid_from', p_paid_from));
  return v_id;
end;
$$;
revoke execute on function public.record_facilitation(text, date, bigint, text, text) from public, anon;
grant execute on function public.record_facilitation(text, date, bigint, text, text) to authenticated;
