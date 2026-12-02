-- Wholesaler directory (who Pesara pays, how, and how much has gone through them) and a price checker
-- (officers log wholesale prices they see; everyone gets the 60-day market average per item).

create table if not exists public.wholesalers (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 2 and 80),
  phone text check (phone is null or phone ~ '^254[17][0-9]{8}$'),
  market text check (market is null or length(market) <= 60),
  town text check (town is null or length(town) <= 60),
  pays_via text check (pays_via is null or length(pays_via) <= 80),
  note text check (note is null or length(note) <= 300),
  active boolean not null default true,
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now()
);
create unique index if not exists wholesalers_name_town on public.wholesalers (lower(name), lower(coalesce(town, '')));
alter table public.wholesalers enable row level security;
drop policy if exists "staff read wholesalers" on public.wholesalers;
create policy "staff read wholesalers" on public.wholesalers for select to authenticated using ((select public.is_officer()));
revoke insert, update, delete on public.wholesalers from anon, authenticated;

create table if not exists public.price_observations (
  id bigint generated always as identity primary key,
  item text not null check (length(item) between 2 and 60),
  unit text not null check (length(unit) between 1 and 30),
  price_minor bigint not null check (price_minor > 0 and price_minor % 100 = 0 and price_minor <= 100000000),
  wholesaler_name text check (wholesaler_name is null or length(wholesaler_name) <= 80),
  town text check (town is null or length(town) <= 60),
  observed_by uuid not null references public.profiles (id),
  observed_at timestamptz not null default now()
);
create index if not exists price_observations_item on public.price_observations (lower(item), lower(unit), observed_at desc);
alter table public.price_observations enable row level security;
drop policy if exists "staff read prices" on public.price_observations;
create policy "staff read prices" on public.price_observations for select to authenticated using ((select public.is_officer()));
revoke insert, update, delete on public.price_observations from anon, authenticated;

create or replace function public.save_wholesaler(p_id uuid, p_name text, p_phone text, p_market text, p_town text, p_pays_via text, p_note text, p_active boolean default true)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_phone text := nullif('254' || right(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), 9), '254');
begin
  if not public.is_officer() then raise exception 'Staff only'; end if;
  if length(trim(coalesce(p_name, ''))) < 2 then raise exception 'Enter the wholesaler''s name'; end if;
  if v_phone is not null and v_phone !~ '^254[17][0-9]{8}$' then raise exception 'Enter a Kenyan mobile number, or leave it empty'; end if;
  if p_id is null then
    insert into public.wholesalers (name, phone, market, town, pays_via, note, created_by)
    values (trim(p_name), v_phone, nullif(trim(p_market), ''), nullif(trim(p_town), ''), nullif(trim(p_pays_via), ''), nullif(trim(p_note), ''), auth.uid())
    on conflict (lower(name), lower(coalesce(town, ''))) do update set phone = coalesce(excluded.phone, public.wholesalers.phone),
      market = coalesce(excluded.market, public.wholesalers.market), pays_via = coalesce(excluded.pays_via, public.wholesalers.pays_via),
      note = coalesce(excluded.note, public.wholesalers.note), active = true
    returning id into v_id;
  else
    update public.wholesalers set name = trim(p_name), phone = v_phone, market = nullif(trim(p_market), ''), town = nullif(trim(p_town), ''),
      pays_via = nullif(trim(p_pays_via), ''), note = nullif(trim(p_note), ''), active = coalesce(p_active, true)
    where id = p_id returning id into v_id;
    if v_id is null then raise exception 'Wholesaler not found'; end if;
  end if;
  return v_id;
end;
$$;
revoke execute on function public.save_wholesaler(uuid, text, text, text, text, text, text, boolean) from public, anon;
grant execute on function public.save_wholesaler(uuid, text, text, text, text, text, text, boolean) to authenticated;

