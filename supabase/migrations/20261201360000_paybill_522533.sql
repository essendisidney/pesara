-- Pesara's paybill moves to the KCB merchant number on the new payment sign: Paybill 522533, Account 8170860.
-- The app and SMS read payment_settings; the staff guides quoted the old number in their text.
update public.payment_settings set paybill = '522533', account_no = '8170860', updated_at = now()
where paybill <> '522533' or account_no is distinct from '8170860';

update public.staff_guides set body =
  replace(replace(replace(replace(body,
    'KCB Paybill 522522, account 1358798931', 'Paybill 522533, account 8170860'),
    'Paybill 522522, account 1358798931', 'Paybill 522533, account 8170860'),
    'Paybill 522522, Akaunti 1358798931', 'Paybill 522533, Akaunti 8170860'),
    'Paybill 522522', 'Paybill 522533 (account 8170860)'),
  updated_at = now()
where body like '%522522%';
