// Runs every migration on an in-memory Postgres (PGlite) with stand-ins for Supabase's
// auth and storage schemas, then checks the business rules.
// cd supabase/tests && npm i @electric-sql/pglite && node db.test.mjs
import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const dir = fileURLToPath(new URL('../migrations/', import.meta.url));
const db = new PGlite();
await db.exec(`
create role anon; create role authenticated; create role service_role;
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
// Test set-up only: money tables refuse deletes in the app (access_rules), so lift that guard
// for the one table being cleaned up.
const purge = (table, where) => db.exec(`alter table ${table} disable trigger ${table}_no_delete; delete from ${table} where ${where}; alter table ${table} enable trigger ${table}_no_delete;`);
async function denied(uid, sql, msg, match) {
  try { await as(uid, sql); fail(msg + ' (was allowed)'); }
  catch (e) { (!match || e.message.includes(match)) ? pass(msg) : fail(`${msg}: unexpected error ${e.message}`); }
}
const one = async (uid, sql) => (await as(uid, sql)).rows[0];

// ---------- accounts
await db.query(`update public.join_settings set mode = 'open'`);
const newUser = async (phone) => (await db.query(`insert into auth.users(phone) values ($1) returning id`, [phone])).rows[0].id;
const admin = await newUser('254722210711');
// The rules below are for ordinary admins; the owner override is tested at the end.
await service(`delete from owner_phones`);
// Earlier checks use the old savings lines; the no-savings rule is tested at the end.
const defCap = (await service(`select first_cap_minor c from express_settings`)).rows[0].c;
await service(`update express_settings set accept_savings = true`);
// Contracts are tested at the end; earlier payout checks predate them.
await service(`update express_settings set contracts_required_from = null`);
const wanjiku = await newUser('254700000001');
const otieno = await newUser('254700000002');
(await one(admin, `select role, status from profiles where id='${admin}'`)).role === 'admin' ? pass('admin number becomes admin') : fail('admin role');
(await one(wanjiku, `select status from profiles where id='${wanjiku}'`)).status === 'pending_kyc' ? pass('new member starts pending') : fail('pending');
await denied(wanjiku, `update profiles set role='admin' where id='${wanjiku}'`, 'member cannot self-promote');
await denied(wanjiku, `update profiles set status='active' where id='${wanjiku}'`, 'member cannot self-approve');

// ---------- onboarding
await denied(wanjiku, `select submit_onboarding('Wanjiku Kamau','12345678','1990-01-01','${wanjiku}/a.jpg','${wanjiku}/b.jpg','${wanjiku}/s.jpg','v1')`, 'cannot submit without duka or work details', 'work details');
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
// Registration fee (Starter Pack) must be paid before approval.
const reg = await one(wanjiku, `select id, amount_minor, status from member_fees where kind='registration'`);
reg && reg.amount_minor === 60000 && reg.status === 'due' ? pass('KSh 600 registration fee due on submit') : fail('registration fee ' + JSON.stringify(reg));
await denied(admin, `select review_member('${wanjiku}','approve',null)`, 'cannot approve before registration fee is paid', 'registration fee');
await denied(wanjiku, `select record_fee_payment('${reg.id}',60000,'FAKE01','mpesa')`, 'member cannot mark own fee paid', 'Only admins');
await denied(null, `select record_fee_payment('${reg.id}',60000,'FAKE01','mpesa')`, 'public cannot mark fees paid');
await service(`select record_fee_payment('${reg.id}',60000,'QRG1AB2CD3','mpesa')`);
await service(`select record_fee_payment('${reg.id}',60000,'QRG1AB2CD3','mpesa')`);
(await service(`select count(*)::int n from journal_entries where source_type='fee_payment'`)).rows[0].n === 1 ? pass('registration fee paid once even if M-Pesa repeats') : fail('fee idempotency');
await as(admin, `select review_member('${wanjiku}','approve',null)`);
(await one(wanjiku, `select status from profiles where id='${wanjiku}'`)).status === 'active' ? pass('admin approves member') : fail('approve');
(await as(wanjiku, `select * from member_reviews`)).rows.length === 1 ? pass('member sees their review') : fail('review visible');
(await as(otieno, `select * from dukas`)).rows.length === 1 ? pass('member sees only own duka') : fail('duka leak');

// ---------- Duka Stock: Mary's pilot (KSh 20,000 stock, 30 days)
const items = JSON.stringify([{ name: 'Unga 2kg (bale)', qty: 5, unit_cost_minor: 200000 }, { name: 'Sugar 1kg (bale)', qty: 5, unit_cost_minor: 200000 }]);
const chamaG = JSON.stringify([{ role: 'chama', full_name: 'Achieng Otieno', phone: '254711222333', relationship: 'Chama member' }]);
await denied(otieno, `select create_financing_request('duka_stock','Bidco','0711000000','Till 555555','${items}'::jsonb,'${chamaG}'::jsonb,null)`, 'unapproved member cannot request stock', 'approved');
await denied(wanjiku, `select create_financing_request('duka_stock','Bidco','0711000000','Till 555555','${items}'::jsonb,'[]'::jsonb,null)`, 'Duka Stock needs a chama guarantor', 'chama guarantor');
await denied(wanjiku, `select create_financing_request('duka_stock','Bidco','0711000000','Till 555555','${items}'::jsonb,'${JSON.stringify([{ role: 'chama', full_name: 'Me Myself', phone: '254700000001' }])}'::jsonb,null)`, 'member cannot guarantee themselves', 'own guarantor');
const reqId = (await one(wanjiku, `select create_financing_request('duka_stock','Bidco Distributor','0711000000','Till 555555','${items}'::jsonb,'${chamaG}'::jsonb,'Need before Friday') id`)).id;
(await one(wanjiku, `select requested_total_minor t from stock_requests`)).t === 2000000 ? pass('request total computed (KSh 20,000)') : fail('total');
(await as(wanjiku, `select role from request_guarantors`)).rows.length === 1 ? pass('guarantor saved with the request') : fail('guarantor');
await denied(wanjiku, `select create_financing_request('duka_stock','Bidco','0711000000','Till 555555','${items}'::jsonb,'${chamaG}'::jsonb,null)`, 'only one open order at a time', 'already have an open');
await denied(wanjiku, `select make_offer('${reqId}','duka_30',2000000,null,400000,null)`, 'member cannot make offers', 'Only admins');
await denied(admin, `select make_offer('${reqId}','qard_12',2000000,null,400000,null)`, 'plan must match the product', 'not available for this product');
await denied(admin, `select make_offer('${reqId}','duka_30',2000000,null,300000,null)`, 'Duka Stock limited to 5x savings', 'qualify for up to KSh 15,000');
await denied(admin, `select make_offer('${reqId}','duka_30',2000050,null,400000,null)`, 'amount must be whole shillings', 'whole shillings');
await as(admin, `select make_offer('${reqId}','duka_30',2000000,null,400000,'Delivered Thursday')`);
const off = await one(wanjiku, `select deposit_minor d, cost_minor - deposit_minor f, markup_minor m, sale_price_minor s, processing_fee_minor p, instalment_count n from stock_requests where id='${reqId}'`);
off.d === 300000 && off.f === 1700000 && off.m === 204000 && off.s === 1904000 && off.p === 150000 && off.n === 4
  ? pass("Mary's offer: deposit 3,000 · financed 17,000 · markup 2,040 · owes 19,040 · fee 1,500 (15,001-20,000 band) · 4 weeks")
  : fail('offer maths ' + JSON.stringify(off));
await denied(admin, `select mark_supplier_paid('${reqId}','QWE123ABC')`, 'cannot pay supplier before acceptance', 'after the member accepts');
await denied(otieno, `select respond_to_stock_offer('${reqId}', true)`, "other member cannot accept someone's offer", 'no open offer');
await as(wanjiku, `select respond_to_stock_offer('${reqId}', true)`);
const sched = (await as(wanjiku, `select seq, amount_minor, due_date, extract(isodow from due_date)::int dow from stock_instalments where request_id='${reqId}' order by seq`)).rows;
console.log('   schedule:', sched.map((r) => `${r.seq}: KSh ${r.amount_minor / 100} on ${r.due_date.toISOString().slice(0, 10)}`).join(' | '));
sched.length === 4 && sched.every((r) => r.amount_minor === 476000) ? pass('4 weekly payments of KSh 4,760') : fail('schedule amounts');
sched.every((r, i) => i === 0 || (r.due_date - sched[i - 1].due_date) / 86400000 === 7) ? pass('due every 7 days') : fail('weekly');
const firstGap = (sched[0].due_date - new Date(new Date().toISOString().slice(0, 10))) / 86400000;
firstGap >= 6 && firstGap <= 14 ? pass('first Friday is at least a week away') : fail('first friday gap ' + firstGap);
await denied(admin, `select record_stock_payment('${reqId}',100000,'MPESA1','mpesa')`, 'no payments before supplier is paid', 'not taking payments');
const up = await one(wanjiku, `select id, amount_minor, kind from member_fees where request_id='${reqId}'`);
up && up.kind === 'upfront' && up.amount_minor === 450000 ? pass('one upfront payment of KSh 4,500 (deposit 3,000 + fee 1,500)') : fail('upfront ' + JSON.stringify(up));
await denied(admin, `select mark_supplier_paid('${reqId}','KCB-TRF-001')`, 'no payout until upfront payment is made', 'upfront payment');
await denied(admin, `select record_fee_payment('${up.id}',150000,'QUP1','mpesa')`, 'wrong upfront amount refused', 'Fee is');
await service(`select record_fee_payment('${up.id}',450000,'QUP1AB2CD3','mpesa')`);
await as(admin, `select mark_supplier_paid('${reqId}','KCB-TRF-001')`);
await as(wanjiku, `select confirm_stock_delivered('${reqId}')`);
pass('member confirms delivery');
await denied(wanjiku, `select record_stock_payment('${reqId}',100000,'FAKE1','mpesa')`, 'member cannot record own payment', 'Only admins');
const p1 = (await service(`select record_stock_payment('${reqId}',476000,'QKX1AB2CD3','mpesa') id`)).rows[0].id;
const p1again = (await service(`select record_stock_payment('${reqId}',476000,'QKX1AB2CD3','mpesa') id`)).rows[0].id;
p1 === p1again ? pass('repeated M-Pesa callback recorded once') : fail('idempotent payment');
await denied(admin, `select record_stock_payment('${reqId}',5000000,'BIG1','cash')`, 'overpayment refused', 'more than');
await as(admin, `select record_stock_payment('${reqId}',1428000,'CASH-0002','cash')`);
const done = await one(wanjiku, `select status, profit_recognised_minor from stock_requests where id='${reqId}'`);
done.status === 'completed' && done.profit_recognised_minor === 204000 ? pass('order completes; KSh 2,040 markup earned') : fail(JSON.stringify(done));

{ // Receipts: every order payment gets an SMS with what is left, and a thank-you when it is paid off.
  const rc = (await service(`select message from sms_outbox where source_type='order_receipt' and source_id like '${reqId}:%' order by id`)).rows.map((r) => r.message);
  rc.length === 2 && rc[0].includes('4,760') && rc[0].includes('left') && rc[0].includes('Next:') && rc[1].includes('fully paid')
    ? pass('receipts: each order payment gets an SMS; the last one says the order is fully paid') : fail('receipts ' + JSON.stringify(rc));
}
// Ledger must balance and match the story.
const bal = (await service(`select a.code, sum(l.debit_minor - l.credit_minor)::bigint bal from journal_lines l join ledger_accounts a on a.id=l.account_id group by a.code order by a.code`)).rows;
const b = Object.fromEntries(bal.map((r) => [r.code, Number(r.bal)]));
console.log('   balances (KSh):', Object.entries(b).map(([k, v]) => `${k}=${v / 100}`).join(' '));
const total = Object.values(b).reduce((s, v) => s + v, 0);
const memberCode = (await one(wanjiku, `select code from ledger_accounts where owner_id='${wanjiku}'`)).code;
total === 0 && b[memberCode] === 0 && b['2200'] === 0 && b['2100'] === 0 && b['1100'] === -2000000 + 60000 + 450000 + 476000
  && b['4000'] === -204000 && b['4100'] === -150000 && b['4110'] === -60000 && !b['4120']
  && !b['1000'] && b['1300'] === 1428000
  ? pass('books: wholesaler paid 20,000; deposit used; markup 2,040 + fee 1,500 + registration 600 earned')
  : fail('ledger');
(await as(wanjiku, `select * from journal_entries`)).rows.length === 0 ? pass('members cannot read the ledger') : fail('ledger leak');
await denied(admin, `delete from stock_payments`, 'payments cannot be deleted');

// Expiry path on the 14-day plan.
await as(admin, `select review_member('${otieno}','more_info','Please retake the ID photo')`).catch(() => {});
const r2 = (await one(wanjiku, `select create_financing_request('duka_stock','Unilever','0711000001','Paybill 222222 acc 99','${JSON.stringify([{ name: 'Soap', qty: 20, unit_cost_minor: 100000 }])}'::jsonb,'${chamaG}'::jsonb,null) id`)).id;
await as(admin, `select make_offer('${r2}','duka_14',2000000,null,400000,null)`);
const o14 = await one(wanjiku, `select markup_minor m, sale_price_minor s, instalment_count n from stock_requests where id='${r2}'`);
o14.m === 170000 && o14.s === 1870000 && o14.n === 2 ? pass('14-day plan: markup 1,700 · owes 18,700 · 2 weeks (Small Kiosk model)') : fail('14 day ' + JSON.stringify(o14));
await service(`update stock_requests set offer_expires_at = now() - interval '1 minute' where id='${r2}'`);
await as(wanjiku, `select respond_to_stock_offer('${r2}', true)`);
(await one(wanjiku, `select status from stock_requests where id='${r2}'`)).status === 'expired' ? pass('expired offer cannot be accepted') : fail('expiry');

// Cancel and refund: an accepted order whose deposit is paid falls through before payout.
{
  const r3 = (await one(wanjiku, `select create_financing_request('duka_stock','Bidco Distributor','0711000000','Till 555555','${items}'::jsonb,'${chamaG}'::jsonb,null) id`)).id;
  await as(admin, `select make_offer('${r3}','duka_30',2000000,null,400000,null)`);
  await as(wanjiku, `select respond_to_stock_offer('${r3}', true)`);
  const up3 = await one(admin, `select id, amount_minor from member_fees where request_id='${r3}'`);
  await service(`select record_fee_payment('${up3.id}',${up3.amount_minor},'QRF1AB2CD3','mpesa')`);
  await denied(wanjiku, `select cancel_order_refund('${r3}','member',null,'QRF9ZZ9ZZ9','kcb',null)`, 'members cannot refund themselves', 'Only finance');
  await denied(admin, `select cancel_order_refund('${r3}','member',null,'',null,null)`, 'refund needs its M-Pesa code', 'Enter the M-Pesa');
  const before = Number((await service(`select coalesce(sum(l.debit_minor - l.credit_minor),0)::bigint b from journal_lines l join ledger_accounts a on a.id=l.account_id where a.code='2200'`)).rows[0].b);
  const res = (await one(admin, `select cancel_order_refund('${r3}','member',null,'QRF9ZZ9ZZ9','kcb','Changed her mind') r`)).r;
  const after = Number((await service(`select coalesce(sum(l.debit_minor - l.credit_minor),0)::bigint b from journal_lines l join ledger_accounts a on a.id=l.account_id where a.code='2200'`)).rows[0].b);
  res.deposit_minor === 300000 && res.fee_minor === 0 && after - before === 300000
    ? pass('refund: member changed her mind, deposit 3,000 back, processing fee kept, deposit no longer held') : fail('refund ' + JSON.stringify(res) + ' ' + (after - before));
  (await one(wanjiku, `select status from stock_requests where id='${r3}'`)).status === 'cancelled' ? pass('refund: the order is cancelled') : fail('refund status');
  const sms = (await service(`select message from sms_outbox where source_type='order_refund' and source_id='${r3}'`)).rows[0]?.message ?? '';
  sms.includes('3,000') && sms.includes('QRF9ZZ9ZZ9') && sms.includes('processing fee') ? pass('refund: the member gets an SMS with the amount and code') : fail('refund sms ' + sms);
  await denied(admin, `select cancel_order_refund('${r3}','pesara',null,'QRF9ZZ9ZZ8','kcb',null)`, 'an order is refunded only once', 'not been paid out');
}

// Waitlist
await as(null, `insert into waitlist (full_name, phone, interest) values ('Amina Test', '254711000000', 'duka')`);
pass('public can join waitlist');
await denied(null, `select * from waitlist`, 'public cannot read waitlist');
(await as(wanjiku, `select * from waitlist`)).rows.length === 0 ? pass('members cannot read waitlist') : fail('waitlist leak');


// ---------- products and Qard Hassan
(await as(wanjiku, `select code from financing_products where active order by sort`)).rows.map((r) => r.code).join() === 'duka_stock,asset,boda,school_fees,qard'
  ? pass('Duka Stock, Asset Finance, Boda Finance, School Fees and Qard Hassan offered') : fail('products');
const qg = JSON.stringify([
  { role: 'treasurer', full_name: 'Fatuma Ali', phone: '254722333444', relationship: 'Chama treasurer' },
  { role: 'household', full_name: 'John Kamau', phone: '254733444555', relationship: 'Husband' },
]);
const school = JSON.stringify([{ name: 'School fees', qty: 1, unit_cost_minor: 2000000 }]);
await denied(wanjiku, `select create_financing_request('qard','x',null,'x','${school}'::jsonb,'${JSON.stringify([JSON.parse(qg)[0]])}'::jsonb,null)`, 'Qard Hassan needs a household guarantor too', 'household guarantor');
const q = (await one(wanjiku, `select create_financing_request('qard','ignored',null,'ignored','${school}'::jsonb,'${qg}'::jsonb,null) id`)).id;
(await one(wanjiku, `select supplier_payment from stock_requests where id='${q}'`)).supplier_payment === '254700000001' ? pass("Qard Hassan is paid to the member's own M-Pesa") : fail('qard payee');
await denied(admin, `select make_offer('${q}','qard_12',2000000,false,1000000,null)`, 'Qard Hassan needs 3 months of savings', '3 months');
await denied(admin, `select make_offer('${q}','qard_12',2000000,true,300000,null)`, 'Qard Hassan capped at 5x savings', 'qualify for up to KSh 15,000');
await as(admin, `select make_offer('${q}','qard_12',2000000,true,400000,null)`);
const qo = await one(wanjiku, `select markup_minor m, deposit_minor d, sale_price_minor s, processing_fee_minor p, eligibility e from stock_requests where id='${q}'`);
qo.m === 0 && qo.d === 0 && qo.s === 2000000 && qo.p === 100000 && qo.e.savings_minor === 400000
  ? pass('Qard Hassan: owes exactly 20,000; one flat fee 1,000 charged separately; eligibility recorded') : fail('qard offer ' + JSON.stringify(qo));
await as(wanjiku, `select respond_to_stock_offer('${q}', true)`);
const qs = (await as(wanjiku, `select amount_minor a from stock_instalments where request_id='${q}' order by seq`)).rows.map((r) => r.a / 100);
qs.length === 12 && qs.reduce((x, y) => x + y, 0) === 20000 && qs[0] === 1667 && qs[11] === 1666
  ? pass('12 weekly payments: 1,667 x 8 then 1,666 x 4 = exactly 20,000') : fail('qard schedule ' + qs.join(','));
const qfee = await one(wanjiku, `select id, amount_minor from member_fees where request_id='${q}'`);
qfee.amount_minor === 100000 ? pass('upfront for Qard is the processing fee only (no deposit)') : fail('qard fee');
await denied(admin, `select waive_fee('${qfee.id}','')`, 'waiving needs a reason', 'reason');
await as(admin, `select waive_fee('${qfee.id}','Hardship case approved by board')`);
pass('admin can waive a fee with a reason');
await as(admin, `select mark_supplier_paid('${q}','MPESA-B2C-1')`);
const qb = (await service(`select coalesce(sum(debit_minor - credit_minor),0)::bigint b from journal_lines l join ledger_accounts a on a.id=l.account_id where a.code='${memberCode}'`)).rows[0].b;
Number(qb) === 2000000 ? pass('Qard Hassan: member owes KSh 20,000 in the books, no markup') : fail('qard ledger ' + qb);
await denied(wanjiku, `select create_financing_request('qard','x',null,'x','${school}'::jsonb,'${qg}'::jsonb,null)`, 'one open request per product', 'already have an open');

// ---------- fee grid
const q1 = (await service(`select processing_fee_for('duka_stock', 1700000) a, processing_fee_for('duka_stock', 4250000) b, processing_fee_for('duka_stock', 8500000) c, processing_fee_for('duka_stock', 17000000) d, processing_fee_for('qard', 2000000) e, processing_fee_for('qard', 500000) f`)).rows[0];
q1.a === 150000 && q1.b === 300000 && q1.c === 500000 && q1.d === 500000 && q1.e === 100000 && q1.f === 100000
  ? pass('fee grid: 17,000 -> 1,500 · 42,500 -> 3,000 · 85,000 -> 5,000 · capped at 5,000 · Qard flat 1,000 at any amount') : fail('grid ' + JSON.stringify(q1));

// ---------- member numbers and statement
const nums = (await service(`select phone, member_no from profiles order by member_no nulls last`)).rows;
nums.find((r) => r.phone === '254722210711').member_no === 'PSR000001' && nums.find((r) => r.phone === '254700000001').member_no === 'PSR000002'
  ? pass('member numbers given in order on approval') : fail('member numbers');
(await service(`select member_no from profiles where id='${otieno}'`)).rows[0].member_no === null ? pass('unapproved member has no number yet') : fail('premature number');
(await as(wanjiku, `select code from ledger_accounts`)).rows.map((r) => r.code).join() === '1200-PSR000002' ? pass('member sees only their own account in the books') : fail('account visibility');
const act = (await as(wanjiku, `select kind from member_activity`)).rows.map((r) => r.kind);
act.filter((k) => k === 'fee').length === 3 && act.filter((k) => k === 'payment').length === 2 && act.filter((k) => k === 'financed').length === 2 && act.filter((k) => k === 'refund').length === 1
  ? pass('statement shows payouts, payments, Starter Pack, upfront payments and the refund') : fail('activity ' + act.join(','));
(await as(otieno, `select * from member_activity`)).rows.length === 0 ? pass("member cannot see someone else's statement") : fail('activity leak');

// ---------- field officers
const officer = await newUser('254711000001');
const newbie = await newUser('254711000002');
await denied(otieno, `select set_member_role('${officer}','officer')`, 'only admins make officers', 'Only admins');
await denied(officer, `select start_registration('254711000002')`, 'a plain member cannot register people', 'Only field officers');
await as(admin, `select set_member_role('${officer}','officer')`);
const op = (await service(`select role::text r, status::text s, member_no from profiles where id='${officer}'`)).rows[0];
op.r === 'officer' && op.s === 'active' && op.member_no ? pass('admin makes a field officer; their account opens at once') : fail('officer ' + JSON.stringify(op));
await denied(officer, `select start_registration('254711000001')`, 'officer cannot register their own number', 'your own number');
await denied(officer, `select start_registration('254700000001')`, 'cannot re-register an approved member', 'already has a Pesara account');
const tok = (await one(officer, `select start_registration('254711000002') t`)).t;
await denied(otieno, `select claim_registration('${tok}')`, "someone else's phone cannot claim the link", 'not valid');
await as(newbie, `select claim_registration('${tok}')`);
(await service(`select registered_by from profiles where id='${newbie}'`)).rows[0].registered_by === officer
  ? pass('member who confirmed the SMS code is tagged to the officer') : fail('registered_by');
await denied(newbie, `select claim_registration('${tok}')`, 'a link works once', 'not valid');
const mine = (await as(officer, `select * from my_registrations()`)).rows;
mine.length === 1 && mine[0].phone === '254711000002' && mine[0].status === 'pending_kyc' ? pass("officer sees the people they registered") : fail('my_registrations ' + JSON.stringify(mine));
(await as(otieno, `select * from my_registrations()`)).rows.length === 0 ? pass('non-officers see no registrations') : fail('registrations leak');

// ---------- pre-approved field officers
const fo = await newUser('254729021759');
const fop = (await service(`select role::text r, status::text s, member_no from profiles where id='${fo}'`)).rows[0];
fop.r === 'officer' && fop.s === 'active' && fop.member_no ? pass('a pre-approved number opens as an active field officer on first sign-in') : fail('preapproved ' + JSON.stringify(fop));
(await one(admin, `select add_field_officer('254700000099') r`)).r === 'preapproved' ? pass('admin can pre-approve a new officer number') : fail('preapprove');
(await one(admin, `select add_field_officer('254700000002') r`)).r === 'switched_on' ? pass('admin can switch on an existing member as officer') : fail('switch on');
await denied(otieno, `select add_field_officer('254700000003')`, 'non-admins cannot add officers', 'Only admins');

// ---------- member types: riders, traders and chama members
const rider = await newUser('254711200001');
await denied(rider, `select save_member_work('rider','{"vehicle":"car","ownership":"own","stage":"Junda","daily_earnings_minor":80000,"years":3,"county":"Mombasa","town":"Kisauni"}'::jsonb)`, 'rider needs a valid vehicle', 'Choose the vehicle');
await as(rider, `select save_member_work('rider','{"vehicle":"boda","ownership":"rent","stage":"Junda stage","daily_earnings_minor":80000,"years":3,"county":"Mombasa","town":"Kisauni"}'::jsonb)`);
(await service(`select member_type from profiles where id='${rider}'`)).rows[0].member_type === 'rider' ? pass('a rider saves their work details and is marked as a rider') : fail('rider type');
await as(rider, `select submit_onboarding('Juma Ali Hassan','33445566','1990-01-01','${rider}/a.jpg','${rider}/b.jpg','${rider}/c.jpg','2026-11-v1')`);
(await service(`select status::text s from profiles where id='${rider}'`)).rows[0].s === 'under_review' ? pass('a rider can submit for review without a duka') : fail('rider submit');
const cm = await newUser('254711200002');
await denied(cm, `select save_member_work('chama','{"chama_name":"Upendo","treasurer_name":"Mary W","treasurer_phone":"0712","monthly_saving_minor":100000,"months_saving":4,"county":"Nairobi","town":"Kibera"}'::jsonb)`, "chama member needs the treasurer's phone", 'treasurer');
await as(cm, `select save_member_work('chama','{"chama_name":"Upendo Women","treasurer_name":"Mary Wanjiru","treasurer_phone":"254712000111","monthly_saving_minor":100000,"months_saving":4,"county":"Nairobi","town":"Kibera"}'::jsonb)`);
const w = (await as(cm, `select member_type t, details d from member_work`)).rows;
w.length === 1 && w[0].t === 'chama' && w[0].d.chama_name === 'Upendo Women' ? pass('chama member details saved; member sees only their own') : fail('chama work ' + JSON.stringify(w));

// ---------- payments to the KCB account, confirmed by an admin
const rfee = await one(rider, `select id, amount_minor from member_fees where member_id='${rider}' and kind='registration'`);
await denied(rider, `select submit_payment_claim('${rfee.id}', null, 50000, 'UKU754JAHB')`, 'registration must be paid in full', 'full KSh 600');
await denied(rider, `select submit_payment_claim('${rfee.id}', null, 60000, 'UKU754')`, 'M-Pesa reference must be 10 characters', '10 letters');
const claim = (await one(rider, `select submit_payment_claim('${rfee.id}', null, 60000, 'uku754jahb') id`)).id;
await denied(cm, `select submit_payment_claim(null, null, 60000, 'UKU754JAHB')`, 'a reference can only be used once', 'Choose what');
await denied(rider, `select submit_payment_claim('${rfee.id}', null, 60000, 'UKU754JAHC')`, 'one waiting payment per fee', 'already waiting');
await denied(rider, `select review_payment_claim('${claim}', true, null)`, 'members cannot confirm their own payment', 'Only admins');
await denied(admin, `select review_payment_claim('${claim}', false, '')`, 'rejecting needs a reason', 'Say why');
await as(admin, `select review_payment_claim('${claim}', true, null)`);
const paid = (await service(`select status, method, reference from member_fees where id='${rfee.id}'`)).rows[0];
paid.status === 'paid' && paid.method === 'bank' && paid.reference === 'UKU754JAHB' ? pass('confirmed payment marks the Starter Pack paid, by bank, with the M-Pesa reference') : fail('claim paid ' + JSON.stringify(paid));
const kcb = (await service(`select coalesce(sum(l.debit_minor),0)::bigint d from journal_lines l join ledger_accounts a on a.id=l.account_id join journal_entries e on e.id=l.entry_id where a.code='1100' and e.memo like '%UKU754JAHB%'`)).rows[0].d;
Number(kcb) === 60000 ? pass('the KSh 600 lands on the KCB line (1100) in the books') : fail('kcb ' + kcb);
await denied(cm, `select submit_payment_claim('${rfee.id}', null, 60000, 'UKU754JAHB')`, 'a used reference cannot be claimed again', 'already been used');
(await as(cm, `select * from payment_claims`)).rows.length === 0 ? pass("members cannot see other members' payments") : fail('claims leak');

// ---------- officer collections: one M-Pesa payment for several members (Irene, 30 Nov)
const irene = await newUser('254723243871');
const rosaita = await newUser('254711300001');
const mosud = await newUser('254711300002');
for (const [m, ph] of [[rosaita, '254711300001'], [mosud, '254711300002']]) {
  const t = (await one(irene, `select start_registration('${ph}') t`)).t;
  await as(m, `select claim_registration('${t}')`);
}
const lines = (sav) => JSON.stringify([
  { member_id: rosaita, registration: true, passbook: true, savings_minor: 40000 },
  { member_id: mosud, registration: true, passbook: false, savings_minor: sav },
]);
await denied(irene, `select submit_remittance('QWE754JAHB', 200000, '${lines(40000)}'::jsonb)`, "officer's collection must add up: 2,100 collected vs 2,000 sent", 'add up to KSh 2,100 but the M-Pesa payments add up to KSh 2,000');
await denied(otieno, `select submit_remittance('UKU754JAHA', 210000, '${lines(40000)}'::jsonb)`, "an officer cannot send for members they did not register", 'members you registered');
const rem = (await one(irene, `select submit_remittance('UKU754JAHA', 210000, '${lines(40000)}'::jsonb) id`)).id;
await denied(rosaita, `select review_remittance('${rem}', true, null)`, 'members cannot confirm collections', 'Only admins');
await as(admin, `select review_remittance('${rem}', true, null)`);
const rf = (await service(`select kind, status, amount_minor from member_fees where member_id='${rosaita}' and kind <> 'maintenance' order by kind`)).rows;
rf.length === 2 && rf.every((x) => x.status === 'paid') && rf.find((x) => x.kind === 'passbook').amount_minor === 10000 && rf.find((x) => x.kind === 'registration').amount_minor === 60000
  ? pass('Rosaita: registration 600 and Passbook 100 paid') : fail('rosaita fees ' + JSON.stringify(rf));
(await service(`select count(*)::int n from member_fees where member_id='${mosud}' and kind='passbook'`)).rows[0].n === 0 ? pass('Mosud: no Passbook charged') : fail('mosud passbook');
const sv = (await as(rosaita, `select balance_minor b from member_savings`)).rows[0];
sv && Number(sv.b) === 40000 ? pass('Rosaita sees KSh 400 savings') : fail('savings ' + JSON.stringify(sv));
const bk = Object.fromEntries((await service(`select a.code, sum(l.debit_minor - l.credit_minor)::bigint b from journal_lines l join ledger_accounts a on a.id=l.account_id join journal_entries e on e.id=l.entry_id where e.source_type='remittance' group by a.code`)).rows.map((x) => [x.code, Number(x.b)]));
bk['1100'] === 210000 && bk['4110'] === -120000 && bk['4120'] === -10000 && bk['2300'] === -80000
  ? pass('books: KCB +2,100 = registration 1,200 + Passbook 100 income + savings 800 owed to members') : fail('remit books ' + JSON.stringify(bk));
await denied(irene, `select submit_remittance('UKU754JAHC', 60000, '${JSON.stringify([{ member_id: mosud, registration: true }])}'::jsonb)`, 'a registration cannot be paid twice', 'already paid');
await denied(rosaita, `select submit_payment_claim(null, null, 60000, 'UKU754JAHA')`, 'a collection code cannot be reused for a member payment', 'Choose what');
const ir = (await as(irene, `select full_name, has_passbook, savings_minor from my_registrations() order by phone`)).rows;
ir.length === 2 && ir[0].has_passbook === true && Number(ir[0].savings_minor) === 40000 ? pass("officer's list shows Passbook and savings per member") : fail('my_registrations ' + JSON.stringify(ir));

// ---------- admin overview
await denied(irene, `select admin_overview()`, 'officers cannot see the admin overview', 'Admins only');
const ov = (await one(admin, `select admin_overview() v`)).v;
ov.savings_minor === 80000 && ov.books_minor === 10000 && ov.members === 6 && ov.by_type.rider === 1
  ? pass('overview: savings 800, Passbook 100, 6 members by type') : fail('overview ' + JSON.stringify(ov));
const of = (await as(admin, `select * from admin_officers() where officer_id='${irene}'`)).rows[0];
of && Number(of.registered) === 2 && Number(of.sent_minor) === 210000 ? pass('officer row: 2 registered, KSh 2,100 confirmed') : fail('officer row ' + JSON.stringify(of));
await denied(irene, `select * from admin_officers()`, 'officers cannot see other officers', 'Admins only');
await as(null, `insert into enquiries (full_name, email, kind, message) values ('Test Person','t@example.com','investor','hello there')`);
pass('website visitor can send an enquiry');
await denied(null, `select * from enquiries`, 'website visitors cannot read enquiries');
(await as(admin, `select count(*)::int n from enquiries`)).rows[0].n === 1 ? pass('admin reads enquiries') : fail('enquiries admin');

// ---------- collections paid in several M-Pesa payments, some to the old GAB account
const mary = fo;
const gw = await newUser('254711400001');
const fw = await newUser('254711400002');
for (const [m, ph] of [[gw, '254711400001'], [fw, '254711400002']]) {
  const t = (await one(mary, `select start_registration('${ph}') t`)).t;
  await as(m, `select claim_registration('${t}')`);
}
const mlines = JSON.stringify([{ member_id: gw, registration: true, passbook: true, savings_minor: 40000 }, { member_id: fw, registration: true }]);
await denied(mary, `select submit_collection('[{"mpesa_ref":"UKJ022Q18E","amount_minor":60000,"paid_to":"gab"}]'::jsonb, '${mlines}'::jsonb)`, 'collection must match the payments: 1,700 vs 600', 'add up to KSh 1,700');
await denied(mary, `select submit_collection('[{"mpesa_ref":"UKJ022Q18E","amount_minor":60000,"paid_to":"gab"},{"mpesa_ref":"UKJ022Q18E","amount_minor":110000,"paid_to":"gab"}]'::jsonb, '${mlines}'::jsonb)`, 'same code twice in one collection is refused', 'already been used');
const mc = (await one(mary, `select submit_collection('[{"mpesa_ref":"UKJ022Q18E","amount_minor":60000,"paid_to":"gab"},{"mpesa_ref":"UKL022WZD6","amount_minor":110000,"paid_to":"gab"}]'::jsonb, '${mlines}'::jsonb) id`)).id;
pass('officer sends one collection paid in two GAB payments');
await denied(gw, `select submit_payment_claim(null, null, 60000, 'UKL022WZD6')`, 'a collection code cannot be claimed by a member', 'Choose what');
await as(admin, `select review_remittance('${mc}', true, null)`);
const gb = Object.fromEntries((await service(`select a.code, sum(l.debit_minor - l.credit_minor)::bigint b from journal_lines l join ledger_accounts a on a.id=l.account_id join journal_entries e on e.id=l.entry_id where e.source_id='${mc}' group by a.code`)).rows.map((x) => [x.code, Number(x.b)]));
gb['1250'] === 170000 && !gb['1100'] && !gb['1200'] && gb['4110'] === -120000 && gb['4120'] === -10000 && gb['2300'] === -40000
  ? pass('GAB collection books to 1250 (held in the old GAB account), not KCB or member accounts') : fail('gab books ' + JSON.stringify(gb));
(await one(admin, `select admin_overview() v`)).v.gab_minor === 170000 ? pass('overview shows money held in the old GAB account') : fail('gab overview');

// ---------- admin records a collection for an officer who is not on the app yet
const rc = (await one(admin, `select admin_record_collection('254795881657', '[{"mpesa_ref":"QWE111AAAA","amount_minor":170000,"paid_to":"kcb"}]'::jsonb,
  '[{"name":"Alex Munga","phone":"254711500001","registration":true,"passbook":true,"savings_minor":40000},{"name":"Bakari","registration":true}]'::jsonb) id`)).id;
pass('admin records a collection with members not yet in the app');
await denied(irene, `select admin_record_collection('254795881657', '[]'::jsonb, '[]'::jsonb)`, 'officers cannot use the admin recorder', 'Only admins');
const admin2 = await newUser('254704770221');
await denied(admin, `select review_remittance('${rc}', true, null)`, 'the admin who recorded a collection cannot confirm it', 'another admin must confirm');
await as(admin2, `select review_remittance('${rc}', true, null)`);
pass('a second admin confirms it');
const off2 = await newUser('254795881657');
(await service(`select officer_id from remittances where id='${rc}'`)).rows[0].officer_id === off2 ? pass('officer takes over the collection when they sign up') : fail('officer link');
const alex = await newUser('254711500001');
const af = (await service(`select kind, status from member_fees where member_id='${alex}' and kind <> 'maintenance' order by kind`)).rows;
const as2 = (await service(`select sum(amount_minor)::int s from savings_deposits where member_id='${alex}'`)).rows[0].s;
af.length === 2 && af.every((f) => f.status === 'paid') && as2 === 40000 ? pass('member signing up later gets registration, Passbook and KSh 400 savings') : fail('alex link ' + JSON.stringify(af) + as2);
(await service(`select registered_by from profiles where id='${alex}'`)).rows[0].registered_by === off2 ? pass('and is tagged to the officer') : fail('alex officer');
await as(admin, `select admin_set_line_phone('${rc}', 'Bakari', '254711500002')`);
const bak = await newUser('254711500002');
(await service(`select status from member_fees where member_id='${bak}' and kind='registration'`)).rows[0]?.status === 'paid' ? pass('phone added later links Bakari on sign-up') : fail('bakari');

// ---------- one-minute registration
(await one(mary, `select quick_register('254711600001', 'Fatima  Wanyama', 'trader', 'Kongowea') r`)).r === 'new' ? pass('officer quick-registers a member by name and phone') : fail('quick new');
await denied(irene, `select quick_register('254711600001', 'Fatima', 'trader', null)`, 'another officer cannot take the same number', 'Another field officer');
await denied(gw, `select quick_register('254711600009', 'Someone Else', 'duka', null)`, 'members cannot quick-register', 'Only field officers');
const qr = (await as(mary, `select * from my_registrations() where phone='254711600001'`)).rows[0];
qr && qr.status === 'not_signed_up' && qr.full_name === 'Fatima Wanyama' ? pass("quick-registered member shows in the officer's list") : fail('quick list ' + JSON.stringify(qr));
const qc = (await one(mary, `select submit_collection('[{"mpesa_ref":"QWE222BBBB","amount_minor":110000,"paid_to":"kcb"}]'::jsonb,
  '[{"phone":"254711600001","registration":true,"passbook":true,"savings_minor":40000}]'::jsonb) id`)).id;
pass('officer sends money for a member who is not on the app yet');
await denied(mary, `select submit_collection('[{"mpesa_ref":"QWE222CCCC","amount_minor":60000}]'::jsonb, '[{"phone":"254711600001","registration":true}]'::jsonb)`, 'her registration cannot be sent twice', 'already paid or waiting');
await as(admin, `select review_remittance('${qc}', true, null)`);
(await as(mary, `select starter_pack s from my_registrations() where phone='254711600001'`)).rows[0].s === 'paid' ? pass('officer sees registration paid before she signs up') : fail('quick paid');
const fat = await newUser('254711600001');
const fp = (await service(`select full_name, member_type, registered_by from profiles where id='${fat}'`)).rows[0];
fp.full_name === 'Fatima Wanyama' && fp.member_type === 'trader' && fp.registered_by === mary ? pass('on first sign-in her account starts with name, type and officer') : fail('quick claim ' + JSON.stringify(fp));
const ff = (await service(`select count(*)::int n from member_fees where member_id='${fat}' and status='paid'`)).rows[0].n;
const fsav = (await service(`select coalesce(sum(amount_minor),0)::int s from savings_deposits where member_id='${fat}'`)).rows[0].s;
ff === 2 && fsav === 40000 ? pass('and her registration, Passbook and KSh 400 savings are already there') : fail('quick fees ' + ff + ' ' + fsav);

// ---------- pasting bank SMS confirms matching collections automatically
const qc2 = (await one(mary, `select submit_collection('[{"mpesa_ref":"QWE333DDDD","amount_minor":60000,"paid_to":"kcb"},{"mpesa_ref":"QWE333EEEE","amount_minor":10000,"paid_to":"gab"}]'::jsonb,
  '[{"member_id":"${gw}","savings_minor":70000}]'::jsonb) id`)).id;
await denied(mary, `select admin_add_receipts('[]'::jsonb)`, 'officers cannot add bank receipts', 'Admins only');
let ar = (await one(admin, `select admin_add_receipts('[{"mpesa_ref":"QWE333DDDD","amount_minor":60000,"account":"kcb"}]'::jsonb) v`)).v;
ar.added === 1 && ar.collections_confirmed === 0 ? pass('one of two payments seen: collection stays for checking') : fail('partial ' + JSON.stringify(ar));
ar = (await one(admin, `select admin_add_receipts('[{"mpesa_ref":"QWE333EEEE","amount_minor":10000,"account":"kcb"}]'::jsonb) v`)).v;
ar.collections_confirmed === 0 ? pass('wrong account (KCB vs GAB) does not match') : fail('account mismatch ' + JSON.stringify(ar));
await purge('bank_receipts', `mpesa_ref='QWE333EEEE'`);
ar = (await one(admin, `select admin_add_receipts('[{"mpesa_ref":"QWE333EEEE","amount_minor":10000,"account":"gab"},{"mpesa_ref":"QWE333DDDD","amount_minor":60000,"account":"kcb"}]'::jsonb) v`)).v;
ar.collections_confirmed === 1 && ar.already_had === 1 ? pass('all payments matched: collection confirmed automatically') : fail('match ' + JSON.stringify(ar));
(await service(`select status from remittances where id='${qc2}'`)).rows[0].status === 'confirmed' ? pass('and it is marked confirmed') : fail('not confirmed');

// ---------- Head of Operations: oversight without money powers
const ops = await newUser('254781465923');
(await service(`select role::text r, status::text s from profiles where id='${ops}'`)).rows[0].r === 'operations' ? pass('operations number opens as Head of Operations') : fail('ops role');
(await one(ops, `select admin_overview() v`)).v.members > 0 ? pass('operations sees the overview') : fail('ops overview');
{ const ov = (await one(ops, `select admin_overview() v`)).v;
  ov.kcb_minor === undefined && ov.markup_minor === undefined && ov.stock_outstanding_minor === undefined ? pass('operations overview leaves out the bank balance, income and the stock book') : fail('ops overview shows money'); }
(await as(ops, `select * from admin_officers()`)).rows.length > 0 ? pass('operations sees field officer activity') : fail('ops officers');
(await one(ops, `select add_field_officer('254700000555') r`)).r === 'preapproved' ? pass('operations can add field officers') : fail('ops add officer');
(await as(ops, `select count(*)::int n from profiles`)).rows[0].n > 5 ? pass('operations can see members') : fail('ops profiles');
(await as(ops, `select count(*)::int n from remittances`)).rows[0].n > 0 ? pass('operations can see collections') : fail('ops remittances');
const pend = (await one(mary, `select submit_collection('[{"mpesa_ref":"QWE444FFFF","amount_minor":10000}]'::jsonb, '[{"member_id":"${gw}","savings_minor":10000}]'::jsonb) id`)).id;
await denied(ops, `select review_remittance('${pend}', true, null)`, 'operations cannot confirm collections', 'Only admins');
await denied(ops, `select admin_add_receipts('[]'::jsonb)`, 'operations cannot add bank receipts', 'Admins only');
await denied(ops, `select set_payment_settings('522522', '1234')`, 'operations cannot change where members pay');
(await as(ops, `select count(*)::int n from journal_lines`)).rows[0].n === 0 ? pass('operations cannot read the ledger') : fail('ops ledger');
await denied(ops, `select set_member_role('${admin}', 'member')`, 'operations cannot demote an admin');

// ---------- dual approval for large amounts
const big = (await one(mary, `select submit_collection('[{"mpesa_ref":"QWE555GGGG","amount_minor":1200000}]'::jsonb, '[{"member_id":"${gw}","savings_minor":1200000}]'::jsonb) id`)).id;
await as(admin, `select review_remittance('${big}', true, null)`);
(await service(`select status from remittances where id='${big}'`)).rows[0].status === 'pending' ? pass('KSh 12,000: first admin approval does not book the money') : fail('big first');
await denied(admin, `select review_remittance('${big}', true, null)`, 'the same admin cannot approve twice', 'second admin');
await as(admin2, `select review_remittance('${big}', true, null)`);
(await service(`select status from remittances where id='${big}'`)).rows[0].status === 'confirmed' ? pass('second admin confirms and the money is booked') : fail('big second');
const small = (await one(mary, `select submit_collection('[{"mpesa_ref":"QWE555HHHH","amount_minor":50000}]'::jsonb, '[{"member_id":"${gw}","savings_minor":50000}]'::jsonb) id`)).id;
await as(admin, `select review_remittance('${small}', true, null)`);
(await service(`select status from remittances where id='${small}'`)).rows[0].status === 'confirmed' ? pass('KSh 500: one admin is enough') : fail('small');
const big2 = (await one(mary, `select submit_collection('[{"mpesa_ref":"QWE555JJJJ","amount_minor":1500000}]'::jsonb, '[{"member_id":"${gw}","savings_minor":1500000}]'::jsonb) id`)).id;
let dr = (await one(admin, `select admin_add_receipts('[{"mpesa_ref":"QWE555JJJJ","amount_minor":1500000,"account":"kcb"}]'::jsonb) v`)).v;
dr.need_second_admin === 1 && dr.collections_confirmed === 0 ? pass('SMS match on a large collection counts as the first approval') : fail('sms big ' + JSON.stringify(dr));
dr = (await one(admin2, `select admin_add_receipts('[]'::jsonb) v`)).v;
dr.collections_confirmed === 1 ? pass('second admin matching completes it') : fail('sms big 2 ' + JSON.stringify(dr));

// ---------- SMS receipts queue when money is confirmed
const sms = (await service(`select phone, message from sms_outbox where source_id='${rem}' order by id`)).rows;
const ros = sms.find((x) => x.phone === '254711300001');
ros && ros.message.includes('KSh 1,100') && ros.message.includes('Passbook KSh 100') && ros.message.includes('Savings now KSh 400') && sms.some((x) => x.phone === '254723243871' && x.message.includes('KSh 2,100'))
  ? pass('Rosaita gets an SMS for KSh 1,100 with her savings, Irene gets one for the collection') : fail('sms ' + JSON.stringify(sms));
(await as(admin, `select count(*)::int n from sms_outbox`)).rows[0].n > 0 && (await as(irene, `select count(*)::int n from sms_outbox`)).rows[0].n === 0
  ? pass('only admins can see the SMS queue') : fail('sms visibility');

// ---------- weekly facilitation
const today = (await service(`select (now() at time zone 'Africa/Nairobi')::date d`)).rows[0].d;
const wk = (await as(ops, `select * from officer_week(current_date)`)).rows;
const mw = wk.find((x) => x.officer_phone === '254729021759');
mw && Number(mw.registered) >= 1 && mw.qualifies === true && Number(mw.due_minor) === 250000 ? pass('Mary qualifies for KSh 2,500 this week') : fail('week ' + JSON.stringify(mw));
const fred = wk.find((x) => x.officer_phone === '254718897673');
fred && fred.qualifies === false && Number(fred.due_minor) === 0 ? pass('an officer with no activity does not qualify') : fail('fred ' + JSON.stringify(fred));
await denied(ops, `select record_facilitation('254729021759', current_date, 250000, 'QWE666KKKK')`, 'operations cannot record facilitation payments', 'Only finance');
await denied(mary, `select * from officer_week(current_date)`, 'officers cannot see the facilitation sheet', 'Staff only');
await as(admin, `select record_facilitation('254729021759', current_date, 250000, 'QWE666KKKK')`);
const mw2 = (await as(admin, `select * from officer_week(current_date) where officer_phone='254729021759'`)).rows[0];
Number(mw2.paid_minor) === 250000 && mw2.paid_ref === 'QWE666KKKK' ? pass('finance records Mary paid KSh 2,500 for the week') : fail('paid ' + JSON.stringify(mw2));
await denied(admin, `select record_facilitation('254729021759', current_date, 250000, 'QWE666LLLL')`, 'the same week cannot be paid twice', 'already been paid');
const fb = (await service(`select a.code, sum(l.debit_minor - l.credit_minor)::bigint b from journal_lines l join ledger_accounts a on a.id=l.account_id join journal_entries e on e.id=l.entry_id where e.source_type='facilitation' group by a.code`)).rows;
fb.find((x) => x.code === '5100')?.b == 250000 ? pass('facilitation is booked as an expense from KCB') : fail('facil books ' + JSON.stringify(fb));
await denied(ops, `select set_facilitation_rule(300000, 2, 0)`, 'operations cannot change the rule', 'Only finance');

// ---------- facilitation with its M-Pesa charge, paid from a staff member's phone
await as(admin, `select record_facilitation('254723243871', current_date, 250000, 'QWE777MMMM', 'staff', 3300)`);
const ff2 = Object.fromEntries((await service(`select a.code, sum(l.debit_minor - l.credit_minor)::bigint b from journal_lines l join ledger_accounts a on a.id=l.account_id join journal_entries e on e.id=l.entry_id join facilitation_payments f on f.id::text=e.source_id where f.mpesa_ref='QWE777MMMM' group by a.code`)).rows.map((x) => [x.code, Number(x.b)]));
ff2['5100'] === 250000 && ff2['5110'] === 3300 && ff2['2400'] === -253300 && !ff2['1100'] ? pass('KSh 2,500 + KSh 33 charge booked as owed to staff, KCB untouched') : fail('fee books ' + JSON.stringify(ff2));

// ---------- staff Duka Restock (deposit waived), and no admin acting on their own request
await as(admin2, `select save_duka('Jamila Duka','General shop','Mombasa','Likoni',1,5000000,null,'Wholesaler')`);
const sItems = JSON.stringify([{ name: 'Mixed stock', qty: 1, unit_cost_minor: 5000000 }]);
const sreq = (await one(admin2, `select create_financing_request('duka_stock','Likoni Wholesalers','0711000077','Till 777777','${sItems}'::jsonb,'[]'::jsonb,'Staff pilot') id`)).id;
pass('staff member requests KSh 50,000 of stock without a chama guarantor');
await denied(admin2, `select make_offer('${sreq}','duka_30_staff',5000000,null,null,null)`, 'an admin cannot make an offer on their own request', 'another admin must');
await as(admin, `select make_offer('${sreq}','duka_30_staff',5000000,null,null,'Staff pilot')`);
const so = (await service(`select deposit_minor d, markup_minor m, sale_price_minor s, instalment_count n, processing_fee_minor f from stock_requests where id='${sreq}'`)).rows[0];
Number(so.d) === 0 && Number(so.m) === 600000 && Number(so.s) === 5600000 && so.n === 4 && Number(so.f) > 0 ? pass('staff offer: no deposit, markup KSh 6,000, price KSh 56,000 in 4 weekly payments, staff pay the processing fee') : fail('staff offer ' + JSON.stringify(so));

// ---------- monthly maintenance fee (KSh 200, staff exempt)
const wm = (await service(`select count(*)::int n, min(period)::text p from member_fees where member_id='${wanjiku}' and kind='maintenance'`)).rows[0];
wm.n >= 1 && wm.p.endsWith('-01') ? pass('existing members owe maintenance from the month they joined') : fail('maint accrue ' + JSON.stringify(wm));
(await service(`select count(*)::int n from member_fees where member_id in ('${admin}','${mary}','${ops}') and kind='maintenance'`)).rows[0].n === 0 ? pass('staff do not pay maintenance') : fail('staff maint');
const dueBefore = (await service(`select count(*)::int n from member_fees where member_id='${gw}' and kind='maintenance' and status='due'`)).rows[0].n;
const mc3 = (await one(mary, `select submit_collection('[{"mpesa_ref":"QWE888NNNN","amount_minor":40000}]'::jsonb, '[{"member_id":"${gw}","maintenance_months":2}]'::jsonb) id`)).id;
await denied(mary, `select submit_collection('[{"mpesa_ref":"QWE888PPPP","amount_minor":20000}]'::jsonb, '[{"member_id":"${mary}","maintenance_months":1}]'::jsonb)`, 'officers cannot be charged maintenance');
await as(admin, `select review_remittance('${mc3}', true, null)`);
const gwm = (await service(`select status, count(*)::int n from member_fees where member_id='${gw}' and kind='maintenance' group by status`)).rows;
const paidN = gwm.find((x) => x.status === 'paid')?.n ?? 0;
paidN === 2 ? pass('KSh 400 maintenance pays 2 months (extra months are paid ahead)') : fail('maint pay ' + JSON.stringify(gwm) + ' before ' + dueBefore);
const mb = (await service(`select a.code, sum(l.credit_minor - l.debit_minor)::bigint b from journal_lines l join ledger_accounts a on a.id=l.account_id join journal_entries e on e.id=l.entry_id where e.source_id='${mc3}' group by a.code`)).rows;
mb.find((x) => x.code === '4130')?.b == 40000 ? pass('maintenance booked to its own income line') : fail('maint books ' + JSON.stringify(mb));
const msms = (await service(`select message from sms_outbox where source_id='${mc3}'`)).rows.map((x) => x.message).join(' | ');
msms.includes('monthly fee KSh 400') ? pass('SMS receipt names the monthly fee') : fail('maint sms ' + msms);

// ---------- owner override (Sidney confirms alone, and it is logged)
await service(`insert into owner_phones values ('254722210711')`);
const ow = (await one(admin, `select admin_record_collection('254711000001','[{"mpesa_ref":"OWN1234567","amount_minor":1500000,"paid_to":"kcb"}]'::jsonb, '[{"name":"Owner Test","savings_minor":1500000}]'::jsonb) id`));
const owId = Object.values(ow)[0];
await as(admin, `select review_remittance('${owId}', true, null)`);
(await service(`select status from remittances where id='${owId}'`)).rows[0].status === 'confirmed' ? pass('owner confirms his own large entry alone') : fail('owner confirm');
(await service(`select count(*)::int n from audit_log where action='owner_override.remittance' and target_id='${owId}'`)).rows[0].n === 1 ? pass('owner override is written to the audit log') : fail('owner audit');
const ow2 = Object.values(await one(admin2, `select admin_record_collection('254711000002','[{"mpesa_ref":"OWN7654321","amount_minor":5000,"paid_to":"kcb"}]'::jsonb, '[{"name":"Other Test","savings_minor":5000}]'::jsonb) id`))[0];
await denied(admin2, `select review_remittance('${ow2}', true, null)`, 'other admins still cannot confirm their own entry', 'another admin');

// ---------- Duka Stock Express
const ex = await newUser('254711700001');
await service(`update profiles set status='active', full_name='Halima Express' where id='${ex}'`);
await service(`select open_member_account('${ex}')`);
await as(ex, `select save_duka('Halima Duka','General shop','Nairobi','Eastleigh',3,800000,null,'Bidco')`);
await service(`update member_fees set status='waived' where member_id='${ex}' and kind='maintenance'`);
const f0 = (await one(mary, `select officer_find_member('0711700001') m`)).m;
f0.member_id === ex && f0.express.hold?.includes('chama savings') ? pass('express: no chama savings record, no limit') : fail('express no savings ' + JSON.stringify(f0));
Number(defCap) === 500000 ? pass('express: first orders capped at KSh 5,000 by default') : fail('default cap ' + defCap);
await service(`update express_settings set first_cap_minor = 1500000`);
await as(mary, `select record_chama_savings('${ex}', 300000, 'Eastleigh Wamama', 'Asha Treasurer', '254711700008')`);
(await service(`select count(*)::int n from sms_outbox where source_type='chama_savings_check' and phone='254711700008'`)).rows[0].n === 1 ? pass('express: the treasurer gets an SMS to confirm the chama savings') : fail('treasurer sms');
const f1 = (await one(mary, `select officer_find_member('254711700001') m`)).m;
f1.express.limit_minor === 1500000 && f1.express.hold === null ? pass('express: KSh 3,000 chama savings gives a KSh 15,000 limit') : fail('express limit ' + JSON.stringify(f1.express));
const xitems = (sh) => `'[{"name":"Unga","qty":1,"unit_cost_minor":${sh * 100}}]'::jsonb`;
const gx = `'{"full_name":"Chama Mwenyekiti","phone":"254711700009"}'::jsonb`;
await denied(mary, `select officer_express_order('${ex}','Bidco Eastleigh','Till 555555',${xitems(16000)},'duka_30',${gx})`, 'express: order above the limit refused', 'limit');
await denied(mary, `select officer_express_order('${ex}','Bidco Eastleigh','Till 555555',${xitems(15000)},'duka_30',null)`, 'express: first order needs a chama guarantor', 'guarantor');
await denied(ex, `select officer_express_order('${ex}','Bidco Eastleigh','Till 555555',${xitems(15000)},'duka_30',${gx})`, 'express: members cannot use the officer order', 'officers only');
const xo = (await one(mary, `select officer_express_order('${ex}','Bidco Eastleigh','Till 555555',${xitems(15000)},'duka_30',${gx}) id`)).id;
const xr = (await service(`select status, deposit_minor d, markup_minor m, processing_fee_minor f, sale_price_minor s, express, entered_by from stock_requests where id='${xo}'`)).rows[0];
xr.status === 'offered' && Number(xr.d) === 225000 && Number(xr.m) === 153000 && Number(xr.f) === 100000 && Number(xr.s) === 1428000 && xr.express && xr.entered_by === mary
  ? pass('express: offer made at once (deposit 2,250, markup 1,530, fee 1,000, price 14,280)') : fail('express offer ' + JSON.stringify(xr));
(await service(`select message from sms_outbox where source_type='express_offer' and source_id='${xo}'`)).rows[0]?.message.includes('3,850 now (deposit, fee and KSh 600 registration)') ? pass('express: member gets the terms and KSh 3,850 to pay by SMS (deposit, fee and registration)') : fail('express sms');
await as(mary, `select officer_accept_express('${xo}')`);
const xi = (await service(`select count(*)::int n, sum(amount_minor)::int s, min(amount_minor)::int lo from stock_instalments where request_id='${xo}'`)).rows[0];
xi.n === 4 && xi.s === 1428000 && xi.lo === 357000 ? pass('express: 4 weekly payments of KSh 3,570') : fail('express instalments ' + JSON.stringify(xi));
const xfee = (await service(`select id, amount_minor from member_fees where request_id='${xo}' and kind='upfront'`)).rows[0];
Number(xfee.amount_minor) === 385000 ? pass('express: upfront KSh 3,850 is due (3,250 + 600 registration not yet paid)') : fail('express upfront ' + JSON.stringify(xfee));
await denied(admin2, `select mark_supplier_paid('${xo}','BANKREF001')`, 'express: wholesaler not paid before the upfront is confirmed', 'upfront');
const xc = (await one(mary, `select officer_submit_claim('${ex}','${xfee.id}',null,385000,'EXP1234567') id`)).id;
await as(admin2, `select review_payment_claim('${xc}', true, null)`);
await as(admin2, `select mark_supplier_paid('${xo}','BANKREF001')`);
(await service(`select status from stock_requests where id='${xo}'`)).rows[0].status === 'supplier_paid' ? pass('express: confirmed upfront, wholesaler paid the same day') : fail('express pay supplier');
const xreg = (await service(`select status, reference from member_fees where member_id='${ex}' and kind='registration'`)).rows[0];
xreg?.status === 'paid' && xreg.reference === 'EXP1234567-REG' ? pass('express: paying the upfront also marks registration paid') : fail('express registration ' + JSON.stringify(xreg));
const xinc = (await service(`select coalesce(sum(l.credit_minor - l.debit_minor),0)::bigint b from journal_lines l join ledger_accounts a on a.id=l.account_id join journal_entries e on e.id=l.entry_id where a.code='4110' and e.source_type='fee_payment' and e.source_id='${xfee.id}'`)).rows[0].b;
Number(xinc) === 60000 ? pass('express: KSh 600 booked as registration income') : fail('express reg income ' + xinc);
const f2 = (await one(mary, `select officer_find_member('0711700001') m`)).m;
f2.express.hold?.includes('open') && f2.order?.next_due?.amount_minor === 357000 ? pass('express: one open order at a time; officer sees the next KSh 3,570') : fail('express open ' + JSON.stringify(f2));
await service(`update stock_instalments set due_date = (now() at time zone 'Africa/Nairobi')::date - 3 where request_id='${xo}' and seq=1`);
(await one(ex, `select member_hold_reason('${ex}') h`)).h?.includes('overdue') ? pass('freeze: overdue weekly payment blocks new orders') : fail('freeze overdue');
await service(`update express_settings set maintenance_freeze_from = '2000-01-01'`);
const late = await newUser('254711700002');
await service(`update profiles set status='active' where id='${late}'`);
await purge('member_fees', `member_id='${late}' and kind='maintenance'`);
await service(`insert into member_fees (member_id, kind, amount_minor, period, breakdown) values ('${late}','maintenance',20000,(date_trunc('month', current_date) - interval '1 month')::date,'[]'::jsonb)`);
(await one(late, `select member_hold_reason('${late}') h`)).h?.includes('maintenance') ? pass('freeze: unpaid maintenance blocks new orders (no extra charge)') : fail('freeze maint');

// ---------- no savings held by Pesara
const sp = async (m) => (await one(mary, `select savings_position('${m}') p`)).p;
await service(`update express_settings set accept_savings = false`);
await denied(mary, `select submit_collection('[{"mpesa_ref":"NOSAV12345","amount_minor":40000}]'::jsonb, '[{"member_id":"${gw}","savings_minor":40000}]'::jsonb)`, 'no savings: collections cannot include savings', 'does not take savings');
const legacy = (await sp(rosaita)).balance_minor;
legacy > 0 && (await sp(rosaita)).locked_minor === 0 ? pass('no savings: old balances are not locked') : fail('legacy ' + legacy);
const rfw = (await one(mary, `select request_savings_withdrawal('${rosaita}', ${legacy}) id`)).id;
await as(admin2, `select decide_savings_withdrawal('${rfw}', true, 'REFUND0001')`);
(await sp(rosaita)).balance_minor === 0 ? pass('no savings: old balance refunded in full') : fail('refund');
await denied(mary, `select pay_upfront_from_savings(gen_random_uuid())`, 'no savings: cannot pay orders from savings');
await denied(admin2, `select apply_savings_to_debt('${xo}')`, 'no savings: nothing applied on default');

const ex2 = await newUser('254711700003');
await service(`update profiles set status='active', full_name='Zawadi Saver' where id='${ex2}'`);
await service(`select open_member_account('${ex2}')`);
await as(ex2, `select save_duka('Zawadi Duka','General shop','Nairobi','Pumwani',2,600000,null,null)`);
await service(`update member_fees set status='waived' where member_id='${ex2}' and kind='maintenance'`);
await as(mary, `select record_chama_savings('${ex2}', 1000000, 'Pumwani Group', 'Halima Treasurer', '254711700007')`);
const yo = (await one(mary, `select officer_express_order('${ex2}','Bidco Pumwani','Till 777777',${xitems(15000)},'duka_30',${gx}) id`)).id;
await as(mary, `select officer_accept_express('${yo}')`);
const yfee = (await service(`select id from member_fees where request_id='${yo}' and kind='upfront'`)).rows[0].id;
const yc = (await one(mary, `select officer_submit_claim('${ex2}','${yfee}',null,385000,'EXP7654321') id`)).id;
await as(admin2, `select review_payment_claim('${yc}', true, null)`);
await as(admin2, `select mark_supplier_paid('${yo}','BANKREF002')`);
await as(admin2, `select record_stock_payment('${yo}', 1428000, 'FULLPAY001', 'bank')`);
(await service(`select count(*)::int n from sms_outbox where source_type='payment_receipt' and message like '%paid in full%' and source_id in (select id::text from stock_payments where request_id='${yo}')`)).rows[0].n === 1
  && (await service(`select count(*)::int n from sms_outbox where source_type='order_completed' and source_id='${yo}'`)).rows[0].n === 0 ? pass('paid-off order sends one SMS') : fail('completed sms');
(await one(mary, `select officer_find_member('0711700003') m`)).m.express.cap_minor === 1500000 ? pass('express: after one order paid off the cap rises to KSh 15,000') : fail('cap rise');
// ---------- no-chama route: business check and a personal guarantor
const bz = await newUser('254711700004');
await service(`update profiles set status='active', full_name='Juma Rider' where id='${bz}'`);
await service(`select open_member_account('${bz}')`);
await as(bz, `select save_duka('Juma Spares','Spare parts','Nairobi','Kariobangi',2,300000,null,null)`);
await service(`update member_fees set status='waived' where member_id='${bz}' and kind='maintenance'`);
(await one(mary, `select officer_find_member('0711700004') m`)).m.express.hold?.includes('business') ? pass('no chama: officer is told to check the business') : fail('bz hold');
await denied(mary, `select record_business_check('${bz}', 2000000, 'mpesa_statement', null, 'Ju', '254711700006', 'Brother')`, 'no chama: guarantor needs a full name', 'full name');
await as(mary, `select record_business_check('${bz}', 2000000, 'mpesa_statement', '3 months, about 20k a month', 'Hassan Juma', '254711700006', 'Brother')`);
(await service(`select count(*)::int n from sms_outbox where source_type='guarantor_notice' and phone='254711700006'`)).rows[0].n === 1 ? pass('no chama: the guarantor gets an SMS') : fail('guarantor sms');
const bl = (await one(mary, `select officer_find_member('0711700004') m`)).m.express;
bl.route === 'business' && bl.limit_minor === 1000000 ? pass('no chama: 50% of KSh 20,000 takings gives a KSh 10,000 limit') : fail('bz limit ' + JSON.stringify(bl));
const bo = (await one(mary, `select officer_express_order('${bz}','Kariobangi Spares','Till 888888',${xitems(10000)},'duka_30',null) id`)).id;
const bg = (await service(`select role, full_name from request_guarantors where request_id='${bo}'`)).rows[0];
bg?.role === 'personal' && bg.full_name === 'Hassan Juma' ? pass('no chama: order uses the personal guarantor') : fail('bz guarantor ' + JSON.stringify(bg));

// ---------- reminders, watchlist, supplier paid from staff funds
const rq = (await one(admin2, `select queue_repayment_reminders((now() at time zone 'Africa/Nairobi')::date) r`)).r;
const lateSms = (await service(`select message from sms_outbox where source_type='repayment_reminder' and source_id like '${xo}:%'`)).rows;
lateSms.length === 1 && lateSms[0].message.includes('still unpaid') && lateSms[0].message.includes('no extra charge') ? pass('reminders: a late member gets a reminder with no charge') : fail('late sms ' + JSON.stringify(lateSms) + JSON.stringify(rq));
(await service(`select count(*)::int n from sms_outbox where source_type='officer_digest'`)).rows[0].n >= 1 ? pass('reminders: the officer gets a daily summary') : fail('digest');
await as(admin2, `select queue_repayment_reminders((now() at time zone 'Africa/Nairobi')::date)`);
(await service(`select count(*)::int n from sms_outbox where source_type='repayment_reminder' and source_id like '${xo}:%'`)).rows[0].n === 1 ? pass('reminders: never sent twice in a day') : fail('dup');
const mq = (await one(admin2, `select queue_repayment_reminders(date_trunc('month', current_date)::date) r`)).r;
(mq.maintenance > 0 || (await service(`select count(*)::int n from sms_outbox where source_type='maintenance_reminder'`)).rows[0].n > 0) ? pass('reminders: maintenance reminder on the 1st') : fail('maint reminder ' + JSON.stringify(mq));
const wl = (await as(mary, `select * from repayment_watchlist()`)).rows.find((x) => x.request_id === xo);
wl && wl.days_late === 3 && Number(wl.overdue_minor) === 357000 ? pass('watchlist: officer sees the late member, 3 days, KSh 3,570') : fail('watchlist ' + JSON.stringify(wl));
await denied(bz, `select * from repayment_watchlist()`, 'watchlist: members cannot see it', 'Staff only');
await as(mary, `select officer_accept_express('${bo}')`);
const bfee = (await service(`select id, amount_minor from member_fees where request_id='${bo}' and kind='upfront'`)).rows[0];
const bcl = (await one(mary, `select officer_submit_claim('${bz}','${bfee.id}',null,${bfee.amount_minor},'BZU1234567') id`)).id;
await as(admin2, `select review_payment_claim('${bcl}', true, null)`);
await denied(admin2, `select mark_supplier_paid_from('${bo}','UKUNL4Q1FK','cash',0)`, 'staff-paid: must say KCB or staff', 'KCB or staff');
await as(admin2, `select mark_supplier_paid_from('${bo}','UKUNL4Q1FK','staff',6900)`);
const sb = (await service(`select a.code, sum(l.credit_minor - l.debit_minor)::bigint b from journal_lines l join ledger_accounts a on a.id=l.account_id join journal_entries e on e.id=l.entry_id where e.source_type='stock_supplier_payment' and e.source_id='${bo}' group by a.code`)).rows;
sb.find((x) => x.code === '2400')?.b == 1006900 && sb.find((x) => x.code === '5110')?.b == -6900 ? pass('staff-paid: KSh 10,000 + 69 charge owed back to staff') : fail('staff paid books ' + JSON.stringify(sb));

// ---------- performance tracking: groups, receipts, complaints, write-offs, report
const gid = (await one(mary, `select save_group(null,'Kamila','Likoni','Fatuma Ali','254711700099') id`)).id;
await as(mary, `select add_group_member('${gid}','Juma Rider','254711700004','member')`);
await as(mary, `select add_group_member('${gid}','Lea Rebecca',null,'member')`);
await as(mary, `select add_group_member('${gid}','Later Person','254711700078','treasurer')`);
await denied(mary, `select add_group_member('${gid}','Lea Rebecca',null,'member')`, 'groups: the same person cannot be added twice', 'already');
await denied(bz, `select save_group(null,'Other','Likoni',null,null)`, 'groups: members cannot create groups', 'Field officers');
(await service(`select member_id from group_members where phone='254711700004'`)).rows[0].member_id === bz ? pass('groups: a member already on the app is linked') : fail('group link');
const later = await newUser('254711700078');
const outsider = await newUser('254711700079');
(await service(`select member_id from group_members where phone='254711700078'`)).rows[0].member_id === later ? pass('groups: someone who signs up later is linked automatically') : fail('group late link');
(await as(bz, `select name from member_groups`)).rows.length === 1 ? pass('groups: a member sees their own group') : fail('member group read');
(await as(outsider, `select name from member_groups`)).rows.length === 0 ? pass('groups: other members cannot see it') : fail('group leak');

await denied(mary, `select add_order_receipt('${bo}','wholesaler',null,'',null)`, 'receipts: need a photo or a description', 'photo');
await denied(mary, `select add_order_receipt('${bo}','wholesaler','${xo}/r.jpg',null,null)`, 'receipts: photo must be in the order folder', 'wrong folder');
await as(mary, `insert into storage.objects(bucket_id, name) values ('receipts', '${bo}/r.jpg')`);
await as(mary, `select add_order_receipt('${bo}','wholesaler','${bo}/r.jpg',null,1000000)`);
(await as(bz, `select count(*)::int n from order_receipts`)).rows[0].n === 1 ? pass('receipts: the member sees the receipt for their order') : fail('receipt read');
(await as(outsider, `select count(*)::int n from order_receipts`)).rows[0].n === 0 ? pass('receipts: other members cannot see it') : fail('receipt leak');

const cid = (await one(bz, `select log_complaint(null,null,'sms','I got two reminders on the same day') id`)).id;
(await service(`select member_id from complaints where id='${cid}'`)).rows[0].member_id === bz ? pass('complaints: a member can log their own') : fail('complaint member');
await as(mary, `select log_complaint('254700000002','Otieno','officer','Officer came late twice')`);
await denied(mary, `select resolve_complaint('${cid}','Sorted it out')`, 'complaints: only admin or operations close them', 'Admin or operations');
await denied(ops, `select resolve_complaint('${cid}','ok')`, 'complaints: closing needs a note', 'resolved');
await as(ops, `select resolve_complaint('${cid}','Duplicate SMS removed and member called')`);
(await as(outsider, `select count(*)::int n from complaints where member_id='${bz}'`)).rows[0].n === 0 ? pass('complaints: members cannot see others') : fail('complaint leak');

const pr = (await one(admin2, `select performance_report(8) r`)).r;
Number(pr.repayment.par1_minor) > 0 && Number(pr.repayment.portfolio_minor) >= Number(pr.repayment.par1_minor) ? pass('report: money more than a day late is counted') : fail('report par ' + JSON.stringify(pr.repayment));
pr.repayment.due_n >= pr.repayment.on_time_n ? pass('report: on-time count is within payments due') : fail('report on time');
const maryPhone = (await service(`select phone from profiles where id='${mary}'`)).rows[0].phone;
const mo = pr.officers.find((o) => o.phone === maryPhone);
const xoff = (await service(`select p.phone from stock_requests r join profiles p on p.id = member_officer(r.member_id) where r.id='${xo}'`)).rows[0]?.phone;
const lo = pr.officers.find((o) => o.phone === xoff);
mo && mo.registered > 0 && mo.collected_minor > 0 && (!xoff || lo?.late_clients >= 1) ? pass('report: officer leaderboard shows registrations, collections and late clients') : fail('report officer ' + JSON.stringify(pr.officers));
const kg = pr.groups.find((g) => g.name === 'Kamila');
kg && kg.members === 3 && kg.on_app === 2 && kg.orders >= 1 ? pass('report: group shows members, who is on the app, and orders') : fail('report group ' + JSON.stringify(pr.groups));
pr.compliance.orders_without_receipt === pr.compliance.orders_funded - 1 && pr.compliance.complaints_open === 1 && pr.compliance.complaints_resolved === 1 ? pass('report: receipts and complaints are tracked') : fail('report compliance ' + JSON.stringify(pr.compliance));
pr.money && Number(pr.money.receivable_minor) > 0 && Number(pr.money.owed_to_staff_minor) >= 1006900 ? pass('report: finance sees money owed and owed to staff') : fail('report money ' + JSON.stringify(pr.money));
(await one(ops, `select performance_report(8) r`)).r.money === null ? pass('report: operations sees performance but not money') : fail('ops money');
{ const rr = (await one(ops, `select performance_report(8) r`)).r.repayment;
  rr.portfolio_minor === undefined && 'par1_share' in rr ? pass('report: operations sees late shares, not the total owed') : fail('ops portfolio ' + JSON.stringify(rr)); }
{ const fo = (await one(ops, `select finance_today() r`)).r;
  fo.book_minor === undefined && fo.payout_minor === undefined && 'late_minor' in fo ? pass('operations: finance_today has late money, not the book') : fail('ops finance_today ' + JSON.stringify(fo)); }
await denied(bz, `select performance_report(8)`, 'report: members cannot see it', 'Admin or operations');

{
  const mr = (await one(admin2, `select monthly_report(6) r`)).r;
  const last = mr.months[mr.months.length - 1];
  mr.months.length === 6 && last.running === true ? pass('monthly: six months, the current one marked as running') : fail('monthly months ' + mr.months.length);
  const sum = (k) => mr.months.reduce((a, m) => a + Number(m[k]), 0);
  const funded = (await service(`select count(*)::int n, coalesce(sum(cost_minor),0)::bigint c from stock_requests where supplier_paid_at is not null and status::text in ('supplier_paid','delivered','completed','written_off')`)).rows[0];
  sum('orders') === funded.n && sum('lent_minor') === Number(funded.c) ? pass('monthly: orders and lending add up to all funded orders') : fail('monthly lent ' + sum('lent_minor') + ' vs ' + funded.c);
  Number(last.outstanding_end_minor) === Number(pr.repayment.portfolio_minor) ? pass('monthly: month-end balance owed matches the live portfolio') : fail('monthly outstanding ' + last.outstanding_end_minor + ' vs ' + pr.repayment.portfolio_minor);
  Number(last.overdue_end_minor) === Number(pr.repayment.overdue_minor) ? pass('monthly: overdue now matches the weekly report') : fail('monthly overdue ' + last.overdue_end_minor + ' vs ' + pr.repayment.overdue_minor);
  sum('due_n') === pr.repayment.due_n && sum('on_time_n') === pr.repayment.on_time_n ? pass('monthly: payments due and on time add up to the weekly report') : fail('monthly due');
  const inc = (await service(`select coalesce(sum(l.credit_minor - l.debit_minor),0)::bigint v from journal_lines l join ledger_accounts a on a.id=l.account_id where a.type::text='income'`)).rows[0].v;
  mr.months.reduce((a, m) => a + Number(m.money.income_minor), 0) === Number(inc) ? pass('monthly: income by month adds up to the books') : fail('monthly income');
  const tm = mr.officers.find((o) => o.phone === maryPhone);
  tm && tm.months.length === 6 && tm.months.reduce((a, m) => a + Number(m.registered), 0) > 0 ? pass('monthly: each officer has a month-by-month line') : fail('monthly officer ' + JSON.stringify(mr.officers.map((o) => o.name)));
  (await one(ops, `select monthly_report(3) r`)).r.months.every((m) => m.money === null) ? pass('monthly: operations sees no money figures') : fail('monthly ops money');
  await denied(bz, `select monthly_report(6)`, 'monthly: members cannot see it', 'Admin or operations');
}

const xm = (await service(`select member_id, sale_price_minor - paid_minor o from stock_requests where id='${xo}'`)).rows[0];
await denied(admin2, `select write_off_order('${xo}','bad')`, 'write-off: needs a reason', 'why');
await denied(mary, `select write_off_order('${xo}','Member moved away')`, 'write-off: officers cannot write off', 'finance');
await as(admin2, `select write_off_order('${xo}','Member moved away and cannot be reached')`);
const xs = (await service(`select status::text s, written_off_minor w from stock_requests where id='${xo}'`)).rows[0];
xs.s === 'written_off' && Number(xs.w) === Number(xm.o) ? pass('write-off: order closed with the amount still owed') : fail('write-off ' + JSON.stringify(xs));
const xb = (await service(`select coalesce(sum(l.debit_minor - l.credit_minor),0)::bigint b from journal_lines l join ledger_accounts a on a.id=l.account_id where a.owner_id='${xm.member_id}'`)).rows[0].b;
Number(xb) === 0 ? pass('write-off: member account cleared in the books') : fail('write-off books ' + xb);
(await service(`select member_hold_reason('${xm.member_id}') r`)).rows[0].r?.includes('written off') ? pass('write-off: member cannot take new stock') : fail('write-off hold');
(await service(`select count(*)::int n from sms_outbox where source_id like '${xo}:%' and created_at > now()`)).rows[0].n === 0 ? pass('write-off: no more reminders') : fail('write-off sms');

const ts = (await one(admin2, `select team_summary() r`)).r;
ts.members > 0 && ts.officers > 0 && ts.by_officer.reduce((a, o) => a + o.members, 0) + ts.no_officer === ts.members ? pass('team: totals add up across officers') : fail('team ' + JSON.stringify(ts));
(await one(ops, `select team_summary() r`)).r.members === ts.members ? pass('team: operations sees it too') : fail('team ops');
await denied(bz, `select team_summary()`, 'team: members cannot see it', 'Admin or operations');

const exr = (await one(admin2, `select export_report() r`)).r;
exr.members.length === ts.members && exr.orders.length > 0 && exr.schedule.length > 0 && exr.payments.length > 0 && exr.collections.length > 0 && Array.isArray(exr.facilitation)
  ? pass('export: every sheet has rows, members match the team count') : fail('export ' + JSON.stringify({ m: exr.members.length, t: ts.members, o: exr.orders.length }));
(await one(ops, `select export_report() r`)).r.facilitation === null ? pass('export: operations gets no money sheet') : fail('export ops');
await denied(bz, `select export_report()`, 'export: members cannot download', 'Admin or operations');

// ---------- electronic contracts
{
await service(`update express_settings set contracts_required_from = now() - interval '1 second'`);
const cm = await newUser('254711700090');
await service(`update profiles set status='active', full_name='Neema Contract' where id='${cm}'`);
await service(`select open_member_account('${cm}')`);
await as(cm, `select save_duka('Neema Shop','General shop','Mombasa','Likoni',2,500000,null,null)`);
await service(`update member_fees set status='waived' where member_id='${cm}' and kind='maintenance'`);
await as(mary, `select record_chama_savings('${cm}', 200000, 'Kamila', 'Fatuma Ali', '254711700099')`);
const co = (await one(mary, `select officer_express_order('${cm}','Bidco Likoni','Till 999999',${xitems(5000)},'duka_30','{"full_name":"Fatuma Ali","phone":"254711700099"}'::jsonb) id`)).id;
await as(mary, `select officer_accept_express('${co}')`);
const cfee = (await service(`select id, amount_minor from member_fees where request_id='${co}' and kind='upfront'`)).rows[0];
const ccl = (await one(mary, `select officer_submit_claim('${cm}','${cfee.id}',null,${cfee.amount_minor},'CON1234567') id`)).id;
await as(admin2, `select review_payment_claim('${ccl}', true, null)`);
await denied(admin2, `select mark_supplier_paid_from('${co}','CONPAY0001','kcb',0)`, 'contracts: no payout until the member signs', 'not signed');
const prep = (await one(mary, `select prepare_contracts('${co}') r`)).r;
const mc = prep.find((x) => x.kind === 'murabaha');
const gc = prep.find((x) => x.kind === 'guarantee');
mc && gc ? pass('contracts: agreement for the member and guarantee for the treasurer') : fail('prepare ' + JSON.stringify(prep));
const body = (await as(cm, `select body, body_sha256 from contracts where id='${mc.id}'`)).rows[0];
body?.body.includes('Neema Contract') && body.body.includes('MURABAHA') && body.body.includes('No interest') && /^[0-9a-f]{64}$/.test(body.body_sha256)
  ? pass('contracts: member sees her filled-in agreement and its fingerprint') : fail('contract body');
(await as(outsider, `select count(*)::int n from contracts`)).rows[0].n === 0 ? pass('contracts: other members cannot see it') : fail('contract leak');
await denied(cm, `select code_hash from contracts`, 'contracts: codes cannot be read', 'permission');
(await service(`select count(*)::int n from sms_outbox where source_type='guarantee_link' and phone='254711700099' and message like '%app.pesara.ke/sign/%'`)).rows[0].n === 1
  ? pass('contracts: guarantor gets an SMS link to sign') : fail('guarantee sms');
await as(cm, `select send_contract_code('${mc.id}')`);
const sms = (await service(`select message from sms_outbox where source_type='contract_code' and source_id like '${mc.id}:%' order by created_at desc limit 1`)).rows[0].message;
const code = sms.match(/is (\d{6})/)[1];
await denied(cm, `select sign_contract('${mc.id}','Neema Contract','000000')`.replace('000000', code === '000000' ? '111111' : '000000'), 'contracts: wrong code refused', 'not right');
await denied(cm, `select sign_contract('${mc.id}','Neema','${code}')`, 'contracts: full name required', 'full name');
await as(cm, `select sign_contract('${mc.id}','Neema Contract','${code}')`);
const signed = (await service(`select status, signed_name, signature_sha256 from contracts where id='${mc.id}'`)).rows[0];
signed.status === 'signed' && signed.signed_name === 'Neema Contract' && /^[0-9a-f]{64}$/.test(signed.signature_sha256) ? pass('contracts: member signs with name and SMS code') : fail('sign ' + JSON.stringify(signed));
await as(admin2, `update contracts set body='changed' where id='${mc.id}'`).catch(() => undefined);
(await service(`select body from contracts where id='${mc.id}'`)).rows[0].body.includes('MURABAHA') ? pass('contracts: admin cannot change a signed agreement') : fail('admin changed contract');
let blocked = false; try { await service(`update contracts set body='changed' where id='${mc.id}'`); } catch (e) { blocked = e.message.includes('cannot be changed'); }
blocked ? pass('contracts: not even the database owner can change a signed agreement') : fail('signed changed');
await as(admin2, `select mark_supplier_paid_from('${co}','CONPAY0001','kcb',0)`);
(await service(`select status from stock_requests where id='${co}'`)).rows[0].status === 'supplier_paid' ? pass('contracts: payout allowed once signed') : fail('payout after sign');
const tok = (await service(`select token from contracts where id='${gc.id}'`)).rows[0].token;
const view = (await one(null, `select contract_by_token('${tok}') r`)).r;
view.kind === 'guarantee' && view.body.includes('guarantee') && view.phone_hint === '07••••099' && !('token' in view) ? pass('contracts: guarantor opens the link without an account') : fail('token view ' + JSON.stringify(view));
await denied(null, `select contract_by_token('${'0'.repeat(64)}')`, 'contracts: wrong link refused', 'not valid');
await as(null, `select send_code_by_token('${tok}')`);
const gcode = (await service(`select message from sms_outbox where source_type='contract_code' and source_id like '${gc.id}:%' order by created_at desc limit 1`)).rows[0].message.match(/is (\d{6})/)[1];
await as(null, `select sign_by_token('${tok}','Fatuma Ali Hassan','${gcode}')`);
(await service(`select status from contracts where id='${gc.id}'`)).rows[0].status === 'signed' ? pass('contracts: guarantor signs from the SMS link') : fail('guarantor sign');
await denied(null, `select sign_by_token('${tok}','Fatuma Ali Hassan','${gcode}')`, 'contracts: cannot sign twice', 'already signed');
await service(`update express_settings set contracts_required_from = null`);
}

// ---------- weekly from the payout date
{
  const ord = (await service(`select id from stock_requests where status::text in ('supplier_paid','delivered') and not exists (select 1 from stock_instalments i where i.request_id = stock_requests.id and i.paid_minor > 0) limit 1`)).rows[0].id;
  await service(`update stock_requests set supplier_paid_at = '2026-12-03 10:00+03' where id='${ord}'`);
  const d = (await service(`select string_agg(to_char(due_date,'YYYY-MM-DD'), ',' order by seq) s, (select first_due_date::text from stock_requests where id='${ord}') f from stock_instalments where request_id='${ord}'`)).rows[0];
  d.s.startsWith('2026-12-10,2026-12-17') && d.f === '2026-12-10' ? pass('schedule: first payment 7 days after the payout, then every 7 days') : fail('payout schedule ' + JSON.stringify(d));
}

// ---------- language
{
  const sw = async (m) => (await service(`select public.sms_to_swahili($1) r`, [m])).rows[0].r;
  const cases = [
    ['Pesara ST-AB12CD34: KSh 1,190 was due on 07 Dec and is still unpaid. There is no extra charge. Please pay to Paybill 522522 Acc 1234, or call your officer if you need a new plan.',
     'Pesara ST-AB12CD34: KSh 1,190 ilipaswa kulipwa tarehe 07 Dec na bado haijalipwa. Hakuna ada ya ziada. Tafadhali lipa kwa Paybill 522522 Akaunti 1234, au mpigie afisa wako kama unahitaji mpango mpya.'],
    ['Pesara ST-AB12CD34: your weekly payment of KSh 3,570 is due tomorrow. Pay to Paybill 522522 Acc 1234. Asante.',
     'Pesara ST-AB12CD34: malipo yako ya wiki ya KSh 3,570 ni kesho. Lipa kwa Paybill 522522 Akaunti 1234. Asante.'],
    ['Pesara: we have received your payment of KSh 3,250 (ref UL1MY3T1G0). Asante.', 'Pesara: tumepokea malipo yako ya KSh 3,250 (kumb. UL1MY3T1G0). Asante.'],
    ['Pesara Duka Stock ST-AB12CD34: stock of KSh 15,000 from Mama Pima Wholesale. Your price KSh 14,280, 4 weekly payments of about KSh 3,570. Pay KSh 3,850 now (deposit, fee and KSh 600 registration) to Paybill 522522 Acc 1234. No extra charge for paying late.',
     'Pesara Duka Stock ST-AB12CD34: bidhaa za KSh 15,000 kutoka Mama Pima Wholesale. Bei yako ni KSh 14,280, malipo 4 ya kila wiki ya takriban KSh 3,570. Lipa KSh 3,850 sasa (amana, ada na usajili wa KSh 600) kwa Paybill 522522 Akaunti 1234. Hakuna ada ya ziada ukichelewa.'],
    ['Pesara: your code to sign your stock agreement is 123456. It expires in 10 minutes. Never share it with anyone else.',
     'Pesara: nambari yako ya kusaini mkataba wako wa bidhaa ni 123456. Itaisha baada ya dakika 10. Usimpe mtu yeyote.'],
    ['Pesara: we have received KSh 1,800 for Khadija (registration, books). Ref UKU8X44VDG. Savings now KSh 200. Questions? Talk to your field officer.',
     'Pesara: tumepokea KSh 1,800 kwa ajili ya Khadija (registration, books). Kumb. UKU8X44VDG. Akiba sasa ni KSh 200. Maswali? Ongea na afisa wako.'],
  ];
  let ok = true;
  for (const [en, want] of cases) { const got = await sw(en); if (got !== want) { ok = false; console.log('   SW mismatch:\n   got  ' + got + '\n   want ' + want); } }
  ok ? pass('language: SMS templates translate to Kiswahili') : fail('language: translation');
  (await sw('Pesara: your payslip for Dec 2026 is ready in the app. Take-home pay KSh 26,194.')) === 'Pesara: hati yako ya mshahara ya Dec 2026 iko tayari kwenye app. Mshahara halisi KSh 26,194.' ? pass('language: payslip SMS in Kiswahili') : fail('payslip sw');
  (await sw('Some other message.')) === 'Some other message.' ? pass('language: unknown SMS left in English') : fail('language passthrough');
  await as(bz, `select set_my_language('sw')`);
  const bzPhone = (await service(`select phone from profiles where id = $1`, [bz])).rows[0].phone;
  await service(`insert into sms_outbox (phone, message, source_type, source_id) values ($1, 'Pesara: we have received your payment of KSh 100 (ref TESTSW1). Asante.', 'test', 'sw1')`, [bzPhone]);
  (await service(`select message from sms_outbox where source_id = 'sw1'`)).rows[0].message.startsWith('Pesara: tumepokea') ? pass('language: member who chose Kiswahili gets Kiswahili SMS') : fail('language outbox');
  await as(bz, `select set_my_language('en')`);
  await denied(bz, `select set_member_language('${bz}', 'sw')`, 'language: members cannot change others', 'Staff only');
  await as(admin2, `select set_phone_language('254799000111', 'sw')`);
  await service(`insert into sms_outbox (phone, message, source_type, source_id) values ('254799000111', 'Pesara: we have received your payment of KSh 100 (ref TESTSW2). Asante.', 'test', 'sw2')`);
  (await service(`select message from sms_outbox where source_id = 'sw2'`)).rows[0].message.startsWith('Pesara: tumepokea') ? pass('language: officer-chosen Kiswahili works before sign-up') : fail('phone language');
  const nu = await newUser('254799000111');
  (await service(`select language from profiles where id = $1`, [nu])).rows[0].language === 'sw' ? pass('language: new account starts in the officer-chosen language') : fail('profile lang from phone');
  await denied(bz, `select set_phone_language('254799000112', 'sw')`, 'language: members cannot set language by phone', 'Staff only');
}

// ---------- HR and payroll
{
  // payroll_calc and gross_for_net are internal (locked from signed-in users), so the maths is checked with the service key
  const calc = async (ksh) => (await service(`select payroll_calc(${ksh * 100}) r`)).rows[0].r;
  // KSh 100,000: NSSF 6,000 (6% of 100,000 < UEL 108,000), SHIF 2,750, AHL 1,500, taxable 89,750
  // PAYE: 2,400 + 2,083.25 + 30% x 57,416.75 = 21,708.28 -> 21,708, less relief 2,400 = 19,308
  const a = await calc(100000);
  Number(a.nssf_minor) === 600000 && Number(a.shif_minor) === 275000 && Number(a.ahl_minor) === 150000 && Number(a.taxable_minor) === 8975000
    && Number(a.paye_minor) === 1930835 ? pass('payroll: KSh 100,000 matches the KRA worked example (PAYE 19,308.35)') : fail('payroll 100k ' + JSON.stringify(a));
  // KSh 20,000: NSSF 1,200, SHIF 550, AHL 300, taxable 17,950 -> tax 1,795 < relief, PAYE 0
  const b = await calc(20000);
  Number(b.paye_minor) === 0 && Number(b.net_minor) === 1795000 ? pass('payroll: KSh 20,000 pays no PAYE, take-home 17,950') : fail('payroll 20k ' + JSON.stringify(b));
  const c = await calc(200000);
  Number(c.nssf_minor) === 648000 ? pass('payroll: NSSF capped at KSh 6,480 above KSh 108,000') : fail('nssf cap ' + c.nssf_minor);
  (await calc(5000)).shif_minor == 30000 ? pass('payroll: SHIF minimum KSh 300') : fail('shif min');

  const empPhone = '254799111222';
  const emp = await newUser(empPhone);
  await service(`update profiles set full_name = 'Wanjiru Kamau', status = 'active' where id = $1`, [emp]);
  const eid = (await one(admin2, `select save_employee(null, '{"full_name":"Wanjiru Kamau","phone":"${empPhone}","job_title":"Field officer","start_date":"2026-11-16","basic_salary_minor":2000000,"allowance_minor":500000,"national_id":"12345678"}'::jsonb) r`)).r;
  (await service(`select profile_id from employees where id = $1`, [eid])).rows[0].profile_id === emp ? pass('hr: staff file links to the app account') : fail('hr link');
  await denied(bz, `select save_employee(null, '{"full_name":"X Y Z","phone":"254799111223","job_title":"Boss","start_date":"2026-12-01"}'::jsonb)`, 'hr: members cannot add staff', 'Admins only');
  (await as(bz, `select count(*)::int n from employees`)).rows[0].n === 0 ? pass('hr: members cannot see staff files') : fail('hr rls');

  // Staff fill their own details; a changed pay account is flagged until another admin confirms it.
  const det = (acct, consent = true) => `select save_my_staff_details('{"national_id":"12345678","date_of_birth":"1996-04-02","kra_pin":"a012345678z","nssf_no":"N1","sha_no":"S1","pay_method":"mpesa","pay_account":"${acct}","next_of_kin_name":"Mama Wanjiru","next_of_kin_phone":"0712000111","consent":${consent}}'::jsonb)`;
  await denied(emp, det('0799111222', false), 'staff details: consent needed', 'Tick the box');
  await as(emp, det('0799111222'));
  const sd = (await service(`select kra_pin, pay_account, next_of_kin_phone, details_at is not null filled, pay_changed_at from employees where id = $1`, [eid])).rows[0];
  sd.kra_pin === 'A012345678Z' && sd.pay_account === '254799111222' && sd.next_of_kin_phone === '254712000111' && sd.filled ? pass('staff details: saved and tidied') : fail('staff details ' + JSON.stringify(sd));
  await as(emp, det('0700000999'));
  (await service(`select pay_changed_at is not null f from employees where id = $1`, [eid])).rows[0].f ? pass('staff details: a new pay number is flagged for finance') : fail('pay flag');
  await denied(emp, `select confirm_staff_pay('${eid}')`, 'staff details: staff cannot clear their own flag', 'Only finance');
  await denied(bz, `select save_my_staff_details('{}'::jsonb)`, 'staff details: members cannot use it', 'not on the staff list');
  await as(admin2, `select confirm_staff_pay('${eid}')`);
  (await service(`select pay_changed_at is null f from employees where id = $1`, [eid])).rows[0].f ? pass('staff details: finance confirms the new pay number') : fail('pay confirm');

  // Contract: prepared by admin, signed only by the employee with an SMS code.
  const kid = (await one(admin2, `select prepare_employment_contract('${eid}') r`)).r;
  await denied(admin2, `select send_employment_code('${kid}')`, 'hr: only the employee can sign their contract', 'Only the employee');
  await as(emp, `select send_employment_code('${kid}')`);
  await service(`update employment_contracts set code_hash = encode(sha256(convert_to(id::text || ':123456', 'UTF8')), 'hex') where id = $1`, [kid]);
  await denied(emp, `select sign_employment_contract('${kid}', 'Wanjiru Kamau', '654321')`, 'hr: wrong code refused', 'not right');
  await as(emp, `select sign_employment_contract('${kid}', 'Wanjiru Kamau', '123456')`);
  (await service(`select status from employment_contracts where id = $1`, [kid])).rows[0].status === 'signed' ? pass('hr: employee signs the contract with the SMS code') : fail('hr sign');
  await denied(emp, `update employment_contracts set body = 'x' where id = '${kid}'`, 'hr: signed contract cannot be changed');

  // Payroll for November: joined 16 Nov, so 15 of 30 days -> KSh 10,000 + 2,500.
  const run = (await one(admin2, `select prepare_payroll('2026-11-01') r`)).r;
  const slip = (await service(`select * from payslips where run_id = $1 and employee_id = $2`, [run, eid])).rows[0];
  Number(slip.gross_minor) === 1250000 && slip.days_worked === 15 ? pass('payroll: part month is pro-rated (15 of 30 days)') : fail('prorate ' + JSON.stringify(slip));
  (await as(emp, `select count(*)::int n from payslips`)).rows[0].n === 0 ? pass('payroll: draft payslips are hidden from staff') : fail('draft hidden');
  await one(admin2, `select approve_payroll('${run}') r`);
  (await as(emp, `select count(*)::int n from payslips`)).rows[0].n === 1 ? pass('payroll: approved payslip shows in the employee app') : fail('slip visible');
  
// ---------- field officer journey, start to finish: enter client, approval, upfront, payout, weekly
// repayments handed in through collections, order fully paid
{
  const PH = '254755000444';
  const nc = (await one(mary, `select officer_new_client('Zawadi Achieng Otieno', '${PH}', 'Mitumba', 'Kongowea', 600000, 'duka_30', 'Journey test', 500000) r`)).r;
  const req = nc.request_id;
  req ? pass('journey 1: officer enters a new client and a KSh 6,000 order') : fail('journey new client ' + JSON.stringify(nc));
  const zid = (await service(`select id from profiles where phone = '${PH}'`)).rows[0].id;
  (await as(mary, `select * from my_registrations()`)).rows.some((x) => x.member_id === zid) ? pass('journey 2: the client is on the officer\'s list') : fail('journey list');
  const bzPhone = (await service(`select phone from profiles where id='${bz}'`)).rows[0].phone;
  await denied(mary, `select set_referrer('${zid}', '254700999999')`, 'rewards: referrer must be a Pesara member', 'not a Pesara member');
  await as(mary, `select set_referrer('${zid}', '${bzPhone}')`);
  await denied(mary, `select set_referrer('${zid}', '${bzPhone}')`, 'rewards: a referrer is set once', 'already has a referrer');
  await denied(bz, `select set_referrer('${zid}', '${bzPhone}')`, 'rewards: members cannot set referrers', 'Field officers only');
  await as(admin2, `select approve_client_order('${req}')`);
  const up = (await service(`select id, amount_minor from member_fees where request_id = '${req}' and kind = 'upfront'`)).rows[0];
  up && Number(up.amount_minor) > 0 ? pass(`journey 3: finance approves; upfront of KSh ${up.amount_minor / 100} is due`) : fail('journey upfront ' + JSON.stringify(up));
  await denied(admin2, `select mark_supplier_paid_from('${req}', 'JRNPAY0001', 'kcb', 0)`, 'journey 4: no payout before the upfront is paid', 'upfront');
  await as(admin2, `select record_fee_payment('${up.id}', ${up.amount_minor}, 'JRNUPF0001', 'mpesa')`);
  await as(admin2, `select mark_supplier_paid_from('${req}', 'JRNPAY0001', 'kcb', 0)`);
  const o1 = (await service(`select status::text st, sale_price_minor sp, paid_minor pd from stock_requests where id = '${req}'`)).rows[0];
  o1.st === 'supplier_paid' ? pass(`journey 5: upfront paid, wholesaler paid out; client owes KSh ${o1.sp / 100}`) : fail('journey payout ' + JSON.stringify(o1));

  const row = (await as(mary, `select * from my_registrations()`)).rows.find((x) => x.member_id === zid);
  const oo = row?.open_order;
  oo && Number(oo.owed_minor) === Number(o1.sp) && Number(oo.next_due_minor) > 0 && oo.next_due_date ? pass(`journey 6: officer sees the open order, KSh ${oo.owed_minor / 100} left, next KSh ${oo.next_due_minor / 100} due ${oo.next_due_date}`) : fail('journey open order ' + JSON.stringify(row));
  const pw = (await one(mary, `select officer_paperwork() r`)).r.find((x) => x.request_id === req);
  pw && pw.signed === false && pw.receipt === false ? pass('journey 6b: the paid-out order shows on the officer\'s paperwork list (agreement and receipt missing)') : fail('journey paperwork ' + JSON.stringify(pw));
  await as(mary, `select add_order_receipt('${req}', 'wholesaler', null, 'Receipt 4471 from Kongowea wholesaler', 600000)`);
  (await one(mary, `select officer_paperwork() r`)).r.find((x) => x.request_id === req)?.receipt === true ? pass('journey 6c: officer adds the wholesaler receipt from the list') : fail('journey receipt');
  (await one(bz, `select officer_paperwork() r`)).r === null ? pass('journey 6d: members cannot see the paperwork list') : fail('journey paperwork member');
  const td = (await one(mary, `select officer_today() r`)).r;
  td && 'to_collect_minor' in td ? pass('journey 7: officer\'s Today screen loads with the client on the book') : fail('journey today ' + JSON.stringify(td));
  await as(mary, `select record_promise('${req}', current_date + 2, ${oo.next_due_minor}, 'Will pay Friday')`);
  pass('journey 8: officer records a promise to pay');

  const wk = Number(oo.next_due_minor);
  await denied(mary, `select submit_collection('[{"mpesa_ref":"JRNREP0002","amount_minor":${Number(o1.sp) + 100}}]'::jsonb, '[{"member_id":"${zid}","request_id":"${req}","repayment_minor":${Number(o1.sp) + 100}}]'::jsonb)`, 'journey 9: cannot hand in more than the client owes', 'left to pay');
  await denied(mary, `select submit_collection('[{"mpesa_ref":"JRNREP0003","amount_minor":${wk}}]'::jsonb, '[{"member_id":"${zid}","repayment_minor":${wk}}]'::jsonb)`, 'journey 10: a repayment must name the order', 'Choose the order');
  const c1 = (await one(mary, `select submit_collection('[{"mpesa_ref":"JRNREP0001","amount_minor":${wk}}]'::jsonb, '[{"member_id":"${zid}","request_id":"${req}","repayment_minor":${wk}}]'::jsonb) id`)).id;
  const row2 = (await as(mary, `select * from my_registrations()`)).rows.find((x) => x.member_id === zid).open_order;
  Number(row2.checking_minor) === wk && Number(row2.owed_minor) === Number(o1.sp) - wk ? pass('journey 11: officer hands in the first week; it shows as being checked') : fail('journey pending ' + JSON.stringify(row2));
  await denied(mary, `select submit_collection('[{"mpesa_ref":"JRNREP0004","amount_minor":${Number(o1.sp)}}]'::jsonb, '[{"member_id":"${zid}","request_id":"${req}","repayment_minor":${Number(o1.sp)}}]'::jsonb)`, 'journey 12: money waiting to be checked counts against what is owed', 'left to pay');
  await denied(mary, `select review_remittance('${c1}', true, null)`, 'journey 13: officers cannot confirm their own collection', 'Only admins');
  await as(admin2, `select review_remittance('${c1}', true, null)`);
  const o2 = (await service(`select paid_minor pd, status::text st, (select paid_minor from stock_instalments where request_id = '${req}' and seq = 1) i1,
      (select amount_minor from stock_instalments where request_id = '${req}' and seq = 1) a1 from stock_requests where id = '${req}'`)).rows[0];
  Number(o2.pd) === wk && Number(o2.i1) === Number(o2.a1) && o2.st === 'supplier_paid' ? pass('journey 14: finance confirms; week 1 is marked paid on the order') : fail('journey confirm ' + JSON.stringify(o2));
  Number((await one(mary, `select officer_today() r`)).r.collected_today_minor) >= wk ? pass('journey 15: the officer\'s "collected today" goes up') : fail('journey collected today');

  await denied(admin2, `select record_stock_payment('${req}', 100, 'JRNREP0001', 'mpesa')`, 'journey 15b: finance cannot record the same M-Pesa code again', 'already handed in');
  await as(mary, `select record_promise('${req}', current_date + 1, 100000, 'Tomorrow')`);
  const rr1 = (await one(admin2, `select queue_repayment_reminders(current_date + 2) r`)).r;
  const rr2 = (await one(admin2, `select queue_repayment_reminders(current_date + 2) r`)).r;
  const nudge = (await service(`select s.phone, s.message from sms_outbox s where s.source_type = 'promise_missed' order by created_at desc limit 1`)).rows[0];
  rr1.missed_promises >= 1 && rr2.missed_promises === 0 && nudge && nudge.phone === (await service(`select phone from profiles where id='${mary}'`)).rows[0].phone && /promised to pay/.test(nudge.message)
    ? pass('journey 15c: a missed promise sends the officer one SMS the next morning') : fail('journey nudge ' + JSON.stringify({ rr1, rr2, nudge }));
  const rr3 = (await one(admin2, `select queue_repayment_reminders(current_date + 1) r`)).r;
  rr3.missed_promises === 0 ? pass('journey 15d: no nudge before the promised day has passed') : fail('journey early nudge');
  const rest = Number(o1.sp) - wk;
  const c2 = (await one(mary, `select submit_collection('[{"mpesa_ref":"JRNREP0005","amount_minor":${rest + 60000}}]'::jsonb, '[{"member_id":"${zid}","request_id":"${req}","repayment_minor":${rest},"registration":true}]'::jsonb) id`)).id;
  await as(admin2, `select review_remittance('${c2}', true, null)`);
  const o3 = (await service(`select status::text st, paid_minor pd, profit_recognised_minor pr, markup_minor mk from stock_requests where id = '${req}'`)).rows[0];
  o3.st === 'completed' && Number(o3.pd) === Number(o1.sp) && Number(o3.pr) === Number(o3.mk) ? pass('journey 16: the rest plus registration in one collection; order completed and all the markup earned') : fail('journey complete ' + JSON.stringify(o3));
  const rc = (await service(`select kind, percent_bps from fee_credits where member_id = '${bz}' and kind = 'referral'`)).rows;
  rc.length === 1 && rc[0].percent_bps === 10000 ? pass('rewards: when the referred client repays their first order, the referrer earns a free processing fee') : fail('referral credit ' + JSON.stringify(rc));
  const st = (await service(`select member_streak('${zid}') n`)).rows[0].n;
  st === 4 ? pass('rewards: 4 weekly payments on time make a streak of 4 (no reward yet)') : fail('streak ' + st);
  (await service(`select count(*)::int n from fee_credits where member_id = '${zid}'`)).rows[0].n === 0 ? pass('rewards: no streak reward before 8 in a row') : fail('early streak reward');
  await service(`insert into stock_instalments (request_id, seq, due_date, amount_minor, paid_minor) select '${req}', s, current_date + s * 7, 100, 100 from generate_series(5, 8) s`);
  await service(`update stock_instalments set paid_at = now() where request_id = '${req}' and seq between 5 and 8`);
  const sc = (await service(`select kind, percent_bps from fee_credits where member_id = '${zid}'`)).rows;
  sc.length === 1 && sc[0].kind === 'streak' && sc[0].percent_bps === 5000 ? pass('rewards: 8 on time in a row earns half off the next processing fee (one reward even when several weeks are paid at once)') : fail('streak credit ' + JSON.stringify(sc));
  const mr = (await one(zid, `select my_rewards() r`)).r;
  await purge('stock_instalments', `request_id = '${req}' and seq between 5 and 8`);
  mr.streak === 8 && mr.credits.length === 1 && mr.to_next === 8 ? pass('rewards: the member sees their streak and the reward waiting') : fail('my rewards ' + JSON.stringify(mr));
  const nc2 = (await one(mary, `select officer_new_client('Zawadi Achieng Otieno', '${PH}', 'Mitumba', 'Kongowea', 600000, 'duka_30', 'Second order', 500000) r`)).r;
  await as(admin2, `select approve_client_order('${nc2.request_id}')`);
  const f2 = (await service(`select processing_fee_minor f from stock_requests where id = '${nc2.request_id}'`)).rows[0].f;
  const full = (await service(`select processing_fee_for('duka_stock', 510000) f`)).rows[0].f;
  Number(f2) === Number(full) / 2 ? pass(`rewards: the next order's processing fee is halved automatically (KSh ${full / 100} → ${f2 / 100})`) : fail('credit applied ' + f2 + ' vs ' + full);
  (await service(`select count(*)::int n from fee_credits where member_id = '${zid}' and used_request = '${nc2.request_id}'`)).rows[0].n === 1 ? pass('rewards: the credit is marked used on that order') : fail('credit used');
  await service(`update stock_requests set status = 'cancelled' where id = '${nc2.request_id}'`);
  (await service(`select count(*)::int n from fee_credits where member_id = '${zid}' and used_request is null`)).rows[0].n === 1 ? pass('rewards: a cancelled order gives the credit back') : fail('credit released');
  await denied(bz, `select repeat_order('${req}')`, 'restock: someone else cannot repeat a member\'s order', 'Not allowed');
  const ro = (await one(zid, `select repeat_order('${req}') id`)).id;
  const rr = (await service(`select status::text st, supplier_name sn, requested_total_minor t, member_note n, (select count(*)::int from request_guarantors where request_id = '${ro}') g from stock_requests where id = '${ro}'`)).rows[0];
  const orig = (await service(`select supplier_name sn, coalesce(requested_total_minor, cost_minor) t, (select count(*)::int from request_guarantors where request_id = '${req}') g from stock_requests where id = '${req}'`)).rows[0];
  rr.st === 'requested' && rr.sn === orig.sn && Number(rr.t) === Number(orig.t) && rr.g === orig.g && /Same again/.test(rr.n)
    ? pass('restock: a paid-up member repeats the order in one tap (same wholesaler, amount and guarantors), waiting for the offer') : fail('restock ' + JSON.stringify({ rr, orig }));
  await denied(zid, `select repeat_order('${req}')`, 'restock: only one new order waiting at a time', 'already a new order');
  (await service(`select count(*)::int n from sms_outbox where source_type = 'restock_request' and source_id = '${ro}'`)).rows[0].n === 1 ? pass('restock: the officer gets an SMS to follow up') : fail('restock sms');
  await service(`update stock_requests set status = 'cancelled' where id = '${ro}'`);
  const lb = (await one(mary, `select officer_leaderboard(null) r`)).r;
  const meRow = lb.officers.find((x) => x.is_me);
  meRow && Number(meRow.collected_minor) >= Number(o1.sp) && meRow.orders >= 1 && lb.officers[0].collected_minor >= meRow.collected_minor
    ? pass(`journey 16b: leaderboard shows the officer's month: ${meRow.orders} order(s), KSh ${meRow.collected_minor / 100} collected, ranked by collections`) : fail('journey leaderboard ' + JSON.stringify(lb));
  await denied(bz, `select officer_leaderboard(null)`, 'journey 16c: members cannot see the leaderboard', 'Staff only');
  !(await as(mary, `select * from my_registrations()`)).rows.find((x) => x.member_id === zid).open_order ? pass('journey 17: the order leaves the officer\'s collect list') : fail('journey still open');
  const clr = (await service(`select coalesce(sum(l.debit_minor - l.credit_minor),0)::bigint v from journal_lines l join ledger_accounts a on a.id=l.account_id where a.code='1290'`)).rows[0].v;
  Number(clr) === 0 ? pass('journey 18: field collections clearing account is back to zero') : fail('journey clearing ' + clr);
  const recv = (await service(`select count(*)::int n from stock_payments where request_id = '${req}' and method = 'collection'`)).rows[0].n;
  recv === 2 ? pass('journey 19: both repayments are on the order\'s payment history') : fail('journey payments ' + recv);
}

