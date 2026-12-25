// Days off: public holidays by rule, the company's own, and everything that counts working days.
import test from 'node:test'; import assert from 'node:assert/strict'; import { mock } from 'node:test'; import { start } from './util.mjs'; import { holidays, nextOpen } from '../shared/holiday.mjs'; import { tick } from '../server/jobs.mjs';
test('public holidays and their substitutes follow the rules', () => {
  const days = y => Object.keys(holidays(y)).sort().map(d => d.slice(5)).join(' ');
  assert.equal(days(2026), '01-01 02-16 02-17 02-18 03-01 03-02 05-01 05-05 05-24 05-25 06-03 06-06 07-17 08-15 08-17 09-24 09-25 09-26 10-03 10-05 10-09 12-25');
  assert.equal(days(2027), '01-01 02-06 02-07 02-08 02-09 03-01 05-01 05-03 05-05 05-13 06-06 07-17 07-19 08-15 08-16 09-14 09-15 09-16 10-03 10-04 10-09 10-11 12-25 12-27');
  assert.ok(holidays(2025)['2025-05-06'] && holidays(2028)['2028-10-05'], 'two holidays on one day give one more'); assert.equal(nextOpen('2027-01-10'), '2027-01-11'); assert.equal(nextOpen('2026-12-25'), '2026-12-28');
});
test('the turn of the year: leave, attendance, tax dates, wage floor, old rates, closing a closed year', async t => {
  mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-21T01:00:00Z') }); const T = await start(), c = T.client(); t.after(() => { T.stop(); mock.timers.reset(); });
  await c.ok('register', { name: '새해상사', person: '김대표', email: 'boss@example.com', password: 'sim-Passw0rd!x' }); const me = await c.ok('me'), rows = async k => (await c.ok('e/' + k)).rows, form = (await rows('form')).find(f => f.effect === '휴가 등록').id;
  await c.ok('policy', { module: 'approval', values: { selfApprove: true } }); await c.ok('e/employee/' + me.user.emp, { joined: '2020-01-01', baseSalary: 3000000 });
  const ask = async (from, to) => { const d = await c('cmd/docSubmit', { form, name: '휴가', leaveKind: '연차', from, to, steps: [{ emp: me.user.emp, kind: '결재' }] }); if (d._status !== 200) return d.error; await c.ok('cmd/docAct', { id: d.id, act: '승인' }); return (await rows('leave')).find(l => l.from === from).days; };
  assert.equal(await ask('2026-12-24', '2027-01-04'), 6, 'Christmas and New Year are not taken from the leave'); assert.match(await ask('2027-02-06', '2027-02-09'), /쉬는 날/);
  await c.ok('e/holiday', { date: '2027-03-02', end: '2027-03-03', name: '창립기념일', kind: '쉬는 날' }); await c.ok('e/holiday', { date: '2027-03-01', name: '삼일절 근무', kind: '정상 근무' }); assert.equal(await ask('2027-03-01', '2027-03-05'), 3); assert.equal((await c.ok('me')).rest.length, 2);
  assert.equal((await rows('minwage')).find(w => w.year === 2027).hourly, 10700);
  const s = await c.ok('e/trade', { date: '2026-12-22', side: '매출', vatType: '면세', partner: (await c.ok('e/partner', { name: '고객', kind: '매출처' })).id, name: '용역', supply: 100000, tax: 0, pay: '외상' }); assert.ok(s.id);
  mock.timers.setTime(Date.parse('2027-01-04T01:00:00Z')); await c('login', { email: 'boss@example.com', password: 'sim-Passw0rd!x' });
  const cal = (await c.ok('r/taxCal')).tables[0].rows; assert.equal(cal.find(r => r.name === '원천세 2026-12')?.due, '2027-01-11', 'December is due in January, and moves off a Sunday');
  assert.equal((await c.ok('r/attendMonth?month=2026-12')).tables[0].rows[0].wd, 22);
  await c.ok('cmd/payrollRun', { month: '2026-12' }); await c.ok('cmd/payrollConfirm', { month: '2026-12' }); const p = await c.ok('cmd/payrollRun', { month: '2027-01' }); assert.match(JSON.stringify(p), /2027년 4대보험 요율이 없어 2026년/);
  tick(T.db); assert.ok((await c.ok('me')).notifs.some(n => /4대보험 요율/.test(n.text)));
  await c.ok('cmd/closeMonth', { month: '2026-12', closed: true }); await c.ok('cmd/closeYear', { year: 2026 }); assert.ok((await c('e/trade', { date: '2026-12-31', side: '매출', vatType: '면세', partner: (await rows('partner'))[0].id, name: '늦음', supply: 1, tax: 0, pay: '외상' })).error, 'the month itself stays closed');
  await c.ok('policy', { module: 'hr', values: { restDays: '월요일' } }); assert.equal(await ask('2027-01-30', '2027-02-02'), 3, 'a shop closed on Mondays'); await c.ok('policy', { module: 'hr', values: { restDays: '토,일' } });
  await c.ok('policy', { module: 'hr', values: { holidayOff: false } }); assert.equal((await c.ok('r/attendMonth?month=2026-12')).tables[0].rows[0].wd, 23);
});
