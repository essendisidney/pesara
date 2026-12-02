-- Faruq joins as Ops Lead (operations role). His number lets him sign in with an SMS code; the profile becomes
-- operations on first sign-in, or now if he has already tried.
insert into public.operations_phones (phone) values ('254748304904') on conflict do nothing;
update public.profiles set role = 'operations', status = 'active', full_name = coalesce(full_name, 'Faruq')
where phone = '254748304904' and role::text = 'member';
