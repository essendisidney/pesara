-- Khadija rejoins Pesara as Head of Finance, approved by Sidney on 3 Dec 2026.
-- Her number is an admin number (finance): she signs in with an SMS code and lands on the admin home.
-- (On the live project her account was also created ahead of her first sign-in, named "Khadija".)
insert into public.admin_phones (phone) values ('254727487654') on conflict do nothing;
update public.profiles set role = 'admin', status = 'active', full_name = coalesce(full_name, 'Khadija')
where phone = '254727487654';
