// The service operator's side: limits per company, backups to a bucket, password reset links, health and error records. Nothing here reads what a company wrote.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'; import { Store, Fail, fail, mint, sha, today, addDays } from './db.mjs'; import { HEADERS, hashPw } from './app.mjs'; import { checkPw, sweep } from './start.mjs'; import { backupCompany, restoreCompany, listBackups, prune, budget, LABEL } from './backup.mjs';
const DEMO = '000000', OPERATOR = { id: 'system', name: '운영자' }, DAY = 864e5;
export const getMeta = (db, k) => { const r = db.prepare('SELECT value FROM meta WHERE key=?').get(k); return r ? JSON.parse(r.value) : null; };
export const setMeta = (db, k, v) => db.prepare('INSERT INTO meta VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(k, JSON.stringify(v));

// Data format. MIGRATIONS[0] turns version 1 into 2, and so on; each step gets one company, so a restored old backup can be brought up to date the same way.
export const MIGRATIONS = [];
export function migrate(db, { steps = MIGRATIONS, before } = {}) {
  const now = getMeta(db, 'schema') ?? 1, to = steps.length + 1; if (now > to) throw new Error(`data format ${now} is newer than this program (${to}); deploy the newer version`);
  if (now < to) before?.(now); for (let v = now; v < to; v++) db.tx(() => { for (const c of db.prepare('SELECT id FROM companies').all()) steps[v - 1](db, c.id); setMeta(db, 'schema', v + 1); }); if (getMeta(db, 'schema') === null) setMeta(db, 'schema', to); db.cache?.clear(); return to;
}

// Limits set by the operator. No row means no limit. Someone who may only read can still sign out and look after their own account.
const UPKEEP = new Set(['logout', 'mfa', 'password', 'notif', 'read', 'push']);
export const limits = (db, co) => getMeta(db, 'ops:' + co) || {};
export const blocked = l => l.stop ? '이용이 정지되어 조회만 할 수 있습니다. 서비스 운영자에게 문의하세요' : l.until && today() > l.until ? `이용 기간이 ${l.until}에 끝나 조회만 할 수 있습니다. 서비스 운영자에게 문의하세요` : '';
// The one check the app calls. Give method and path for a request, users for people about to be added, bytes for files about to be stored.
export function gate(db, co, { method, path, users = 0, bytes = 0 } = {}) {
  const l = limits(db, co), why = blocked(l); if (why && !(method === 'GET' || method && UPKEEP.has(path))) fail(why, 403);
  if (users && l.users && db.prepare('SELECT count(*) n FROM users WHERE company=? AND active=1').get(co).n + users > l.users) fail(`이 회사가 쓸 수 있는 인원은 ${l.users}명입니다. 더 늘리려면 서비스 운영자에게 문의하세요`, 403);
  if (bytes && l.mb && db.prepare('SELECT coalesce(sum(size),0) n FROM files WHERE company=?').get(co).n + bytes > l.mb * 1048576) fail(`첨부파일 보관 한도 ${l.mb}MB를 넘습니다`, 413);
  return l;
}

// Error record for a person who was not there: what kind, where in the code, which route. Messages, ids, query strings and bodies can hold personal data, so they never enter.
const word = v => /^[\w-]{1,40}$/.test(v ?? '') ? String(v) : undefined;
const route = u => '/' + String(u || '').split(/[?#]/)[0].split('/').filter(Boolean).slice(0, 6).map(x => /^[a-zA-Z][a-zA-Z0-9]{0,19}$/.test(x) ? x : ':x').join('/');
export function logError(db, e, req = {}) {
  const x = { t: 'error', at: new Date().toISOString(), kind: word(e?.name) || 'Error', code: word(e?.code), job: word(req.job), method: word(req.method), path: req.url && route(req.url), where: String(e?.stack || '').split('\n').map(l => /^\s+at .*?([\w.-]+\.m?js):(\d+):\d+\)?$/.exec(l)).filter(Boolean).slice(0, 4).map(m => `${m[1]}:${m[2]}`) };
  try { if (req.co) x.company = db.prepare('SELECT code FROM companies WHERE id=?').get(req.co)?.code; const o = getMeta(db, 'errors'), d = today(); setMeta(db, 'errors', { day: d, n: (o?.day === d ? o.n : 0) + 1, last: [x, ...o?.last || []].slice(0, 20) }); } catch { /* the console line below still says it */ }
  console.error(JSON.stringify(x));
}

// A daily run in small steps. true means there is more to do soon; a company that fails three times is left for tomorrow and shows in health.
export async function backupDue(db, bucket, { date = today(), limit = budget() } = {}) {
  let st = getMeta(db, 'backup') || {}; if (st.last === date) return false; if (st.date !== date) st = { ...st, date, done: [], failed: {} }; const save = () => setMeta(db, 'backup', st);
  const L = db.prepare('SELECT id FROM companies WHERE code<>?').all(DEMO).filter(c => !st.done.includes(c.id) && !(st.failed[c.id] >= 3)); let again = false;
  for (const c of L) {
    if (limit.out()) return true;
    try { if (!await backupCompany(db, bucket, c.id, date, limit)) return true; st.done.push(c.id); delete st.failed[c.id]; } catch (e) { st.failed[c.id] = (st.failed[c.id] || 0) + 1; again ||= st.failed[c.id] < 3; logError(db, e, { job: 'backup', co: c.id }); }
    save();
  }
  if (again) return false; st = { ...st, last: date, at: new Date().toISOString(), companies: st.done.length, missed: Object.keys(st.failed).length, done: [], failed: {} }; save();
  try { await prune(db, bucket); } catch (e) { logError(db, e, { job: 'prune' }); } return false;
}

export const opsKey = k => typeof k === 'string' && k.length >= 32 ? k : '';
// disk: date of the newest local copy (Node only). page: answers /ops with the static page. size: bytes the database takes.
export function createOps(db, { key, bucket, disk, page, size, secure, remote, others }) {
  const on = opsKey(key), digest = v => createHash('sha256').update(String(v || '')).digest(), want = digest(on), hits = new Map(); let busy = false;
  if (key && !on) console.warn(JSON.stringify({ t: 'ops', on: false, note: 'OPS_KEY must be at least 32 characters; /ops stays closed' }));
  if (!bucket && !disk) console.warn(JSON.stringify({ t: 'backup', on: false, note: 'no BACKUP bucket is bound; automatic backup does not run' }));
  const recent = (k, ms) => { const a = (hits.get(k) || []).filter(t => t > Date.now() - ms); hits.set(k, a); if (hits.size > 5000) hits.clear(); return a; };
  const backup = () => { if (!bucket) { const last = disk?.(); return disk ? { on: true, to: 'disk', last, ok: !!last && last >= addDays(today(), -1) } : { on: false, ok: false, note: 'BACKUP 저장소가 연결되지 않아 자동 백업을 하지 않습니다' }; } const s = getMeta(db, 'backup') || {}; return { on: true, to: 'bucket', last: s.last, at: s.at, companies: s.companies, missed: s.missed || 0, ok: !!s.last && s.last >= addDays(today(), -1) && !s.missed }; }, checked = () => { const b = backup(), o = b.on && others?.(); return o ? { ...b, last: [b.last || '', o].sort()[0], ok: b.ok && o >= addDays(today(), -1) } : b; };
  const one = async f => { if (busy) fail('다른 백업이나 복원이 진행 중입니다. 끝난 뒤 다시 하세요', 409); busy = true; try { return await f(); } finally { busy = false; } };
  const company = id => db.prepare('SELECT id,code,name FROM companies WHERE id=?').get(String(id || '')) || fail('회사를 찾을 수 없습니다', 404), real = id => { const c = company(id); if (c.code === DEMO) fail('체험 회사에는 쓸 수 없습니다'); return c; }, note = (co, ...a) => new Store(db, co, OPERATOR).audit('system', ...a);
  const whole = (v, max, label) => { if (v === '' || v === null || v === undefined) return undefined; const n = Number(v); if (!Number.isInteger(n) || n < 1 || n > max) fail(`${label}: 1부터 ${max.toLocaleString('ko-KR')} 사이의 숫자로 적으세요`); return n; };

  const API = {
    companies() {
      const by = q => Object.fromEntries(db.prepare(q).all().map(r => [r.company, r])), U = by('SELECT company, count(*) n FROM users WHERE active=1 GROUP BY company'), F = by('SELECT company, count(*) n, sum(size) size FROM files GROUP BY company'), D = by('SELECT company, sum(length(data)) size FROM records GROUP BY company'), last = db.prepare("SELECT at FROM audit WHERE company=? AND user NOT IN ('시스템','운영자') ORDER BY id DESC LIMIT 1");
      return { today: today(), size: size?.(), backup: backup(), errors: getMeta(db, 'errors'), mb: Number(process.env.MAX_FILES_MB) || 1000, bucket: !!bucket, companies: db.prepare('SELECT id,code,name,created FROM companies ORDER BY created DESC').all().map(c => { const l = limits(db, c.id); return { ...c, demo: c.code === DEMO, users: U[c.id]?.n || 0, files: F[c.id]?.n || 0, bytes: F[c.id]?.size || 0, data: D[c.id]?.size || 0, last: last.get(c.id)?.at, limit: l, state: l.stop ? '정지' : blocked(l) ? '만료' : '사용' }; }) };
    },
    limit(b) {
      const c = real(b.id), old = limits(db, c.id), v = { users: whole(b.users, 100000, '사용자 수'), mb: whole(b.mb, 1000000, '첨부 보관량'), until: String(b.until || '') || undefined, stop: !!b.stop, why: String(b.why || '').trim().slice(0, 200) || undefined }; if (v.until && (!/^\d{4}-\d\d-\d\d$/.test(v.until) || isNaN(Date.parse(v.until)))) fail('만료일을 확인하세요');
      db.tx(() => { setMeta(db, 'ops:' + c.id, v); if (!!old.stop !== v.stop) note(c.id, v.stop ? '이용 정지' : '이용 정지 해제', c.name, v.why || ''); if (['users', 'mb', 'until'].some(k => old[k] !== v[k])) note(c.id, '이용 한도 변경', c.name, `사용자 ${v.users ? v.users + '명' : '제한 없음'}, 첨부 ${v.mb ? v.mb + 'MB' : '기본'}, 만료일 ${v.until || '없음'}`); });
      return { msg: `${c.name}의 설정을 저장했습니다` };
    },
    // Works for administrators only: they can help everyone else in their company themselves.
    reset(b) {
      const c = real(b.id), email = String(b.email || '').toLowerCase().trim(), u = db.prepare("SELECT id FROM users WHERE company=? AND email=? AND role='admin' AND active=1").get(c.id, email) || fail('이 회사의 관리자 이메일이 아닙니다'), token = mint(db, 32);
      db.tx(() => { for (const r of db.prepare("SELECT key,value FROM meta WHERE key LIKE 'reset:%'").all()) { const v = JSON.parse(r.value); if (v.user === u.id || v.exp < Date.now()) db.prepare('DELETE FROM meta WHERE key=?').run(r.key); } setMeta(db, 'reset:' + sha(token), { user: u.id, co: c.id, mfa: !!b.mfa, exp: Date.now() + DAY }); note(c.id, '비밀번호 재설정 링크 발급', email, b.mfa ? '2단계 인증 초기화 포함' : ''); }); return { token, hours: 24 };
    },
    // start: copy everyone again today, for example companies that joined after the nightly run.
    async backup(b) { if (!bucket) fail('BACKUP 저장소가 연결되지 않았습니다'); if (b.start && !busy) { const s = getMeta(db, 'backup') || {}; setMeta(db, 'backup', { ...s, date: '', last: s.last === today() ? addDays(today(), -1) : s.last }); } const more = await one(() => backupDue(db, bucket)); return { more, backup: backup() }; },
    async backups(b) { if (!bucket) fail('BACKUP 저장소가 연결되지 않았습니다'); if (b.date && !LABEL.test(b.date)) fail('날짜를 고르세요'); return listBackups(bucket, b.date); },
    async restore(b) {
      if (!bucket) fail('BACKUP 저장소가 연결되지 않았습니다'); if (!LABEL.test(b.date) || !/^[\w-]{1,80}$/.test(b.id || '')) fail('백업을 고르세요');
      return one(async () => { const r = await restoreCompany(db, bucket, b.id, b.date, { code: b.code, limit: budget() }); if (r.more) return r; note(b.id, '운영자 복원', r.name, `${b.date} 백업, 자료 ${r.records}건, 첨부 ${r.files}개`); return { ...r, msg: `${r.name}: 자료 ${r.records.toLocaleString('ko-KR')}건과 첨부 ${r.files.toLocaleString('ko-KR')}개를 되살렸습니다${r.missing ? `. 첨부 ${r.missing}개는 백업에 없었습니다` : ''}` }; });
    },
  };
  // The page a customer opens from a reset link. The token is the only proof, works once and lasts a day.
  function use(b, req, res) {
    const a = recent('use:' + req.ip, 6e5); if (a.length >= 20) fail('시도가 너무 많습니다. 잠시 뒤 다시 하세요', 429); a.push(Date.now());
    const k = 'reset:' + sha(String(b.token || '')), v = getMeta(db, k), u = v && v.exp > Date.now() && db.prepare("SELECT id,company,name,email FROM users WHERE id=? AND company=? AND role='admin' AND active=1").get(v.user, v.co); if (!u) fail('기한이 지났거나 이미 쓴 링크입니다. 서비스 운영자에게 새 링크를 받으세요', 404);
    const c = company(u.company), s = new Store(db, u.company, u), min = s.policy('login', 'minPassword'), pw = String(b.password || ''); if (b.look) return { company: c.name, email: u.email, min }; checkPw(pw, u.email, min);
    return s.tx(() => {
      db.prepare('UPDATE users SET pw=? WHERE id=?').run(hashPw(pw), u.id); db.prepare('DELETE FROM sessions WHERE user=?').run(u.id); sweep(db, x => x.user === u.id); for (const t of ['aigrant', 'pair', ...v.mfa ? ['mfa'] : []]) for (const r of s.all(t, r => r.user === u.id)) s.del(r.id);
      // With device approval on, a lone administrator would otherwise wait for their own approval.
      if (s.policy('login', 'devices')) { const d = randomBytes(24).toString('base64url'); s.ins('device', { user: u.id, name: u.name, key: sha(d), agent: String(req.headers['user-agent'] || '').slice(0, 160) }, '승인'); res.setHeader('set-cookie', `dev=${d}; HttpOnly; SameSite=Lax; Path=/; Max-Age=31536000${secure ? '; Secure' : ''}`); }
      s.audit('system', '재설정 링크로 비밀번호 변경', u.email, v.mfa ? '2단계 인증 초기화' : ''); return { code: c.code, email: u.email };
    });
  }
  const json = (res, s, x) => { for (const [k, v] of Object.entries(HEADERS)) res.setHeader(k, v); res.writeHead(s, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(x)); };
  const body = req => new Promise((ok, no) => { const a = []; let n = 0; req.on('data', d => { n += d.length; if (n > 65536) { no(new Fail('요청이 너무 큽니다', 413)); req.destroy(); } else a.push(d); }); req.on('error', no); req.on('end', () => { try { const o = JSON.parse(Buffer.concat(a).toString() || '{}'); ok(o && typeof o === 'object' ? o : {}); } catch { no(new Fail('요청 형식이 잘못됐습니다')); } }); });
  // remote: on Cloudflare the page also speaks for companies that have a database of their own.
  const run = (name, b) => { const mine = () => Object.hasOwn(API, name) ? API[name](b) : fail('없는 주소입니다', 404); return remote ? remote(name, b, mine) : mine(); };
  async function api(req, res, name) {
    try {
      if (req.method !== 'POST') fail('없는 주소입니다', 404); if (req.headers['x-app'] !== '1') fail('잘못된 요청입니다', 403);
      if (name !== 'use') { const a = recent('key:' + req.ip, 6e5); if (a.length >= 5) fail('시도가 너무 많습니다. 10분 뒤 다시 하세요', 429); if (!timingSafeEqual(digest(req.headers['x-ops-key']), want)) { a.push(Date.now()); console.warn(JSON.stringify({ t: 'ops', denied: true, at: new Date().toISOString() })); fail('운영자 키가 맞지 않습니다', 401); } }
      const b = await body(req); json(res, 200, await (name === 'use' ? use(b, req, res) : run(name, b)));
    } catch (e) { if (!(e instanceof Fail)) logError(db, e, req); json(res, e instanceof Fail ? e.code : 500, { error: e instanceof Fail ? e.message : '서버에서 처리하지 못했습니다' }); }
  }
  const health = res => { let ok = true; try { db.prepare('SELECT count(*) n FROM meta').get(); } catch { ok = false; } json(res, ok ? 200 : 503, { ok, at: new Date().toISOString(), schema: ok ? getMeta(db, 'schema') : undefined, backup: ok ? { ...checked(), companies: undefined } : undefined }); };
  return {
    run, busy: () => busy, state: backup,
    // Runs one step of the daily backup; the caller comes back soon when it answers true.
    async step() { if (!bucket || busy) return false; try { return await one(() => backupDue(db, bucket)); } catch (e) { logError(db, e, { job: 'backup' }); return false; } },
    // false: not ours, let the app answer.
    handle(req, res) {
      const p = String(req.url).split('?')[0]; if (p === '/api/health') return health(res), true; if (!/^\/ops(\.html|\.js|\/|$)/.test(p)) return false;
      if (!on) return json(res, 404, { error: '없는 주소입니다' }), true; if (p.startsWith('/ops/api/')) return api(req, res, p.slice(9)), true; page ? page(res, p === '/ops.js' ? 'ops.js' : 'ops.html') : json(res, 404, { error: '없는 주소입니다' }); return true;
    },
  };
}
