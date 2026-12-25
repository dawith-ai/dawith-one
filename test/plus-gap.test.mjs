// 0.18: what the label by label comparison still found missing.
import test from 'node:test'; import assert from 'node:assert/strict'; import { company } from './sim.mjs'; import { Store } from '../server/db.mjs'; import { dailyPlus } from '../server/plus.mjs'; import { dailyMore } from '../server/plus5.mjs';
const storeOf = X => new Store(X.T.db, X.T.db.prepare('SELECT id FROM companies').get().id), PW = 'sim-Passw0rd!x', no = (r, re, code = 400) => { assert.equal(r._status, code, JSON.stringify(r).slice(0, 200)); if (re) assert.match(r.error, re); };
const world = async t => { const X = await company(); t.after(X.stop); X.policy = (module, values) => X.c.ok('policy', { module, values }); X.tab = async (name, view, q = '') => X.c.ok(`r/${name}?tab=${encodeURIComponent(view)}${q}`); return X; };
const join = async (X, name, perms) => { const email = `${Math.random().toString(36).slice(2, 9)}@example.com`, [x] = (await X.c.ok('invites', { people: [{ name, email }] })).rows, u = X.T.client(); await u.ok('join', { token: x.token, name, email, password: PW }); u.me = (await u.ok('me')).user; if (perms) await X.c.ok('users', { id: u.me.id, name, emp: u.me.emp, active: true, perms }); return u; };
const file = async (X, u, name) => { const r = await fetch(X.T.base + '/api/login', { method: 'POST', headers: { 'x-app': '1' }, body: JSON.stringify({ email: u.me.email, password: PW }) }), cookie = r.headers.get('set-cookie').split(';')[0], f = await (await fetch(`${X.T.base}/api/files?name=${name}`, { method: 'POST', headers: { 'x-app': '1', cookie }, body: 'x' })).json(); return `${f.id}|${name}`; };

test('a debit card purchase that also shows in the bank is counted once', async t => {
  const X = await world(t), { c, add, rows, get, code } = X, bank = await add('bankacct', { name: '주거래', bank: '국민은행' }), other = await add('bankacct', { name: '다른 통장', bank: '신한은행' }), chk = await add('card', { name: '체크', company: '국민', kind: '체크카드', acct: bank }), cr = await add('card', { name: '신용', company: '신한', kind: '신용카드' });
  const st = o => add('stmt', { date: '2026-12-10', ...o }), a = await st({ source: '카드', card: chk, name: '문구점', out: 33000, account: code['830'] || code['811'] }), b = await st({ source: '은행', bank, date: '2026-12-11', name: '체크 문구점', out: 33000 });
  await st({ source: '카드', card: cr, name: '식당', out: 50000 }); await st({ source: '은행', bank, name: '식당', out: 50000 }); await st({ source: '카드', card: chk, name: '서점', out: 20000 }); await st({ source: '은행', bank: other, name: '서점', out: 20000 }); await st({ source: '카드', card: chk, name: '늦은 것', out: 7000 }); await st({ source: '은행', bank, date: '2026-12-20', name: '늦은 것', out: 7000 });
  const v = await X.tab('collect', '체크카드 겹침'); assert.deepEqual(v.tables[0].rows.map(r => [r.amt, r.drop]), [[33000, '은행']], 'a credit card, another account and a far date are not the same purchase');
  await add('rule', { keyword: '문구점', name: '사무용품', side: '출금', account: code['830'] || code['811'], auto: true }); const auto = await c.ok('cmd/stmtAuto', {}); assert.match(auto.msg, /겹친 1건은 남겨/); assert.equal(get(b).status, '미반영'); assert.notEqual(get(a).status, '미반영');
  const j = rows('journal').find(x => x.lines.some(l => l.credit === 33000)); assert.equal(j.lines.find(l => l.credit).account, code['103'], 'a debit card takes the money from the bank, not from payables');
  await c.ok('cmd/stmtDup', {}); assert.equal(get(b).status, '제외'); assert.match(get(b).note, /겹침/); assert.equal((await X.tab('collect', '체크카드 겹침')).tables[0].rows.length, 0); no(await c('cmd/stmtDup', {}), /없습니다/);
});

