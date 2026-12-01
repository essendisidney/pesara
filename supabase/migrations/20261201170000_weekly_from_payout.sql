-- Weekly payments now run from the day Pesara pays for the stock: the first is due 7 days after the
-- payout, then every 7 days. At acceptance the dates are provisional (from today); the payout fixes them.

create or replace function public.reschedule_from_payout(p_request uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_day date;
begin
  select (supplier_paid_at at time zone 'Africa/Nairobi')::date into v_day from public.stock_requests where id = p_request;
  if v_day is null then return; end if;
  -- Never move dates once money has come in against them.
  if exists (select 1 from public.stock_instalments where request_id = p_request and paid_minor > 0) then return; end if;
  update public.stock_instalments set due_date = v_day + 7 * seq where request_id = p_request;
  update public.stock_requests set first_due_date = v_day + 7 where id = p_request;
end;
$$;
revoke execute on function public.reschedule_from_payout(uuid) from public, anon, authenticated;

create or replace function public.on_payout_reschedule() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.reschedule_from_payout(new.id);
  return new;
end;
$$;
revoke execute on function public.on_payout_reschedule() from public, anon, authenticated;
create trigger stock_requests_payout_schedule after update of supplier_paid_at on public.stock_requests
  for each row when (new.supplier_paid_at is not null and new.supplier_paid_at is distinct from old.supplier_paid_at)
  execute function public.on_payout_reschedule();

-- Provisional first date at acceptance: a week from today (the payout sets the real one).
do $$
declare d text;
begin
  d := pg_get_functiondef('public.officer_accept_express(uuid)'::regprocedure);
  d := replace(d, 'v_first := public.first_friday_after(public.nairobi_today());', 'v_first := public.nairobi_today() + 7;');
  if d like '%first_friday_after%' then raise exception 'officer_accept_express patch failed'; end if;
  execute d;
  d := pg_get_functiondef('public.respond_to_stock_offer(uuid,boolean)'::regprocedure);
  d := replace(d, $x$v_first := public.first_friday_after((now() at time zone 'Africa/Nairobi')::date);$x$, $x$v_first := (now() at time zone 'Africa/Nairobi')::date + 7;$x$);
  if d like '%first_friday_after%' then raise exception 'respond_to_stock_offer patch failed'; end if;
  execute d;
  d := pg_get_functiondef('public.render_contract(uuid,text,text,text,text)'::regprocedure);
  d := replace(d, $x$'Week ' || seq || ': Friday ' || to_char(due_date, 'DD Mon YYYY')$x$, $x$'Week ' || seq || ': ' || to_char(due_date, 'Dy DD Mon YYYY')$x$);
  d := replace(d, $x$', starting on the first Friday at least a week after Pesara pays for the stock'$x$, $x$', the first 7 days after Pesara pays for the stock and then every 7 days'$x$);
  d := replace(d, $x$'the last Friday of the plan'$x$, $x$'the last payment date'$x$);
  if d like '%Friday%' then raise exception 'render_contract patch failed'; end if;
  execute d;
end $$;

-- New wording for agreements not yet signed: every 7 days from the payout, not Fridays.
insert into public.contract_templates (version, kind, body)
select 'murabaha-2026-12-v2', 'murabaha',
  replace(replace(replace(body,
    'version murabaha-2026-12-v1', 'version murabaha-2026-12-v2'),
    'in {{weeks}} weekly payments every Friday:', 'in {{weeks}} weekly payments, the first 7 days after Pesara pays for the stock and then every 7 days:'),
    'Utalipa {{weeks}} mara, kila Ijumaa.', 'Utalipa {{weeks}} mara, kila baada ya siku 7 tangu Pesara ilipe bidhaa.')
from public.contract_templates where version = 'murabaha-2026-12-v1';
insert into public.contract_templates (version, kind, body)
select 'guarantee-2026-12-v2', 'guarantee', replace(body, 'version guarantee-2026-12-v1', 'version guarantee-2026-12-v2')
from public.contract_templates where version = 'guarantee-2026-12-v1';
update public.contract_templates set active = false where version in ('murabaha-2026-12-v1', 'guarantee-2026-12-v1');
do $$ begin
  if exists (select 1 from public.contract_templates where version = 'murabaha-2026-12-v2' and body like '%Friday%') then
    raise exception 'template still mentions Friday';
  end if;
end $$;
