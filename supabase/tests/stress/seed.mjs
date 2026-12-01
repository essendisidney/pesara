import { pool, as, svc, ref, parallel } from './lib.mjs';
const p = pool(12);
const N_OFF = 30, N_CLIENTS = Number(process.argv[2] ?? 3000);
const t0 = Date.now();
await svc(p, `update join_settings set mode='open'`);
const admin = (await svc(p, `insert into auth.users(phone) values ('254722210711') returning id`)).rows[0].id;
// officers
const officers = [];
for (let i = 0; i < N_OFF; i++) {
  const ph = '2547100' + String(i).padStart(5, '0');
  await as(p, admin, `select add_field_officer($1)`, [ph]);
  officers.push((await svc(p, `insert into auth.users(phone) values ($1) returning id`, [ph])).rows[0].id);
}
console.log('officers', officers.length, (await svc(p, `select count(*) from profiles where role='officer'`)).rows[0].count);
const amounts = [1000, 2000, 3000, 5000, 5000, 5000, 7000, 8000, 10000, 10000];
const clients = Array.from({ length: N_CLIENTS }, (_, i) => i);
const stage = { entered: 0, approved: 0, upfront: 0, paid: 0, weekly: 0 };
const errs = await parallel(clients, 10, async (i) => {
  const off = officers[i % N_OFF];
  const phone = '2547' + String(20000000 + i).padStart(8, '0');
  const amt = amounts[i % amounts.length] * 100;
  const r = (await as(p, off, `select officer_new_client($1,$2,'Groceries','Likoni',$3,$4,null) r`,
    [`Client Number${i} Test`, phone, amt, i % 4 === 0 ? 'duka_14' : 'duka_30'])).rows[0].r;
  stage.entered++;
  if (i % 10 === 9) return; // some stay waiting for approval
  await as(p, admin, `select approve_client_order($1)`, [r.request_id]); stage.approved++;
  if (i % 10 === 8) return; // some approved, upfront not yet paid
  const fees = (await svc(p, `select f.id, f.kind::text k, f.amount_minor a from member_fees f where (f.request_id=$1 or (f.member_id=(select member_id from stock_requests where id=$1) and f.kind::text='registration')) and f.status::text='due'`, [r.request_id])).rows;
  const code = ref();
  for (const f of fees) if (f.k !== 'maintenance') await as(p, admin, `select record_fee_payment($1,$2,$3,'bank')`, [f.id, f.a, code + '-' + f.k.slice(0, 3)]);
  stage.upfront++;
  if (i % 10 === 7) return;
  await as(p, admin, `select mark_supplier_paid_from($1,$2,'kcb',57*100)`, [r.request_id, ref()]); stage.paid++;
  // weekly payments: member claims, finance confirms
  const member = (await svc(p, `select member_id from stock_requests where id=$1`, [r.request_id])).rows[0].member_id;
  const weeks = i % 3;
  for (let w = 0; w < weeks; w++) {
    const inst = (await svc(p, `select amount_minor - paid_minor a from stock_instalments where request_id=$1 and paid_minor < amount_minor order by due_date limit 1`, [r.request_id])).rows[0];
    if (!inst) break;
    const cl = (await as(p, member, `select submit_payment_claim(null,$1,$2,$3) id`, [r.request_id, inst.a, ref()])).rows[0].id;
    await as(p, admin, `select review_payment_claim($1,true,null)`, [cl]); stage.weekly++;
  }
});
console.log(stage, 'errors', errs.length, [...new Set(errs)].slice(0, 6));
console.log('seconds', ((Date.now() - t0) / 1000).toFixed(0));
console.log((await svc(p, `select (select count(*) from profiles) profiles, (select count(*) from stock_requests) orders, (select count(*) from journal_lines) journal_lines, (select count(*) from stock_instalments) instalments, (select count(*) from sms_outbox) sms`)).rows[0]);
await p.end();
