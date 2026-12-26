// Mail, approvals and work when two people touch the same thing at the same time.
import test from 'node:test'; import assert from 'node:assert/strict'; import { start } from './util.mjs';
const PW = 'two-Passw0rd!x', no = (r, re) => { assert.ok(r._status >= 400, JSON.stringify(r).slice(0, 200)); if (re) assert.match(r.error, re); };
async function world(t) {
  const X = await start(false); t.after(X.stop); const a = X.client(); await a.ok('register', { name: '함께상사', person: '김대표', email: 'a@example.com', password: PW }); const P = { a };
  for (const [k, name, perms] of [['b', '박사원', { mail: 2, approval: 2, work: 2, portal: 2 }], ['c', '최사원', { mail: 2, approval: 2, work: 1, portal: 2 }], ['d', '정사원', { mail: 2, work: 0, portal: 2 }]]) { const emp = (await a.ok('e/employee', { code: k, name, joined: '2026-01-02' })).id; await a.ok('users', { name, emp, email: k + '@example.com', password: PW, active: true, perms }); const x = P[k] = X.client(); await x.ok('login', { email: k + '@example.com', password: PW }); }
  for (const k in P) Object.assign(P[k], (({ user }) => ({ uid: user.id, emp: user.emp }))(await P[k].ok('me')));
  const list = async (p, u) => Object.values(await p.ok(u)).filter(m => m?.id), bell = async p => (await p.ok('me')).notifs.filter(n => n.status === '새'); return { X, ...P, list, bell };
}

test('mail goes to names, tells the reader once, and arrives whole', async t => {
  const { X, a, b, c, list, bell } = await world(t), at = async (p, n) => (await list(p, 'mail')).filter(m => m.name === n);
  await a.ok('mail', { to: '박사원, 최 사원 <c@example.com>; b@example.com', cc: '최사원', name: '비밀 회동', body: '가'.repeat(300) + '끝' }); assert.equal((await at(b, '비밀 회동')).length, 1); assert.equal((await at(c, '비밀 회동')).length, 1);
  const m = (await at(b, '비밀 회동'))[0]; assert.equal(m.cut, true); assert.equal(m.body.length, 100); assert.ok((await b.ok('mail/' + m.id)).body.endsWith('끝')); no(await c('mail/' + m.id), /없는/); assert.deepEqual(Object.values(await b.ok('mailfind?q=' + encodeURIComponent('가끝'))).filter(x => typeof x === 'string'), [m.id]); assert.deepEqual(Object.values(await c.ok('mailfind?q=' + encodeURIComponent('없는말'))).filter(x => typeof x === 'string'), []);
  const n = (await bell(b)).find(n => n.link.endsWith(m.id)); assert.match(n.text, /김대표.*비밀 회동/); await b.ok('mail/' + m.id, { act: 'read' }); assert.ok(!(await bell(b)).some(x => x.id === n.id)); await b.ok('mail/' + m.id, { act: 'unread' }); assert.equal((await at(b, '비밀 회동'))[0].read, false);
  no(await a('mail', { to: '아무개', name: 'x' }), /아무개/); no(await a('mail', { to: 'b@example.com', name: 'x', body: 'x'.repeat(50001) }), /너무 깁니다/); await a.ok('e/employee', { code: 'z', name: '박사원', joined: '2026-01-02' }); await a.ok('users', { name: '박사원', email: 'z@example.com', password: PW, active: true, perms: {} }); no(await a('mail', { to: '박사원', name: 'x' }), /2명.*b@example.com/);
  await a.ok('mail', { to: 'a@example.com', name: '나에게' }); assert.ok(!(await bell(a)).some(n => n.text.includes('나에게'))); // nobody needs telling about their own mail
  const j = JSON.stringify(await a.ok('backup')); assert.ok(!j.includes('비밀 회동')); // the subject in an alert is as private as the mail
});

