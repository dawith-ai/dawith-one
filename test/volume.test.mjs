import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { DatabaseSync } from 'node:sqlite';
import { start } from './util.mjs'; import { openDb } from '../server/sqlite.mjs'; import { Store, Cache, SCHEMA, today, addDays, dayDiff } from '../server/db.mjs'; import { newCompany, seedDemo } from '../server/seed.mjs'; import { HOOKS, overdue, termDays, poRemain } from '../server/domain.mjs'; import { partnerBal, acc } from '../server/ledger.mjs';
import { R, runReport } from '../server/reports.mjs'; import { TABS } from '../server/tabs.mjs'; import { COLUMNS, columns } from '../server/columns.mjs'; import { dump, restore } from '../server/backup.mjs';
const admin = s => ({ user: { id: s.user.id, name: s.user.name, role: 'admin', perms: {} }, emp: s.all('employee')[0].id, s }), make = (db, name, code) => newCompany(db, { name, email: `${name}@example.com`, person: '담당', password: 'volume-test-1', code }).s;
const views = () => [...Object.keys(R).flatMap(k => [[k, {}], [k, { from: `${today().slice(0, 4)}-01-01`, to: today() }], ...Object.keys(TABS[k] || {}).filter(t => t !== 'base').map(tab => [k, { tab }])])];
const run = (s, ctx, [k, p]) => { try { return JSON.stringify(runReport(s, k, { ...p }, ctx)); } catch (e) { if (e.name === 'Fail' || e.code) return 'fail: ' + e.message; throw e; } };

test('5,000 partners and 20,000 slips: every report and list stays under two seconds', () => {
  const db = openDb(':memory:'), s = make(db, 'volume', '900001'), T = today(), slow = []; let P, I;
  s.tx(() => {
    P = Array.from({ length: 5000 }, (_, i) => s.ins('partner', { code: 'P' + i, name: '거래처' + i, kind: i % 3 ? '매출처' : '매입처', terms: ['즉시', '30일', '60일', '90일'][i % 4], credit: i % 5 ? undefined : 1e6 }, '사용').id);
    I = Array.from({ length: 3000 }, (_, i) => s.ins('item', { code: 'I' + i, name: '품목' + i, kind: '상품', unit: 'EA', inPrice: 1000 + i, outPrice: 2000 + i, safety: i % 7 }, '사용').id); const w = s.all('warehouse')[0].id;
    for (let i = 0; i < 20000; i++) { const d = addDays(T, -(i * 7 % 400)), side = i % 3 ? '매출' : '매입'; HOOKS.tradePost(s, s.ins('trade', { no: s.seq('TX', d), date: d, side, vatType: '과세', partner: P[i * 11 % 5000], name: '거래 ' + i, supply: 100000 + i * 10, pay: i % 4 ? '외상' : '계좌이체' }, '전기됨')); }
    for (let i = 0; i < 4000; i++) { const d = addDays(T, -(i % 300)), l = [{ item: I[i % 3000], qty: 1 + i % 9, price: 2000 }], p = P[i % 5000]; HOOKS.receiptPost(s, s.ins('receipt', { no: 'RC-' + i, date: d, partner: p, amount: 5000 + i, method: '계좌이체' }, '수금')); s.ins('order', { no: 'SO-' + i, date: d, due: addDays(d, 9), partner: p, lines: l }, i % 2 ? '확정' : '출고완료'); const o = s.ins('po', { no: 'PO-' + i, date: d, due: addDays(d, 9), partner: p, lines: l }, i % 2 ? '발주확정' : '입고완료'); s.ins('grn', { no: 'GR-' + i, date: d, po: o.id, partner: p, lines: l }, '확정'); s.ins('move', { no: 'MV-' + i, date: d, kind: i % 2 ? '입고' : '출고', warehouse: w, item: l[0].item, qty: l[0].qty, cost: 1000, partner: p }, '정상'); }
  });
  const ctx = admin(s), time = (name, f) => { const t = process.cpuUsage(); f(); const u = process.cpuUsage(t), ms = (u.user + u.system) / 1000; /* processor time, so other work on the machine does not count */ slow.push([Math.round(ms), name]); };
  db.cache.clear(); for (const v of views()) time(v[0] + JSON.stringify(v[1]), () => run(s, ctx, v)); for (const k in COLUMNS) time('list ' + k, () => columns(s, k, s.all(k)));
  slow.sort((a, b) => b[0] - a[0]); console.log('slowest (ms):', slow.slice(0, 5).map(x => x.join(' ')).join(', ')); assert.deepEqual(slow.filter(x => x[0] >= 2000), []);

  // The indexed reports against the plain definition: open balance minus slips not yet due, and newest slips first.
  const ar = partnerBal(s, '108'), J = s.all('journal'), id = acc(s, '108'), late = overdue(s, 5), rows = new Map(R.aging(s, {}).tables[0].rows.map(r => [r._go.split('=')[1], r])), sale = s.all('trade', t => t.side === '매출' && t.pay === '외상');
  for (const k of P.filter((_, i) => i % 97 === 0)) {
    const cut = addDays(T, -termDays(s, s.get(k)) - 5), due = (ar[k] || 0) - sale.filter(t => t.partner === k && t.date >= cut).reduce((a, t) => a + t.total, 0); assert.equal(late[k], ar[k] > 0 && due > 0 ? due : undefined);
    let left = ar[k] || 0; const b = [0, 0, 0, 0]; if (left <= 0) { assert.equal(rows.get(k), undefined); continue; }
    for (const [d, v] of J.flatMap(j => j.lines.filter(l => l.account === id && l.partner === k && l.debit > 0).map(l => [j.date, l.debit])).sort((x, y) => x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0).reverse()) { const u = Math.min(v, left), a = dayDiff(d, T); b[a > 90 ? 3 : a > 60 ? 2 : a > 30 ? 1 : 0] += u; left -= u; if (left <= 0) break; }
    const r = rows.get(k); assert.deepEqual([r.d0, r.d30, r.d60, r.d90], b);
  }
  assert.ok(db.cache.size <= db.cache.max); db.close();
});

