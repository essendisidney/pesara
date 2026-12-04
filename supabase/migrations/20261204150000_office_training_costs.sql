-- A cost line for office and training spending (printing, photocopies, food and drinks at staff training).
insert into public.ledger_accounts (code, name, type)
select '5500', 'Office, printing and staff training', 'expense'
where not exists (select 1 from public.ledger_accounts where code = '5500' and owner_id is null);