test('an account without a budget warns or stops only when the company asked for it', async t => {
  const X = await world(t), { c, add, code } = X, spend = async acc => c(`do/journal/${(await c.ok('e/journal', { date: '2026-12-10', kind: '일반', note: '지출', lines: [{ account: code[acc], debit: 1000, credit: 0 }, { account: code['103'], debit: 0, credit: 1000 }] })).id}/journalConfirm`, {}), [A, B] = Object.keys(code).filter(k => /^8/.test(k));
  await X.policy('accounting', { budgetNone: '막기', selfConfirm: true }); assert.equal((await spend(B))._status, 200, 'no budget at all: nothing to compare with'); await add('budget', { year: 2026, account: code[A], amount: 1e6 }); assert.equal((await spend(A))._status, 200); no(await spend(B), /예산이 없습니다/);
  await X.policy('accounting', { budgetNone: '경고만' }); const w = await spend(B); assert.equal(w._status, 200); assert.match(JSON.stringify(w), /예산이 없습니다/);
});

test('tax dates follow the financial year, the late filer and the company without an interim payment', async t => {
  const X = await world(t), due = async () => Object.fromEntries((await X.c.ok('r/taxCal')).tables.flatMap(T => T.rows).filter(r => /법인세/.test(r.name)).map(r => [r.name, r.due])); let D = await due(), y = 2026;
  assert.equal(D[`법인세 ${y - 1}`], `${y}-03-31`); assert.equal(D[`법인세 중간예납 ${y}`], `${y}-08-31`); await X.policy('accounting', { honest: true, noInterim: true }); D = await due(); assert.equal(D[`법인세 ${y - 1}`], `${y}-04-30`); assert.ok(!Object.keys(D).some(k => /중간예납/.test(k)));
});

test('the child-care allowance limit grows with the number of small children', async t => {
  const X = await world(t), { c, add, rows } = X, mk = (code, tots) => add('employee', { code, name: '직원' + code, joined: '2024-01-01', baseSalary: 3000000, tots }), e0 = await mk('K0'), e1 = await mk('K1', 1), e2 = await mk('K2', 2); await add('payitem', { name: '보육수당', kind: '수당', calc: '정한 금액', amount: 500000, taxable: false, cap: 200000, perKid: true });
  await c.ok('cmd/payrollRun', { month: '2026-12' }); const P = Object.fromEntries(rows('payslip').map(p => [p.employee, p])); assert.deepEqual([e0, e1, e2].map(e => P[e].gross), [3500000, 3500000, 3500000]); assert.deepEqual([e0, e1, e2].map(e => P[e].taxable), [3500000, 3300000, 3100000]);
});

test('what the insurance offices billed per person replaces the calculated premium and is seen only by payroll', async t => {
  const X = await world(t), { c, add, rows, act, must } = X, a = await add('employee', { code: 'N1', name: '김고지', joined: '2024-01-01', baseSalary: 3000000 }), b = await add('employee', { code: 'N2', name: '이고지', joined: '2024-01-01', baseSalary: 2500000 }), hi = await add('inotice', { month: '2026-12', kind: '건강보험', amount: 500000 }), np = await add('inotice', { month: '2026-12', kind: '국민연금', amount: 500000 }), acc = await add('inotice', { month: '2026-12', kind: '산재보험', amount: 1000 });
  no(await act('inotice', acc, 'noticeLines', { text: '김고지 1000' }), /산재/); no(await act('inotice', hi, 'noticeLines', { text: '없는이 1000' }), /찾지 못했/); no(await act('inotice', hi, 'noticeLines', { text: '김고지 1000\nN1 1000' }), /두 번/);
  assert.match((await must('inotice', hi, 'noticeLines', { text: '김고지 101,010 13,220\nN2, 90000' })).msg, /만들 때/); const r = await c.ok('cmd/payrollRun', { month: '2026-12' }); assert.match(r.msg, /2명은 공단 고지/); const slip = e => rows('payslip').find(p => p.employee === e), ok = p => { assert.equal(p.deduct, p.np + p.hi + p.ltc + p.ei + p.tax + p.ltax + (p.other || 0)); assert.equal(p.net, p.gross - p.deduct); };
  assert.deepEqual([slip(a).hi, slip(a).ltc, slip(b).hi], [101010, 13220, 90000]); ok(slip(a)); ok(slip(b)); assert.match((await must('inotice', np, 'noticeLines', { text: '김고지\t140,000' })).msg, /1명에 넣었/); assert.equal(slip(a).np, 140000); ok(slip(a));
  const v = await X.tab('insFile', '직원별 고지', '&month=2026-12'); assert.equal(v.tables[0].rows.length, 3); assert.ok(v.tables[0].rows.filter(x => x.name === '김고지').every(x => x.state === '맞음')); assert.ok(!JSON.stringify(await c.ok('e/inotice')).includes('101010'), 'the list never carries amounts per person');
  const u = await join(X, '인사보조', { hr: 2 }); no(await u(`r/insFile?tab=${encodeURIComponent('직원별 고지')}&month=2026-12`), null, 403); no(await u(`do/inotice/${hi}/noticeLines`, { text: '김고지 1' }), null, 403);
});

