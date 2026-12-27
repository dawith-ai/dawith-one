// Somebody leaves the company: the account closes after the last day, and what waited for them can go on.
import test, { mock } from 'node:test'; import assert from 'node:assert/strict'; import { start } from './util.mjs'; import { tick } from '../server/jobs.mjs'; import { today, addDays } from '../server/db.mjs';
const PW = 'leave-Passw0rd!x';
async function world(t) {
  const X = await start(false); t.after(X.stop); const a = X.client(); await a.ok('register', { name: '퇴사상사', person: '김대표', email: 'a@example.com', password: PW }); const P = { X, a, boss: (await a.ok('me')).user.emp };
  for (const [k, name] of [['k', '권팀장'], ['e', '박직원'], ['n', '남팀장']]) { const emp = (await a.ok('e/employee', { code: k, name, joined: '2024-01-02', baseSalary: 3000000 })).id; await a.ok('users', { name, emp, email: k + '@example.com', password: PW, active: true, perms: {} }); const x = P[k] = X.client(); await x.ok('login', { email: k + '@example.com', password: PW }); x.emp = emp; }
  P.form = (await a.ok('e/form')).rows.find(f => !f.effect || f.effect === '없음').id; P.draft = (steps, b = {}) => P.e('cmd/docSubmit', { form: P.form, name: '품의', steps: steps.map(emp => ({ emp })), ...b }); P.doc = async id => Object.values(await a.ok('docs')).find(d => d.id === id); P.sign = id => X.client()('login', { email: id + '@example.com', password: PW });
  P.go = async (date, who = P.k) => a.ok(`do/order2/${(await a.ok('e/order2', { date, employee: who.emp, kind: '퇴사' })).id}/hrOrderApply`, {}); P.bell = async p => (await p.ok('me')).notifs.map(n => n.text); return P;
}
test('an account closes once the last day has passed, not before, and what is left behind is told', async t => {
  mock.timers.enable({ apis: ['Date'], now: Date.parse('2027-03-03T01:00:00Z') }); t.after(() => mock.timers.reset()); const W = await world(t), { a, k, e, X } = W, last = addDays(today(), 2);
  await e.ok('cmd/docSubmit', { form: W.form, name: '품의', steps: [{ emp: k.emp }] }); await a.ok('e/task', { name: '남은 일', assignee: k.emp, priority: '보통' });
  await W.go(last); assert.equal((await a.ok('e/employee/' + k.emp)).status, '재직'); for (const d of [0, 1, 2]) { mock.timers.setTime(Date.parse(addDays('2027-03-03', d) + 'T01:00:00Z')); tick(X.db); assert.equal((await W.sign('k'))._status, 200); }
  mock.timers.setTime(Date.parse('2027-03-06T01:00:00Z')); tick(X.db); assert.equal((await W.sign('k'))._status, 401); assert.equal((await k('me'))._status, 401); await a.ok('login', { email: 'a@example.com', password: PW }); assert.equal((await a.ok('e/employee/' + k.emp)).status, '퇴사');
  const L = (await W.bell(a)).filter(x => x.startsWith('퇴사 권팀장')); assert.equal(L.length, 1); assert.match(L[0], /계정을 껐습니다.*결재할 문서 1건, 끝나지 않은 업무 1건/);
  // Switched on again by hand, it stays on.
  const u = Object.values(await a.ok('users')).find(x => x.email === 'k@example.com'); await a.ok('users', { ...u, active: true }); mock.timers.setTime(Date.parse('2027-03-08T01:00:00Z')); tick(X.db); assert.equal((await W.sign('k'))._status, 200);
});
test('an administrator is never locked out, and the rule can be switched off', async t => {
  const W = await world(t), { a, n } = W, y = addDays(today(), -1); await a.ok('e/employee/' + W.boss, { left: y }); assert.equal((await W.sign('a'))._status, 200); assert.ok((await W.bell(a)).some(x => /전체 관리자라 계정을 끄지 않았습니다/.test(x)));
  await a.ok('e/employee/' + W.k.emp, { left: y }); assert.equal((await W.k('me'))._status, 401); await a.ok('policy', { module: 'hr', values: { leaverOff: false } }); await a.ok('e/employee/' + n.emp, { left: y }); assert.equal((await n('me'))._status, 200);
});
test('a document waiting for somebody who left goes on', async t => {
  const W = await world(t), { a, e, k, n } = W, one = await W.draft([n.emp, k.emp]), two = await W.draft([n.emp, k.emp]), three = await W.draft([n.emp, k.emp]); assert.equal(one._status, 200);
  await n.ok('cmd/docAct', { ids: [one.id, two.id], act: '승인' }); assert.equal((await e('cmd/docAct', { ids: [two.id], act: '회수' }))._status, 400); await a.ok('e/employee/' + k.emp, { left: addDays(today(), -1) });
  assert.match((await W.draft([k.emp])).error, /퇴사했습니다/); const swap = (p, to, id = one.id) => p('cmd/docAct', { ids: [id], act: '결재자 변경', to });
  assert.equal((await swap(e, n.emp))._status, 403); for (const bad of [k.emp, e.emp, n.emp]) assert.equal((await swap(a, bad))._status, 400);
  assert.equal((await swap(a, W.boss))._status, 200); const d = await W.doc(one.id); assert.deepEqual([d.steps[1].name, d.steps[1].was, d.myTurn], ['김대표', '권팀장', true]); assert.ok((await W.bell(e)).some(x => /권팀장 → 김대표/.test(x)));
  await a.ok('cmd/docAct', { ids: [one.id], act: '승인' }); assert.equal((await W.doc(one.id)).status, '승인'); assert.equal((await swap(a, n.emp))._status, 400);
  await e.ok('cmd/docAct', { ids: [two.id], act: '회수' }); await n.ok('cmd/docAct', { ids: [three.id], act: '승인' }); assert.ok((await W.bell(a)).some(x => x.startsWith('퇴사한 권팀장님의 결재 차례')));
});
test('two people pressing the same button do it once', async t => {
  const { a, k, X } = await world(t), add = async (type, v) => (await a.ok('e/' + type, v)).id, both = async (type, id, name) => (await Promise.all([a, a].map(c => c(`do/${type}/${id}/${name}`, {})))).map(r => r._status).sort();
  const g = await add('gacontract', { name: '임대차', end: '2027-01-31' }); assert.deepEqual(await both('gacontract', g, 'contractRenew'), [200, 400]); assert.equal((await a.ok('e/gacontract/' + g)).end, '2028-01-31');
  const i = await add('item', { code: 'Q1', name: '의자', kind: '제품' }), q = await add('qc', { date: today(), kind: '출하검사', item: i, qty: 10, bad: 2 }); assert.deepEqual(await both('qc', q, 'qcToCar'), [200, 400]); const cars = (await a.ok('e/car')).rows; assert.deepEqual([cars.length, cars[0].qc, cars[0].item], [1, q, i]);
});
