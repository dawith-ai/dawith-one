// A company to run whole business cycles on, with the clock held so month and year ends fall on the same day every time.
import { mock } from 'node:test'; import { start, balances } from './util.mjs';
export async function company() {
  mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-25T03:00:00Z') }); const T = await start(), c = T.client(); await c.ok('register', { name: '시뮬상사', person: '김대표', email: 'boss@example.com', password: 'sim-Passw0rd!x' });
  const me = await c.ok('me'), co = T.db.prepare('SELECT id FROM companies').get().id, read = r => ({ id: r.id, status: r.status, ...JSON.parse(r.data) }), rows = t => T.db.prepare('SELECT id,status,data FROM records WHERE company=? AND type=? ORDER BY rowid').all(co, t).map(read), get = id => read(T.db.prepare('SELECT id,status,data FROM records WHERE id=?').get(id));
  const code = Object.fromEntries(rows('account').map(a => [a.code, a.id])), bal = () => Object.fromEntries(Object.entries(balances(T.db, co)).filter(x => x[1]).sort()), add = async (t, b) => (await c.ok('e/' + t, b)).id, act = (t, id, a, p = {}) => c(`do/${t}/${id}/${encodeURIComponent(a)}`, p), must = (t, id, a, p = {}) => c.ok(`do/${t}/${id}/${encodeURIComponent(a)}`, p);
  const stk = () => { const q = {}; for (const m of rows('move')) q[m.item] = +((q[m.item] || 0) + (m.kind === '입고' ? Math.abs(m.qty) : m.kind === '출고' ? -Math.abs(m.qty) : m.kind === '조정' ? m.qty : 0)).toFixed(6); return Object.fromEntries(Object.entries(q).filter(x => x[1]).sort()); };
  return { T, c, me, rows, get, code, bal, add, act, must, stk, today: me.today, stop: () => { T.stop(); mock.timers.reset(); } };
}
export const day = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