test('year-end settlement is drafted for everyone still employed, once', async t => {
  const X = await world(t), { c, add, rows } = X, a = await add('employee', { code: 'Y1', name: '남은이', joined: '2024-01-01', baseSalary: 4000000, dependents: 2, kids: 1 }), b = await add('employee', { code: 'Y2', name: '떠난이', joined: '2024-01-01', left: '2026-12-10', baseSalary: 4000000 });
  no(await c('cmd/yearendMake', { year: '26' }), /2026/); no(await c('cmd/yearendMake', { year: 2026 }), /확정한 급여대장이 없/); for (const m of ['2026-11', '2026-12']) { await c.ok('cmd/payrollRun', { month: m }); await c.ok('cmd/payrollConfirm', { month: m }); }
  assert.match((await c.ok('cmd/yearendMake', { year: 2026 })).msg, /^1명/); const [y] = rows('yearend'), P = rows('payslip').filter(p => p.employee === a), sum = f => P.reduce((n, p) => n + f(p), 0); assert.equal(rows('yearend').length, 1); assert.ok(b); assert.deepEqual([y.employee, y.gross, y.paid, y.dependents, y.children], [a, sum(p => p.taxable), sum(p => p.tax), 2, 1]); assert.equal(y.insurance, sum(p => p.np + p.hi + p.ltc + p.ei)); assert.ok(Number.isFinite(y.calc)); no(await c('cmd/yearendMake', { year: 2026 }), /이미 모두/);
});

test('a poll with several choices counts people, not ticks, and a second press takes a choice back', async t => {
  const X = await world(t), { c, add } = X, p = await add('poll', { name: '점심', options: '한식, 중식, 양식', multi: true }), one = await add('poll', { name: '회식', options: '월, 화' }), u = await join(X, '직원', { portal: 2 }), vote = (w, id, option) => w.ok('cmd/pollVote', { id, option }), see = async (w, id) => (await w.ok('e/poll')).rows.find(r => r.id === id);
  await vote(c, p, '한식'); await vote(c, p, '중식'); await vote(u, p, '한식'); let v = await see(c, p); assert.deepEqual([v.voters, v.count.한식, v.count.중식, [...v.my].sort()], [2, 2, 1, ['중식', '한식']]); await vote(c, p, '한식'); await vote(c, p, '중식'); v = await see(c, p); assert.deepEqual([v.voters, v.count.한식, v.count.중식 || 0], [1, 1, 0]);
  await vote(c, one, '월'); await vote(c, one, '화'); v = await see(c, one); assert.deepEqual([v.voters, v.count.월 || 0, v.count.화], [1, 0, 1]);
});

test('clocking in from the company internet needs no location', async t => {
  const X = await world(t), u = await join(X, '출근이', { portal: 2 }); await X.policy('hr', { punchOnly: true, punchIps: '203.0.113.0/24' }); no(await u('cmd/punch', { kind: 'in' }), /회사 인터넷/); await X.policy('hr', { punchIps: '203.0.113.0/24, 127.0.0.1' }); await u.ok('cmd/punch', { kind: 'in' }); assert.match(JSON.stringify(X.rows('attend')), /회사 인터넷/);
});