test('drafts survive a refused send, and a mail cannot be sent twice from one draft', async t => {
  const { a, b, list } = await world(t), mine = async s => (await list(a, 'mail')).filter(m => m.status === s); const { id } = await a.ok('mail', { to: '박사', name: '초안', body: '긴 글', draft: true }); assert.equal((await mine('임시'))[0].to, '박사');
  no(await a('mail', { id, to: '박사', name: '초안', body: '긴 글' }), /박사/); assert.equal((await mine('임시')).length, 1); await a.ok('mail', { id, to: '박사원', name: '초안', body: '긴 글' }); no(await a('mail', { id, to: '박사원', name: '초안', body: '긴 글' }), /이미 보냈거나/); assert.equal((await list(b, 'mail')).length, 1); assert.equal((await mine('임시')).length, 0);
});

test('many mails are handled together, all or none', async t => {
  const { a, b, c, list } = await world(t); for (const n of [1, 2, 3]) await a.ok('mail', { to: '박사원', name: '글' + n }); await a.ok('mail', { to: '최사원', name: '남의 글' }); const ids = (await list(b, 'mail')).map(m => m.id), other = (await list(c, 'mail'))[0].id;
  no(await b('mailmany', { ids: [...ids, other], act: '휴지통' }), /권한/); assert.ok((await list(b, 'mail')).every(m => m.status === '받음')); await b.ok('mailmany', { ids, act: '휴지통' }); await b.ok('mailmany', { ids, act: '휴지통' }); await b.ok('mailmany', { ids, act: 'restore' }); assert.ok((await list(b, 'mail')).every(m => m.status === '받음')); no(await b('mailmany', { ids, act: 'delete' })); no(await b('mailmany', { ids: [], act: 'read' }));
});

test('a document changed after it was opened is not approved unseen', async t => {
  const { a, b, c, list } = await world(t), form = (await list(b, 'forms')).find(f => f.name === '품의서').id, steps = [{ emp: c.emp, kind: '결재' }], { id } = await b.ok('cmd/docSubmit', { form, name: '비품', body: '10만원', steps }), seen = (await list(c, 'docs')).find(d => d.id === id)._up;
  await new Promise(r => setTimeout(r, 5)); await b.ok('cmd/docAct', { ids: [id], act: '회수' }); await b.ok('cmd/docSubmit', { id, form, name: '비품', body: '1000만원', steps }); const r = await c('cmd/docAct', { ids: [id], act: '승인', up: { [id]: seen } }); assert.equal(r._status, 409); no(r, /바뀌었습니다/);
  const d = (await list(c, 'docs')).find(d => d.id === id); assert.equal(d.status, '진행중'); await c.ok('cmd/docAct', { ids: [id], act: '승인', comment: '확인함', up: { [id]: d._up } }); const z = (await list(b, 'docs')).find(d => d.id === id); assert.deepEqual([z.status, z.steps[0].comment], ['승인', '확인함']);
});

test('two people may edit different fields of one task; the same field is a question', async t => {
  const { a, b } = await world(t), { id } = await a.ok('e/task', { name: '납품', assignee: b.emp, priority: '보통', note: '처음' }), r = await a.ok('e/task/' + id), wait = () => new Promise(r => setTimeout(r, 5)); await wait(); await b.ok(`do/task/${id}/${encodeURIComponent('>진행')}`, {}); await b.ok('e/task/' + id, { hours: 3 });
  await a.ok('e/task/' + id, { _up: r._up, _was: { note: '처음' }, note: '바꿈' }); const x = await a.ok('e/task/' + id); assert.deepEqual([x.status, x.hours, x.note], ['진행', 3, '바꿈']); const y = await b('e/task/' + id, { _up: r._up, _was: { note: '처음' }, note: '또 바꿈' }); assert.equal(y._status, 409); no(y, /내용/); no(await b('e/task/' + id, { _up: r._up, note: '또' }), /먼저 고쳤/);
  const q = await a.ok('e/quote', { date: '2026-12-01', partner: (await a.ok('e/partner', { name: '갑' })).id, vat: '별도', lines: [{ item: (await a.ok('e/item', { code: 'I1', name: '물건', kind: '상품' })).id, qty: 1, price: 10 }] }), k = await a.ok('e/quote/' + q.id); await wait(); await a.ok('e/quote/' + q.id, { note: 'x' }); no(await a('e/quote/' + q.id, { _up: k._up, _was: { note: null }, note: 'y' }), /먼저 고쳤/); // money documents stay strict
});

