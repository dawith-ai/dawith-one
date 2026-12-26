import test from 'node:test'; import assert from 'node:assert/strict'; import { start } from './util.mjs';
import { cho, hit } from '../shared/cho.mjs'; import { readXlsx, writeXlsx } from '../shared/xlsx.mjs'; import { step, presets } from '../shared/period.mjs';
test('initial consonant search, xlsx round trip and period steps', async () => {
  assert.equal(cho('가온상사'), 'ㄱㅇㅅㅅ'); assert.ok(hit('가온 상사', 'ㄱㅇㅅ') && hit('가온 상사', '온상') && !hit('나무', 'ㄱ'));
  const rows = [['이름', '금액'], ['=1+1 "따옴표" <&>', 1234.5], ['둘째\n줄', -3]]; assert.deepEqual(await readXlsx(writeXlsx(rows)), rows.map(r => r.map(String)));
  assert.deepEqual(step({ from: '2026-01-01', to: '2026-03-31' }, -1), { from: '2025-10-01', to: '2025-12-31' }); assert.deepEqual(step({ from: '2026-03-01', to: '2026-03-12' }, -1), { from: '2026-02-01', to: '2026-02-28' });
  assert.deepEqual(step({ month: '2026-01' }, -1), { month: '2025-12' }); assert.deepEqual(step({ year: '2026', quarter: '4' }, 1), { year: '2027', quarter: '1' }); assert.deepEqual(step({ to: '2026-02-28' }, 1), { to: '2026-03-31' });
  assert.deepEqual(presets('2026-12-24', ['from', 'to']).find(x => x[0] === '이번 분기')[1], { from: '2026-10-01', to: '2026-12-31' });
});
test('business sites split the books and add up to the whole', async () => {
  const s = await start(true); try {
    const all = s.client(); await all.ok('demo', {}); const kpi = async (c, n = 'bs', q = '') => (await c.ok('r/' + n + q)).kpis.map(k => k.value), before = await kpi(all);
    const { id } = await all.ok('e/corp', { name: '부산지점', kind: '지점' }), sub = await all.ok('e/corp', { name: '자회사', kind: '종속회사' });
    const me = await all.ok('me'); assert.deepEqual(me.sites, [{ id, name: '부산지점' }]);
    const partner = (await all.ok('e/partner')).rows[0].id, trade = { date: me.today, side: '매출', vatType: '과세', partner, name: '지점 매출', supply: 1000000, tax: 100000, pay: '외상' };
    assert.match((await all('e/trade', { ...trade, corp: sub.id })).error, /목록에서/);
    const { id: tid } = await all.ok('e/trade', { ...trade, corp: id }); assert.equal((await all.ok('e/trade/' + tid)).corp, id);
    const as = async corp => { const c = s.client({ 'x-corp': corp }); await c.ok('demo', {}); return c; }, br = await as(id), hq = await as('main');
    assert.deepEqual((await br.ok('e/trade')).rows.map(r => r.id), [tid]); assert.ok(!(await hq.ok('e/trade')).rows.some(r => r.id === tid));
    assert.ok(!JSON.stringify(await br.ok('r/salesCoach')).includes('단계인데 견적서가 없습니다'), 'a quote of the head office is known to a branch'); const [w, b, h] = [await kpi(all), await kpi(br), await kpi(hq)]; assert.deepEqual(h, before); w.forEach((v, i) => assert.equal(v, b[i] + h[i], `kpi ${i}`));
    assert.match((await all('cmd/depreciate', { month: me.today.slice(0, 7) })).error, /사업자를 고른/); assert.match((await s.client({ 'x-corp': sub.id })('demo', {}), await (async () => { const c = s.client({ 'x-corp': sub.id }); await c.ok('demo', {}); return c('e/trade'); })()).error, /다시 고르세요/);
    const { id: t2 } = await br.ok('e/trade', { ...trade, name: '머리말로 지정' }); assert.equal((await br.ok('e/trade/' + t2)).corp, id);
  } finally { s.stop(); }
});
test('comparative statements and department filter', async () => {
  const s = await start(true); try {
    const c = s.client(); await c.ok('demo', {}); const t = (await c.ok('me')).today, now = +t.slice(0, 4) * 4 + Math.ceil(+t.slice(5, 7) / 3) - 1, Q = n => { const y = Math.floor(n / 4), k = n % 4; return `from=${y}-${['01', '04', '07', '10'][k]}-01&to=${y}-${['03-31', '06-30', '09-30', '12-31'][k]}`; }, q = Q(now - 1), a = await c.ok('r/is?' + q), prev = await c.ok(`r/is?${Q(now - 2)}`), x = await c.ok(`r/is?${q}&cmp=${encodeURIComponent('직전 기간')}`), T = x.tables[0].rows;
    for (const r of a.tables[0].rows) assert.ok(T.some(z => z.name === r.name && (z.amt || 0) === (r.amt || 0))); for (const r of prev.tables[0].rows) assert.ok(T.some(z => z.name === r.name && (z.prev || 0) === (r.amt || 0)), r.name);
    const dept = (await c.ok('e/dept')).rows[0].id, f = await c.ok(`r/is?${q}&dept=${dept}`); assert.notDeepEqual(f.tables, a.tables); assert.deepEqual((await c.ok('r/is?' + q)).tables, a.tables);
  } finally { s.stop(); }
});
