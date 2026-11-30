-- New processing fee band: when Pesara finances KSh 15,001 to 20,000 the fee is KSh 1,500
-- (e.g. KSh 20,000 of stock: 3,000 deposit, 17,000 financed, 1,500 fee). 20,001 to 30,000 stays KSh 2,000.
update public.fee_bands set min_minor = 2000001 where min_minor = 1500001 and max_minor = 3000000;
insert into public.fee_bands (min_minor, max_minor, fee_minor) values (1500001, 2000000, 150000);
