-- A financed order that will not be paid back is closed as written off. Its own migration,
-- because a new enum value cannot be used in the same transaction that adds it.
alter type public.stock_status add value if not exists 'written_off';
