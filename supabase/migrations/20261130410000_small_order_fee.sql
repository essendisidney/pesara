-- Small orders: when Pesara finances KSh 5,000 or less, the processing fee is KSh 500.
-- A KSh 5,000 order is a KSh 750 deposit and KSh 500 fee upfront (KSh 1,250).
update public.fee_bands set min_minor = 500001 where min_minor = 1 and max_minor = 1500000;
insert into public.fee_bands (min_minor, max_minor, fee_minor) values (1, 500000, 50000);
