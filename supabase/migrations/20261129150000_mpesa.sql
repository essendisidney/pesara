-- Step 5: M-Pesa STK push requests. Written only by edge functions using the service key.
create table public.mpesa_requests (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.profiles (id),
  stock_request_id uuid not null references public.stock_requests (id),
  phone text not null,
  amount_minor bigint not null check (amount_minor > 0 and amount_minor % 100 = 0),
  checkout_request_id text unique,
  merchant_request_id text,
  status text not null default 'pending' check (status in ('pending', 'success', 'failed')),
  result_code int,
  result_desc text,
  receipt text,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);

create index on public.mpesa_requests (member_id);
alter table public.mpesa_requests enable row level security;
create policy "own or admin" on public.mpesa_requests for select to authenticated
  using (member_id = auth.uid() or public.is_admin());
revoke insert, update, delete on public.mpesa_requests from anon, authenticated;
grant select on public.mpesa_requests to authenticated;