test('a report reads the same from a warm cache as from the database, and never changes what is cached', () => {
  const db = openDb(':memory:'); seedDemo(db); const s = new Store(db, db.prepare("SELECT id FROM companies WHERE code='000000'").get().id), ctx = admin(s), L = views(), cold = L.map(v => { db.cache.clear(); return run(s, ctx, v); });
  for (const v of L) run(s, ctx, v); assert.deepEqual(L.filter((v, i) => run(s, ctx, v) !== cold[i]), []);
  for (const [k, e] of db.cache.m) { const [co, type] = k.split('|'), fresh = db.prepare('SELECT * FROM records WHERE company=? AND type=? ORDER BY ord').all(co, type); assert.deepEqual(e.rows, fresh.map(r => s.row(r)), type); assert.equal(e.size, fresh.reduce((n, r) => n + r.data.length, 0), type); }
  db.close();
});

test('cached rows follow writes, rollbacks, restore and company borders', () => {
  const db = openDb(':memory:'), a = make(db, 'one', '900001'), b = make(db, 'two', '900002'), names = s => s.all('task').map(t => t.name), same = s => { const now = JSON.stringify(s.all('task')); db.cache.clear(); assert.equal(JSON.stringify(s.all('task')), now); };
  names(a); const x = a.ins('task', { name: 'x', project: 'p1', tags: ['k'] }, '대기'), y = a.ins('task', { name: 'y', project: 'p1' }, '대기'); same(a); names(b);
  const r = a.all('task')[0]; assert.throws(() => { r.name = 'z'; }, TypeError); assert.throws(() => { r.tags.push('z'); }, TypeError); x.name = 'mine'; x.tags.push('mine'); a.get(y.id).name = 'mine'; assert.deepEqual(names(a), ['x', 'y']); a.all('task').pop(); assert.equal(names(a).length, 2);
  assert.equal(a.by('task', 'project', 'p1').length, 2); a.upd(y.id, { project: 'p2' }); assert.deepEqual([a.by('task', 'project', 'p1').length, a.by('task', 'project', 'p2')[0].id], [1, y.id]); same(a);
  assert.deepEqual([names(b), b.by('task', 'project', 'p1'), b.get(y.id)], [[], [], null]); assert.throws(() => b.upd(y.id, { name: 'stolen' })); b.del(y.id); assert.equal(names(a).length, 2);
  for (const tx of [f => a.tx(f), f => db.tx(f), f => a.tx(() => a.tx(f))]) { assert.throws(() => tx(() => { a.ins('task', { name: 'ghost' }); a.upd(y.id, { name: 'ghost' }); a.del(r.id); names(a); a.by('task', 'project', 'p2'); throw new Error('stop'); }), /stop/); assert.deepEqual(names(a), ['x', 'y']); same(a); }
  a.tx(() => { try { a.tx(() => { a.ins('task', { name: 'kept' }); throw new Error('inner'); }); } catch { /* the outer transaction goes on */ } }); assert.deepEqual(names(a), ['x', 'y', 'kept']); same(a);
  const copy = dump(a, {}, false); a.ins('task', { name: 'later' }); names(a); a.tx(() => restore(a, a.user, structuredClone(copy))); assert.deepEqual(names(a), ['x', 'y', 'kept']); a.ins('task', { name: 'after' }); assert.equal(names(a).at(-1), 'after'); same(a); db.close();
});

