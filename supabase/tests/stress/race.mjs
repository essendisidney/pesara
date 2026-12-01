import { pool, as, svc, ref } from './lib.mjs';
const p = pool(40);
const admin = (await svc(p, `select id from profiles where phone='254722210711'`)).rows[0].id;
const officer = (await svc(p, `select id from profiles where role='officer' limit 1`)).rows[0].id;
let n = 60000000 + Math.floor(Math.random() * 9000000);
async function client(stage) {
  const ph = '2547' + (n++);
  const r = (await as(p, officer, `select officer_new_client($1,$2,'Shop','Likoni',500000,'duka_30',null) r`, ['Race Client' + n + ' Test', ph])).rows[0].r;
  if (stage === 'entered') return r;
  await as(p, admin, `select approve_client_order($1)`, [r.request_id]);
  const fees = (await svc(p, `select f.id, f.kind::text k, f.amount_minor a from member_fees f where (f.request_id=$1 or (f.member_id=(select member_id from stock_requests where id=$1) and f.kind::text='registration')) and f.status::text='due' and f.kind::text<>'maintenance'`, [r.request_id])).rows;
  r.fees = fees; r.member = (await svc(p, `select member_id from stock_requests where id=$1`, [r.request_id])).rows[0].member_id;
  if (stage === 'approved') return r;
  for (const f of fees) await as(p, admin, `select record_fee_payment($1,$2,$3,'bank')`, [f.id, f.a, ref()]);
  if (stage === 'upfront') return r;
  await as(p, admin, `select mark_supplier_paid_from($1,$2,'kcb',5700)`, [r.request_id, ref()]);
  return r;
}
const both = (a, b) => Promise.allSettled([a(), b()]);
const okCount = (rs) => rs.filter((x) => x.status === 'fulfilled').length;
const results = [];
async function race(name, times, setup, go, check) {
  let bad = 0; const errs = new Set();
  for (let i = 0; i < times; i++) {
    const ctx = await setup();
    const rs = await go(ctx);
    rs.filter((x) => x.status === 'rejected').forEach((x) => errs.add(x.reason.message.slice(0, 60)));
    if (!(await check(ctx, rs))) bad++;
  }
  results.push({ race: name, tries: times, broken: bad, refused_with: [...errs].join(' | ') });
}
const T = 15;
await race('two people approve the same order', T, () => client('entered'),
  (c) => both(() => as(p, admin, `select approve_client_order($1)`, [c.request_id]), () => as(p, admin, `select approve_client_order($1)`, [c.request_id])),
  async (c) => (await svc(p, `select count(*)::int n from member_fees where request_id=$1 and kind::text='upfront'`, [c.request_id])).rows[0].n === 1);
await race('same upfront fee recorded twice at once', T, () => client('approved'),
  (c) => { const f = c.fees.find((x) => x.k === 'upfront'); return both(() => as(p, admin, `select record_fee_payment($1,$2,$3,'bank')`, [f.id, f.a, ref()]), () => as(p, admin, `select record_fee_payment($1,$2,$3,'bank')`, [f.id, f.a, ref()])); },
  async (c) => { const f = c.fees.find((x) => x.k === 'upfront'); return (await svc(p, `select count(*)::int n from journal_entries where source_id::text=$1`, [f.id])).rows[0].n <= 1; });
await race('one M-Pesa code used on two fees at once', T, async () => [await client('approved'), await client('approved')],
  ([a, b]) => { const code = ref(); const fa = a.fees.find((x) => x.k === 'upfront'), fb = b.fees.find((x) => x.k === 'upfront');
    return both(() => as(p, admin, `select record_fee_payment($1,$2,$3,'bank')`, [fa.id, fa.a, code]), () => as(p, admin, `select record_fee_payment($1,$2,$3,'bank')`, [fb.id, fb.a, code])); },
  async (_, rs) => okCount(rs) <= 1);
await race('payout marked twice at once', T, () => client('upfront'),
  (c) => both(() => as(p, admin, `select mark_supplier_paid_from($1,$2,'kcb',5700)`, [c.request_id, ref()]), () => as(p, admin, `select mark_supplier_paid_from($1,$2,'staff',5700)`, [c.request_id, ref()])),
  async (c) => (await svc(p, `select count(*)::int n from journal_entries e where e.source_id::text=$1 and e.source_type::text ilike '%supplier%'`, [c.request_id])).rows[0].n <= 1 && (await svc(p, `select count(*)::int n from audit_log where target_id=$1::text and action ilike '%paid%'`, [c.request_id])).rows[0].n <= 1);
await race('member sends same M-Pesa code twice', T, () => client('paid'),
  (c) => { const code = ref(); return both(() => as(p, c.member, `select submit_payment_claim(null,$1,10000,$2)`, [c.request_id, code]), () => as(p, c.member, `select submit_payment_claim(null,$1,10000,$2)`, [c.request_id, code])); },
  async (_, rs) => okCount(rs) <= 1);
await race('finance confirms same claim twice at once', T, async () => { const c = await client('paid'); c.claim = (await as(p, c.member, `select submit_payment_claim(null,$1,10000,$2) id`, [c.request_id, ref()])).rows[0].id; return c; },
  (c) => both(() => as(p, admin, `select review_payment_claim($1,true,null)`, [c.claim]), () => as(p, admin, `select review_payment_claim($1,true,null)`, [c.claim])),
  async (c) => (await svc(p, `select count(*)::int n, coalesce(sum(amount_minor),0)::int s from stock_payments where request_id=$1`, [c.request_id])).rows[0].s === 10000);
await race('two claims together overpay the order', T, async () => { const c = await client('paid'); const bal = (await svc(p, `select (sale_price_minor - coalesce((select sum(amount_minor) from stock_payments where request_id=r.id),0))::int b from stock_requests r where id=$1`, [c.request_id])).rows[0].b;
    c.bal = bal; c.c1 = (await as(p, c.member, `select submit_payment_claim(null,$1,$2,$3) id`, [c.request_id, Math.ceil(bal * 0.7 / 100) * 100, ref()])).rows[0].id;
    c.c2 = (await as(p, c.member, `select submit_payment_claim(null,$1,$2,$3) id`, [c.request_id, Math.ceil(bal * 0.7 / 100) * 100, ref()])).rows[0].id; return c; },
  (c) => both(() => as(p, admin, `select review_payment_claim($1,true,null)`, [c.c1]), () => as(p, admin, `select review_payment_claim($1,true,null)`, [c.c2])),
  async (c) => { const r = (await svc(p, `select r.sale_price_minor::int sp, coalesce((select sum(amount_minor) from stock_payments where request_id=r.id),0)::int paid,
      coalesce((select sum(paid_minor) from stock_instalments where request_id=r.id),0)::int inst from stock_requests r where id=$1`, [c.request_id])).rows[0];
    c.detail = r; return r.inst <= r.sp; });
console.table(results);
const tb = (await svc(p, `select sum(debit_minor)::bigint d, sum(credit_minor)::bigint c from journal_lines`)).rows[0];
console.log('ledger debits', tb.d, 'credits', tb.c, tb.d === tb.c ? 'BALANCED' : 'NOT BALANCED');
const unbalanced = (await svc(p, `select count(*)::int n from (select entry_id from journal_lines group by entry_id having sum(debit_minor) <> sum(credit_minor)) x`)).rows[0].n;
console.log('entries that do not balance:', unbalanced);
await p.end();
