-- Field tools: duka locations for the officer's route, and notes on an order (typed or a short voice note).

alter table public.dukas add column if not exists lat numeric(9, 6) check (lat is null or lat between -5 and 5);
alter table public.dukas add column if not exists lng numeric(9, 6) check (lng is null or lng between 33 and 42.5);
alter table public.dukas add column if not exists located_at timestamptz;
alter table public.dukas add column if not exists located_by uuid references public.profiles (id);

-- The officer standing at the duka saves where it is (Kenya only). A member can save their own.
create or replace function public.save_duka_location(p_member uuid, p_lat numeric, p_lng numeric) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not (p_member = auth.uid() or (public.is_officer() and (public.is_admin() or public.is_operations()
          or exists (select 1 from public.profiles p where p.id = p_member and p.registered_by = auth.uid())
          or exists (select 1 from public.stock_requests r where r.member_id = p_member and r.entered_by = auth.uid())))) then
    raise exception 'Not allowed';
  end if;
  if p_lat is null or p_lng is null or p_lat not between -5 and 5 or p_lng not between 33 and 42.5 then
    raise exception 'That location is not in Kenya. Try again outside, with location switched on';
  end if;
  update public.dukas set lat = round(p_lat, 6), lng = round(p_lng, 6), located_at = now(), located_by = auth.uid() where owner_id = p_member;
  if not found then raise exception 'This member has no duka details yet'; end if;
end;
$$;
revoke execute on function public.save_duka_location(uuid, numeric, numeric) from public, anon;
grant execute on function public.save_duka_location(uuid, numeric, numeric) to authenticated;

-- Where the officer's clients are, for ordering today's visits nearest first.
create or replace function public.my_client_locations() returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when not public.is_officer() then null else coalesce(jsonb_agg(jsonb_build_object(
    'member_id', p.id, 'phone', p.phone, 'name', p.full_name, 'duka', d.name, 'town', d.town, 'lat', d.lat, 'lng', d.lng)), '[]'::jsonb) end
  from public.profiles p join public.dukas d on d.owner_id = p.id
  where (public.is_admin() or public.is_operations() or p.registered_by = auth.uid()
         or exists (select 1 from public.stock_requests r where r.member_id = p.id and r.entered_by = auth.uid()));
$$;
revoke execute on function public.my_client_locations() from public, anon;
grant execute on function public.my_client_locations() to authenticated;

create table if not exists public.order_notes (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.stock_requests (id),
  author_id uuid not null references public.profiles (id),
  body text check (body is null or length(body) between 1 and 1000),
  audio_path text,
  seconds int check (seconds is null or seconds between 1 and 120),
  created_at timestamptz not null default now(),
  check (body is not null or audio_path is not null)
);
create index if not exists order_notes_request on public.order_notes (request_id, created_at desc);
alter table public.order_notes enable row level security;
drop policy if exists "staff read notes" on public.order_notes;
create policy "staff read notes" on public.order_notes for select to authenticated using ((select public.is_officer()));
revoke insert, update, delete on public.order_notes from anon, authenticated;

create or replace function public.add_order_note(p_request uuid, p_body text, p_audio_path text, p_seconds int default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not public.is_officer() then raise exception 'Staff only'; end if;
  if not exists (select 1 from public.stock_requests where id = p_request) then raise exception 'Order not found'; end if;
  if p_audio_path is not null and (storage.foldername(p_audio_path))[1] <> p_request::text then raise exception 'Recording is in the wrong folder'; end if;
  if nullif(trim(coalesce(p_body, '')), '') is null and p_audio_path is null then raise exception 'Type a note or record one'; end if;
  insert into public.order_notes (request_id, author_id, body, audio_path, seconds)
  values (p_request, auth.uid(), nullif(trim(p_body), ''), p_audio_path, p_seconds) returning id into v_id;
  return v_id;
end;
$$;
revoke execute on function public.add_order_note(uuid, text, text, int) from public, anon;
grant execute on function public.add_order_note(uuid, text, text, int) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('voice-notes', 'voice-notes', false, 3145728, array['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg', 'audio/aac', 'audio/x-m4a'])
on conflict (id) do nothing;
drop policy if exists "staff upload voice notes" on storage.objects;
create policy "staff upload voice notes" on storage.objects for insert to authenticated
  with check (bucket_id = 'voice-notes' and (select public.is_officer()));
drop policy if exists "staff read voice notes" on storage.objects;
create policy "staff read voice notes" on storage.objects for select to authenticated
  using (bucket_id = 'voice-notes' and (select public.is_officer()));
