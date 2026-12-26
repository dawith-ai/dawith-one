// Requests between people are heard of: by whoever decides, and by whoever asked. Drafts about a person stay in the office.
import test from 'node:test'; import assert from 'node:assert/strict'; import { start } from './util.mjs';
const PW = 'tell-Passw0rd!x';
async function world(t) {
  const X = await start(false); t.after(X.stop); const a = X.client(); await a.ok('register', { name: '알림상사', person: '김대표', email: 'a@example.com', password: PW }); const P = { a };
  for (const [k, name, perms] of [['h', '한인사', { hr: 2, ga: 2 }], ['e', '박직원', {}], ['f', '최직원', { purchase: 2 }]]) { const emp = (await a.ok('e/employee', { code: k, name, joined: '2024-01-02', baseSalary: 3000000 })).id; await a.ok('users', { name, emp, email: k + '@example.com', password: PW, active: true, perms }); const x = P[k] = X.client(); await x.ok('login', { email: k + '@example.com', password: PW }); x.emp = emp; }
  const act = (p, type, id, to, b = {}) => p.ok(`do/${type}/${id}/${encodeURIComponent(to)}`, b), bell = async p => { const L = (await p.ok('me')).notifs.filter(n => n.status === '새').map(n => n.text); await p.ok('notif', {}); return L; }; return { X, ...P, act, bell };
}

test('a leave request reaches the people who decide, and the answer comes back', async t => {
  const { a, h, e, f, act, bell } = await world(t), { id } = await e.ok('e/leave', { employee: e.emp, kind: '연차', from: '2027-03-02', to: '2027-03-02' });
  for (const p of [a, h]) assert.deepEqual(await bell(p), ['휴가 신청: 박직원 연차 2027-03-02'].map(x => x.replace('신청', '요청'))); assert.deepEqual(await bell(f), []); assert.deepEqual(await bell(e), []);
  await act(h, 'leave', id, '>승인'); assert.deepEqual(await bell(e), ['휴가 승인: 연차 2027-03-02']); assert.deepEqual(await bell(h), []);
  const own = await h.ok('e/leave', { employee: h.emp, kind: '연차', from: '2027-03-03', to: '2027-03-04' }); assert.deepEqual(await bell(h), [], 'not told about my own'); assert.deepEqual(await bell(a), ['휴가 요청: 한인사 연차 2027-03-03~2027-03-04']); await act(a, 'leave', own.id, '>반려'); assert.deepEqual(await bell(h), ['휴가 반려: 연차 2027-03-03~2027-03-04']);
  const mine = await e.ok('e/leave', { employee: e.emp, kind: '연차', from: '2027-03-05', to: '2027-03-05' }); await bell(e); await act(e, 'leave', mine.id, '>취소'); assert.deepEqual(await bell(e), []);
});

test('certificates, purchase requests and questions work the same way', async t => {
  const { a, h, e, f, act, bell } = await world(t);
  const k = await e.ok('e/cert', { employee: e.emp, kind: '재직증명서', purpose: '은행', date: '2026-12-26' }); assert.deepEqual(await bell(h), ['증명서 요청: 박직원 재직증명서']); await act(h, 'cert', k.id, '>발급'); assert.deepEqual(await bell(e), ['증명서 발급: 재직증명서']); await bell(a);
  const it = (await a.ok('e/item', { code: 'A', name: '볼트', kind: '상품' })).id, r = await f.ok('e/preq', { date: '2026-12-26', lines: [{ item: it, qty: 3, price: 10 }] }); assert.deepEqual(await bell(a), [], 'a draft is not a request'); await act(f, 'preq', r.id, '>제출'); assert.match((await bell(a))[0], /^구매요청: 최직원 PR/); await act(a, 'preq', r.id, '>반려'); assert.match((await bell(f))[0], /^구매요청 반려: PR/);
  const q = await e.ok('e/ticket', { name: '로그인이 안 돼요', kind: '사용 문의', body: '어떻게 하나요' }); assert.match((await bell(a))[0], /로그인이 안 돼요/); assert.deepEqual(await bell(f), []); await a.ok('e/ticket/' + q.id, { name: '로그인이 안 돼요', kind: '사용 문의', body: '어떻게 하나요', answer: '이렇게요' }); assert.deepEqual(await bell(e), ['문의에 답변이 달렸습니다: 로그인이 안 돼요']);
});

