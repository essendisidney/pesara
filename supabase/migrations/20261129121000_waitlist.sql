-- Website waitlist. The public site can add a row; nobody outside admins can read them.
create table public.waitlist (
  id bigint generated always as identity primary key,
  full_name text not null check (length(full_name) between 2 and 80),
  phone text not null unique check (phone ~ '^254[17][0-9]{8}$'),
  interest text not null check (interest in ('chama', 'duka', 'both')),
  created_at timestamptz not null default now()
);

alter table public.waitlist enable row level security;

create policy "anyone can join the waitlist" on public.waitlist
  for insert to anon, authenticated with check (true);
create policy "admins read the waitlist" on public.waitlist
  for select to authenticated using (public.is_admin());

revoke all on public.waitlist from anon, authenticated;
grant insert (full_name, phone, interest) on public.waitlist to anon, authenticated;
-- Row level security above limits this to admins.
grant select on public.waitlist to authenticated;