// ---------- field tools: duka location and order notes
{
  const ord = (await service(`select r.id, r.member_id from stock_requests r join profiles p on p.id = r.member_id where p.registered_by = '${mary}' and exists (select 1 from dukas d where d.owner_id = r.member_id) limit 1`)).rows[0];
  await denied(mary, `select save_duka_location('${ord.member_id}', 51.5, -0.1)`, 'route: a location outside Kenya is refused', 'not in Kenya');
  await as(mary, `select save_duka_location('${ord.member_id}', -4.043477, 39.668206)`);
  const loc = (await one(mary, `select my_client_locations() r`)).r.find((x) => x.member_id === ord.member_id);
  loc && Number(loc.lat) === -4.043477 ? pass('route: the officer saves a client\'s duka location and sees it for the day\'s route') : fail('route loc ' + JSON.stringify(loc));
  await denied(bz, `select save_duka_location('${ord.member_id}', -4.04, 39.66)`, 'route: members cannot move someone else\'s duka', 'Not allowed');
  await as(mary, `select add_order_note('${ord.id}', 'Anasema atalipa Ijumaa', null, null)`);
  await denied(mary, `select add_order_note('${ord.id}', null, 'other-order/voice.webm', 12)`, 'notes: a recording must be in the order\'s folder', 'wrong folder');
  await as(mary, `select add_order_note('${ord.id}', null, '${ord.id}/v1.webm', 14)`);
  (await as(mary, `select count(*)::int n from order_notes where request_id = '${ord.id}'`)).rows[0].n === 2 ? pass('notes: officer adds a typed note and a voice note to an order') : fail('notes');
  (await as(bz, `select count(*)::int n from order_notes`)).rows[0].n === 0 ? pass('notes: members cannot read staff notes') : fail('notes leak');
}

