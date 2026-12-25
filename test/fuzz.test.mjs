import test from 'node:test'; import assert from 'node:assert/strict'; import { start } from './util.mjs'; import { R } from '../server/reports.mjs'; import { E } from '../shared/schema.mjs'; import { CMD, FREE } from '../server/domain.mjs';
const junk = ['', 'x', '2026-13-40', '-1', '9999-99', "' OR 1=1 --", '<b>'];
test('bad input is answered with 4xx, never a server error', async () => {
  const s = await start(true), err = console.error, bad = []; console.error = () => {}; try { const c = s.client(); await c.ok('demo', {}); const hit = async (...a) => { const r = await c(...a); if (r._status >= 500) bad.push(a[0] + ' ' + JSON.stringify(a[1] ?? '')); };
    for (const k in R) for (const j of junk) await hit(`r/${k}?` + new URLSearchParams(Object.fromEntries(['from', 'to', 'month', 'year', 'account', 'partner', 'date', 'employee', 'item', 'month2'].map(x => [x, j]))));
    for (const d of Object.values(E)) for (const v of [{}, { lines: 'x' }, Object.fromEntries(d.fields.map(f => [f.key, 'x'])), Object.fromEntries(d.fields.map(f => [f.key, { a: 1 }])), { ...Object.fromEntries(d.fields.map(f => [f.key, f.type === 'number' ? 1e300 : f.type === 'date' ? '2026-02-30' : null])), lines: [null] }]) await hit('e/' + d.key, v);
    for (const k in FREE) for (const p of [{}, { month: 'x', year: 'x', date: 'x', id: 'x', ids: ['x'], kind: 'x', lines: 'x' }, { month: null, ids: 5, form: {}, steps: 'x' }]) await hit('cmd/' + k, p);
    for (const p of ['login', 'users', 'policy', 'company', 'password', 'apikey', 'chat', 'mail', 'ai', 'import/partner', 'msg/x', 'chat/x', 'mail/x', 'do/order/x/y', 'reveal/x', 'read/x', 'cmd/toString', 'cmd/__proto__', 'e/__proto__', 'e/constructor', 'r/constructor']) for (const b of [{}, { text: 5, name: 5, email: 5, rows: [null], members: 5, to: 5, password: 5, code: {}, values: 5, module: '__proto__' }]) await hit(p, b);
    assert.deepEqual([...new Set(bad.map(x => x.slice(0, 160)))], []);
  } finally { console.error = err; s.stop(); }
});
