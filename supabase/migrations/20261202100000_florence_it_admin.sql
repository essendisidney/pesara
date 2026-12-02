-- Florence Wakio (IT) joins as admin, approved by Sidney on 2 Dec 2026, to test the app.
-- Her number lets her sign in with an SMS code; the profile becomes admin on first sign-in.
insert into public.admin_phones (phone) values ('254757889320') on conflict do nothing;
update public.profiles set role = 'admin', status = 'active', full_name = coalesce(full_name, 'Florence Wakio')
where phone = '254757889320' and role::text = 'member';
