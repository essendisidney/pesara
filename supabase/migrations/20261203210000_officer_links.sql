-- Each field officer gets a personal website link (pesara.ke/?src=mary) and QR card.
-- A website lead that came through an officer's link goes to that officer, not to the nearest one.
create table if not exists public.officer_links (
  slug text primary key check (slug ~ '^[a-z0-9-]{3,30}$'),
  officer_id uuid not null unique references public.profiles (id),
  created_at timestamptz not null default now()
);
alter table public.officer_links enable row level security;
drop policy if exists officer_links_staff_read on public.officer_links;
create policy officer_links_staff_read on public.officer_links for select to authenticated
  using (public.is_admin() or public.is_operations() or officer_id = auth.uid());
revoke insert, update, delete on public.officer_links from anon, authenticated;

-- Only link officers whose profile exists (a fresh test database has none).
insert into public.officer_links (slug, officer_id)
select v.slug, v.officer_id::uuid from (values
  ('mary', '9ac0998c-1e00-4e17-b7af-ecd23208b624'),
  ('irene', '7ca67001-6ca0-4bab-8591-eff27dc97d68'),
  ('hafsa', 'c36aaa81-56f1-43a2-b6eb-5f73ab0e467a'),
  ('fredrick', '6ea28a46-18c7-4c1e-bd5d-9f5b8865e632')
) v(slug, officer_id)
where exists (select 1 from public.profiles p where p.id = v.officer_id::uuid)
on conflict do nothing;

create or replace function public.my_link() returns text
language sql stable security definer set search_path to '' as $$
  select 'https://pesara.ke/?src=' || slug from public.officer_links where officer_id = auth.uid();
$$;
revoke all on function public.my_link() from public, anon;
grant execute on function public.my_link() to authenticated;

do $$ declare d text := pg_get_functiondef('public.submit_web_lead(text,text,text,text,bigint,text,text)'::regprocedure);
  o text := $o$  v_officer := public.lead_officer(v_area);$o$;
  n text := $n$  -- Came through an officer's own link or QR card: that officer gets the lead.
  select l.officer_id into v_officer from public.officer_links l join public.profiles p on p.id = l.officer_id
   where l.slug = v_src and p.status::text = 'active';
  if v_officer is null then v_officer := public.lead_officer(v_area); end if;$n$;
begin
  if position('officer_links' in d) > 0 then return; end if;
  if position(o in d) = 0 then raise exception 'anchor not found'; end if;
  execute replace(d, o, n);
end $$;
