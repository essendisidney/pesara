-- Partner, investor, press and scholar enquiries from pesara.ke/contact.
-- Anyone may send one; only admins can read them.
create table public.enquiries (
  id bigint generated always as identity primary key,
  full_name text not null check (length(full_name) between 2 and 80),
  organisation text check (organisation is null or length(organisation) <= 120),
  email text not null check (length(email) <= 160 and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  phone text check (phone is null or length(phone) <= 30),
  country text check (country is null or length(country) <= 60),
  kind text not null check (kind in ('supplier', 'group', 'investor', 'scholar', 'press', 'other')),
  message text not null check (length(message) between 5 and 2000),
  created_at timestamptz not null default now()
);

alter table public.enquiries enable row level security;
create policy "anyone can send an enquiry" on public.enquiries for insert to anon, authenticated with check (true);
create policy "admins read enquiries" on public.enquiries for select to authenticated using (public.is_admin());
revoke all on public.enquiries from anon, authenticated;
grant insert (full_name, organisation, email, phone, country, kind, message) on public.enquiries to anon, authenticated;
grant select on public.enquiries to authenticated;
