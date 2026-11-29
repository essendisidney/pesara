// Runs every migration on an in-memory Postgres (PGlite) with stand-ins for Supabase's
// auth and storage schemas, then checks the business rules.
// cd supabase/tests && npm i @electric-sql/pglite && node db.test.mjs
import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const dir = fileURLToPath(new URL('../migrations/', import.meta.url));
const db = new PGlite();
await db.exec(`
create role anon; create role authenticated;
create schema auth;
create table auth.users (id uuid primary key default gen_random_uuid(), phone text);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.uid', true), '')::uuid $$;
create schema storage;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language sql immutable as $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
grant usage on schema public, auth, storage to authenticated, anon;
grant execute on function auth.uid() to authenticated, anon;
grant select, insert, update on storage.objects to authenticated;
`);
// Supabase gives these roles broad default grants; the migrations narrow them.
await db.exec(`alter default privileges in schema public grant all on tables to anon, authenticated;`);
for (const f of fs.readdirSync(dir).sort()) await db.exec(fs.readFileSync(dir + f, 'utf8'));

let failures = 0;
const pass = (m) => console.log('PASS', m);
const fail = (m) => { failures++; console.log('FAIL', m); };
const as = async (uid, sql, params) => {
  await db.exec(`set role ${uid ? 'authenticated' : 'anon'}; select set_config('request.jwt.uid','${uid ?? ''}',false);`);
  try { return await db.query(sql, params); } finally { await db.exec(`reset role; select set_config('request.jwt.uid','',false);`); }
};
const service = (sql, params) => db.query(sql, params); // no user = service key
async function denied(uid, sql, msg, match) {
  try { await as(uid, sql); fail(msg + ' (was allowed)'); }
  catch (e) { (!match || e.message.includes(match)) ? pass(msg) : fail(`${msg}: unexpected error ${e.message}`); }
}
const one = async (uid, sql) => (await as(uid, sql)).rows[0];

// ---------- accounts
const newUser = async (phone) => (await db.query(`insert into auth.users(phone) values ($1) returning id`, [phone])).rows[0].id;
const admin = await newUser('254722210711');
const wanjiku = await newUser('254700000001');
const otieno = await newUser('254700000002');
(await one(admin, `select role, status from profiles where id='${admin}'`)).role === 'admin' ? pass('admin number becomes admin') : fail('admin role');
(await one(wanjiku, `select status from profiles where id='${wanjiku}'`)).status === 'pending_kyc' ? pass('new member starts pending') : fail('pending');
await denied(wanjiku, `update profiles set role='admin' where id='${wanjiku}'`, 'member cannot self-promote');
await denied(wanjiku, `update profiles set status='active' where id='${wanjiku}'`, 'member cannot self-approve');

// ---------- onboarding
await denied(wanjiku, `select submit_onboarding('Wanjiku Kamau','12345678','1990-01-01','${wanjiku}/a.jpg','${wanjiku}/b.jpg','${wanjiku}/s.jpg','v1')`, 'cannot submit without a duka', 'duka');
await as(wanjiku, `select save_duka('Mama Wanjiku Shop','General shop','Nairobi','Kawangware',4,1500000,'123456','Bidco distributor')`);
pass('member saves duka');
await denied(wanjiku, `select submit_onboarding('Wanjiku Kamau','12345678','2015-01-01','${wanjiku}/a.jpg','${wanjiku}/b.jpg','${wanjiku}/s.jpg','v1')`, 'under-18 rejected', '18');
await denied(wanjiku, `select submit_onboarding('Wanjiku Kamau','12345678','1990-01-01','${otieno}/a.jpg','${wanjiku}/b.jpg','${wanjiku}/s.jpg','v1')`, "cannot use someone else's photos", 'Upload');
await denied(wanjiku, `select submit_onboarding('Wanjiku','12345678','1990-01-01','${wanjiku}/a.jpg','${wanjiku}/b.jpg','${wanjiku}/s.jpg','v1')`, 'full name required', 'full name');
await as(wanjiku, `select submit_onboarding('Wanjiku Kamau','12345678','1990-01-01','${wanjiku}/a.jpg','${wanjiku}/b.jpg','${wanjiku}/s.jpg','v1')`);
(await one(wanjiku, `select status from profiles where id='${wanjiku}'`)).status === 'under_review' ? pass('submitted goes to review') : fail('review');
await as(otieno, `select save_duka('Otieno Hardware','Hardware','Kisumu','Kondele',2,800000,null,null)`);
await denied(otieno, `select submit_onboarding('Otieno Ouma','12345678','1985-05-05','${otieno}/a.jpg','${otieno}/b.jpg','${otieno}/s.jpg','v1')`, 'duplicate national ID blocked', 'already registered');

