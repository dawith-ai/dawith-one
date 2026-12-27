import test, { before, after } from 'node:test'; import assert from 'node:assert/strict'; import { start } from './util.mjs';
import { Store, today, addDays, addMonths } from '../server/db.mjs'; import { tick } from '../server/jobs.mjs'; import { POLICIES } from '../shared/policies.mjs'; import fs from 'node:fs';
const T = today(); let s, c, co, st, me, wh, buyer, seller, I, A; const add = (t, v) => c.ok('e/' + t, v), get = (t, id) => c.ok(`e/${t}/${id}`), rows = async t => (await c.ok('e/' + t)).rows, run = (t, id, a, b = {}) => c(`do/${t}/${id}/${encodeURIComponent(a)}`, b), ok = async (...a) => { const r = await run(...a); assert.equal(r._status, 200, r.error); return r; }, set = (module, values) => c.ok('policy', { module, values });
before(async () => { s = await start(); c = s.client(); await c.ok('register', { name: '정책상사', person: '김정책', email: 'o@example.com', password: 'long-enough-1' }); co = s.db.prepare("SELECT id FROM companies WHERE name='정책상사'").get().id; st = new Store(s.db, co); me = (await c.ok('me')).user.emp; wh = (await add('warehouse', { name: 'W' })).id; buyer = (await add('partner', { name: '갑', kind: '매출처', tel: '02-1' })).id; seller = (await add('partner', { name: '을', kind: '매입처' })).id; I = (await add('item', { code: 'X1', name: '품목X', kind: '상품', outPrice: 1000 })).id; A = Object.fromEntries((await rows('account')).map(a => [a.code, a.id])); await add('move', { date: T, kind: '입고', warehouse: wh, item: I, qty: 20, price: 500 }); });
after(() => s.stop());
const daily = () => { const m = st.all('jobmark')[0]; if (m) st.upd(m.id, { date: addDays(T, -1) }); tick(s.db); };
test('every policy is read somewhere outside its own definition', () => {
  const src = ['server', 'public'].flatMap(d => fs.readdirSync(new URL(`../${d}/`, import.meta.url)).filter(f => /\.m?js$/.test(f)).map(f => fs.readFileSync(new URL(`../${d}/${f}`, import.meta.url), 'utf8'))).join('\n');
  assert.deepEqual(Object.entries(POLICIES).flatMap(([m, L]) => L.map(x => x[0]).filter(k => !new RegExp(`['.]${k.replace(/[ABC]$/, m === 'logistics' ? '' : '$&')}\\b`).test(src)).map(k => m + '.' + k)), []);
});
test('policy values are checked', async () => {
  assert.equal((await c('policy', { module: 'sales', values: { stockWarn: '아무거나' } }))._status, 400); assert.equal((await c('policy', { module: 'sales', values: { leadKeep: 5 } }))._status, 400); assert.equal((await c('policy', { module: 'work', values: { dayHours: 30 } }))._status, 400);
  st.ins('setting', { module: 'sales', values: { creditCheck: true } }); assert.equal((await c.ok('policy')).sales.creditCheck, '막기'); await set('sales', { creditCheck: '쓰지 않음' });
});
test('orders warn about stock; shipping obeys overdue and credit rules', async () => {
  const o = await add('order', { date: T, partner: buyer, warehouse: wh, vat: '별도', lines: [{ item: I, qty: 25, price: 1000 }] }); assert.match(o.warn[0], /5개 모자/); await ok('order', o.id, '>취소');
  await add('trade', { date: addDays(T, -45), side: '매출', vatType: '과세', partner: buyer, name: 'x', supply: 1000, tax: 100, pay: '외상' });
  const o2 = await add('order', { date: T, partner: buyer, warehouse: wh, vat: '별도', lines: [{ item: I, qty: 1, price: 1000 }] }), o3 = await add('order', { date: T, partner: buyer, warehouse: wh, vat: '별도', lines: [{ item: I, qty: 1, price: 1000 }] }); assert.equal(o2.warn, undefined);
  await set('sales', { creditCheck: '경고만' }); assert.match((await ok('order', o2.id, 'orderShip')).warn[0], /연체 미수 1,100원/); await set('sales', { creditCheck: '막기' }); assert.match((await run('order', o3.id, 'orderShip')).error, /특별승인/);
  await set('approval', { selfApprove: true }); const f = await add('form', { name: '여신 특별승인', effect: '여신 특별승인' }), d = await c.ok('cmd/docSubmit', { form: f.id, name: '갑 특별승인', partner: buyer, steps: [{ emp: me, kind: '결재' }] }); await c.ok('cmd/docAct', { id: d.id, act: '승인' }); await ok('order', o3.id, 'orderShip');
  const doc = (await c.ok('docs')).find(x => x.id === d.id); assert.equal(doc.regNo, `정책상사-${T.slice(0, 4)}-0001`); await set('sales', { creditCheck: '쓰지 않음' });
});
test('opportunity moves with activity results and keeps hand-set odds', async () => {
  const o = await add('opp', { name: 'O', partner: buyer }), get1 = () => get('opp', o.id); await add('activity', { date: T, kind: '통화', name: 'a', opp: o.id, result: '제안 발송' }); assert.deepEqual([(await get1()).status, (await get1()).prob, (await get1()).last], ['제안·견적', 50, T]);
  await add('activity', { date: T, kind: '통화', name: 'b', opp: o.id, result: '상담 진행' }); assert.equal((await get1()).status, '제안·견적'); await c.ok('e/opp/' + o.id, { prob: 61 }); await ok('opp', o.id, '>협상'); assert.equal((await get1()).prob, 61);
  await ok('opp', o.id, '>계약'); st.upd(o.id, { stageAt: addDays(T, -31) }); daily(); assert.equal((await get1()).status, '사후관리'); assert.match((await add('lead', { name: '(주)갑' })).warn[0], /거래처 갑/);
});
test('purchase needs an approved document and matches invoices by itself', async () => {
  const mk = p => add('po', { date: T, partner: seller, warehouse: wh, currency: 'KRW', vat: '별도', lines: [{ item: I, qty: 2, price: p }] }), a = await mk(300), b = await mk(777); await set('purchase', { needDoc: true }); assert.match((await run('po', a.id, '>발주확정')).error, /품의/);
  await c.ok('e/po/' + a.id, { docNo: st.all('doc', d => d.status === '승인')[0].no }); await ok('po', a.id, '>발주확정'); await set('purchase', { needDoc: false }); await ok('po', b.id, '>발주확정'); const v = await add('pinv', { date: T, partner: seller, supply: 600 }), w = await add('pinv', { date: addDays(T, -40), partner: seller, supply: 1554 }); await c.ok('cmd/pinvMatch', {}); assert.equal((await get('pinv', v.id)).po, a.id); assert.equal((await get('pinv', w.id)).po, undefined);
});
test('logistics limits dates, adjustments and lists cycle counts', async () => {
  assert.match((await c('e/move', { date: addDays(T, 9), kind: '입고', warehouse: wh, item: I, qty: 1 })).error, /7일 뒤/); const r = await c.ok('r/cycleCount'), row = r.tables[0].rows.find(x => x.item === I); assert.equal(row.state, '셀 차례'); const m = await c.ok('cmd/countMake', { items: [{ item: row._id, qty: 1 }] }); await ok('count', m.open[1], 'countConfirm'); assert.equal((await c.ok('r/cycleCount')).tables[0].rows.find(x => x.item === I).state, '');
});
test('rental renews, bills by day and charges a penalty', async () => {
  const mk = async (n, o) => { const a = await add('rasset', { serial: n, name: n }), r = await add('rcontract', { partner: buyer, asset: a.id, start: addMonths(T, -6), end: addMonths(T, 6), monthly: 30000, ...o }); await ok('rcontract', r.id, 'rentOut'); return r.id; }, a = await mk('S1', {}), b = await mk('S2', { end: addDays(T, -1), auto: true });
  assert.match((await c('cmd/rentBill', { month: addMonths(T, 1).slice(0, 7) })).error, /미리/); await set('rental', { autoBill: true, renewMonths: 6 }); daily(); assert.equal((await get('rcontract', b)).end, addMonths(addDays(T, -1), 6)); assert.equal((await rows('rbill')).length, 2); daily(); assert.equal((await rows('rbill')).length, 2);
  const x = await ok('rcontract', a, 'rentPenalty', { date: T, rate: 10 }); assert.match(x.msg, /위약금 1[78],\d{3}원/); assert.equal((await run('rcontract', a, 'rentPenalty', { date: T, rate: 10 }))._status, 400);
});
test('accounting: budget stop, statement header, automatic drafts', async () => {
  await add('budget', { year: +T.slice(0, 4), account: A[812], amount: 1000 }); await set('accounting', { budgetOver: '막기', firstYear: +T.slice(0, 4) - 4, fixedDraft: true, autoLimit: 500, baseYear: +T.slice(0, 4) - 1 });
  const j = await add('journal', { date: T, kind: '일반', note: 'b', lines: [{ account: A[812], debit: 1500 }, { account: A[103], credit: 1500 }] }); assert.match((await run('journal', j.id, 'journalConfirm')).error, /예산을 500원/); await set('accounting', { budgetOver: '경고만' }); assert.ok((await ok('journal', j.id, 'journalConfirm')).warn.length);
  const r = await c.ok('r/is'); assert.deepEqual([r.p.from.slice(0, 4), r.p.to], [String(+T.slice(0, 4) - 1), `${+T.slice(0, 4) - 1}-12-31`]); assert.match(r.sub, /제 4기 · 주주총회 승인 전/); await add('meeting', { date: T, kind: '정기주총', name: '결산' }).then(m => ok('meeting', m.id, '>개최')); assert.equal((await c.ok('r/is')).sub, '제 4기');
  await add('fixedcost', { name: '임차료', account: A[819], amount: 5000, day: 1 }); daily(); daily(); assert.equal((await rows('journal')).filter(x => x.source === '고정비' && x.status === '임시').length, 1);
  await add('rule', { keyword: '택시', name: '택시', account: A[812], auto: true }); for (const out of [400, 900]) await add('stmt', { date: T, source: '카드', name: '택시', out }); assert.match((await c.ok('cmd/stmtAuto', {})).msg, /반영 1건, 계정 제안 1건/);
});
test('approval recall after the first signature, numbers for outside papers, reminders and contact clean-up', async () => {
  const e2 = await add('employee', { code: '7', name: '박결재', joined: T, kind: '정규직' }), f = (await rows('form'))[0].id, d = await c.ok('cmd/docSubmit', { form: f, name: 'R', steps: [{ emp: me, kind: '결재' }, { emp: e2.id, kind: '결재' }], leaveKind: '연차', from: T, to: T, amount: 1 }); await c.ok('cmd/docAct', { id: d.id, act: '승인' }); assert.equal((await c('cmd/docAct', { id: d.id, act: '회수' }))._status, 400); await set('approval', { recallAny: true, alias: '정책' }); await c.ok('cmd/docAct', { id: d.id, act: '회수' });
  const x = await add('extdoc', { date: T, kind: '발송', org: 'o', name: 'n' }); assert.equal((await get('extdoc', x.id)).no, `정책 제${T.slice(0, 4)}-001호`);
  await add('task', { name: '내일까지', assignee: me, due: addDays(T, 1) }); const l = await add('lead', { name: '떠난곳', person: '홍', tel: '1' }); await ok('lead', l.id, '>이탈'); await set('sales', { leadKeep: 30 }); s.db.prepare("UPDATE records SET updated='2020-01-01T00:00:00.000Z' WHERE id=?").run(l.id); s.db.cache?.clear(); daily(); assert.equal((await get('lead', l.id)).tel, undefined); assert.ok((await c.ok('me')).notifs.some(n => /마감: 내일까지/.test(n.text)));
});