test('must-read notices, visitors, parcels and contracts reach the person they are about', async t => {
  const { a, h, e, f, act, bell } = await world(t); await a.ok('e/notice', { name: '일반 공지', body: 'x' }); assert.deepEqual(await bell(e), []); const n = await a.ok('e/notice', { name: '보안 교육', body: 'x', must: true }); for (const p of [h, e, f]) assert.deepEqual(await bell(p), ['필독 공지: 보안 교육']); await a.ok('e/notice/' + n.id, { name: '보안 교육', body: 'y', must: true }); assert.deepEqual(await bell(e), [], 'told once');
  const v = await h.ok('e/visit', { date: '2026-12-28', name: '이손님', company: '한빛', kind: '방문', host: e.emp }); assert.deepEqual(await bell(e), ['방문 예정: 이손님 (한빛) 2026-12-28']); await act(h, 'visit', v.id, '>입실'); assert.deepEqual(await bell(e), ['손님이 도착했습니다: 이손님 (한빛)']);
  await h.ok('e/parcel', { date: '2026-12-26', kind: '수신', mail: '등기', name: '서류', user: e.emp }); assert.deepEqual(await bell(e), ['등기 도착: 서류']); await h.ok('e/parcel', { date: '2026-12-26', kind: '발신', name: '보냄', user: e.emp }); assert.deepEqual(await bell(e), []);
  const k = await a.ok('e/contract', { employee: e.emp, name: '근로계약', start: '2026-01-01', place: '본사', job: '사무', hours: '9-18', holiday: '토일', salary: 3000000, payday: '25일', leave: '법정' }), sees = async () => Object.values((await e.ok('e/contract')).rows).length; assert.equal(await sees(), 0, 'a draft stays in the office'); assert.equal((await e('e/contract/' + k.id))._status, 403); await act(a, 'contract', k.id, '>서명요청'); assert.equal(await sees(), 1); assert.deepEqual(await bell(e), ['서명할 계약서가 있습니다: 근로계약']);
});

test('a payslip is seen, and announced, only once it is confirmed', async t => {
  const { a, e, bell } = await world(t), slips = async () => Object.values((await e.ok('e/payslip')).rows); await a.ok('cmd/payrollRun', { month: '2026-11' }); assert.deepEqual(await slips(), []); assert.deepEqual(await bell(e), []); await a.ok('cmd/payrollConfirm', { month: '2026-11' }); assert.equal((await slips()).length, 1); assert.deepEqual(await bell(e), ['2026-11 급여명세가 나왔습니다']);
});

test('many people signing in at once do not get more guesses than one after another', async t => {
  const { X } = await world(t), L = await Promise.all(Array.from({ length: 40 }, (_, i) => X.client()('login', { email: 'e@example.com', password: 'guess-' + i }))); assert.ok(L.filter(r => r._status === 401).length <= 20); assert.ok(L.some(r => r._status === 429));
});

test('nobody is late on a day off or on a morning they were given', async t => {
  const { a, act } = await world(t), group = (await a.ok('e/workgroup', { name: '주간', in: '09:00', out: '18:00' })).id, P = [['m1', '홍출근'], ['m2', '홍반차']]; for (const p of P) p.push((await a.ok('e/employee', { code: p[0], name: p[1], joined: '2024-01-02', group })).id);
  const l = await a.ok('e/leave', { employee: P[1][2], kind: '오전반차', from: '2026-12-10', to: '2026-12-10' }); await act(a, 'leave', l.id, '>승인'); const read = (code, date, time) => a.ok('e/punchlog', { code, date, time });
  await read('m1', '2026-12-12', '14:00'); await read('m1', '2026-12-10', '14:00'); await read('m2', '2026-12-10', '14:00'); await read('m1', '2026-12-11', '10:00'); await read('m1', '2026-12-11', '08:50'); // a reading that came in later was the earlier one
  const K = Object.fromEntries(Object.values((await a.ok('e/attend')).rows).map(r => [P.find(p => p[2] === r.employee)[0] + r.date.slice(8), r.kind])); assert.deepEqual(K, { m112: '정상', m110: '지각', m210: '정상', m111: '정상' });
});
