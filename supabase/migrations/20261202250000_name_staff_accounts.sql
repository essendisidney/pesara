-- Two staff accounts signed in before their names were set, so audit trails showed them as "?".
update public.profiles set full_name = 'Faruq' where phone = '254748304904' and full_name is null;
update public.profiles set full_name = 'Florence Wakio' where phone = '254757889320' and full_name is null;
