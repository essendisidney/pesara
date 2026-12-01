import { pool, as, svc, ref } from './lib.mjs';
const USERS = Number(process.argv[2] ?? 100), SECS = Number(process.argv[3] ?? 30), POOL = Number(process.argv[4] ?? 30);
const p = pool(POOL);
const admin = (await svc(p, `select id from profiles where phone='254722210711'`)).rows[0].id;
const officers = (await svc(p, `select id from profiles where role='officer'`)).rows.map((r) => r.id);
const members = (await svc(p, `select p.id, r.id req from profiles p join stock_requests r on r.member_id=p.id where p.role='member' and r.status::text='supplier_paid'`)).rows;
const all = (await svc(p, `select id from profiles where role='member'`)).rows.map((r) => r.id);
const pick = (a) => a[Math.floor(Math.random() * a.length)];
let phoneN = 30000000 + Math.floor(Math.random() * 50000000);
const calls = {
  // member opens the app: profile, orders, payments due, fees
  'member: home': (u) => as(p, u.id, `select (select row_to_json(p) from profiles p where id=auth.uid()) a,
     (select json_agg(r) from stock_requests r where member_id=auth.uid()) b,
     (select json_agg(i) from stock_instalments i join stock_requests r on r.id=i.request_id where r.member_id=auth.uid()) c,
     (select json_agg(f) from member_fees f where member_id=auth.uid()) d`),
  'member: pay claim': (u) => as(p, u.id, `select submit_payment_claim(null,$1,10000,$2)`, [u.req, ref()]),
  'officer: due & late': (u) => as(p, u, `select repayment_watchlist()`),
  'finance: officer week': () => as(p, admin, `select officer_week(date_trunc('week', current_date)::date)`),
  'officer: clients missing ID': (u) => as(p, u, `select kyc_gaps()`),
  'officer: new client': (u) => as(p, u, `select officer_new_client($1,$2,'Shop','Likoni',500000,'duka_30',null)`, ['Load Client' + phoneN + ' Test', '2547' + (phoneN++)]),
  'finance: overview': () => as(p, admin, `select admin_overview()`),
  'finance: repayments board': () => as(p, admin, `select finance_repayments()`),
  'finance: new clients': () => as(p, admin, `select new_client_queue()`),
  'finance: day report': () => as(p, admin, `select day_report(current_date)`),
  'finance: monthly report': () => as(p, admin, `select monthly_report(6)`),
  'finance: performance': () => as(p, admin, `select performance_report(12)`),
  'finance: business health': () => as(p, admin, `select business_health()`),
};
// each fake person has one role, like the real team: mostly clients, some officers, a couple in finance
const byRole = {
  member: [['member: home', 9], ['member: pay claim', 1]],
  officer: [['officer: due & late', 5], ['officer: clients missing ID', 2], ['officer: new client', 1], ['finance: new clients', 2]],
  finance: [['finance: overview', 4], ['finance: repayments board', 4], ['finance: new clients', 3], ['finance: day report', 2], ['finance: officer week', 2],
            ['finance: monthly report', 1], ['finance: performance', 1], ['finance: business health', 1]],
};
const bags = Object.fromEntries(Object.entries(byRole).map(([r, m]) => [r, m.flatMap(([k, w]) => Array(w).fill(k))]));
const roleOf = (i) => (i % 100 < 80 ? 'member' : i % 100 < 97 ? 'officer' : 'finance');
const stats = {};
const end = Date.now() + SECS * 1000;
async function user(_, i) {
  const role = roleOf(i);
  const me = role === 'member' ? pick(members) : role === 'officer' ? pick(officers) : null;
  while (Date.now() < end) {
    const k = pick(bags[role]);
    const arg = k.startsWith('member') ? me : k.startsWith('officer') ? me : null;
    const t = performance.now();
    let ok = true, msg = '';
    try { await calls[k](arg); } catch (e) { ok = false; msg = e.message; }
    const s = (stats[k] ??= { ms: [], err: 0, msgs: new Set() });
    s.ms.push(performance.now() - t); if (!ok) { s.err++; s.msgs.add(msg.slice(0, 70)); }
    await new Promise((r) => setTimeout(r, 200 + Math.random() * 800)); // tap, read, tap
  }
}
const t0 = Date.now();
await Promise.all(Array.from({ length: USERS }, (_, i) => user(_, i)));
const q = (a, f) => a.sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * f))];
let total = 0, errs = 0;
const rows = Object.entries(stats).map(([k, s]) => { total += s.ms.length; errs += s.err; return [k, s.ms.length, q(s.ms, .5).toFixed(0), q(s.ms, .95).toFixed(0), q(s.ms, .99).toFixed(0), s.err, [...s.msgs].join(' | ')]; });
console.log(`users=${USERS} pool=${POOL} secs=${SECS} requests=${total} per_sec=${(total / ((Date.now() - t0) / 1000)).toFixed(0)} errors=${errs}`);
console.table(rows.map(([k, n, p50, p95, p99, e, m]) => ({ call: k, n, p50_ms: p50, p95_ms: p95, p99_ms: p99, errors: e, why: m })));
await p.end();
