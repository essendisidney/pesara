import pg from 'pg';
import fs from 'node:fs';
const dir = '/home/claude/pesara-git/supabase/migrations/';
const c = new pg.Client({ host: '127.0.0.1', port: 55432, user: 'postgres', database: 'postgres' });
await c.connect();
await c.query(`drop database if exists pesara`); await c.query(`create database pesara`); await c.end();
const db = new pg.Client({ host: '127.0.0.1', port: 55432, user: 'postgres', database: 'pesara' });
await db.connect();
await db.query(`
do $$ begin create role anon; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
do $$ begin create role service_role; exception when duplicate_object then null; end $$;
create schema auth;
create table auth.users (id uuid primary key default gen_random_uuid(), phone text, instance_id uuid, aud text, role text, raw_app_meta_data jsonb, raw_user_meta_data jsonb, is_sso_user boolean default false, is_anonymous boolean default false, created_at timestamptz default now(), updated_at timestamptz default now(), last_sign_in_at timestamptz);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.uid', true), '')::uuid $$;
create schema storage;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language sql immutable as $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
grant usage on schema public, auth, storage to authenticated, anon;
grant execute on function auth.uid() to authenticated, anon;
grant select, insert, update on storage.objects to authenticated;
alter default privileges in schema public grant all on tables to anon, authenticated;`);
let n = 0;
for (const f of fs.readdirSync(dir).sort()) {
  try { await db.query(fs.readFileSync(dir + f, 'utf8')); n++; }
  catch (e) { console.log('FAILED', f, e.message); process.exit(1); }
}
console.log('migrations applied', n);
console.log((await db.query(`select count(*) from pg_proc where pronamespace='public'::regnamespace`)).rows[0]);
await db.end();
