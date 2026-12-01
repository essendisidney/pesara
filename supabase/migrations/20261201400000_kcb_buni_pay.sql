-- Pay now with M-Pesa through KCB BUNI (Paybill 522533, account 8170860), like Little Scientist.
-- The button shows only when online_pay is on; switch it on once the KCB keys are in and a KSh 1 test works.
alter table public.payment_settings add column if not exists online_pay boolean not null default false;