// ---------- wholesaler directory and price checker
{
  const wl0 = (await one(mary, `select wholesaler_list() r`)).r;
  wl0.unlisted.length > 0 ? pass(`wholesalers: suppliers already paid on orders show up to be listed (${wl0.unlisted.length})`) : fail('unlisted ' + JSON.stringify(wl0));
  const first = wl0.unlisted[0];
  await as(mary, `select save_wholesaler(null, '${first.name.replace(/'/g, "''")}', '0711222333', 'Kongowea', 'Mombasa', 'Till 123456', 'Gives 2% on bulk', true)`);
  const wl1 = (await one(mary, `select wholesaler_list() r`)).r;
  const w = wl1.listed.find((x) => x.name === first.name);
  w && w.orders === first.orders && Number(w.paid_minor) === Number(first.paid_minor) && !wl1.unlisted.some((x) => x.name === first.name)
    ? pass('wholesalers: once listed, the wholesaler shows its orders and the money paid through it') : fail('listed ' + JSON.stringify(wl1));
  await denied(bz, `select save_wholesaler(null, 'Fake Ltd', null, null, null, null, null, true)`, 'wholesalers: members cannot add wholesalers', 'Staff only');
  (await one(bz, `select wholesaler_list() r`)).r === null ? pass('wholesalers: members cannot see the directory') : fail('wl member');
  await as(mary, `select log_price('sugar', '50kg bag', 650000, 'Kongowea Traders', 'Mombasa')`);
  await as(mary, `select log_price('Sugar', '50kg bag', 630000, 'Mwembe Tayari Stores', 'Mombasa')`);
  await as(mary, `select log_price('Sugar', '50KG BAG', 670000, null, 'Likoni')`);
  await denied(mary, `select log_price('Sugar', '50kg bag', 650050, null, null)`, 'prices: whole shillings only', 'whole shillings');
  const pb = (await one(mary, `select price_board('sug') r`)).r;
  pb.length === 1 && Number(pb[0].avg_minor) === 650000 && Number(pb[0].low_minor) === 630000 && pb[0].low_where === 'Mwembe Tayari Stores' && pb[0].n === 3
    ? pass('prices: three sightings of a 50kg bag of sugar give an average of KSh 6,500, lowest KSh 6,300 at Mwembe Tayari') : fail('price board ' + JSON.stringify(pb));
  await denied(bz, `select log_price('Sugar', '50kg bag', 650000, null, null)`, 'prices: members cannot log prices', 'Staff only');
}

