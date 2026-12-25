import { randomBytes } from 'node:crypto'; import { openDb } from '../server/sqlite.mjs'; import { createApp } from '../server/http.mjs';
process.env.SIGNUP = 'on'; // the tests make many companies in one place
export async function start(seed, pushFetch, dial) {
  const db = openDb(':memory:'); if (seed) (await import('../server/seed.mjs')).seedDemo(db);
  const srv = createApp(db, { key: randomBytes(32), fetch: pushFetch, dial }); await new Promise(r => srv.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${srv.address().port}`;
  const client = (headers = {}) => { let cookie = ''; const c = async (path, body, method) => { const r = await fetch(base + '/api/' + path, { method: method || (body === undefined ? 'GET' : 'POST'), headers: { ...(cookie && { cookie }), 'x-app': '1', 'content-type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) }); const k = r.headers.get('set-cookie'); if (k) cookie = k.split(';')[0]; const j = await r.json(); return Object.assign(j, { _status: r.status }); }; c.ok = async (...a) => { const r = await c(...a); if (r._status !== 200) throw new Error(`${a[0]} → ${r._status} ${r.error}`); return r; }; return c; };
  return { db, srv, base, client, stop: () => { srv.closeAllConnections(); srv.close(); db.close(); } };
}
// Sum of posted ledger balance per account code (debit positive).
export function balances(db, company) {
  const rows = t => db.prepare('SELECT id,status,data FROM records WHERE company=? AND type=?').all(company, t).map(r => ({ id: r.id, status: r.status, ...JSON.parse(r.data) })), code = Object.fromEntries(rows('account').map(a => [a.id, a.code])), o = {};
  for (const j of rows('journal')) { const d = j.lines.reduce((t, l) => t + (l.debit || 0) - (l.credit || 0), 0); if (d) throw new Error(`${j.no} is out of balance by ${d}`); if (j.status !== '임시') for (const l of j.lines) o[code[l.account]] = (o[code[l.account]] || 0) + (l.debit || 0) - (l.credit || 0); }
  return o;
}
