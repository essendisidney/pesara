-- Boda Finance, funded by Pesara itself: an e-boda or petrol boda as one package (bike, NTSA registration
-- and plates, GPS tracker and data, and cover for the full term), sold on Murabaha over 24 months.
-- Chosen for the lowest weekly payment the 50% markup cap allows while earning Pesara the most per bike.
-- Weekly instalments; riders can pay daily and the daily amounts count towards the week.

-- Allow up to 156 weekly payments (3 years); the old limits were 52 per plan and 90 per order.
do $$
declare c text;
begin
  for c in select conname from pg_constraint where conrelid = 'public.financing_products'::regclass and pg_get_constraintdef(oid) like '%max_instalments%' loop
    execute format('alter table public.financing_products drop constraint %I', c);
  end loop;
  for c in select conname from pg_constraint where conrelid = 'public.financing_plans'::regclass and pg_get_constraintdef(oid) like '%weeks%' loop
    execute format('alter table public.financing_plans drop constraint %I', c);
  end loop;
  for c in select conname from pg_constraint where conrelid = 'public.stock_requests'::regclass and pg_get_constraintdef(oid) like '%instalment_count%' loop
    execute format('alter table public.stock_requests drop constraint %I', c);
  end loop;
end $$;
alter table public.financing_products add constraint financing_products_max_instalments_check check (max_instalments between 1 and 156);
alter table public.financing_plans add constraint financing_plans_weeks_check check (weeks between 1 and 156);
alter table public.stock_requests add constraint stock_requests_instalment_count_check check (instalment_count between 1 and 156);

insert into public.financing_products (code, name, tagline, structure, min_minor, max_minor, guarantor_roles,
                                       max_instalments, savings_multiple, requires_3_months, flat_fee_minor, sort, active)
values ('boda', 'Boda Finance',
        'Your own e-boda or petrol boda: registration, tracker and cover included. 15% deposit, 24 months',
        'murabaha', 10000000, 35000000, array['chama'], 104, 0, false, null, 3, true)
on conflict (code) do nothing;
update public.financing_products set sort = 4 where code = 'school_fees';
update public.financing_products set sort = 5 where code = 'qard';

insert into public.financing_plans (code, product_code, name, weeks, markup_bps, deposit_bps, sort)
values ('boda_104', 'boda', '24 months · 104 weekly payments · 45%', 104, 4500, 1500, 30)
on conflict (code) do nothing;

-- One open boda per rider; first boda up to KSh 280,000 (fits the Kiri package), then 350,000.
insert into public.plan_rules (plan_code, label, min_completed, min_member_days, caps_minor, ladder_on, weekly_ceiling_bps, open_scope)
values ('boda_104', 'Boda Finance', 0, 0, array[28000000, 35000000], 'product', null, 'product')
on conflict (plan_code) do update set label = excluded.label, min_completed = excluded.min_completed,
  min_member_days = excluded.min_member_days, caps_minor = excluded.caps_minor, ladder_on = excluded.ladder_on,
  weekly_ceiling_bps = excluded.weekly_ceiling_bps, open_scope = excluded.open_scope;

-- Bodas now have their own product, so the asset tagline stops offering one.
update public.financing_products set tagline = 'A fridge, freezer, solar kit, shelves or tools for your business. Pesara pays the dealer. 20% deposit' where code = 'asset';