// storage folder rules
await as(wanjiku, `insert into storage.objects(bucket_id, name) values ('kyc', '${wanjiku}/id-front.jpg')`);
pass('member uploads into own folder');
await denied(wanjiku, `insert into storage.objects(bucket_id, name) values ('kyc', '${otieno}/id-front.jpg')`, "member cannot upload into another member's folder");
(await as(otieno, `select * from storage.objects`)).rows.length === 0 ? pass("member cannot see others' ID photos") : fail('photo leak');
(await as(admin, `select * from storage.objects`)).rows.length === 1 ? pass('admin can see ID photos') : fail('admin photos');

// ---------- review
await denied(wanjiku, `select review_member('${wanjiku}','approve',null)`, 'member cannot approve self', 'Only admins');
await denied(admin, `select review_member('${wanjiku}','reject','')`, 'reject needs a reason', 'note');
await as(admin, `select review_member('${wanjiku}','approve',null)`);
(await one(wanjiku, `select status from profiles where id='${wanjiku}'`)).status === 'active' ? pass('admin approves member') : fail('approve');
(await as(wanjiku, `select * from member_reviews`)).rows.length === 1 ? pass('member sees their review') : fail('review visible');
(await as(otieno, `select * from dukas`)).rows.length === 1 ? pass('member sees only own duka') : fail('duka leak');

// ---------- stock
const items = JSON.stringify([{ name: 'Unga 2kg (bale)', qty: 10, unit_cost_minor: 220000 }, { name: 'Sugar 1kg (bale)', qty: 5, unit_cost_minor: 330000 }]);
await denied(otieno, `select create_stock_request('Bidco','0711000000','Till 555555','${items}'::jsonb,null)`, 'unapproved member cannot request stock', 'approved');
const reqId = (await one(wanjiku, `select create_stock_request('Bidco Distributor','0711000000','Till 555555','${items}'::jsonb,'Need before Friday') id`)).id;
(await one(wanjiku, `select requested_total_minor t from stock_requests`)).t === 3850000 ? pass('request total computed (KSh 38,500)') : fail('total');
await denied(wanjiku, `select create_stock_request('Bidco','0711000000','Till 555555','${items}'::jsonb,null)`, 'only one open order at a time', 'open stock order');
await denied(wanjiku, `select make_stock_offer('${reqId}',3850000,300000,4,'weekly',current_date+7,3,null)`, 'member cannot make offers', 'Only admins');
await denied(admin, `select make_stock_offer('${reqId}',3850050,300000,4,'weekly',current_date+7,3,null)`, 'offer must be whole shillings', 'whole shillings');
await denied(admin, `select make_stock_offer('${reqId}',3850000,3000000,4,'weekly',current_date+7,3,null)`, 'excessive markup blocked', 'too high');
await as(admin, `select make_stock_offer('${reqId}',3850000,300000,3,'weekly',current_date+7,3,'Delivered Thursday')`);
(await one(wanjiku, `select sale_price_minor s, status from stock_requests`)).s === 4150000 ? pass('sale price = cost + markup (KSh 41,500)') : fail('sale price');
await denied(admin, `select mark_supplier_paid('${reqId}','QWE123ABC')`, 'cannot pay supplier before acceptance', 'after the member accepts');
await denied(otieno, `select respond_to_stock_offer('${reqId}', true)`, "other member cannot accept someone's offer", 'no open offer');
await as(wanjiku, `select respond_to_stock_offer('${reqId}', true)`);
const sched = (await as(wanjiku, `select seq, amount_minor, due_date from stock_instalments order by seq`)).rows;
const schedSum = sched.reduce((s, r) => s + r.amount_minor, 0);
console.log('   schedule:', sched.map((r) => `${r.seq}: KSh ${r.amount_minor / 100} on ${r.due_date.toISOString().slice(0, 10)}`).join(' | '));
schedSum === 4150000 && sched.every((r) => r.amount_minor % 100 === 0) ? pass('instalments add up exactly, whole shillings') : fail('schedule sum');
(sched[1].due_date - sched[0].due_date) / 86400000 === 7 ? pass('weekly due dates') : fail('weekly');
await denied(admin, `select record_stock_payment('${reqId}',100000,'MPESA1','mpesa')`, 'no payments before supplier is paid', 'not taking payments');
await as(admin, `select mark_supplier_paid('${reqId}','KCB-TRF-001')`);
await as(wanjiku, `select confirm_stock_delivered('${reqId}')`);
pass('member confirms delivery');
await denied(wanjiku, `select record_stock_payment('${reqId}',100000,'FAKE1','mpesa')`, 'member cannot record own payment', 'Only admins');

