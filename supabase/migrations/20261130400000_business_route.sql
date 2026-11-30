-- A route for members without a chama (riders, traders, single dukas). The officer checks the
-- business (last 3 months of M-Pesa statements, till takings or a wholesaler who knows her) and
-- records a personal guarantor, who gets an SMS. The limit is a share of a month's takings, capped
-- by the same repayment record as everyone else. Chama members keep the chama route.

alter table public.request_guarantors drop constraint request_guarantors_role_check;
alter table public.request_guarantors add constraint request_guarantors_role_check
  check (role in ('chama', 'treasurer', 'household', 'personal'));

alter table public.express_settings
  add column takings_share_bps int not null default 5000 check (takings_share_bps between 0 and 10000),
  add column business_check_days int not null default 90;

create table public.business_checks (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.profiles (id),
  monthly_takings_minor bigint not null check (monthly_takings_minor > 0 and monthly_takings_minor % 100 = 0),
  evidence text not null check (evidence in ('mpesa_statement', 'till', 'wholesaler')),
  evidence_note text check (length(evidence_note) <= 300),
  guarantor_name text not null check (length(guarantor_name) between 3 and 80),
  guarantor_phone text not null check (guarantor_phone ~ '^254[17][0-9]{8}$'),
  guarantor_relationship text not null check (length(guarantor_relationship) between 2 and 40),
  checked_by uuid not null references public.profiles (id),
  checked_at timestamptz not null default now()
);
create index on public.business_checks (member_id, checked_at desc);
alter table public.business_checks enable row level security;
create policy "own or staff read" on public.business_checks for select to authenticated
  using (member_id = auth.uid() or public.is_officer());
revoke all on public.business_checks from anon, authenticated;
grant select on public.business_checks to authenticated;

create or replace function public.record_business_check(
  p_member uuid, p_monthly_takings_minor bigint, p_evidence text, p_note text,
  p_guarantor_name text, p_guarantor_phone text, p_relationship text)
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
  if p_member = auth.uid() then raise exception 'You cannot check your own business'; end if;
  select coalesce(full_name, phone), phone into v_name, v_phone from public.profiles where id = p_member;
  if v_name is null then raise exception 'Member not found'; end if;
  if p_monthly_takings_minor is null or p_monthly_takings_minor <= 0 or p_monthly_takings_minor % 100 <> 0 then
    raise exception 'Enter a month''s takings in whole shillings';
  end if;
  if p_evidence not in ('mpesa_statement', 'till', 'wholesaler') then raise exception 'Say how you checked her business'; end if;
  if length(trim(coalesce(p_guarantor_name, ''))) < 3 or coalesce(p_guarantor_phone, '') !~ '^254[17][0-9]{8}$' then
    raise exception 'Enter the guarantor''s full name and phone';
  end if;
  if length(trim(coalesce(p_relationship, ''))) < 2 then raise exception 'Say how the guarantor knows her'; end if;
  if p_guarantor_phone = v_phone then raise exception 'The guarantor must be someone else'; end if;
  insert into public.business_checks (member_id, monthly_takings_minor, evidence, evidence_note, guarantor_name,
                                      guarantor_phone, guarantor_relationship, checked_by)
  values (p_member, p_monthly_takings_minor, p_evidence, nullif(trim(p_note), ''), trim(p_guarantor_name),
          p_guarantor_phone, trim(p_relationship), auth.uid())
  returning id into v_id;
  insert into public.sms_outbox (phone, message, source_type, source_id)
  values (p_guarantor_phone, 'Pesara: ' || left(v_name, 40) || ' named you as guarantor for her Duka Stock orders. If she does not pay, '
    || 'Pesara may ask you to help after first following up with her. If you did not agree to this, please tell Pesara.',
    'guarantor_notice', v_id::text);
  return v_id;
end;
$$;
revoke execute on function public.record_business_check(uuid, bigint, text, text, text, text, text) from public, anon;
grant execute on function public.record_business_check(uuid, bigint, text, text, text, text, text) to authenticated;

