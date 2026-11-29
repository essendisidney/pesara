import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
// Runs the migration on an in-memory Postgres (PGlite) with stand-ins for Supabase's auth schema.
// cd supabase/tests && npm i @electric-sql/pglite && node foundation.test.mjs
const db = new PGlite();
await db.exec(`
create role anon; create role authenticated;
create schema auth;
create table auth.users (id uuid primary key default gen_random_uuid(), phone text);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.uid', true), '')::uuid $$;
grant usage on schema public to authenticated, anon;
grant usage on schema auth to authenticated, anon;
grant execute on function auth.uid() to authenticated, anon;
`);
await db.exec(fs.readFileSync(fileURLToPath(new URL('../migrations/20261129120000_foundation.sql', import.meta.url)), 'utf8'));
await db.exec(`grant select, update on all tables in schema public to authenticated;`); // Supabase default grants, then our revokes re-applied:
await db.exec(`revoke insert, update, delete on public.profiles from anon, authenticated; grant update (full_name) on public.profiles to authenticated;
revoke all on public.admin_phones from anon, authenticated;`);
const ok = (m)=>console.log('PASS', m);
async function expectFail(sql, m){ try{ await db.exec(sql); console.log('FAIL (should have errored)', m);}catch(e){ ok(m+' -> '+e.message.slice(0,70)); } }

const a = (await db.query(`insert into auth.users(phone) values ('254722210711') returning id`)).rows[0].id;
const b = (await db.query(`insert into auth.users(phone) values ('254700000001') returning id`)).rows[0].id;
const c = (await db.query(`insert into auth.users(phone) values ('254700000002') returning id`)).rows[0].id;
const p = (await db.query(`select phone, role, status from public.profiles order by phone`)).rows;
console.log(p);
await expectFail(`insert into auth.users(phone) values (null)`, 'email-only signup rejected');

const as = async (uid, sql) => { await db.exec(`set role authenticated; select set_config('request.jwt.uid','${uid}',false);`); try { return await db.query(sql); } finally { await db.exec(`reset role; select set_config('request.jwt.uid','',false);`); } };
const seen = await as(b, `select phone from public.profiles`); console.log('member B sees', seen.rows.length, 'profile(s)'); 
const seenA = await as(a, `select phone from public.profiles`); console.log('admin sees', seenA.rows.length);
await as(b, `update public.profiles set full_name='Wanjiku Test' where id='${b}'`);
console.log('B name', (await db.query(`select full_name from public.profiles where id='${b}'`)).rows[0]);
try { await as(b, `update public.profiles set role='admin' where id='${b}'`); console.log('FAIL member self-promote'); } catch(e){ ok('member cannot change own role -> '+e.message.slice(0,50)); }
const cUpd = await as(b, `update public.profiles set full_name='x' where id='${c}'`); console.log('B updating C rows affected:', cUpd.affectedRows);

const lines = JSON.stringify([{account_code:'1200',debit_minor:500000},{account_code:'2000',credit_minor:500000}]);
try { await as(b, `select public.post_journal_entry('test','1','x','${lines}'::jsonb)`); console.log('FAIL member posted'); } catch(e){ ok('member cannot post -> '+e.message.slice(0,40)); }
const e1 = (await as(a, `select public.post_journal_entry('stock_order','SO-1','Stock for duka','${lines}'::jsonb) id`)).rows[0].id;
const e2 = (await as(a, `select public.post_journal_entry('stock_order','SO-1','Stock for duka','${lines}'::jsonb) id`)).rows[0].id;
console.log('idempotent retry same id:', e1===e2, 'lines:', (await db.query(`select count(*)::int n from public.journal_lines`)).rows[0].n);
const bad = JSON.stringify([{account_code:'1200',debit_minor:500000},{account_code:'2000',credit_minor:400000}]);
try { await as(a, `select public.post_journal_entry('stock_order','SO-2','x','${bad}'::jsonb)`); console.log('FAIL unbalanced'); } catch(e){ ok('unbalanced rejected -> '+e.message.slice(0,50)); }
await expectFail(`update public.journal_lines set debit_minor=1`, 'ledger lines cannot be edited');
await expectFail(`delete from public.journal_entries`, 'ledger entries cannot be deleted');
await expectFail(`delete from public.audit_log`, 'audit log cannot be deleted');
console.log('audit rows', (await db.query(`select action from public.audit_log`)).rows);
const bLedger = await as(b, `select * from public.journal_entries`); console.log('member sees ledger rows:', bLedger.rows.length);

// ---- waitlist
await db.exec(fs.readFileSync(fileURLToPath(new URL('../migrations/20261129121000_waitlist.sql', import.meta.url)), 'utf8'));
await db.exec(`set role anon`);
await db.exec(`insert into public.waitlist (full_name, phone, interest) values ('Amina Test', '254711000000', 'duka')`);
ok('anon can join waitlist');
try { await db.query(`select * from public.waitlist`); console.log('FAIL anon read waitlist'); } catch (e) { ok('anon cannot read waitlist'); }
try { await db.exec(`insert into public.waitlist (full_name, phone, interest) values ('X Y', '12345', 'duka')`); console.log('FAIL bad phone'); } catch (e) { ok('bad phone rejected'); }
await db.exec(`reset role`);
console.log('admin sees waitlist:', (await as(a, `select count(*)::int n from public.waitlist`)).rows[0].n);