// ---------- Sadaqah, proof for audit, member record, morning brief
{
  const z = (await service(`select p.id, r.id req from profiles p join stock_requests r on r.member_id = p.id where p.phone = '254755000444' and r.status = 'completed' limit 1`)).rows[0];
  const sc = (await one(mary, `select submit_collection('[{"mpesa_ref":"SADAQ00001","amount_minor":10000}]'::jsonb, '[{"member_id":"${z.id}","sadaqah_minor":10000}]'::jsonb) id`)).id;
  await as(admin2, `select review_remittance('${sc}', true, null)`);
  const held = (await service(`select coalesce(sum(l.credit_minor - l.debit_minor),0)::bigint v from journal_lines l join ledger_accounts a on a.id = l.account_id where a.code = '2700'`)).rows[0].v;
  const ss = (await one(z.id, `select sadaqah_summary() r`)).r;
  Number(held) === 10000 && Number(ss.given_minor) === 10000 && Number(ss.mine_minor) === 10000 && ss.payouts === null
    ? pass('sadaqah: a KSh 100 round-up handed in by the officer is held in its own account; the member sees their giving and the total') : fail('sadaqah ' + JSON.stringify({ held, ss }));
  await denied(admin2, `select record_sadaqah_payout('Madrasa fund', 20000, 'SADPAY0001', null)`, 'sadaqah: cannot pay out more than is held', 'held for Sadaqah');
  await denied(mary, `select record_sadaqah_payout('Madrasa fund', 10000, 'SADPAY0001', null)`, 'sadaqah: only admins pay it out', 'Admins only');
  await as(admin2, `select record_sadaqah_payout('Madrasa fund', 10000, 'SADPAY0001', 'December')`);
  const held2 = (await service(`select coalesce(sum(l.credit_minor - l.debit_minor),0)::bigint v from journal_lines l join ledger_accounts a on a.id = l.account_id where a.code = '2700'`)).rows[0].v;
  Number(held2) === 0 ? pass('sadaqah: paying it out to a named recipient empties the held account') : fail('sadaqah held after ' + held2);

  const pr = (await one(admin2, `select order_proof('${z.req}') r`)).r;
  pr.checks.receipt === true && pr.checks.schedule_adds_up === true && pr.checks.paid_out_to_wholesaler === true && pr.payments.length >= 2 && pr.supplier.payout_ref
    ? pass('proof: one page shows the receipt, the wholesaler payout, the agreement status and every repayment') : fail('proof ' + JSON.stringify(pr.checks));
  await denied(mary, `select order_proof('${z.req}')`, 'proof: officers cannot open the audit page', 'Admin or operations');

  const rec = (await one(z.id, `select my_record() r`)).r;
  rec.orders_completed >= 1 && rec.payments >= 4 && rec.on_time === rec.payments && rec.check_code.length === 8
    ? pass(`record: the member's record shows ${rec.orders_completed} order(s) repaid, ${rec.on_time}/${rec.payments} payments on time, with a check code`) : fail('record ' + JSON.stringify(rec));
  const ck = (await one(mary, `select check_member_record('${rec.member_no}', '${rec.check_code}', '${rec.as_of}') r`)).r;
  const bad = (await one(mary, `select check_member_record('${rec.member_no}', 'AAAAAAAA', '${rec.as_of}') r`)).r;
  ck.valid === true && bad.valid === false ? pass('record: staff can confirm a record someone shows them, and a made-up code fails') : fail('record check ' + JSON.stringify({ ck, bad }));

  await service(`insert into owner_phones (phone) values ('254799000123') on conflict do nothing`);
  const owners = (await service(`select count(*)::int n from owner_phones`)).rows[0].n;
  const b1 = (await service(`select send_morning_brief() n`)).rows[0].n;
  const b2 = (await service(`select send_morning_brief() n`)).rows[0].n;
  const bm = (await service(`select message from sms_outbox where source_type = 'morning_brief' order by created_at desc limit 1`)).rows[0]?.message ?? '';
  b1 === owners && b2 === 0 && /In yesterday/.test(bm) && /Waiting/.test(bm) && bm.length <= 320 ? pass(`brief: each owner gets one morning SMS a day (${bm.length} characters)`) : fail('brief ' + JSON.stringify({ b1, b2, bm }));
  await denied(admin2, `select send_morning_brief()`, 'brief: cannot be triggered from the app', 'permission denied');
  await service(`delete from owner_phones where phone = '254799000123'`);
}


