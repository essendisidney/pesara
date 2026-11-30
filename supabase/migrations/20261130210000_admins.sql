-- Admins: Sidney (seeded in foundation) and Jamilasofia's two lines.
insert into public.admin_phones (phone) values ('254704770221'), ('254737980076') on conflict do nothing;
update public.profiles set role = 'admin', status = 'active' where phone in ('254704770221', '254737980076') and role <> 'admin';