// M-Pesa callback (service key) pays the first instalment twice; second time is a no-op.
const p1 = (await service(`select record_stock_payment('${reqId}',1383300,'QKX1AB2CD3','mpesa') id`)).rows[0].id;
const p1again = (await service(`select record_stock_payment('${reqId}',1383300,'QKX1AB2CD3','mpesa') id`)).rows[0].id;
p1 === p1again ? pass('repeated M-Pesa callback recorded once') : fail('idempotent payment');
(await one(wanjiku, `select paid_minor from stock_instalments where seq=1`)).paid_minor === 1383300 ? pass('first instalment marked paid') : fail('alloc');
await denied(admin, `select record_stock_payment('${reqId}',5000000,'BIG1','cash')`, 'overpayment refused', 'more than');
await as(admin, `select record_stock_payment('${reqId}',2766700,'CASH-0002','cash')`);
const done = await one(wanjiku, `select status, paid_minor, profit_recognised_minor from stock_requests`);
done.status === 'completed' && done.profit_recognised_minor === 300000 ? pass('order completes; full KSh 3,000 profit recognised') : fail(JSON.stringify(done));

// Ledger must balance and match the story.
const bal = (await service(`select a.code, sum(l.debit_minor - l.credit_minor)::bigint bal from journal_lines l join ledger_accounts a on a.id=l.account_id group by a.code order by a.code`)).rows;
const b = Object.fromEntries(bal.map((r) => [r.code, Number(r.bal)]));
console.log('   balances (KSh):', Object.entries(b).map(([k, v]) => `${k}=${v / 100}`).join(' '));
const total = Object.values(b).reduce((s, v) => s + v, 0);
total === 0 && b['1200'] === 0 && b['2100'] === 0 && b['4000'] === -300000 && b['1000'] === 4150000 && b['1100'] === -3850000
  ? pass('ledger balances: receivable cleared, deferred profit fully earned') : fail('ledger');
(await as(wanjiku, `select * from journal_entries`)).rows.length === 0 ? pass('members cannot read the ledger') : fail('ledger leak');
await denied(admin, `delete from stock_payments`, 'payments cannot be deleted');

// Decline + expiry paths
await as(admin, `select review_member('${otieno}','more_info','Please retake the ID photo')`).catch(() => {});
const r2 = (await one(wanjiku, `select create_stock_request('Unilever','0711000001','Paybill 222222 acc 99','${JSON.stringify([{ name: 'Soap', qty: 20, unit_cost_minor: 15000 }])}'::jsonb,null) id`)).id;
await as(admin, `select make_stock_offer('${r2}',300000,20000,1,'monthly',current_date+30,1,null)`);
await service(`update stock_requests set offer_expires_at = now() - interval '1 minute' where id='${r2}'`);
await as(wanjiku, `select respond_to_stock_offer('${r2}', true)`);
(await one(wanjiku, `select status from stock_requests where id='${r2}'`)).status === 'expired' ? pass('expired offer cannot be accepted') : fail('expiry');

// Waitlist
await as(null, `insert into waitlist (full_name, phone, interest) values ('Amina Test', '254711000000', 'duka')`);
pass('public can join waitlist');
await denied(null, `select * from waitlist`, 'public cannot read waitlist');
(await as(wanjiku, `select * from waitlist`)).rows.length === 0 ? pass('members cannot read waitlist') : fail('waitlist leak');

console.log(failures ? `\n${failures} FAILED` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
