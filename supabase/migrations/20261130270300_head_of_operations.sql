-- Makelo, Head of Operations.
insert into public.operations_phones (phone) values ('254781465923') on conflict do nothing;
update public.profiles set role = 'operations', status = 'active' where phone = '254781465923' and role::text = 'member';