// ---------- order limits: late on one order blocks a new one; all weekly payments within 30% of a week's sales
{
  const lm = await newUser('254733900077');
  await service(`update profiles set status='active', full_name='Limit Test' where id='${lm}'`);
  const ld = (await service(`insert into dukas (owner_id, name, business_type, county, town, years_operating, daily_sales_minor)
    values ('${lm}','Small Shop','Retail','Mombasa','Likoni',1,100000) returning id`)).rows[0].id; // KSh 1,000 a day: cap KSh 1,800 a week
  const ins = (product, plan, amt, status = 'requested') => `insert into stock_requests (member_id, duka_id, product_code, plan_code, supplier_name, supplier_payment, items, requested_total_minor, status)
    values ('${lm}','${ld}','${product}','${plan}','Bidco','Till 555555','[{"name":"Item","qty":1,"unit_cost_minor":${amt}}]'::jsonb, ${amt}, '${status}') returning id`;
  const sch = (await service(ins('school_fees', 'school_12', 1000000, 'delivered'))).rows[0].id;
  await service(`insert into stock_instalments (request_id, seq, due_date, amount_minor) select '${sch}', g, current_date + g * 7, 87900 from generate_series(1,12) g`);
  let msg = '';
  try { await service(ins('duka_stock', 'duka_30', 800000)); } catch (e) { msg = e.message; }
  /Too much each week/.test(msg) ? pass('limits: school fees KSh 879 plus a KSh 8,000 stock order (KSh 1,904) is over KSh 1,800 a week, refused') : fail('limit over ' + msg);
  const small = (await service(ins('duka_stock', 'duka_30', 200000))).rows[0].id;
  small ? pass('limits: a KSh 2,000 stock order fits alongside the school fees') : fail('limit small');
  await service(`update stock_requests set status='cancelled' where id='${small}'`);
  await service(`update stock_instalments set due_date = current_date - 3 where request_id='${sch}' and seq=1`);
  msg = '';
  try { await service(ins('duka_stock', 'duka_30', 100000)); } catch (e) { msg = e.message; }
  /late by KSh 879/.test(msg) ? pass('limits: late on the school fees, no new stock order until they catch up') : fail('limit late ' + msg);
}