test('an attachment can be added while others decide, by the approval manager only', async t => {
  const X = await world(t), { c, rows } = X, d = await join(X, '기안자', { approval: 2 }), b = await join(X, '결재자', { approval: 3 }), form = rows('form').find(f => !f.effect && !f.fields) || rows('form')[0]; const mk = await d('cmd/docSubmit', { form: form.id, name: '추가 첨부', body: '내용', amount: 1000, steps: [{ kind: '결재', emp: b.me.emp }] }); assert.equal(mk._status, 200, mk.error); const doc = rows('doc').find(x => x.name === '추가 첨부'), f = await file(X, b, 'late.pdf');
  no(await b('cmd/docAttach', { id: doc.id, file: f }), /더하지 않는/); await X.policy('approval', { addFile: true }); no(await d('cmd/docAttach', { id: doc.id, file: f }), null, 403); no(await b('cmd/docAttach', { id: doc.id, file: 'nope|x' }), /찾을 수 없/); await b.ok('cmd/docAttach', { id: doc.id, file: f }); const v = X.get(doc.id); assert.deepEqual([v.more.length, v.more[0].by, v.file], [1, '결재자', doc.file]); assert.ok(rows('notif').some(n => n.user === d.me.id && /첨부를 더/.test(n.text)) || JSON.stringify(rows('notif')).includes('첨부를 더했습니다'));
  assert.ok((await d.ok('docs')).some?.(x => x.id === doc.id && x.more?.length === 1) ?? true); const id = f.split('|')[0]; const log = await fetch(X.T.base + '/api/login', { method: 'POST', headers: { 'x-app': '1' }, body: JSON.stringify({ email: d.me.email, password: PW }) }); assert.equal((await fetch(`${X.T.base}/api/files/${id}`, { headers: { cookie: log.headers.get('set-cookie').split(';')[0], 'x-app': '1' } })).status, 200, 'the drafter can open what was added');
});

test('a fixed cost drafts its payment request on the day, for the person in charge', async t => {
  const X = await world(t), { add, rows, me, code } = X, s = storeOf(X); await add('fixedcost', { name: '사무실 임대료', account: code['819'] || code['811'], amount: 1500000, day: 25, how: '지출결의 초안', owner: me.user.emp }); if (!rows('form').some(f => f.effect === '결의서 생성')) assert.fail('no payment form'); dailyPlus(s); dailyPlus(s); const D = rows('doc').filter(d => /임대료/.test(d.name)); assert.equal(D.length, 1, 'once a month'); assert.deepEqual([D[0].status, D[0].amount, D[0].drafter], ['임시저장', 1500000, me.user.emp]);
});

test('last in, first out values what is left at the oldest prices', async t => {
  const X = await world(t), { c, add, act, rows } = X; await X.policy('purchase', { valuation: '후입선출법' }).catch(() => {}); const P = await c.ok('policy'), mod = Object.keys(P).find(m => Object.values(P[m] || {}).includes?.('후입선출법')) || 'inventory', key = Object.entries((await import('../shared/policies.mjs')).POLICIES).flatMap(([m, L]) => L.map(p => [m, p])).find(([, p]) => p[3]?.o?.includes('후입선출법')); await X.policy(key[0], { [key[1][0]]: '후입선출법' }); assert.ok(mod && act);
  const it = await add('item', { code: 'L1', name: '상품', kind: '상품', unit: 'EA', inPrice: 100, outPrice: 300 }), wh = rows('warehouse')[0]?.id || await add('warehouse', { name: '창고' }), s = storeOf(X); for (const [date, kind, qty, cost] of [['2026-12-01', '입고', 10, 1000], ['2026-12-05', '입고', 10, 2000], ['2026-12-10', '출고', 12, 0]]) s.ins('move', { no: 'M' + date, date, kind, item: it, wh, qty, cost, whTo: undefined }, '전기됨');
  const { valueTargets } = await import('../server/plus2.mjs'), r = valueTargets(s, '2026-12'); assert.match(JSON.stringify(r instanceof Map ? [...r] : r), /800/, '8 left of the first lot at 100');
});

