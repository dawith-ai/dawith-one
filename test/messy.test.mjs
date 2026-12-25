// What real files and real working days look like. Every expected amount was worked out by hand.
import test from 'node:test'; import assert from 'node:assert/strict'; import { mock } from 'node:test'; import { start } from './util.mjs'; import { looseDate, looseNumber } from '../shared/loose.mjs'; import { monthHours, wageFrom } from '../shared/tax.mjs';
test('dates and amounts are read the way people write them', () => {
  for (const v of ['2026.1.5', '2026. 1. 5.', '2026/1/5', '2026년 1월 5일', '26.1.5', '46027', '20260105', '2026-01-05 09:30:00', '2026-01-05T00:00:00']) assert.equal(looseDate(v), '2026-01-05', v);
  assert.equal(looseDate('내일'), '내일'); assert.equal(looseDate('99.12.31'), '1999-12-31'); for (const [a, b] of [['₩1,200', '1200'], ['1,200원', '1200'], ['(300)', '-300'], ['-', ''], [' 5 ', '5'], ['12개', '12개']]) assert.equal(looseNumber(a), b);
  assert.deepEqual([40, 52, undefined, 20, 10].map(monthHours), [209, 209, 209, 105, 44]); assert.deepEqual(['2026-12-01', '2026-05-30', '2026-12-31'].map(wageFrom), ['2026-09-02', '2026-02-28', '2026-10-01']);
});
test('files loaded twice, rest-day and night work, part-time pay, leave over two months, severance from the payroll', async t => {
  mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-28T01:00:00Z') }); const T = await start(), c = T.client(); t.after(() => { T.stop(); mock.timers.reset(); });
  await c.ok('register', { name: '현실상사', person: '김대표', email: 'boss@example.com', password: 'sim-Passw0rd!x' }); const rows = async k => (await c.ok('e/' + k)).rows, group = (await rows('workgroup'))[0].id;
  // files
  await c.ok('e/bankacct', { name: '주거래', bank: '가상', number: '1' }); const L = [['한빛', '₩1,100,000', ''], ['커피', '', '4,500'], ['커피', '', '4,500']].map(([name, i, o]) => ({ date: '2026.12.1', source: '은행', bank: ' 주거래 ', name, in: i, out: o }));
  await c.ok('import/stmt', { rows: L }); assert.equal((await rows('stmt')).length, 3, 'two equal lines in one file are two payments'); const again = await c.ok('import/stmt', { rows: [...L, { ...L[1], date: '2026.12.2' }] }); assert.match(again.msg, /1건을 가져왔습니다. 이미 있는 3건/); assert.equal((await rows('stmt')).length, 4);
  assert.match((await c.ok('import/partner', { rows: [{ name: '한빛상사', bizno: '124-81-00998' }, { name: '한빛 상사', bizno: '1248100998' }, { name: '한빛상사', bizno: '220-81-62517' }] })).msg, /2건을 .*이미 있는 1건/); assert.match((await c('import/partner', { rows: [{ name: '  ' }] })).error, /거래처명/);
  assert.match(JSON.stringify(await c.ok('e/partner', { name: '한빛', bizno: '1248100998' })), /사업자번호가 같은 거래처/);
  // a wage of 15,000 an hour: 3,135,000 / 209
  const hire = async (code, o = {}) => (await c.ok('e/employee', { code, name: code, joined: '2024-01-02', baseSalary: 3135000, kind: '정규직', group, ...o })).id, day = (employee, date, i, o) => c.ok('e/attend', { employee, date, in: i, out: o, kind: '정상' });
  const night = (await c.ok('e/workgroup', { name: '야간', kind: '교대', in: '22:00', out: '07:00', rest: 60 })).id, sat = await hire('sat'), late = await hire('late'), owl = await hire('owl', { group: night }), half = await hire('half', { weekHours: 20, baseSalary: 1575000 }), long = await hire('long');
  await day(sat, '2026-11-07', '09:00', '18:00'); await day(late, '2026-11-03', '09:00', '23:30'); await day(owl, '2026-11-03', '22:00', '07:00'); await day(half, '2026-11-03', '09:00', '20:00'); await day(long, '2026-11-08', '09:00', '20:00');
  const pay = async () => { await c.ok('cmd/payrollRun', { month: '2026-11' }); return Object.fromEntries((await rows('payslip')).map(p => [p.employee, p.overtime])); }; let P = await pay();
  assert.deepEqual([P[sat], P[late], P[owl], P[half], P[long]], [180000, 135000, 60000, 45000, 240000]); const M = (await c.ok('r/attendMonth?month=2026-11')).tables[0].rows, of = n => M.find(r => r.name === n); assert.equal(of('owl').hours, 8); assert.deepEqual([of('sat').off, of('sat').miss], [1, 21], 'a Saturday does not make up for a weekday');
  await c.ok('policy', { module: 'hr', values: { workPay: '가산 없이 일한 시간만' } }); P = await pay(); assert.deepEqual([P[sat], P[late], P[owl]], [120000, 82500, 0]); await c.ok('policy', { module: 'hr', values: { workPay: '계산하지 않음' } }); P = await pay(); assert.equal(P[sat], 0);
  await c.ok('cmd/payrollRun', { month: '2026-11' }); const paid = await c.ok('cmd/payrollConfirm', { month: '2026-11' }); assert.doesNotMatch(JSON.stringify(paid), /half/, 'a part-timer above the wage floor is not reported');
  // leave from 30 November to 2 December is one day in the first month, two in the next
  const lv = await c.ok('e/leave', { employee: late, kind: '연차', from: '2026-11-30', to: '2026-12-02', days: 3 }); await c.ok(`do/leave/${lv.id}/${encodeURIComponent('>승인')}`, {}); const lr = async m => (await c.ok('r/attendMonth?month=' + m)).tables[0].rows.find(r => r.name === 'late').leave; assert.deepEqual([await lr('2026-11'), await lr('2026-12')], [1, 2]);
  // severance: 2 September to 1 December, only November on the payroll
  const sv = await c.ok('e/severance', { employee: sat, leaveDate: '2026-12-01' }), r = (await rows('severance'))[0]; assert.equal(r.wage3, Math.round(3135000 * 29 / 30 + 3135000 + 3135000 + 3135000 / 31)); assert.equal(r.ordinary, 120000); assert.equal(r.avg, 120000, 'the ordinary daily wage is the floor'); assert.match(JSON.stringify(sv), /2026-09, 2026-10, 2026-12 급여대장이 없어/);
});
