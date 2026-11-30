-- Head of Operations: a separate role from admin (finance), for segregation of duties.
alter type public.app_role add value if not exists 'operations';