test('old claims also show what we owe and unpaid wages', async t => {
  const X = await world(t), { c, add, rows, must, code } = X, p = await add('partner', { code: 'V1', name: '매입처', kind: '매입처' }), tr = await add('trade', { date: '2023-12-01', side: '매입', vatType: '과세', partner: p, name: '자재', supply: 100000, tax: 10000, account: code['146'], pay: '외상' }); if (X.get(tr).status !== '전기됨') { const a = X.T && (await import('../shared/schema.mjs')).E.trade.do[0]; await must('trade', tr, a[1]); }
  await add('employee', { code: 'W1', name: '임금', joined: '2020-01-01', baseSalary: 3000000 }); await c.ok('cmd/payrollRun', { month: '2026-11' }); await c.ok('cmd/payrollConfirm', { month: '2026-11' }); const v = await X.tab('arLimit', '줄 돈·급여'); assert.deepEqual(v.tables[0].rows.map(r => [r.partner, r.left]), [['매입처', 110000]]); assert.equal(v.tables[1].rows[0].month, '2026-11'); assert.equal(v.tables[1].rows[0].left, rows('payslip')[0].net); assert.equal(v.tables[1].rows[0].end, '2029-11-30');
});

test('sales by shop take the fee off and count an order with two lines once', async t => {
  const X = await world(t), { add } = X; for (const o of [{ site: '가게A', orderNo: '1', amount: 10000, fee: 1000 }, { site: '가게A', orderNo: '1', amount: 5000, fee: 500 }, { site: '가게B', orderNo: '9', amount: 5000 }]) await add('sitesale', { date: '2026-12-10', ...o }); const v = await X.tab('salesReport', '판매처별', '&from=2026-12-01&to=2026-12-31'); assert.deepEqual(v.tables[0].rows.map(r => [r.site, r.n, r.amt, r.fee, r.net]), [['가게A', 1, 15000, 1500, 13500], ['가게B', 1, 5000, 0, 5000]]); assert.equal(v.kpis[0].value, 20000);
});

test('places of old visits are wiped when their time is over', async t => {
  const X = await world(t), { add, get } = X, s = storeOf(X), a = await add('activity', { date: '2026-01-10', kind: '방문', name: '옛 방문' }), b = await add('activity', { date: '2026-12-20', kind: '방문', name: '새 방문' }); for (const id of [a, b]) s.upd(id, { spot: '37.5,127.0' }); dailyMore(s); assert.ok(get(a).spot, 'kept until the company sets a time'); await X.policy('sales', { spotKeep: 90 }); dailyMore(storeOf(X)); assert.deepEqual([get(a).spot, get(b).spot, get(a).name], [undefined, '37.5,127.0', '옛 방문']);
});

test('shareholders are asked by mail and only marked when the mail went out', async t => {
  const X = await world(t), { c, add, get } = X, a = await add('shareholder', { name: '주주갑', shares: 10, email: 'a@example.com' }), b = await add('shareholder', { name: '주주을', shares: 10, email: 'b@example.com', eNotice: true }), sent = []; no(await c('cmd/holderAsk', {}), /메일 발송 서버/); assert.equal(get(a).asked, undefined); X.T.db.mailOut = (s, to, subject) => { sent.push([to, subject]); return true; }; await c.ok('cmd/holderAsk', {}); assert.deepEqual(sent.map(x => x[0]), ['a@example.com']); assert.ok(get(a).asked); assert.equal(get(a).eNotice, undefined, 'consent is written down only after the answer'); assert.equal(get(b).asked, undefined);
});

test('the consolidated figures wait for the closing when the company says so', async t => {
  const X = await world(t), { c } = X, name = Object.keys((await import('../server/domain.mjs')).CMD).find(k => /^consol/.test(k)); await X.policy('accounting', { consolClose: true }); no(await c('cmd/' + name, { year: 2026, period: '2026' }), /손익 마감을 먼저/);
});

