-- Sidney's handwritten grid (29 Nov 2026), applied the Shariah-sound way.
-- Processing fee (Murabaha products): by amount financed, contiguous bands, capped at KSh 5,000.
--   up to 15,000 -> 1,000 · 15,001-30,000 -> 2,000 · 30,001-50,000 -> 3,000
--   50,001-70,000 -> 4,000 · 70,001 and above -> 5,000
-- Qard Hasan: one flat fee for every amount (a fee that grows with a loan can be riba). Placeholder
--   KSh 1,000 until the Shariah board sets the actual-cost figure.
-- Savings: a member qualifies for up to 5x their savings (KSh 2,000 saved -> KSh 10,000).
--   Savings stay where they are (chama or partner account); Pesara only checks them.

delete from public.fee_bands;
insert into public.fee_bands (min_minor, max_minor, fee_minor) values
  (1,        1500000,    100000),
  (1500001,  3000000,    200000),
  (3000001,  5000000,    300000),
  (5000001,  7000000,    400000),
  (7000001,  1000000000, 500000);

alter table public.financing_products
  add column flat_fee_minor bigint check (flat_fee_minor is null or (flat_fee_minor > 0 and flat_fee_minor % 100 = 0)),
  add column savings_multiple int not null default 0 check (savings_multiple between 0 and 10),
  add column requires_3_months boolean not null default false;

update public.financing_products set flat_fee_minor = 100000, savings_multiple = 5, requires_3_months = true where code = 'qard';
update public.financing_products set savings_multiple = 5 where code in ('duka_stock', 'asset');
update public.financing_products set tagline = 'Interest-free for members who have saved 3 months. Up to 5x your savings'
where code = 'qard';

create or replace function public.processing_fee_for(p_product text, p_amount_minor bigint)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select flat_fee_minor from public.financing_products where code = p_product),
    (select fee_minor from public.fee_bands where p_amount_minor between min_minor and max_minor order by min_minor limit 1));
$$;
revoke execute on function public.processing_fee_for(text, bigint) from public, anon;
grant execute on function public.processing_fee_for(text, bigint) to authenticated;

create or replace function public.on_request_fees()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_lines jsonb;
begin
  if new.status = 'offered' and old.status = 'requested' then
    new.processing_fee_minor := public.processing_fee_for(new.product_code, new.cost_minor - new.deposit_minor);
    if new.processing_fee_minor is null then raise exception 'No processing fee covers this amount'; end if;
  end if;
  if new.status = 'accepted' and old.status = 'offered' then
    v_lines := jsonb_build_array(jsonb_build_object('account_code', '4100', 'label', 'Processing fee', 'amount_minor', new.processing_fee_minor));
    if new.deposit_minor > 0 then
      v_lines := jsonb_build_array(jsonb_build_object('account_code', '2200', 'label', 'Deposit', 'amount_minor', new.deposit_minor)) || v_lines;
    end if;
    insert into public.member_fees (member_id, request_id, kind, amount_minor, breakdown)
    values (new.member_id, new.id, 'upfront', new.deposit_minor + new.processing_fee_minor, v_lines)
    on conflict do nothing;
  end if;
  if new.status = 'supplier_paid' and old.status = 'accepted'
     and not exists (select 1 from public.member_fees where request_id = new.id and kind = 'upfront' and status in ('paid', 'waived')) then
    raise exception 'The upfront payment (deposit and processing fee) must be paid before paying out';
  end if;
  return new;
end;
$$;

-- Offers check savings for every product that needs them.
create or replace function public.make_offer(
  p_request uuid,
  p_plan text,
  p_cost_minor bigint,
  p_saved_3_months boolean,
  p_savings_minor bigint,
  p_note text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.stock_requests;
  pl public.financing_plans;
  p public.financing_products;
  v_deposit bigint;
  v_financed bigint;
  v_markup bigint;
begin
  if not public.is_admin() then raise exception 'Only admins can make offers'; end if;
  select * into r from public.stock_requests where id = p_request and status = 'requested' for update;
  if r.id is null then raise exception 'This request is not waiting for an offer'; end if;
  select * into pl from public.financing_plans where code = p_plan and active and product_code = r.product_code;
  if pl.code is null then raise exception 'That plan is not available for this product'; end if;
  select * into p from public.financing_products where code = r.product_code;
  if p_cost_minor is null or p_cost_minor <= 0 or p_cost_minor % 100 <> 0 then raise exception 'Amount must be whole shillings'; end if;

  if p.requires_3_months and not coalesce(p_saved_3_months, false) then
    raise exception '% needs 3 months of savings', p.name;
  end if;
  if p.savings_multiple > 0 then
    if p_savings_minor is null or p_savings_minor <= 0 then raise exception 'Enter the member''s total savings'; end if;
    if p_cost_minor > p.savings_multiple * p_savings_minor then
      raise exception 'Savings of KSh % qualify for up to KSh % (%x savings)',
        to_char(p_savings_minor / 100, 'FM999,999,999'), to_char(p.savings_multiple * p_savings_minor / 100, 'FM999,999,999'), p.savings_multiple;
    end if;
  end if;

  v_deposit := round(p_cost_minor * pl.deposit_bps / 10000.0 / 100) * 100;
  v_financed := p_cost_minor - v_deposit;
  v_markup := round(v_financed * pl.markup_bps / 10000.0 / 100) * 100;

  update public.stock_requests set
    plan_code = pl.code,
    cost_minor = p_cost_minor,
    deposit_minor = v_deposit,
    markup_minor = v_markup,
    instalment_count = pl.weeks,
    frequency = 'weekly',
    first_due_date = null,
    offer_expires_at = now() + interval '3 days',
    admin_note = nullif(trim(p_note), ''),
    eligibility = jsonb_build_object('saved_3_months', p_saved_3_months, 'savings_minor', p_savings_minor,
                                     'savings_multiple', p.savings_multiple, 'checked_by', auth.uid()),
    offered_at = now(),
    status = 'offered'
  where id = p_request;

  perform public.log_stock(p_request, 'offered', jsonb_build_object(
    'plan', pl.code, 'cost_minor', p_cost_minor, 'deposit_minor', v_deposit, 'markup_minor', v_markup));
end;
$$;