test('the cache is bounded: the longest unread type leaves first and an oversized one is not kept', () => {
  const c = new Cache(100), row = n => [{ id: n }]; c.add('a', row(1), 40); c.add('b', row(2), 40); c.get('a'); c.add('c', row(3), 40); assert.deepEqual([[...c.m.keys()], c.size], [['a', 'c'], 80]); c.add('d', row(4), 101); assert.equal(c.get('d'), undefined); assert.equal(c.size, 80); c.grow(c.get('a'), 30); assert.deepEqual([[...c.m.keys()], c.size], [['a'], 70]);
  const db = openDb(':memory:'), s = make(db, 'small', '900001'); db.cache.clear(); db.cache.max = 50; const p = s.ins('po', { lines: [{ item: 'i', qty: 5 }] }, '발주확정'); for (let i = 0; i < 4; i++) s.ins('grn', { po: p.id, lines: [{ item: 'i', qty: 1 }] }, '확정'); assert.equal(poRemain(s, p)[0].left, 1); assert.equal(s.all('account').length > 50, true); assert.ok(db.cache.size <= 50); db.close();
});

test('token and queue lookups use an index, also in a database made before it existed', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dw-volume-')), f = path.join(dir, 'old.db'); try {
    const old = new DatabaseSync(f); old.exec(SCHEMA); old.exec('DROP INDEX rec_state'); const put = old.prepare('INSERT INTO records VALUES(?,?,?,?,?,?,?,?,?)'); for (let i = 0; i < 500; i++) put.run('r' + i, 'c' + i % 3, i % 9 ? 'task' : 'apikey', '사용', JSON.stringify({ hash: 'h' + i }), 'u', '', '', i); old.close();
    openDb(f).close(); const db = openDb(f), plan = q => db.prepare('EXPLAIN QUERY PLAN ' + q).all().map(x => x.detail).join(); assert.equal(db.prepare('SELECT count(*) n FROM records').get().n, 500);
    for (const q of ["SELECT * FROM records WHERE type='apikey' AND status='사용' AND json_extract(data,'$.hash')='h9'", "SELECT id,company FROM records WHERE type='aigrant' AND json_extract(data,'$.access')='x'", "SELECT id,company FROM records WHERE type='mail' AND status='예약'"]) assert.match(plan(q), /USING INDEX rec_state/); assert.match(plan("SELECT * FROM records WHERE company='c1' AND type='task' ORDER BY ord"), /USING INDEX rec_type/);
    assert.equal(db.prepare("SELECT id FROM records WHERE type='apikey' AND status='사용' AND json_extract(data,'$.hash')='h9'").get().id, 'r9'); db.close();
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  const s = await start(true); try { const c = s.client(); await c.ok('demo', {}); assert.ok((await c.ok('r/aging')).tables[0].rows.length); } finally { s.stop(); }
});