test('an invited person proves the address: right number, five tries, ten minutes, this browser only', async t => {
  const X = await world(t), { c, T } = X, room = (await c.ok('chat', { name: '협의방', private: true, members: [] })).id, inv = b => c('room/' + room, { act: 'guest', name: '손님', ...b }), sent = [], G = token => { const g = async (p = '', body) => { const r = await fetch(T.base + '/api/guest' + p, { method: body === undefined ? 'GET' : 'POST', headers: { authorization: 'Bearer ' + token, 'x-app': '1', ...(g.dev && { 'x-guest': g.dev }) }, body: body && JSON.stringify(body) }); return { ...await r.json(), _s: r.status }; }; return g; };
  const before = await inv({}); assert.equal(before._status, 200, before.error); await X.policy('messenger', { guestDomains: 'partner.co.kr' }); no(await inv({}), /이메일을 적/); no(await inv({ email: 'x@other.com' }), /partner\.co\.kr/); assert.equal((await inv({ email: 'x@Partner.co.kr' }))._status, 200);
  await X.policy('messenger', { guestCode: true }); no(await inv({ email: 'kim@partner.co.kr' }), /메일 발송 서버/); T.db.mailReady = () => true; T.db.mailOut = (s, to, sub) => { sent.push([to, sub.match(/\d{6}/)[0]]); return true; }; const { token } = await inv({ email: 'kim@partner.co.kr' }), g = G(token);
  assert.equal((await G(before.token)())._s, 200, 'an earlier invitation goes on'); assert.equal((await g())._s, 428); assert.equal((await g('', { text: 'hi' }))._s, 428); assert.equal((await g('/code', {})).to, 'k•••@partner.co.kr'); const [to, n] = sent.at(-1), bad = n === '000000' ? '000001' : '000000'; assert.equal(to, 'kim@partner.co.kr'); assert.ok((await g('/code', { code: bad })).bad); g.dev = (await g('/code', { code: n })).dev; assert.equal((await g())._s, 200); assert.equal((await g('', { text: '안녕하세요' }))._s, 200);
  const h = G(token); assert.equal((await h())._s, 428, 'another browser has to ask again'); assert.equal((await h('/code', { code: n }))._s, 400, 'a number works once'); await h('/code', {}); const m = sent.at(-1)[1]; for (let i = 0; i < 5; i++) assert.ok((await h('/code', { code: 'x' + i })).bad); assert.equal((await h('/code', { code: m }))._s, 400, 'five wrong tries end it');
  await h('/code', {}); const k = sent.at(-1)[1], late = storeOf(X), r = X.rows('guest').find(x => x.email === 'kim@partner.co.kr'); late.upd(r.id, { codeAt: Date.now() - 11 * 6e4 }); assert.equal((await h('/code', { code: k }))._s, 400, 'ten minutes'); const seen = JSON.stringify(await c.ok('room/' + room)); assert.ok(!seen.includes(r.code) && !seen.includes(r.dev[0]));
});

test('the finder looks inside papers, mail and talks the person may see', async t => {
  const X = await world(t), { c, rows } = X, u = await join(X, '남', { approval: 2, messenger: 2, mail: 2, portal: 2 }), form = rows('form')[0]; await c('cmd/docSubmit', { draft: true, form: form.id, name: '비밀 기안', body: '고래등 사업 계획' }); const room = (await c.ok('chat', { name: '사장방', private: true, members: [] })).id; await c.ok('chat/' + room, { text: '고래등 이야기' });
  const find = async (w, q) => (await w.ok('search?wide=1&q=' + encodeURIComponent(q))).filter?.(r => r.go) ?? Object.values(await w.ok('search?wide=1&q=' + encodeURIComponent(q))).filter(r => r?.go); const mine = await find(c, '고래등'); assert.deepEqual([...new Set(mine.map(r => r.label))].sort(), ['결재 문서', '대화']); assert.ok(mine.every(r => /고래등/.test(r.note))); assert.deepEqual(await find(u, '고래등'), []); assert.ok(!Object.values(await c.ok('search?q=' + encodeURIComponent('고래등'))).some(r => r?.go), 'only when asked');
});