test('comments reach the people concerned and only those who may read', async t => {
  const { a, b, c, d, bell } = await world(t), { id } = await a.ok('e/task', { name: '행사 준비', assignee: b.emp, reporter: a.emp, priority: '보통' }), had = async p => (await bell(p)).filter(n => /댓글\(행사 준비\)/.test(n.text)).length;
  await b.ok(`comment/task/${id}`, { text: '@정사원 @최사원 봐 주세요' }); assert.deepEqual([await had(a), await had(b), await had(c), await had(d)], [1, 0, 1, 0]); no(await d(`comment/task/${id}`, { text: 'x' }), /권한/); const L = (await c.ok(`comment/task/${id}`, { text: '네' })).comments; assert.equal(await had(b), 1); assert.equal(L.length, 2);
  no(await b(`comment/task/${id}`, { off: L[1].at }), /내 댓글/); assert.equal((await c.ok(`comment/task/${id}`, { off: L[1].at })).comments.length, 1); no(await b(`comment/task/${id}`, { text: ' ' })); no(await b(`comment/partner/${id}`, { text: 'x' })); no(await b(`comment/post/${id}`, { text: 'x' }));
  const p = await c.ok('e/post', { name: '점심', board: '자유', body: '뭐 먹죠' }); await d.ok(`comment/post/${p.id}`, { text: '국밥' }); assert.ok((await bell(c)).some(n => n.text.includes('국밥'))); const r = await c.ok('e/post/' + p.id); await c.ok('e/post/' + p.id, { body: '정했습니다' }); assert.equal((await c.ok('e/post/' + p.id)).comments.length, 1); assert.ok(r._up);
  await b.ok('e/task/' + id, { assignee: c.emp }); assert.ok((await bell(c)).some(n => n.text === '새 업무: 행사 준비' && n.link.endsWith(id)));
});

test('an open page hears of a change at once', async t => {
  const { X, a, b } = await world(t), ctl = new AbortController(); t.after(() => ctl.abort()); const login = await fetch(X.base + '/api/login', { method: 'POST', headers: { 'x-app': '1', 'content-type': 'application/json' }, body: JSON.stringify({ email: 'b@example.com', password: PW }) }), s = await fetch(X.base + '/api/events?k=1', { headers: { cookie: login.headers.get('set-cookie').split(';')[0] }, signal: ctl.signal }); let got = ''; (async () => { for await (const x of s.body) got += Buffer.from(x); })().catch(() => {});
  const until = async re => { for (let i = 0; i < 100 && !re.test(got); i++) await new Promise(r => setTimeout(r, 20)); assert.match(got, re); got = ''; }; const { id } = await a.ok('e/task', { name: '새 일', assignee: b.emp, priority: '보통' }); await until(/event: data\ndata: \{"e":"task"\}/); await a.ok(`comment/task/${id}`, { text: '하나' }); await until(/event: data/); await a.ok('mail', { to: '박사원', name: '편지' }); await until(/event: refresh/);
});

test('a page that reads itself again does not keep an unattended sign-in alive', async t => {
  const { X, b } = await world(t), at = Date.now() + 2 * 36e5, set = () => X.db.prepare('UPDATE sessions SET expires=? WHERE user=?').run(at, b.uid), end = () => X.db.prepare('SELECT expires FROM sessions WHERE user=?').get(b.uid).expires, r = await fetch(X.base + '/api/login', { method: 'POST', headers: { 'x-app': '1', 'content-type': 'application/json' }, body: JSON.stringify({ email: 'b@example.com', password: PW }) }), cookie = r.headers.get('set-cookie').split(';')[0]; X.db.prepare('DELETE FROM sessions WHERE user=? AND rowid<>(SELECT max(rowid) FROM sessions WHERE user=?)').run(b.uid, b.uid);
  const get = h => fetch(X.base + '/api/e/task', { headers: { cookie, ...h } }); set(); assert.equal((await get({ 'x-idle': '1' })).status, 200); assert.equal(end(), at); assert.equal((await get({})).status, 200); assert.ok(end() > at);
});