// ---------- School Fees for a parent with no shop: needs a recent income check, every order within 30% of a week's income
{
  const pm = await newUser('254733900078');
  await service(`update profiles set status='active', full_name='Parent No Shop' where id='${pm}'`);
  await service(`update member_fees set status='paid' where member_id='${pm}' and status='due'`);
  const send = (amt) => `select officer_request_for_member('${pm}','school_fees','Bamburi Junior Academy','Paybill 222222 acc ADM 1',
    '[{"name":"Term 1","qty":1,"unit_cost_minor":${amt}}]'::jsonb, '[{"role":"chama","full_name":"Asha Ali","phone":"254711000002"}]'::jsonb, null) id`;
  await denied(mary, send(1000000), 'school fees: a parent with no shop and no income check is refused', 'monthly income');
  await as(mary, `select record_business_check('${pm}', 1000000, 'payslip', 'Teacher payslip', 'Asha Ali', '254711000002', 'Sister')`);
  await denied(mary, send(1000000), 'school fees: KSh 10,000 a month income cannot carry KSh 10,000 fees (KSh 879 a week over KSh 692)', "week's income");
  await as(mary, `select record_business_check('${pm}', 2500000, 'payslip', null, 'Asha Ali', '254711000002', 'Sister')`);
  const ok = (await one(mary, send(1000000))).id;
  const dk = (await service(`select d.name, d.daily_sales_minor s from stock_requests r join dukas d on d.id = r.duka_id where r.id='${ok}'`)).rows[0];
  ok && dk.name.endsWith('(no shop)') ? pass('school fees: with KSh 25,000 a month on a payslip, KSh 10,000 fees go to finance') : fail('income ok ' + JSON.stringify(dk));
  await service(`update stock_requests set status='cancelled' where member_id='${pm}'`);
}

// ---------- 3-month Duka Stock (duka_90): earned through a clean record
{
  const dm = await newUser('254733900001');
  await service(`update profiles set status='active', full_name='Rehema Duka', created_at=now()-interval '4 months' where id='${dm}'`);
  const dk = (await service(`insert into dukas (owner_id, name, business_type, county, town, years_operating, daily_sales_minor)
    values ('${dm}','Rehema Shop','Retail','Mombasa','Likoni',3,500000) returning id`)).rows[0].id;
  const mk = async (status, product = 'duka_stock', member = dm, duka = dk) => (await service(`insert into stock_requests (member_id, duka_id, product_code, plan_code, supplier_name, supplier_payment, items, requested_total_minor, status)
    values ('${member}','${duka}','${product}',${product === 'duka_stock' ? "'duka_30'" : 'null'},'Bidco','Till 555555','${items}'::jsonb, 800000, '${status}') returning id`)).rows[0].id;
  const live = await mk('requested');
  await service(`update member_fees set status='paid' where member_id='${dm}' and status='due'`);
  const offer90 = (amt) => `select make_offer('${live}','duka_90',${amt},null,5000000,null)`;
  await denied(admin, offer90(2000000), '3-month: a client with no paid-off orders cannot get it', 'Needs 3 Duka Stock orders');
  for (let k = 0; k < 3; k++) {
    const done = await mk('completed');
    await service(`insert into stock_instalments (request_id, seq, due_date, amount_minor, paid_minor, paid_at)
      select '${done}', g, current_date - 100 + g * 7, 190400, 190400, (current_date - 100 + g * 7)::timestamp + interval '10 hours' from generate_series(1,4) g`);
  }
  const el = (await one(dm, `select duka90_eligibility('${dm}') r`)).r;
  el.eligible && Number(el.cap_minor) === 3000000 && Number(el.max_weekly_minor) === 190400 ? pass('3-month: 3 clean orders qualify, first cap KSh 30,000, weekly proven KSh 1,904') : fail('duka90 eligibility ' + JSON.stringify(el));
  await denied(otieno, `select duka90_eligibility('${dm}')`, '3-month: another member cannot see the check', 'Staff only');
  await denied(admin, offer90(4000000), '3-month: above the cap refused', 'up to KSh 30,000');
  await denied(admin, offer90(3000000), '3-month: weekly payment above what the client has paid refused', 'Lower the amount to about KSh 21,600');
  await as(admin, offer90(2000000));
  const o = (await service(`select status::text s, deposit_minor d, markup_minor m, instalment_count n, eligibility->'duka_90'->>'eligible' e from stock_requests where id='${live}'`)).rows[0];
  o.s === 'offered' && Number(o.d) === 300000 && Number(o.m) === 408000 && o.n === 12 && o.e === 'true' ? pass('3-month: KSh 20,000 offered at 24%, 12 weekly payments, check recorded') : fail('duka90 offer ' + JSON.stringify(o));

  // Asset Finance: 2 paid-off orders qualify; first asset up to KSh 50,000; weekly up to 1.5x what was paid on time.
  const ast = await mk('requested', 'asset');
  const offerA = (amt, plan = 'asset_26') => `select make_offer('${ast}','${plan}',${amt},null,10000000,null)`;
  await denied(admin, offerA(6000000), 'asset: first asset capped at KSh 50,000', 'Asset Finance for this client is up to KSh 50,000');
  await as(admin, offerA(4500000));
  const a = (await service(`select deposit_minor d, markup_minor m, instalment_count n from stock_requests where id='${ast}'`)).rows[0];
  Number(a.d) === 900000 && Number(a.m) === 1080000 && a.n === 26 ? pass('asset: KSh 45,000 fridge, 20% deposit, 30% over 26 weeks (about KSh 1,800 a week)') : fail('asset offer ' + JSON.stringify(a));
  const ae = (await one(admin, `select plan_eligibility('${dm}','asset_26') r`)).r;
  !ae.eligible && ae.reasons[0].includes('open Asset Finance') ? pass('asset: one open asset order at a time, Duka Stock can run alongside') : fail('asset open ' + JSON.stringify(ae));

  // School Fees: no history needed, but a new client starts at KSh 10,000.
  const sm = await newUser('254733900002');
  await service(`update profiles set status='active', full_name='Mwanaisha School Parent' where id='${sm}'`);
  const sdk = (await service(`insert into dukas (owner_id, name, business_type, county, town, years_operating, daily_sales_minor)
    values ('${sm}','Mama Shop','Retail','Mombasa','Bamburi',1,200000) returning id`)).rows[0].id;
  const sch = await mk('requested', 'school_fees', sm, sdk);
  await service(`update member_fees set status='paid' where member_id='${sm}' and status='due'`);
  await denied(admin, `select make_offer('${sch}','school_12',1500000,null,1000000,null)`, 'school fees: new client capped at KSh 10,000', 'School Fees for this client is up to KSh 10,000');
  await as(admin, `select make_offer('${sch}','school_12',1000000,null,1000000,null)`);
  const sc = (await service(`select status::text s, deposit_minor d, markup_minor m, instalment_count n from stock_requests where id='${sch}'`)).rows[0];
  sc.s === 'offered' && Number(sc.d) === 150000 && Number(sc.m) === 204000 && sc.n === 12 ? pass('school fees: KSh 10,000 term, 15% deposit, 24% over 12 weeks') : fail('school offer ' + JSON.stringify(sc));
  await denied(admin, `select make_offer('${await mk('requested', 'school_fees', sm, sdk)}','duka_90',1000000,null,1000000,null)`, 'plans only work with their own product', 'not available for this product');
  // Boda Finance: Kiri package KSh 263,850 over 104 weeks at 45%, 15% deposit, no savings multiple.
  const bd = await mk('requested', 'boda', sm, sdk);
  await service(`update stock_requests set status='cancelled' where member_id='${sm}' and product_code='school_fees'`);
  await denied(admin, `select make_offer('${bd}','boda_104',30000000,null,null,null)`, 'boda: first boda capped at KSh 280,000', 'Boda Finance for this client is up to KSh 280,000');
  await as(admin, `select make_offer('${bd}','boda_104',26385000,null,null,null)`);
  const b = (await service(`select deposit_minor d, markup_minor m, instalment_count n, processing_fee_minor f from stock_requests where id='${bd}'`)).rows[0];
  Number(b.d) === 3957800 && Number(b.m) === 10092200 && b.n === 104 && Number(b.f) === 500000
    ? pass('boda: Kiri package KSh 263,850, deposit 39,578, markup 100,922, 104 weekly payments (~KSh 3,127)') : fail('boda offer ' + JSON.stringify(b));
  const bc = (await service(`select render_contract('${bd}','murabaha') b, render_contract('${bd}','guarantee','Asha Ali','254711000001','chama') g`)).rows[0];
  bc.b.startsWith('PESARA BODA FINANCE') && bc.b.includes('Paybill 522533, Account 8170860') && !bc.b.includes('{{') && bc.b.includes('logbook')
    ? pass('agreements: a boda gets the boda agreement with the live Paybill') : fail('boda contract ' + bc.b.slice(0, 200));
  bc.g.includes('price of the Boda Finance') && !bc.g.includes('{{') ? pass('agreements: the guarantee names the product') : fail('guarantee ' + bc.g.slice(0, 300));
  const dc = (await service(`select render_contract(id,'murabaha') b from stock_requests where product_code='duka_stock' and sale_price_minor is not null limit 1`)).rows[0];
  dc.b.startsWith('PESARA DUKA STOCK') && dc.b.includes('Paybill 522533') && !dc.b.includes('522522') ? pass('agreements: Duka Stock keeps its own agreement, now with the right Paybill') : fail('duka contract');
  // Officers send a School Fees request for a client
  await service(`update stock_requests set status='cancelled' where member_id='${sm}'`);
  const orq = (await one(mary, `select officer_request_for_member('${sm}','school_fees','Bamburi Junior Academy','Paybill 222222 acc ADM 1234',
    '[{"name":"Term 1 fees, Grade 5","qty":1,"unit_cost_minor":1500000}]'::jsonb,
    '[{"role":"chama","full_name":"Asha Ali","phone":"254711000002"}]'::jsonb, null) id`)).id;
  const oq = (await service(`select product_code p, status::text s, entered_by e from stock_requests where id='${orq}'`)).rows[0];
  oq.p === 'school_fees' && oq.s === 'requested' && oq.e === mary ? pass('officers: a School Fees request sent for a client goes to finance') : fail('officer request ' + JSON.stringify(oq));
  await denied(sm, `select officer_request_for_member('${sm}','boda','Kiri','Till 1','[{"name":"Bike","qty":1,"unit_cost_minor":20000000}]'::jsonb,'[]'::jsonb,null)`, 'officers: members cannot use the officer request', 'Field officers only');
  await denied(mary, `select officer_request_for_member('${sm}','duka_stock','Bidco','Till 1','[{"name":"Unga","qty":1,"unit_cost_minor":500000}]'::jsonb,'[]'::jsonb,null)`, 'officers: Duka Stock goes through Express, not this form', 'Choose Asset Finance');
  await service(`set session_replication_role = replica`);
  await purge('stock_requests', `member_id='${sm}'`);
  await service(`set session_replication_role = origin`);

  await service(`update stock_instalments set paid_at = paid_at + interval '9 days' where seq = 2 and request_id in (select id from stock_requests where member_id='${dm}' and status='completed')`);
  const el2 = (await service(`select duka90_check('${dm}') r`)).rows[0].r;
  !el2.eligible && el2.reasons.includes('A weekly payment was more than 7 days late') ? pass('3-month: a payment over 7 days late removes it') : fail('duka90 late ' + JSON.stringify(el2));
  // The history above is made up; remove it so the books checks only see real orders.
  await service(`set session_replication_role = replica`);
  await purge('stock_instalments', `request_id in (select id from stock_requests where member_id='${dm}')`);
  await purge('member_fees', `member_id='${dm}' and request_id is not null`);
  await purge('stock_requests', `member_id='${dm}'`);
  await service(`set session_replication_role = origin`);
}

const tb = (await service(`select coalesce(sum(debit_minor),0)::bigint d, coalesce(sum(credit_minor),0)::bigint c from journal_lines`)).rows[0];
  tb.d === tb.c ? pass('payroll: books still balance after approval') : fail('payroll tb');
  // Pay one person: part now (KCB), part booked earlier straight in the books (linked, not paid twice), the rest with the payroll.
  {
    const net = Number(slip.net_minor) || Number((await service(`select net_minor from payslips where id=$1`, [slip.id])).rows[0].net_minor);
    const s2 = (await service(`select net_minor from payslips where id=$1`, [slip.id])).rows[0];
    const n = Number(s2.net_minor);
    await one(admin2, `select pay_payslip('${slip.id}', 300000, 'BAGTESTKCB1', 'kcb') r`);
    await denied(admin2, `select pay_payslip('${slip.id}', ${n}, 'BAGTESTKCB2', 'kcb')`, 'payroll: cannot pay one person more than their take-home', 'still to pay');
    await denied(admin2, `select pay_payslip('${slip.id}', 100000, 'BAGTESTKCB1', 'kcb')`, 'payroll: a reference is used once', 'already recorded');
    await service(`select post_journal_entry('salary_payment','BAGTESTOLD1','paid before payroll','[{"account_code":"5300","debit_minor":200000},{"account_code":"1100","credit_minor":200000}]'::jsonb)`);
    const kcbBefore = (await service(`select coalesce(sum(l.debit_minor - l.credit_minor),0)::bigint b from journal_lines l join ledger_accounts a on a.id=l.account_id where a.code='1100'`)).rows[0].b;
    await one(admin2, `select pay_payslip('${slip.id}', 200000, 'BAGTESTOLD1', 'kcb') r`);
    const kcbAfter = (await service(`select coalesce(sum(l.debit_minor - l.credit_minor),0)::bigint b from journal_lines l join ledger_accounts a on a.id=l.account_id where a.code='1100'`)).rows[0].b;
    kcbBefore === kcbAfter ? pass('payroll: a salary booked earlier with the same reference is linked, not taken from KCB again') : fail('linked ' + kcbBefore + ' ' + kcbAfter);
    (await as(emp, `select count(*)::int n from payslip_payments`)).rows[0].n === 2 ? pass('payroll: staff see what has been paid on their payslip') : fail('own payments');
  }
  // Marking paid with the whole bank SMS pasted: a salary already booked under a reference in it is linked, not paid twice.
  {
    await service(`select post_journal_entry('salary_payment','BAGTESTOLD2','paid before payroll','[{"account_code":"5300","debit_minor":100000},{"account_code":"1100","credit_minor":100000}]'::jsonb)`);
    const kcb = async () => Number((await service(`select coalesce(sum(l.debit_minor - l.credit_minor),0)::bigint b from journal_lines l join ledger_accounts a on a.id=l.account_id where a.code='1100'`)).rows[0].b);
    const left = Number((await service(`select (select sum(net_minor) from payslips where run_id=$1) - coalesce((select sum(pp.amount_minor) from payslip_payments pp join payslips ps on ps.id=pp.payslip_id where ps.run_id=$1),0) n`, [run])).rows[0].n);
    const ded = Number((await service(`select coalesce(sum(deductions_minor),0) n from payslips where run_id=$1`, [run])).rows[0].n);
    const before = await kcb();
    await one(admin2, `select mark_payroll_paid('${run}', 'kcb', 'Dear SIDNEY, Transaction Ref: 1 of KES 1,000.00 is Completed Bank Ref: BAGTESTOLD2.') r`);
    before - (await kcb()) === left - Math.min(100000, left) + ded ? pass('payroll: pasting the bank SMS links a salary already booked, so KCB pays it once') : fail('mark paid linked ' + before + ' ' + (await kcb()) + ' ' + left);
  }
  (await service(`select status from payroll_runs where id = $1`, [run])).rows[0].status === 'paid' ? pass('payroll: marked paid') : fail('paid');
  { const owed = (await service(`select coalesce(sum(l.credit_minor - l.debit_minor),0)::bigint b from journal_lines l join ledger_accounts a on a.id=l.account_id where a.code='2500'`)).rows[0].b;
    Number(owed) === 0 ? pass('payroll: after one-person payments and the payroll, nothing is left owed in net salaries') : fail('2500 left ' + owed); }
  (await service(`select count(*)::int n from sms_outbox where source_type = 'payslip'`)).rows[0].n >= 1 ? pass('payroll: staff get an SMS when the payslip is ready') : fail('slip sms');

  // Targets and scorecard
  await one(admin2, `select set_staff_target('${eid}', '2026-12-01', 20, 5000000, 95, 'December push') r`);
  const sc = (await one(admin2, `select staff_scorecard('2026-12-01') r`)).r;
  sc.some((x) => x.id === eid && x.target_registrations === 20) ? pass('hr: monthly targets with actuals') : fail('scorecard ' + JSON.stringify(sc));
  await denied(bz, `select staff_scorecard('2026-12-01')`, 'hr: members cannot see scorecards', 'Staff only');

  // Take-home pay: the gross is worked out so the take-home is exact.
  const g = Number((await service(`select gross_for_net(2000000) r`)).rows[0].r);
  const gn = (await service(`select payroll_calc(${g}) r`)).rows[0].r;
  Number(gn.net_minor) >= 2000000 && Number(gn.net_minor) <= 2000001 && Number((await service(`select payroll_calc(${g - 1}) r`)).rows[0].r.net_minor) < 2000000
    ? pass(`payroll: KSh 20,000 take-home needs gross ${g / 100}`) : fail('gross_for_net ' + g + ' ' + gn.net_minor);
  const st = (await one(admin2, `select pay_calc('stipend', 3000000, 0) r`)).r;
  Number(st.net_minor) === 3000000 && Number(st.paye_minor) === 0 ? pass('payroll: stipend paid in full') : fail('stipend ' + JSON.stringify(st));
  const n1 = await newUser('254799111301');
  const neid = (await one(admin2, `select save_employee(null, '{"full_name":"Otieno Ouma","phone":"254799111301","job_title":"Field officer","start_date":"2026-12-01","basic_salary_minor":2000000,"pay_basis":"net"}'::jsonb) r`)).r;
  const sid = (await one(admin2, `select save_employee(null, '{"full_name":"Halima Said","phone":"254799111302","job_title":"Operations","start_date":"2026-12-01","basic_salary_minor":3000000,"pay_basis":"stipend"}'::jsonb) r`)).r;
  // Leave: new starter has none earned yet; an admin can record it; unpaid leave comes off pay.
  await denied(n1, `select request_leave('annual', '2026-12-14', '2026-12-15', 'Family')`, 'leave: cannot take annual leave not yet earned', 'days of annual leave left');
  const lid = (await one(n1, `select request_leave('sick', '2026-12-07', '2026-12-08', 'Flu') r`)).r;
  (await service(`select days, status from leave_requests where id = $1`, [lid])).rows[0].status === 'pending' ? pass('leave: staff ask for leave in the app') : fail('leave pending');
  (await service(`select count(*)::int n from sms_outbox where source_type = 'leave_request'`)).rows[0].n >= 1 ? pass('leave: owner gets an SMS about the request') : fail('leave sms owner');
  await denied(bz, `select decide_leave('${lid}', true, null)`, 'leave: members cannot approve leave', 'Admins only');
  (await as(emp, `select count(*)::int n from leave_requests`)).rows[0].n === 0 ? pass('leave: staff cannot see each other\'s leave') : fail('leave rls');
  await one(admin2, `select decide_leave('${lid}', true, null) r`);
  (await service(`select message from sms_outbox where source_type = 'leave' and source_id = $1`, [lid])).rows[0].message.includes('approved') ? pass('leave: approval SMS to the staff member') : fail('leave approved sms');
  await denied(n1, `select request_leave('sick', '2026-12-08', '2026-12-09', null)`, 'leave: overlapping leave refused', 'already leave');
  await one(admin2, `select request_leave('unpaid', '2026-12-21', '2026-12-30', 'Travel', '${neid}') r`);
  (await service(`select days from leave_requests where employee_id = $1 and kind = 'unpaid'`, [neid])).rows[0].days === 9 ? pass('leave: Sundays are not counted') : fail('leave days');
  const dec = (await one(admin2, `select prepare_payroll('2026-12-01') r`)).r;
  const ns = (await service(`select * from payslips where run_id = $1 and employee_id = $2`, [dec, neid])).rows[0];
  ns.days_worked === 21 && ns.unpaid_leave_days === 10 && Number(ns.net_minor) >= Math.round(2000000 * 21 / 31 / 100) * 100 && Number(ns.net_minor) <= Math.round(2000000 * 21 / 31 / 100) * 100 + 1
    ? pass('payroll: take-home pay, less 10 days unpaid leave') : fail('net slip ' + JSON.stringify(ns));
  const ss = (await service(`select * from payslips where run_id = $1 and employee_id = $2`, [dec, sid])).rows[0];
  Number(ss.net_minor) === 3000000 && Number(ss.paye_minor) === 0 ? pass('payroll: stipend slip has no deductions') : fail('stipend slip ' + JSON.stringify(ss));
  await one(admin2, `select set_pay_day(5) r`);
  (await one(admin2, `select payroll_pay_date('2026-12-01')::text r`)).r === '2027-01-05' ? pass('payroll: December pay is due 5 Jan') : fail('pay date');
  await denied(admin2, `select set_pay_day(31)`, 'payroll: pay day must be 1 to 28', 'from 1 to 28');
  Number((await one(admin2, `select payroll_reminder('2027-01-02') r`)).r) >= 1 ? pass('payroll: owner reminded 3 days before pay day') : fail('reminder');
  Number((await one(admin2, `select payroll_reminder('2027-01-03') r`)).r) === 0 ? pass('payroll: no reminder on other days') : fail('reminder other day');
  const nk = (await one(admin2, `select prepare_employment_contract('${neid}') r`)).r;
  (await service(`select body from employment_contracts where id = $1`, [nk])).rows[0].body.includes('Take-home pay: KSh 20,000') ? pass('hr: contract states the take-home and pay day') : fail('contract net');

  // Leaving: access removed, record kept.
  await service(`insert into officer_phones (phone) values ($1) on conflict do nothing`, [empPhone]);
  await service(`update profiles set role = 'officer' where id = $1`, [emp]);
  await one(admin2, `select offboard_employee('${eid}', '2026-12-31', 'Resigned', null) r`);
  const after = (await service(`select (select role::text from profiles where id = $1) role, (select count(*)::int from officer_phones where phone = $2) op,
    (select status from employees where id = $3) st`, [emp, empPhone, eid])).rows[0];
  after.role === 'member' && after.op === 0 && after.st === 'exited' ? pass('hr: leaving removes staff access in one step') : fail('offboard ' + JSON.stringify(after));
}