-- The directory with what has gone through each wholesaler, plus suppliers used on orders but not yet listed.
create or replace function public.wholesaler_list() returns jsonb
language sql stable security definer set search_path = '' as $$
  with paid as (
    select lower(trim(supplier_name)) k, max(trim(supplier_name)) as name, max(supplier_payment) as pays_via, count(*) as orders,
           sum(cost_minor) as paid_minor, max(supplier_paid_at) as last_at
    from public.stock_requests where supplier_paid_at is not null and supplier_name is not null group by 1
  )
  select case when not public.is_officer() then null else jsonb_build_object(
    'listed', coalesce((select jsonb_agg(jsonb_build_object('id', w.id, 'name', w.name, 'phone', w.phone, 'market', w.market, 'town', w.town,
        'pays_via', w.pays_via, 'note', w.note, 'active', w.active, 'orders', coalesce(p.orders, 0), 'paid_minor', coalesce(p.paid_minor, 0), 'last_at', p.last_at)
        order by coalesce(p.paid_minor, 0) desc, w.name) from public.wholesalers w left join paid p on p.k = lower(trim(w.name))), '[]'::jsonb),
    'unlisted', coalesce((select jsonb_agg(jsonb_build_object('name', p.name, 'pays_via', p.pays_via, 'orders', p.orders, 'paid_minor', p.paid_minor, 'last_at', p.last_at)
        order by p.paid_minor desc) from paid p where not exists (select 1 from public.wholesalers w where lower(trim(w.name)) = p.k)), '[]'::jsonb)) end;
$$;
revoke execute on function public.wholesaler_list() from public, anon;
grant execute on function public.wholesaler_list() to authenticated;

create or replace function public.log_price(p_item text, p_unit text, p_price_minor bigint, p_wholesaler text, p_town text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_officer() then raise exception 'Staff only'; end if;
  if length(trim(coalesce(p_item, ''))) < 2 then raise exception 'Enter the item, e.g. Sugar'; end if;
  if length(trim(coalesce(p_unit, ''))) < 1 then raise exception 'Enter the unit, e.g. 50kg bag'; end if;
  if p_price_minor is null or p_price_minor <= 0 or p_price_minor % 100 <> 0 then raise exception 'Enter the price in whole shillings'; end if;
  if (select count(*) from public.price_observations where observed_by = auth.uid() and observed_at > now() - interval '1 hour') >= 60 then
    raise exception 'That is a lot of prices in an hour. Try again later';
  end if;
  insert into public.price_observations (item, unit, price_minor, wholesaler_name, town, observed_by)
  values (initcap(trim(p_item)), lower(trim(p_unit)), p_price_minor, nullif(trim(p_wholesaler), ''), nullif(trim(p_town), ''), auth.uid());
end;
$$;
revoke execute on function public.log_price(text, text, bigint, text, text) from public, anon;
grant execute on function public.log_price(text, text, bigint, text, text) to authenticated;

-- Market prices over the last 60 days: average, lowest (and where), highest, how many sightings, latest.
create or replace function public.price_board(p_search text default null) returns jsonb
language sql stable security definer set search_path = '' as $$
  with o as (
    select * from public.price_observations
    where observed_at > now() - interval '60 days'
      and (coalesce(trim(p_search), '') = '' or item ilike '%' || trim(p_search) || '%')
  ), g as (
    select lower(item) ik, unit, max(item) as item, round(avg(price_minor) / 100) * 100 as avg_minor, min(price_minor) as low_minor,
      max(price_minor) as high_minor, count(*) as n, max(observed_at) as last_at
    from o group by lower(item), unit
  )
  select case when not public.is_officer() then null else coalesce(jsonb_agg(jsonb_build_object(
    'item', g.item, 'unit', g.unit, 'avg_minor', g.avg_minor, 'low_minor', g.low_minor, 'high_minor', g.high_minor, 'n', g.n, 'last_at', g.last_at,
    'low_where', (select coalesce(o.wholesaler_name, o.town) from o where lower(o.item) = g.ik and o.unit = g.unit and o.price_minor = g.low_minor order by o.observed_at desc limit 1))
    order by g.n desc, g.item), '[]'::jsonb) end
  from g;
$$;
revoke execute on function public.price_board(text) from public, anon;
grant execute on function public.price_board(text) to authenticated;
