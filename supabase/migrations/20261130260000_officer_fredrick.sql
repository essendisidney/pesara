-- Field officer Fredrick Mukhebi.
insert into public.officer_phones (phone) values ('254718897673') on conflict do nothing;
update public.profiles set role = 'officer', status = 'active' where phone = '254718897673' and role = 'member';