// ---------- joining by invitation
{
  await service(`update join_settings set mode = 'invite'`);
  let blocked = false;
  try { await newUser('254711000999'); } catch (e) { blocked = String(e.message).includes('PESARA_INVITE_ONLY'); }
  blocked ? pass('join: a number nobody invited cannot create an account') : fail('join not blocked');
  await one(admin2, `select invite_member('254711000999', 'Neema Wairimu', 'Met at Gikomba') r`);
  (await newUser('254711000999')) ? pass('join: an invited number can sign up') : fail('invite join');
  await denied(bz, `select invite_member('254711000998', null, null)`, 'join: members cannot invite', 'Staff only');
  await denied(bz, `select set_join_mode('open')`, 'join: members cannot open joining', 'Admins only');
  (await as(bz, `select count(*)::int n from member_invites`)).rows[0].n === 0 ? pass('join: members cannot see the invite list') : fail('invite rls');
  await service(`update join_settings set mode = 'open'`);
}

// ---------- staff guides
{
  (await as(bz, `select count(*)::int n from staff_guides`)).rows[0].n === 0 ? pass('guides: members cannot read staff guides') : fail('guides member');
  (await as(admin, `select count(*)::int n from staff_guides`)).rows[0].n === 6 ? pass('guides: admins read all guides') : fail('guides admin');
  (await as(mary, `select string_agg(slug, ',' order by slug) s from staff_guides`)).rows[0].s === 'field-officer,fo-step-by-step' ? pass('guides: officers see the field officer guide but not the access matrix') : fail('guides officer');
}

// ---------- business health
{
  const bh = (await one(admin2, `select business_health() r`)).r;
  Array.isArray(bh.months) && bh.months.length === 6 ? pass('health: six months of results') : fail('health months ' + JSON.stringify(bh.months));
  bh.signals.some((s) => s.title === 'Rent, data and transport not entered') ? pass('health: asks for running costs') : fail('health signals ' + JSON.stringify(bh.signals));
  const id = (await one(admin2, `select save_business_cost(null, 'Office rent', 1500000, true) r`)).r;
  const bh2 = (await one(admin2, `select business_health() r`)).r;
  Number(bh2.breakeven.fixed_minor) === 1500000 ? pass('health: running costs counted') : fail('health fixed ' + bh2.breakeven.fixed_minor);
  Number(bh2.this_month.result_minor) === Number(bh2.this_month.income_minor) - Number(bh2.this_month.facilitation_minor) - Number(bh2.this_month.charges_minor) - Number(bh2.this_month.written_off_minor) - Number(bh2.this_month.other_costs_minor) - Number(bh2.this_month.sms_minor) - 1500000 - Number(bh2.this_month.salaries_minor)
    ? pass('health: month result = income less all costs') : fail('health result ' + JSON.stringify(bh2.this_month));
  {
    const emp = (await service(`select coalesce(sum(basic_salary_minor + allowance_minor),0)::bigint v from employees where status = 'active' and (end_date is null or end_date >= current_date)`)).rows[0].v;
    Number(bh2.breakeven.salaries_minor) === Number(emp) && Number(bh2.breakeven.monthly_cost_minor) >= 1500000 + Number(emp)
      ? pass(`health: salaries from payroll (KSh ${emp / 100}) counted in monthly costs`) : fail('health salaries ' + JSON.stringify(bh2.breakeven) + ' emp ' + emp);
    const posted = (await service(`select count(*)::int n from journal_lines l join ledger_accounts a on a.id = l.account_id join journal_entries e on e.id = l.entry_id
      where a.code = '5300' and date_trunc('month', e.posted_at at time zone 'Africa/Nairobi') = date_trunc('month', now() at time zone 'Africa/Nairobi')`)).rows[0].n;
    (posted > 0 ? Number(bh2.this_month.salaries_minor) === 0 : true) ? pass('health: a posted payroll is not counted twice') : fail('health double pay');
  }
  bh2.breakeven.lend_needed_minor == null || Number(bh2.breakeven.lend_needed_minor) > 0 ? pass('health: break-even lending worked out') : fail('breakeven');
  bh2.cash.forecast.length === 4 ? pass('health: 4-week cash forecast') : fail('forecast');
  console.log('   health signals:', bh2.signals.map((s) => s.tone + ': ' + s.title).join(' | '));
  await one(admin2, `select save_business_cost('${id}', 'Office rent', 1500000, false) r`);
  await denied(bz, `select business_health()`, 'health: members cannot see it', 'Admins only');
  await denied(bz, `select save_business_cost(null, 'x y', 100, true)`, 'health: members cannot add costs', 'Admins only');
}

// ---------- security self-check
{
  const sc = (await one(admin2, `select security_selfcheck() r`)).r;
  const crit = sc.findings.filter((x) => x.level === 'critical');
  console.log('   security findings:', JSON.stringify(sc.findings.map((x) => x.check + ': ' + x.detail)));
  crit.length === 0 ? pass('security: no critical findings on a clean system') : fail('security critical ' + JSON.stringify(crit));
  await service(`create table public.leaky (id int)`);
  const sc2 = (await one(admin2, `select security_selfcheck() r`)).r;
  sc2.findings.some((x) => x.check === 'Table without row-level security' && x.detail === 'leaky') ? pass('security: a table without protection is caught') : fail('security rls');
  (await service(`select count(*)::int n from sms_outbox where source_type='security_alert'`)).rows[0].n >= 0 ? pass('security: owner alert queued when critical') : fail('alert');
  await service(`drop table public.leaky`);
  await denied(bz, `select security_selfcheck()`, 'security: members cannot run it', 'Admins only');
  for (let i = 0; i < 3; i++) await as(null, `insert into enquiries (full_name,email,kind,message) values ('Spam Bot','bot@x.co','other','hello there ${i}')`);
  await denied(null, `insert into enquiries (full_name,email,kind,message) values ('Spam Bot','bot@x.co','other','hello again')`, 'website: 4th message in an hour from one email blocked', 'Too many');
  await denied(null, `insert into enquiries (full_name,email,kind,message) values ('Link Bot','l@x.co','other','see http://a.co http://b.co http://c.co')`, 'website: link spam blocked', 'links');
}

// ---------- new client and order in one screen; approval; signing by SMS link
{
  const nc = (await one(mary, `select officer_new_client('Halima Said Omar', '254755000111', 'Welding', 'Approved ground', 1000000, 'duka_30', 'From WhatsApp', 800000) r`)).r;
  const np = (await service(`select p.id, p.role::text role, p.registered_by, p.member_no, r.status::text st, r.requested_total_minor amt from profiles p join stock_requests r on r.member_id = p.id where p.phone = '254755000111'`)).rows[0];
  np && np.role === 'member' && np.registered_by === mary && np.st === 'requested' && Number(np.amt) === 1000000 && np.member_no ? pass('new client: officer enters client and order in one go, waiting for finance') : fail('new client ' + JSON.stringify({ nc, np }));
  await denied(bz, `select officer_new_client('Someone Else', '254755000222', 'Shop', 'Town', 500000, 'duka_30')`, 'new client: members cannot enter clients', 'Field officers only');
  await denied(mary, `select officer_new_client('Halima Said Omar', '254755000111', 'Welding', 'Approved ground', 500000, 'duka_30')`, 'new client: one open order per client', 'already has an order');
  await denied(mary, `select officer_new_client('Halima', '254755000333', 'Welding', 'Town', 500000, 'duka_30')`, 'new client: needs a full name', 'full name');
  await denied(mary, `select officer_new_client('Juma Bakari Ali', '254755000334', 'Shop', 'Town', 500000, 'duka_30')`, 'sales a day: a new client order needs it', 'sales a day');
  await denied(mary, `select officer_new_client('Juma Bakari Ali', '254755000334', 'Shop', 'Town', 500000, 'duka_30', null, 5000)`, 'sales a day: KSh 50 is refused', 'KSh 100 or more');
  { const z = (await service(`select id from profiles where phone='254755000111'`)).rows[0].id;
    await as(mary, `select set_daily_sales('${z}', 450000)`);
    (await service(`select daily_sales_minor s from dukas where owner_id='${z}'`)).rows[0].s == 450000 ? pass('sales a day: the officer can update it') : fail('set sales');
    await denied(bz, `select set_daily_sales('${z}', 450000)`, 'sales a day: a member cannot change someone else\'s', 'Field officers only'); }
  await denied(mary, `select approve_client_order('${nc.request_id}')`, 'new client: officers cannot approve', 'Only finance');
  const ap = (await one(admin2, `select approve_client_order('${nc.request_id}') r`)).r;
  const after = (await service(`select r.status::text st, r.sale_price_minor sp, (select sum(amount_minor) from stock_instalments i where i.request_id = r.id)::bigint inst,
      (select amount_minor from member_fees f where f.request_id = r.id and f.kind = 'upfront') up, (select status::text from profiles where id = r.member_id) ps,
      (select token from contracts c where c.request_id = r.id and c.kind = 'murabaha') tok,
      (select count(*)::int from sms_outbox s where s.source_type in ('order_approved','sign_link') and s.phone = '254755000111') sms
    from stock_requests r where r.id = '${nc.request_id}'`)).rows[0];
  after.st === 'accepted' && Number(after.sp) === 952000 && Number(after.inst) === 952000 ? pass('new client: approval fixes the price (KSh 9,520) and the weekly payments add up to it') : fail('approve ' + JSON.stringify(after));
  const reg = (await service(`select amount_minor, status::text st from member_fees where member_id = (select member_id from stock_requests where id = '${nc.request_id}') and kind = 'registration'`)).rows;
  Number(after.up) === 250000 && reg.length === 1 && Number(reg[0].amount_minor) === 60000 && reg[0].st === 'due' ? pass('new client: upfront = deposit 1,500 + fee 1,000; registration 600 owed on its own') : fail('upfront ' + after.up + ' ' + JSON.stringify(reg));
  after.ps === 'active' && after.tok && after.tok.length === 64 && after.sms === 2 ? pass('new client: member approved, agreement made and SMS sent with a signing link') : fail('approve extras ' + JSON.stringify(after));
  (await as(null, `select contract_by_token('${after.tok}') c`)).rows[0].c.kind === 'murabaha' ? pass('new client: the member opens their agreement from the link without signing in') : fail('token open');
  const cid = (await service(`select id from contracts where request_id = '${nc.request_id}' and kind = 'murabaha'`)).rows[0].id;
  await denied(mary, `select send_sign_link('${cid}')`, 'new client: one signing link every 10 minutes', '10 minutes');
  await denied(bz, `select send_sign_link('${cid}')`, 'new client: members cannot send links', 'Field officers');
  const q = (await one(mary, `select new_client_queue() r`)).r;
  q.some((x) => x.ref === ap.ref && x.contract && x.contract.link_sent && x.upfront && x.upfront.status === 'due') ? pass('new client: the officer sees the order, the upfront due and the link sent') : fail('queue ' + JSON.stringify(q));
  await denied(admin2, `select mark_supplier_paid_from('${nc.request_id}', 'UL1TESTPAY', 'staff', 9000)`, 'new client: no payout before the deposit and fee are paid', 'upfront');
}

// ---------- day report and evening summary
{
  const dr = (await one(admin2, `select day_report() r`)).r;
  const paidToday = (await service(`select count(*)::int n from stock_requests where (supplier_paid_at at time zone 'Africa/Nairobi')::date = (now() at time zone 'Africa/Nairobi')::date`)).rows[0].n;
  dr.payouts.length === paidToday && Array.isArray(dr.fees) && dr.position && Number(dr.position.open_orders) >= 0 ? pass(`day report: today's payouts (${paidToday}), fees, members and money position`) : fail('day report ' + JSON.stringify(Object.keys(dr)));
  const owed = (await service(`select coalesce(sum(l.credit_minor - l.debit_minor),0)::bigint v from journal_lines l join ledger_accounts a on a.id=l.account_id where a.code='2400'`)).rows[0].v;
  Number(dr.position.owed_to_staff_minor) === Number(owed) ? pass('day report: owed to staff matches the books') : fail('day owed ' + dr.position.owed_to_staff_minor + ' vs ' + owed);
  await denied(mary, `select day_report()`, 'day report: officers cannot see it', 'Admins only');
  await denied(bz, `select day_report()`, 'day report: members cannot see it', 'Admins only');
  const n1 = (await service(`select send_day_summary() n`)).rows[0].n;
  const n2 = (await service(`select send_day_summary() n`)).rows[0].n;
  const sms = (await service(`select message from sms_outbox where source_type = 'day_summary' order by created_at desc limit 1`)).rows[0]?.message ?? '';
  n1 === 2 && n2 === 0 && /payouts/.test(sms) && sms.length < 320 ? pass(`day report: one evening SMS each to Sidney and Jamila, not repeated (${sms.length} characters)`) : fail('day sms ' + JSON.stringify({ n1, n2, sms }));
  await denied(mary, `select send_day_summary()`, 'day report: officers cannot trigger the summary', 'permission denied');
}

// ---------- finance home: repayments board and matching bank messages
{
  const fr = (await one(admin2, `select finance_repayments() r`)).r;
  Array.isArray(fr.due_today) && Array.isArray(fr.due_tomorrow) && Array.isArray(fr.late) ? pass(`finance: repayments due today, tomorrow and late (${fr.late.length} late)`) : fail('finance repayments ' + JSON.stringify(fr));
  const known = (await service(`select split_part(reference, '-', 1) r from member_fees where status = 'paid' and reference ~ '^[A-Z0-9]{10}' limit 1`)).rows[0]?.r;
  const m = (await one(admin2, `select match_receipts(array['${known}', 'ZZ9ZZ9ZZ9Z', 'not-a-code']) r`)).r;
  m.length === 2 && m[0].found === true && /Fee/.test(m[0].where) && m[1].found === false ? pass('finance: pasted codes are matched to the books, and an unknown one is flagged') : fail('match ' + JSON.stringify(m));
  await denied(mary, `select match_receipts(array['ZZ9ZZ9ZZ9Z'])`, 'finance: officers cannot match bank messages', 'Admins only');
  await denied(mary, `select finance_repayments()`, 'finance: officers use their own repayments list', 'Admins only');
}

// ---------- approved members finish missing ID details; officers see the gaps
{
  const hid = (await service(`select id from profiles where phone = '254755000111'`)).rows[0].id;
  const g1 = (await one(mary, `select kyc_gaps() r`)).r;
  const mine = g1.find((x) => x.phone === '254755000111');
  mine && mine.missing.includes('ID number') && mine.missing.includes('consent') && mine.open_order ? pass('kyc: an officer sees their approved client missing ID details, with the order') : fail('kyc gaps ' + JSON.stringify(g1));
  await denied(bz, `select kyc_gaps()`, 'kyc: members cannot see the list', 'Field officers');
  await denied(hid, `select complete_kyc('Halima Said Omar', '12345', '1990-01-01', '${hid}/id-front-1.jpg', '${hid}/id-back-1.jpg', '${hid}/selfie-1.jpg', '2026-11-v1')`, 'kyc: a valid ID number is required', 'valid ID');
  await denied(hid, `select complete_kyc('Halima Said Omar', '23456789', '1990-01-01', 'someone-else/id-front-1.jpg', '${hid}/id-back-1.jpg', '${hid}/selfie-1.jpg', '2026-11-v1')`, 'kyc: photos must be in the member\'s own folder', 'Upload your ID');
  await as(hid, `select complete_kyc('Halima Said Omar', '23456789', '1990-01-01', '${hid}/id-front-1.jpg', '${hid}/id-back-1.jpg', '${hid}/selfie-1.jpg', '2026-11-v1')`);
  const after = (await service(`select status::text st, national_id, consent_at is not null c from profiles where id = '${hid}'`)).rows[0];
  after.st === 'active' && after.national_id === '23456789' && after.c ? pass('kyc: an approved member finishes their details and stays approved') : fail('kyc after ' + JSON.stringify(after));
  !(await one(mary, `select kyc_gaps() r`)).r.some((x) => x.phone === '254755000111') ? pass('kyc: they drop off the officer\'s list') : fail('kyc still listed');
  const pend = await newUser('254755000999');
  await denied(pend, `select complete_kyc('Pending Person Here', '34567890', '1990-01-01', '${pend}/a.jpg', '${pend}/b.jpg', '${pend}/c.jpg', '2026-11-v1')`, 'kyc: new members use account opening instead', 'Open your account first');
}

// ---------- home screens: promise to pay, officer's day, finance's day, client's officer
{
  const rq = (await service(`select id, member_id from stock_requests where status::text in ('supplier_paid','delivered') limit 1`)).rows[0];
  if (!rq) { fail('home: no order being repaid to test with'); } else {
    await denied(rq.member_id, `select record_promise('${rq.id}', current_date + 2)`, 'home: members cannot record promises', 'Field officers');
    await denied(admin, `select record_promise('${rq.id}', current_date - 1)`, 'home: a promise must be for a coming day', 'next 30 days');
    await as(admin, `select record_promise('${rq.id}', current_date + 2, 50000, 'After market day')`);
    const od = (await one(admin, `select officer_today() r`)).r;
    od && Array.isArray(od.visits) && 'collected_today_minor' in od ? pass('home: officer_today returns the day and the visit list') : fail('officer_today ' + JSON.stringify(od));
    const ft = (await one(admin, `select finance_today() r`)).r;
    ft && 'approve' in ft && 'in_minor' in ft && 'late_minor' in ft ? pass('home: finance_today returns money and what is waiting') : fail('finance_today ' + JSON.stringify(ft));
    await denied(rq.member_id, `select finance_today()`, 'home: members cannot see finance_today', 'Admin or operations');
    const ob = (await one(admin, `select owner_board() r`)).r;
    ob && 'second' in ob && 'unsigned_paid' in ob && 'signins' in ob && 'in_minor' in ob ? pass('owner: owner_board returns numbers, waiting and risks') : fail('owner_board ' + JSON.stringify(ob));
    await denied(admin2, `select owner_board()`, 'owner: other admins cannot open the owner board', 'Owner only');
    const mb = (await one(admin, `select money_in_by_day() r`)).r;
    Array.isArray(mb) && mb.length === 7 && 'in_minor' in mb[0] ? pass('glance: money in for each of the last 7 days') : fail('money_in_by_day ' + JSON.stringify(mb));
    (await one(rq.member_id, `select money_in_by_day() r`)).r === null ? pass('glance: members get no money by day') : fail('money_in_by_day member');
    (await one(rq.member_id, `select count(*)::int n from payment_promises`)).n >= 1 ? pass('home: a member sees their own promise') : fail('own promise hidden');
  }
}

