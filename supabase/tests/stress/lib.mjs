import pg from 'pg';
export const pool = (max = 30) => new pg.Pool({ host: '127.0.0.1', port: 55432, user: 'postgres', database: 'pesara', max });
// Run SQL as a signed-in user (like PostgREST does: role authenticated + JWT uid, per transaction).
export async function as(p, uid, sql, params = []) {
  const c = await p.connect();
  try {
    await c.query('begin');
    if (uid) await c.query(`select set_config('request.jwt.uid', $1, true)`, [uid]);
    await c.query(uid ? 'set local role authenticated' : 'set local role anon');
    const r = await c.query(sql, params);
    await c.query('commit');
    return r;
  } catch (e) { await c.query('rollback').catch(() => {}); throw e; }
  finally { c.release(); }
}
export const svc = (p, sql, params = []) => p.query(sql, params);
export const ref = () => 'T' + Math.random().toString(36).slice(2, 11).toUpperCase().padEnd(9, 'X');
export async function parallel(items, n, fn) {
  let i = 0, done = 0; const errs = [];
  await Promise.all(Array.from({ length: n }, async () => {
    while (i < items.length) { const it = items[i++]; try { await fn(it); } catch (e) { errs.push(e.message); } done++; }
  }));
  return errs;
}