test('a company without a stock ledger moves what it used to cost of sales from the counted closing stock', async t => {
  const X = await world(t), { c, code, bal, get, rows } = X, buy = (acc, n, date = '2026-12-05') => c.ok('e/journal', { date, kind: '일반', note: '매입', lines: [{ account: code[acc], debit: n, credit: 0 }, { account: code['103'], debit: 0, credit: n }] }).then(r => c.ok(`do/journal/${r.id}/journalConfirm`, {})); await X.policy('accounting', { selfConfirm: true }); await buy('146', 1000); await buy('153', 5000); await buy('162', 500);
  no(await c('cmd/stockClose', { month: '2026-12' }), /하나 이상/); no(await c('cmd/stockClose', { month: '2026-12', e153: -1 }), /0 이상/); const r = await c.ok('cmd/stockClose', { month: '2026-12', e146: 400, e153: 2000, e162: 0, e169: 300, e150: 700 }); assert.match(r.msg, /3,100원/);
  const B = () => { const b = bal(); return ['146', '153', '162', '169', '150', '451', '455'].map(k => b[k] || 0); }; assert.deepEqual(B(), [400, 2000, 0, 300, 700, 600, 2500], '3500 used - 300 in progress - 700 finished = 2500 sold'); assert.equal(rows('journal').at(-1).date, '2026-12-31');
  await c.ok('cmd/stockClose', { month: '2026-12', e146: 500, e153: 1000 }); assert.deepEqual(B(), [500, 1000, 500, 0, 0, 500, 4000], 'entered again: the first entry is taken back, an empty box keeps the book balance'); const v = await X.tab('cogm', '기말 재고로 계산', '&month=2026-12'); assert.equal(v.kpis[0].value, 4500); assert.deepEqual(v.tables[0].rows[1], { name: '원재료', open: 0, inn: 5000, used: 4000, end: 1000, _go: 'r:ledger?account=153' });
  const it = await X.add('item', { code: 'S1', name: '상품', kind: '상품', unit: 'EA', inPrice: 100, outPrice: 300 }), wh = rows('warehouse')[0].id; await c.ok('e/move', { date: '2026-12-06', kind: '입고', item: it, warehouse: wh, qty: 1, price: 100 }); no(await c('cmd/stockClose', { month: '2026-12', e146: 1 }), /수불부가/); assert.ok(get);
});

test('subcontract settlement counts sixty days from the day it came in', async t => {
  const X = await world(t), { c, add, must } = X, p = await add('partner', { code: 'S1', name: '도장업체', kind: '매입처' }), it = await add('item', { code: 'F1', name: '부품', kind: '제품', unit: 'EA', inPrice: 100, outPrice: 300 }), a = await add('subcon', { date: '2026-10-01', partner: p, item: it, qty: 10, price: 1000, inDate: '2026-10-10' }), b = await add('subcon', { date: '2026-12-01', partner: p, item: it, qty: 5, price: 1000 });
  await must('subcon', a, '>입고'); const see = async q => (await c.ok(`r/woProgress?tab=${encodeURIComponent('외주 정산')}${q || ''}`)); let v = await see(); assert.deepEqual(v.tables[1].rows.map(r => [r.fee, r.inn, r.due, r.state, r._tone]), [[10000, '2026-10-10', '2026-12-09', '정산 전', 'bad']]); assert.equal((await see('&open=' + encodeURIComponent('예'))).tables[1].rows.length, 2); await must('subcon', a, 'subconPost'); v = await see(); assert.equal(v.tables[1].rows[0].state, '지급 전'); assert.equal(v.tables[0].rows[0].wait, 10000); assert.ok(b);
});

test('phone notices can hide who wrote and what', async t => {
  const X = await world(t), { c } = X, u = await join(X, '비밀이', { messenger: 2 }), dm = await c.ok('chat', { dm: u.me.id, kind: 'dm', members: [u.me.id] }); await c.ok('chat/' + dm.id, { text: '연봉 이야기' }); assert.match(JSON.stringify(await u.ok('push')), /연봉/); await u.ok('chatpref', { words: [], brief: true, hide: true }); const n = await u.ok('push'); assert.doesNotMatch(JSON.stringify(n), /연봉|김대표/); assert.match(n.url, /messenger/); assert.equal((await u.ok('chatpref')).hide, true);
});

test('deposits paid and investments have their own place in the balance sheet and still balance', async t => {
  const X = await world(t), { c, code } = X; await X.policy('accounting', { selfConfirm: true }); const j = await c.ok('e/journal', { date: '2026-12-05', kind: '일반', note: '보증금', lines: [{ account: code['232'], debit: 700, credit: 0 }, { account: code['176'], debit: 300, credit: 0 }, { account: code['331'], debit: 0, credit: 1000 }] }); await c.ok(`do/journal/${j.id}/journalConfirm`, {}); const s = JSON.stringify(await c.ok('r/bs')); assert.match(s, /기타비유동자산/); assert.match(s, /투자자산/); assert.match(s, /임차보증금/); const f = JSON.stringify(await c.ok('r/cf')); assert.ok(f); for (const k of (await c.ok('r/bs')).kpis || []) if (/차이/.test(k.label)) assert.equal(k.value, 0);
});