-- Limit by route: chama = 5x treasurer-confirmed savings; business = share of a month's takings.
-- Where both exist the higher base counts. Both are capped by the repayment record.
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
  b public.business_checks;
  v_chama_base bigint := 0;
  v_business_base bigint := 0;
  v_route text;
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
  select * into b from public.business_checks where member_id = p_member
    and checked_at > now() - make_interval(days => s.business_check_days) order by checked_at desc limit 1;
  if c.id is not null then v_chama_base := p.savings_multiple * c.amount_minor; end if;
  if b.id is not null then v_business_base := b.monthly_takings_minor * s.takings_share_bps / 10000; end if;
  v_route := case when c.id is null and b.id is null then null
                  when v_business_base > v_chama_base then 'business' else 'chama' end;

  v_done := (select count(*) from public.stock_requests where member_id = p_member and product_code = 'duka_stock' and status = 'completed');
  v_cap := case when v_done >= s.top_after then s.top_cap_minor when v_done >= s.third_after then s.third_cap_minor
                when v_done >= 1 then s.second_cap_minor else s.first_cap_minor end;
  v_limit := (least(greatest(v_chama_base, v_business_base), v_cap, p.max_minor) / 100) * 100;

  v_hold := public.member_hold_reason(p_member);
  if v_hold is null and exists (select 1 from public.profiles where id = p_member and role::text in ('admin', 'operations', 'officer')) then
    v_hold := 'Staff orders use the staff plan';
  end if;
  if v_hold is null and exists (select 1 from public.stock_requests where member_id = p_member and product_code = 'duka_stock'
                                and status in ('requested', 'offered', 'accepted', 'supplier_paid', 'delivered')) then
    v_hold := 'Has an open Duka Stock order. Finish it first';
  end if;
  if v_hold is null and v_route is null then
    v_hold := 'Record her chama savings (treasurer) or, with no chama, check her business and add a guarantor';
  end if;
  if v_hold is null and v_limit < p.min_minor then
    v_hold := 'Her chama savings or business takings are too low for a first order';
  end if;
  return jsonb_build_object('limit_minor', case when v_hold is null then v_limit else 0 end, 'route', v_route,
    'savings_minor', coalesce(c.amount_minor, 0), 'chama_name', c.chama_name, 'treasurer_name', c.treasurer_name, 'checked_at', c.checked_at,
    'takings_minor', b.monthly_takings_minor, 'takings_share_bps', s.takings_share_bps,
    'orders_completed', v_done, 'cap_minor', v_cap, 'savings_multiple', p.savings_multiple, 'hold', v_hold);
end;
$$;

do $$
declare d text;
begin
  -- Orders use the guarantor that fits the route: the chama, or the personal guarantor from the business check.
  d := pg_get_functiondef('public.officer_express_order(uuid,text,text,jsonb,text,jsonb)'::regprocedure);
  d := replace(d, $a$    where x.member_id = p_member and g.role = 'chama' order by g.created_at desc limit 1;
  end if;$a$, $b$    where x.member_id = p_member and g.role = case when v_lim->>'route' = 'business' then 'personal' else 'chama' end
    order by g.created_at desc limit 1;
  end if;
  if v_g is null and v_lim->>'route' = 'business' then
    select jsonb_build_object('full_name', bc.guarantor_name, 'phone', bc.guarantor_phone) into v_g
    from public.business_checks bc where bc.member_id = p_member order by bc.checked_at desc limit 1;
  end if;$b$);
  d := replace(d, $a$raise exception 'Add the chama guarantor (full name and phone)';$a$,
                  $b$raise exception 'Add the % guarantor (full name and phone)', case when v_lim->>'route' = 'business' then 'personal' else 'chama' end;$b$);
  d := replace(d, $a$  values (v_id, 'chama', trim(v_g->>'full_name'), v_g->>'phone');$a$,
                  $b$  values (v_id, case when v_lim->>'route' = 'business' then 'personal' else 'chama' end, trim(v_g->>'full_name'), v_g->>'phone');$b$);
  d := replace(d, $a$'savings_multiple', v_lim->'savings_multiple', 'checked_by', auth.uid()),$a$,
                  $b$'savings_multiple', v_lim->'savings_multiple', 'route', v_lim->'route', 'takings_minor', v_lim->'takings_minor',
                                     'checked_by', auth.uid()),$b$);
  if position('business_checks' in d) = 0 or position('''personal'' else ''chama'' end, trim' in d) = 0
     or position('''route'', v_lim->''route''' in d) = 0 or position('Add the % guarantor' in d) = 0 then
    raise exception 'officer_express_order patch failed';
  end if;
  execute d;

  d := pg_get_functiondef('public.officer_find_member(text)'::regprocedure);
  d := replace(d, $a$    'express', public.express_limit(m.id),$a$,
                  $b$    'express', public.express_limit(m.id),
    'business', (select jsonb_build_object('monthly_takings_minor', bc.monthly_takings_minor, 'evidence', bc.evidence,
                                           'guarantor_name', bc.guarantor_name, 'guarantor_phone', bc.guarantor_phone,
                                           'guarantor_relationship', bc.guarantor_relationship, 'checked_at', bc.checked_at)
                 from public.business_checks bc where bc.member_id = m.id order by bc.checked_at desc limit 1),$b$);
  if position('business_checks' in d) = 0 then raise exception 'officer_find_member patch failed'; end if;
  execute d;
end $$;
