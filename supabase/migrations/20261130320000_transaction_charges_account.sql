-- Expense account for M-Pesa and bank transaction charges.
insert into public.ledger_accounts (code, name, type) values ('5110', 'M-Pesa and bank transaction charges', 'expense')
on conflict (code) do nothing;