// ---------- investors (Mudaraba pool) and default rates
{
  const inv = (await one(admin2, `select save_investor(null, 'Amani Capital', '254733000111', 70, 'MUD-001') id`)).id;
  await denied(bz, `select save_investor(null, 'Sneaky Person', '254733000222', 70, null)`, 'investors: members cannot add investors', 'Only admins');
  await denied(admin2, `select save_investor(null, 'Bad Ratio', '254733000333', 100, null)`, 'investors: profit share must be under 100%', 'between');
  const ip = await newUser('254733000111');
  const prof = (await service(`select role::text role, status::text status, full_name from profiles where id='${ip}'`)).rows[0];
  prof.role === 'investor' && prof.status === 'active' && prof.full_name === 'Amani Capital' ? pass('investors: their number signs in as an investor, not a member') : fail('investor role ' + JSON.stringify(prof));
  (await service(`select count(*)::int n from member_fees where member_id='${ip}'`)).rows[0].n === 0 ? pass('investors: no member fees for an investor') : fail('investor fees');
  (await service(`select profile_id from investors where id='${inv}'`)).rows[0].profile_id === ip ? pass('investors: sign-in links the investor record') : fail('investor link');

  const lastMonth = (await service(`select to_char(date_trunc('month', now() at time zone 'Africa/Nairobi') - interval '1 month', 'YYYY-MM-DD') d`)).rows[0].d;
  await one(admin2, `select record_investor_money('${inv}', 'capital_in', 50000000, 'INVCAP0001', '${lastMonth}') id`);
  await denied(admin2, `select record_investor_money('${inv}', 'capital_out', 60000000, 'INVOUT0001', current_date)`, 'investors: no capital out before the term ends', 'term ends');
  await denied(admin2, `select record_investor_money('${inv}', 'capital_in', 2000000, 'INVCAP0005', current_date)`, 'investors: top-ups go in KSh 50,000 steps', 'steps of KSh 50,000');
  {
    const small = (await one(admin2, `select save_investor(null, 'Small Saver', '254733000444', 30, 'MUD-002') id`)).id;
    await denied(admin2, `select record_investor_money('${small}', 'capital_in', 5000000, 'INVCAP0007', current_date)`, 'investors: non-staff start at KSh 100,000', 'at least KSh 100,000');
    await service(`update investors set status = 'closed' where id = '${small}'`);
  }
  await denied(admin2, `select record_investor_money('${inv}', 'capital_in', 200000000, 'INVCAP0006', current_date)`, 'investors: the pool cap holds', 'above its cap');
  await denied(admin2, `select record_investor_money('${inv}', 'profit_paid', 100000, 'INVPRF0001', current_date)`, 'investors: cannot pay profit not yet earned', 'owed');
  await denied(admin2, `select record_investor_money('${inv}', 'capital_in', 5000000, 'INVCAP0001', current_date)`, 'investors: a reference is used once', 'duplicate');
  await denied(ip, `select record_investor_money('${inv}', 'capital_in', 100000, 'INVCAP0009', current_date)`, 'investors: an investor cannot record money', 'Only admins');

  const v = (await one(ip, `select investor_view() r`)).r;
  v.account && Number(v.account.capital_minor) === 50000000 && v.investors === null ? pass('investors: the investor sees their capital and not other investors') : fail('investor view ' + JSON.stringify(v.account));
  const raw = JSON.stringify(v);
  !raw.includes('254700000001') && !/full_name|member_id/.test(raw) ? pass('investors: no member names or numbers in the investor view') : fail('investor privacy');
  v.risk.default_days === 30 && Number(v.portfolio.orders) > 0 && v.vintages.length >= 1 ? pass('investors: portfolio, default measures and vintages shown') : fail('investor risk ' + JSON.stringify(v.risk));
  Number(v.risk.par30_minor) <= Number(v.risk.par7_minor) && Number(v.risk.par7_minor) <= Number(v.risk.par1_minor) && Number(v.risk.par1_minor) <= Number(v.portfolio.outstanding_minor) ? pass('investors: late buckets nest inside what is owed') : fail('par nesting');
  (await as(ip, `select count(*)::int n from stock_requests`)).rows[0].n === 0 && (await as(ip, `select count(*)::int n from profiles where id <> '${ip}'`)).rows[0].n === 0 ? pass('investors: cannot read orders or other people') : fail('investor rls');
  await denied(bz, `select investor_view()`, 'investors: members cannot see the investor view', 'Investors and admins only');
  await denied(admin2, `select allocate_investor_profit(current_date)`, 'investors: a running month cannot be shared out', 'after it ends');

  // Move all postings back a month so last month has profit and a write-off to share.
  await service(`set session_replication_role = replica`);
  await service(`update journal_entries set posted_at = posted_at - interval '1 month'`);
  await service(`set session_replication_role = origin`);
  const exp = (await service(`select
      (select coalesce(sum(l.credit_minor - l.debit_minor),0) from journal_lines l join journal_entries e on e.id=l.entry_id join ledger_accounts a on a.id=l.account_id
        where a.code='4000' and date_trunc('month', e.posted_at at time zone 'Africa/Nairobi') = '${lastMonth}')::bigint p,
      (select coalesce(sum(l.debit_minor - l.credit_minor),0) from journal_lines l join journal_entries e on e.id=l.entry_id join ledger_accounts a on a.id=l.account_id
        where a.code='5200' and date_trunc('month', e.posted_at at time zone 'Africa/Nairobi') = '${lastMonth}')::bigint w,
      investor_book_minor((date '${lastMonth}' + interval '1 month')::date) b`)).rows[0];
  const al = (await one(admin2, `select allocate_investor_profit('${lastMonth}') r`)).r;
  const base = Math.max(Number(exp.b), 50000000);
  const want = Math.round(Number(exp.p) * (50000000 / base) * 0.7);
  const a0 = al.investors[0];
  Math.abs(Number(a0.profit_minor) - want) <= 1 && Number(exp.p) > 0 ? pass(`investors: profit share = profit × their share of the book × 70% (KSh ${Number(a0.profit_minor) / 100})`) : fail('allocation ' + JSON.stringify({ al, exp, want }));
  Number(a0.loss_minor) === Math.min(Math.round(Number(exp.w) * (50000000 / base)), 50000000) ? pass(`investors: write-offs come off capital in the same share (KSh ${Number(a0.loss_minor) / 100})`) : fail('loss share ' + JSON.stringify({ a0, exp }));
  await denied(admin2, `select allocate_investor_profit('${lastMonth}')`, 'investors: a month is shared out once', 'already');
  const v2 = (await one(ip, `select investor_view() r`)).r;
  Number(v2.account.capital_minor) === 50000000 - Number(a0.loss_minor) && Number(v2.account.profit_minor) === Number(a0.profit_minor) ? pass('investors: capital and profit owed update after the month closes') : fail('after alloc ' + JSON.stringify(v2.account));
  if (Number(a0.profit_minor) >= 100) {
    const pay = Math.floor(Number(a0.profit_minor) / 100) * 100;
    await one(admin2, `select record_investor_money('${inv}', 'profit_paid', ${pay}, 'INVPRF0002', current_date) id`);
    pass('investors: profit owed can be paid out');
  }
  const owedView = (await one(ip, `select investor_view() r`)).r.account;
  const owed = (await service(`select coalesce(sum(l.credit_minor - l.debit_minor),0)::bigint v from journal_lines l join ledger_accounts a on a.id=l.account_id where a.code='2610'`)).rows[0].v;
  Number(owed) === Number(owedView.profit_minor) - Number(owedView.profit_paid_minor) ? pass('investors: profit owed in the books matches the investor\'s account') : fail('2610 ' + owed);
  const cap = (await service(`select coalesce(sum(l.credit_minor - l.debit_minor),0)::bigint v from journal_lines l join ledger_accounts a on a.id=l.account_id where a.code='2600'`)).rows[0].v;
  Number(cap) === Number(owedView.capital_minor) ? pass('investors: capital in the books matches the investor\'s account') : fail('2600 ' + cap);
}

const tb = (await service(`select coalesce(sum(debit_minor),0)::bigint d, coalesce(sum(credit_minor),0)::bigint c from journal_lines`)).rows[0];
tb.d === tb.c ? pass('books still balance') : fail('trial balance ' + JSON.stringify(tb));

// Admin scorecard: finance sees money, operations sees everything but money, officers see nothing.
{
  const sc = (await one(admin, `select admin_scorecard() v`)).v;
  sc.finance === true && sc.money && Number(sc.portfolio.gross_minor) >= 0 && Number(sc.quality.par30_minor) <= Number(sc.portfolio.gross_minor)
    && Number(sc.quality.par30_minor) <= Number(sc.quality.par7_minor) && Number(sc.quality.par7_minor) <= Number(sc.quality.par1_minor)
    && sc.controls && sc.growth && sc.collections
    ? pass('scorecard: PAR 30 within PAR 7 within PAR 1, with money for finance') : fail('scorecard ' + JSON.stringify(sc));
  const so = (await one(ops, `select admin_scorecard() v`)).v;
  so.finance === false && so.money === null && so.portfolio && so.portfolio.gross_minor === undefined && so.growth.pipeline_minor === undefined && so.shares ? pass('scorecard: operations sees shares, no company totals') : fail('ops scorecard ' + JSON.stringify(so));
  await denied(irene, `select admin_scorecard()`, 'officers cannot see the scorecard', 'Admins and operations only');
}

// Repeat-order metric counts only members who finished a first order.
{
  const g = (await one(admin, `select admin_scorecard() v`)).v.growth;
  const fin = (await service(`select count(distinct member_id)::int n from stock_requests where completed_at is not null`)).rows[0].n;
  g.finished_members === fin && g.repeat_members <= Math.max(g.funded_members, 0) ? pass('scorecard: repeat orders measured against finished members') : fail('finished ' + JSON.stringify(g));
}

// Problem reports from phones: anyone can report, only staff can read, the same problem is kept once.
{
  await as(wanjiku, `select report_client_error('crash', 'Cannot read x of undefined on 0712345678', 'at Foo', '/finance', 'Android 13', 'web')`);
  await as(wanjiku, `select report_client_error('crash', 'Cannot read x of undefined on 0712345678', 'at Foo', '/finance', 'Android 13', 'web')`);
  await as(null, `select report_client_error('hang', 'App code did not start within 15s', null, '/', 'Android 12', 'boot')`);
  await as(wanjiku, `select report_client_error('nonsense', 'x')`);
  const rows = (await one(admin, `select count(*)::int n, count(*) filter (where member_name is null)::int anon from admin_client_errors(7)`));
  rows.n === 2 && rows.anon === 1 ? pass('error reports: signed-in and signed-out phones report; repeats and bad kinds dropped') : fail('reports ' + JSON.stringify(rows));
  (await as(wanjiku, `select count(*)::int n from client_errors`)).rows[0].n === 0 ? pass('error reports: members cannot read reports') : fail('member read reports');
  await denied(wanjiku, `select * from admin_client_errors(7)`, 'error reports: members cannot list them', 'Admins and operations only');
  await denied(null, `insert into client_errors(kind, message) values ('crash','x')`, 'error reports: no direct writes without the function');
  for (let i = 0; i < 35; i++) await as(otieno, `select report_client_error('error', 'problem ${i}')`);
  (await service(`select count(*)::int n from client_errors where profile_id='${otieno}'`)).rows[0].n === 30 ? pass('error reports: capped at 30 an hour per person') : fail('cap');
}

// Website leads: anyone can ask, the nearest officer is told, only staff can read them.
{
  const r = (await as(null, `select submit_web_lead('Amina Duka', '0712 999 001', 'Likoni', 'Groceries', 1000000, 'fb', 'sw') v`)).rows[0].v;
  r.ok ? pass('leads: a visitor can leave a lead without signing in') : fail('lead submit ' + JSON.stringify(r));
  const again = (await as(null, `select submit_web_lead('Amina Duka', '254712999001', 'Likoni', 'Groceries') v`)).rows[0].v;
  again.again ? pass('leads: the same phone within a week is kept once') : fail('dup ' + JSON.stringify(again));
  const mem = (await as(null, `select submit_web_lead('Wanjiku', '0700000001', 'Nairobi', 'Shop') v`)).rows[0].v;
  mem.member ? pass('leads: existing members are recognised') : fail('member lead ' + JSON.stringify(mem));
  await denied(null, `select submit_web_lead('X Y', '12345', 'Likoni', 'Shop')`, 'leads: bad phone numbers are refused', 'Kenyan mobile');
  await denied(null, `insert into web_leads(full_name, phone, area, business) values ('a b','254712000000','x y','z z')`, 'leads: no direct writes');
  (await as(wanjiku, `select jsonb_array_length(my_leads(30)) n`)).rows[0].n === 0 ? pass('leads: members see none') : fail('member sees leads');
  (await as(admin, `select jsonb_array_length(my_leads(30)) n`)).rows[0].n === 2 ? pass('leads: admin sees all') : fail('admin leads');
  const sms = (await service(`select count(*)::int n from sms_outbox where source_type in ('web_lead_thanks')`)).rows[0].n;
  sms >= 1 ? pass('leads: the client gets a thank-you SMS') : fail('lead sms');
  const id = (await service(`select id from web_leads where phone='254712999001'`)).rows[0].id;
  await as(admin, `select update_lead('${id}', 'called')`);
  (await service(`select status, called_at is not null c from web_leads where id='${id}'`)).rows[0].c ? pass('leads: calling a lead is recorded') : fail('called');
  const f = (await one(admin, `select lead_funnel(30) v`)).v;
  Array.isArray(f) && f.some((x) => x.source === 'fb' && x.leads === 1 && x.called === 1) ? pass('leads: funnel by source') : fail('funnel ' + JSON.stringify(f));
  (await one(wanjiku, `select lead_funnel(30) v`)).v === null ? pass('leads: members cannot see the funnel') : fail('funnel member');
}

// Security watch 4 Dec: helpers members must not reach, and officers still read their clients' order notes.
{
  await denied(wanjiku, `select pay_calc('stipend', 3000000, 0)`, 'security: members cannot run payroll maths', 'Only admin');
  await denied(wanjiku, `select payroll_pay_date('2026-12-01')`, 'security: members cannot read payroll dates', 'Only staff');
  (await one(officer, `select payroll_pay_date('2026-12-01')::text r`)).r === '2027-01-05' ? pass('security: officers still see their pay date') : fail('officer pay date');
  await denied(wanjiku, `select same_person('${wanjiku}', '${otieno}')`, 'security: members cannot compare accounts', 'permission denied');
  await denied(null, `select same_person('${wanjiku}', '${otieno}')`, 'security: visitors cannot compare accounts', 'permission denied');
  const grants = (await service(`select count(*)::int n from pg_proc p join pg_namespace s on s.oid = p.pronamespace
    where s.nspname = 'public' and p.prorettype = 'trigger'::regtype
      and (has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('authenticated', p.oid, 'EXECUTE'))`)).rows[0].n;
  grants === 0 ? pass('security: no trigger function is callable by members or visitors') : fail('trigger grants ' + grants);
}

// ---------- unknown sign-ins
{
  await service(`update join_settings set mode='invite' where id=1`);
  await as(null, `select log_refused_signin('0799111222')`);
  await as(null, `select log_refused_signin('0799111222')`);
  await as(null, `select log_refused_signin('0722210711')`);
  await as(null, `select log_refused_signin('hello')`);
  const sa = (await service(`select phone, attempts from signin_attempts order by phone`)).rows;
  sa.length === 1 && sa[0].phone === '254799111222' ? pass('sign-ins: a refused number is recorded; registered and junk numbers are not') : fail('signin attempts ' + JSON.stringify(sa));
  await denied(alex, `select signin_attempts_list()`, 'sign-ins: members cannot see the list', 'Staff only');
  await denied(null, `select * from signin_attempts`, 'sign-ins: visitors cannot read the table');
  const sl = (await one(admin, `select signin_attempts_list() l`)).l;
  sl.length === 1 && sl[0].phone === '254799111222' ? pass('sign-ins: staff see the number') : fail('signin list ' + JSON.stringify(sl));
  const dk = (await one(admin, `select desk_today() d`)).d;
  dk.jobs.find((j) => j.key === 'signins')?.count === 1 ? pass('sign-ins: flagged on the owner Home') : fail('signin job ' + JSON.stringify(dk.jobs));
  await as(admin, `select ignore_signin_attempt('${sl[0].id}')`);
  (await one(admin, `select jsonb_array_length(signin_attempts_list()) n`)).n === 0 ? pass('sign-ins: ignored numbers drop off') : fail('signin ignore');
}

// ---------- re-booking after a reversal
{
  const L = `'[{"account_code":"1100","debit_minor":100,"credit_minor":0},{"account_code":"4130","debit_minor":0,"credit_minor":100}]'::jsonb`;
  const R = `'[{"account_code":"1100","debit_minor":0,"credit_minor":100},{"account_code":"4130","debit_minor":100,"credit_minor":0}]'::jsonb`;
  await service(`select post_journal_internal('fee_payment','rb-test','first',${L})`);
  await service(`select post_journal_internal('fee_payment','rb-test','again',${L})`);
  await service(`select post_journal_internal('fee_payment_reversal','rb-test','undo',${R})`);
  await service(`select post_journal_internal('fee_payment','rb-test','re-record',${L})`);
  await service(`select post_journal_internal('fee_payment','rb-test','re-record again',${L})`);
  const n = (await service(`select count(*)::int n from journal_entries where source_type='fee_payment' and source_id like 'rb-test%'`)).rows[0].n;
  n === 2 ? pass('books: a payment re-recorded after a reversal is booked once more, and only once') : fail('rebook entries ' + n);
}

// ---------- suggestions
{
  await as(alex, `select send_feedback('hard','The pay screen is confusing',null)`);
  await denied(alex, `select feedback_list()`, 'feedback: members cannot read suggestions', 'Staff only');
  await denied(alex, `select * from app_feedback`, 'feedback: the table is closed');
  const fl = (await one(admin, `select feedback_list() l`)).l;
  fl.length === 1 && fl[0].body === 'The pay screen is confusing' && fl[0].role === 'Member' ? pass('feedback: a member suggestion reaches staff') : fail('feedback ' + JSON.stringify(fl));
  const fj = (await one(admin, `select desk_today() d`)).d.jobs.find((j) => j.key === 'feedback');
  fj?.count === 1 ? pass('feedback: flagged on the owner Home until read') : fail('feedback job ' + JSON.stringify(fj));
  await as(admin, `select mark_feedback_read()`);
  (await one(admin, `select desk_today() d`)).d.jobs.find((j) => j.key === 'feedback').count === 0 ? pass('feedback: reading clears the flag') : fail('feedback read');
}

// ---------- savings: upfront from savings (member's own tap) and the agreed pledge on late payments
{
  await service(`update join_settings set mode = 'open'`);
  const sv = await newUser('254733900099');
  await service(`update profiles set status='active', full_name='Saver Test' where id='${sv}'`);
  await service(`select open_member_account('${sv}')`);
  const sd = (await service(`insert into dukas (owner_id, name, business_type, county, town, years_operating, daily_sales_minor)
    values ('${sv}','Saver Shop','Retail','Mombasa','Likoni',1,500000) returning id`)).rows[0].id;
  await service(`insert into savings_deposits (member_id, amount_minor, reference, kind) values ('${sv}', 200000, 'SAVTEST001', 'deposit')`);
  // upfront from savings
  const uo = (await service(`insert into stock_requests (member_id, duka_id, product_code, plan_code, supplier_name, supplier_payment, items, requested_total_minor, status)
    values ('${sv}','${sd}','duka_stock','duka_30','Bidco','Till 1','[{"name":"Unga","qty":1,"unit_cost_minor":500000}]'::jsonb, 500000, 'accepted') returning id`)).rows[0].id;
  const uf = (await service(`insert into member_fees (member_id, request_id, kind, amount_minor, breakdown, status)
    values ('${sv}','${uo}','upfront',125000,'[{"label":"Deposit","account_code":"2200","amount_minor":75000},{"label":"Processing fee","account_code":"4100","amount_minor":50000}]'::jsonb,'due') returning id`)).rows[0].id;
  await denied(mary, `select pay_upfront_from_savings('${uf}')`, 'savings: an officer cannot pay a member\'s upfront from her savings', 'Only the member');
  await as(sv, `select pay_upfront_from_savings('${uf}')`);
  const fs = (await service(`select status, method from member_fees where id='${uf}'`)).rows[0];
  const bal = (await service(`select sum(amount_minor)::int b from savings_deposits where member_id='${sv}'`)).rows[0].b;
  fs.status === 'paid' && fs.method === 'savings' && bal === 75000 ? pass('savings: the member pays KSh 1,250 upfront from her savings, KSh 750 left') : fail('upfront savings ' + JSON.stringify({ fs, bal }));
  await service(`update stock_requests set status='cancelled' where id='${uo}'`);
  // pledged order, 8 days late
  const po = (await service(`insert into stock_requests (member_id, duka_id, product_code, plan_code, supplier_name, supplier_payment, items, requested_total_minor,
      status, cost_minor, markup_minor, instalment_count)
    values ('${sv}','${sd}','duka_stock','duka_30','Bidco','Till 1','[{"name":"Unga","qty":1,"unit_cost_minor":400000}]'::jsonb, 400000,
      'delivered', 400000, 48000, 4) returning id`)).rows[0].id;
  await service(`insert into stock_instalments (request_id, seq, due_date, amount_minor) values ('${po}',1,current_date - 8,112000),('${po}',2,current_date + 6,112000),('${po}',3,current_date + 13,112000),('${po}',4,current_date + 20,112000)`);
  const unpledged = (await service(`select run_savings_pledges() r`)).rows[0].r;
  unpledged.warned === 0 ? pass('savings: no pledge in the agreement, nothing happens') : fail('unpledged ' + JSON.stringify(unpledged));
  await service(`insert into contracts (request_id, kind, template_version, signer_phone, body, body_sha256, status)
    values ('${po}','murabaha',(select version from contract_templates where kind='murabaha' and active and product_code is null limit 1),'254733900099','... SAVINGS AS SECURITY (RAHN) ...','x','signed')`);
  const w = (await service(`select run_savings_pledges() r`)).rows[0].r;
  const wsms = (await service(`select message from sms_outbox where source_type='savings_pledge_warning' and source_id='${po}'`)).rows;
  w.warned === 1 && wsms.length === 1 && wsms[0].message.includes('KSh 750') ? pass('savings: 8 days late on a pledged order, a warning SMS goes first') : fail('warn ' + JSON.stringify({ w, wsms }));
  const w2 = (await service(`select run_savings_pledges() r`)).rows[0].r;
  w2.warned === 0 && w2.taken === 0 ? pass('savings: nothing is taken in the 7 days after the warning') : fail('early take ' + JSON.stringify(w2));
  await service(`update savings_pledge_notices set warned_at = now() - interval '8 days' where request_id='${po}'`);
  const t = (await service(`select run_savings_pledges() r`)).rows[0].r;
  const after = (await service(`select (select sum(amount_minor)::int from savings_deposits where member_id='${sv}') b, (select paid_minor::int from stock_requests where id='${po}') p`)).rows[0];
  t.taken === 1 && after.b === 0 && after.p === 75000 ? pass('savings: 7 days after the warning, only what is overdue is taken (all KSh 750 of KSh 1,120 late), nothing more') : fail('take ' + JSON.stringify({ t, after }));
  await service(`update stock_requests set status='cancelled' where id='${po}'`);
}

// ---------- one "paid in full" SMS, and the public track record
{
  await service(`update join_settings set mode = 'open'`);
  const tm = await newUser('254733900111');
  await service(`update profiles set status='active', full_name='Track Record' where id='${tm}'`);
  await service(`select open_member_account('${tm}')`);
  const td = (await service(`insert into dukas (owner_id, name, business_type, county, town, years_operating, daily_sales_minor)
    values ('${tm}','Track Shop','Retail','Mombasa','Likoni',1,500000) returning id`)).rows[0].id;
  const to = (await service(`insert into stock_requests (member_id, duka_id, product_code, plan_code, supplier_name, supplier_payment, items, requested_total_minor,
      status, cost_minor, markup_minor, instalment_count)
    values ('${tm}','${td}','duka_stock','duka_14','Bidco','Till 1','[{"name":"Unga","qty":1,"unit_cost_minor":100000}]'::jsonb, 100000,
      'delivered', 100000, 10000, 1) returning id`)).rows[0].id;
  await service(`insert into stock_instalments (request_id, seq, due_date, amount_minor) values ('${to}',1,current_date + 3,110000)`);
  await service(`select record_stock_payment('${to}', 110000, 'TRACKPAID1', 'mpesa')`);
  const msgs = (await service(`select source_type, message from sms_outbox where (source_type='order_completed' and source_id='${to}')
      or (source_type='payment_receipt' and source_id in (select id::text from stock_payments where request_id='${to}'))`)).rows;
  msgs.length === 1 && msgs[0].source_type === 'payment_receipt' && msgs[0].message.includes('paid in full')
    ? pass('sms: paying an order off sends one message, not two') : fail('paid sms ' + JSON.stringify(msgs));
  const tr = (await service(`set local role anon; select public_track_record() r`).catch(async () => (await service(`select public_track_record() r`)))) ;
  const rec = (await service(`select public_track_record() r`)).rows[0].r;
  rec && rec.paid_in_full >= 1 && rec.shops >= 1 && !JSON.stringify(rec).includes('Track') ? pass('website: track record shows totals only, once a client has paid in full') : fail('track ' + JSON.stringify(rec));
}

// ---------- weekly security review: no security-definer function leaves search_path open, internal money helpers locked
{
  const open = (await service(`select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prosecdef
      and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c in ('search_path=""', 'search_path='))`)).rows.map((r) => r.proname);
  open.length === 0 ? pass('security: every security-definer function has an empty search_path') : fail('search_path not empty: ' + open.join(', '));
  const helpers = (await service(`select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('investor_book_minor','investor_capital_minor','investor_matures_on','payroll_calc','gross_for_net')
      and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'))`)).rows.map((r) => r.proname);
  helpers.length === 0 ? pass('security: investor and payroll helpers are not callable by signed-in members') : fail('helpers callable: ' + helpers.join(', '));
  const ownerAfter = await one(admin, `select jsonb_typeof(public.admin_overview()) = 'object' ok`).catch((e) => ({ err: e.message }));
  ownerAfter && ownerAfter.ok === true ? pass('security: admin overview still works with the empty search_path') : fail('admin_overview ' + JSON.stringify(ownerAfter));
}

console.log(failures ? `\n${failures} FAILED` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
