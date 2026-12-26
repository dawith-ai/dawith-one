// First days of a company: sign-in without a company code, recovery key, invitations with a role, phone hand-over, and the to-do list.
import { randomBytes } from 'node:crypto'; import { Store, mint, sha, today, fail } from './db.mjs'; import { MODULES } from '../shared/menu.mjs'; import { ROLES, CORE } from '../shared/roles.mjs'; import { isMail } from './smtp.mjs';
const BASE = ['work', 'approval', 'messenger', 'mail', 'portal'], A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', mobile = req => /Android|iPhone|iPad/.test(String(req.headers['user-agent'] || ''));
// The company's own job bundles work in invitations too.
export const permsOf = (role, s) => { const p = ROLES[role] || s?.all('bundle', x => x.name === role)[0]?.perms; return Object.fromEntries(MODULES.map(m => [m.key, Math.max(BASE.includes(m.key) ? 2 : 0, p?.[m.key] || 0)])); };

// Refuses short passwords, the ones everybody tries first, and the person's own address.
const COMMON = new Set('password password1 password12 password123 passw0rd p@ssw0rd p@ssword qwerty12 qwerty123 qwertyui qwertyuiop asdfasdf asdfghjk asdf1234 qwer1234 zxcv1234 zxcvbnm1 1q2w3e4r 1q2w3e4r5t q1w2e3r4 1qaz2wsx abcd1234 abc12345 abcd12345 a1234567 a12345678 aa123456 admin123 admin1234 test1234 welcome1 iloveyou letmein1 12341234 12344321 11223344 12121212 11112222 123123123 00001111 88888888 tkfkdgo1 dkssud12 sarang12 korea123 dawith123 dawithone'.split(' '));
export function checkPw(pw, email, min) {
  pw = String(pw || ''); if (pw.length < min) fail(`비밀번호는 ${min}자 이상이어야 합니다`); const p = pw.toLowerCase(), e = String(email || '').toLowerCase().trim();
  if (p === e || p === e.split('@')[0]) fail('이메일과 같은 비밀번호는 쓸 수 없습니다'); if (COMMON.has(p) || /^(.)\1*$/.test(p) || '01234567890123456789'.includes(p) || '98765432109876543210'.includes(p)) fail('너무 흔한 비밀번호입니다. 다른 비밀번호를 정하세요');
}
// Links sent by mail. Only the hash of a token is stored, in meta, so it is never part of a company backup.
export const sweep = (db, gone) => { for (const r of db.prepare("SELECT key,value FROM meta WHERE key LIKE 'tok:%' OR key LIKE 'reset:%'").all()) { const v = JSON.parse(r.value); if (v.exp < Date.now() || gone?.(v)) db.prepare('DELETE FROM meta WHERE key=?').run(r.key); } };
export const mintToken = (db, kind, v, ms) => { sweep(db); const t = mint(db, 32); db.prepare('INSERT INTO meta VALUES(?,?)').run(`tok:${kind}:${sha(t)}`, JSON.stringify({ ...v, exp: Date.now() + ms })); return t; };
const readToken = (db, kind, t) => { const r = db.prepare('SELECT value FROM meta WHERE key=?').get(`tok:${kind}:${sha(String(t || ''))}`), v = r && JSON.parse(r.value); return v?.exp > Date.now() ? v : null; };
const RESET = 30 * 6e4, VERIFY = 3 * 864e5;

export function createStart(db, { limit, isAdmin, isDemo, session, device, company, okPw, okPwLater, hashPw, kick, mail, mailOn }) {
  const mine = (s, user) => s.all('setup', x => x.user === user)[0] || s.ins('setup', { user, skip: [] }), clean = k => String(k || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  // Someone who knows this key and the e-mail address can choose a new password, so only its hash is kept.
  const newKey = (s, user) => { for (const r of s.all('recovery', r => r.user === user)) s.del(r.id); const k = [...randomBytes(16)].map(b => A[b % 32]).join(''); s.ins('recovery', { user, hash: sha(k) }); return k.match(/.{4}/g).join('-'); };
  const steps = (c, req) => {
    const s = c.s, has = (t, f) => s.all(t, f).length > 0, off = s.all('setup', x => x.user === 'company')[0]?.off || [], on = (...m) => m.some(k => !off.includes(k)), me = mine(s, c.user.id); if (!me.phone && mobile(req)) s.upd(me.id, { phone: true });
    const phone = { k: 'phone', done: !!(me.phone || mobile(req)) }, push = { k: 'push', done: !!db.prepare('SELECT 1 FROM pushes WHERE user=?').get(c.user.id) }, punch = { k: 'punch', done: has('attend', a => a.employee === c.emp && a.in) };
    let L = [phone, push, ...(c.emp ? [punch] : []), { k: 'pin', done: null }];
    if (c.user.role === 'admin') {
      const users = db.prepare('SELECT role FROM users WHERE company=? AND active=1').all(s.co), stockish = on('sales', 'purchase', 'production', 'logistics');
      L = [{ k: 'company', done: !!company(s.co).bizno }, { k: 'modules', done: has('setup', x => x.user === 'company' && x.off) }, { k: 'invite', done: users.length > 1 || has('invite') }, ...(on('sales', 'purchase', 'accounting', 'logistics', 'rental') ? [{ k: 'partner', done: has('partner') }] : []), ...(stockish ? [{ k: 'item', done: has('item') }] : []), ...(on('accounting') ? [{ k: 'bank', done: has('bankacct') }] : []), ...(on('accounting') || stockish ? [{ k: 'opening', done: has('journal', j => j.kind === '기초' && j.status === '확정') }] : []),
        on('sales') ? { k: 'order', done: has('quote') || has('order') } : on('accounting') ? { k: 'journal', done: has('journal', j => j.kind !== '기초') } : { k: 'task', done: has('task') }, phone, push, { k: 'admin2', done: users.filter(u => u.role === 'admin').length > 1 }, { k: 'backup', done: !!db.prepare("SELECT 1 FROM audit WHERE company=? AND action='백업 내려받기' LIMIT 1").get(s.co) }];
    }
    return { admin: c.user.role === 'admin', hide: !!me.hide, off, lite: !!s.all('setup', x => x.user === 'company')[0]?.lite, steps: L.map(x => ({ ...x, done: x.done ?? !!me[x.k], skip: me.skip.includes(x.k) })) };
  };
  // Everything that could still let someone in after the password changed: other sessions, AI links, phone QRs, mailed links.
  const endAccess = (s, id, keep) => { kick(id, keep); for (const t of ['aigrant', 'pair']) for (const r of s.all(t, r => r.user === id)) s.del(r.id); sweep(db, v => v.user === id); };
  const setPw = (s, id, pw, keep) => { db.prepare('UPDATE users SET pw=? WHERE id=?').run(hashPw(pw), id); endAccess(s, id, keep); };
  const info = co => JSON.parse(db.prepare('SELECT info FROM companies WHERE id=?').get(co).info), saveInfo = (co, v) => db.prepare('UPDATE companies SET info=? WHERE id=?').run(JSON.stringify(v), co);
  // Only a company that signed up while service mail was on carries `verify`; every older one counts as verified.
  const pending = co => !!mailOn() && info(co).verify;
  const verified = (co, email) => { const v = info(co); if (v.verify !== email) return; delete v.verify; saveInfo(co, { ...v, verified: new Date().toISOString() }); };
  const sendVerify = (co, email) => mail(email, '[Dawith ONE] 가입 이메일을 확인해 주세요', `Dawith ONE에 이 이메일로 회사가 등록됐습니다.\n아래 주소를 열면 확인이 끝납니다. 3일 동안 쓸 수 있습니다.\n\n${mailOn().url}/#verify=${mintToken(db, 'verify', { company: co, email }, VERIFY)}\n\n직접 등록하지 않았다면 이 메일을 무시하세요.`);
  // A company name comes from whoever signed up, so it is stripped of anything that could look like a link.
  const plain = v => String(v).replace(/[^\p{L}\p{N} ()&-]/gu, ' ').slice(0, 30).trim();
  return {
    checkPw, setPw, endAccess, pending, info, saveInfo, sendVerify,
    newKey, off: s => s.all('setup', x => x.user === 'company')[0]?.off || [], lite: s => isDemo(s.co) || !!s.all('setup', x => x.user === 'company')[0]?.lite,
    // A company made just now is asked once what it does; older ones are left as they are.
    pick: s => { const r = s.all('setup', x => x.user === 'company')[0]; return !!r?.lite && !r.off; },
    // The company code is optional: the password decides which company, and a tie asks for the code.
    async candidates(b) { const email = String(b.email || '').toLowerCase().trim(), code = String(b.code || '').trim(), L = db.prepare("SELECT u.*, c.code FROM users u JOIN companies c ON c.id=u.company WHERE u.email=? AND u.active=1 AND (?='' OR c.code=?) LIMIT 5").all(email, code, code), ok = await Promise.all(L.map(u => okPwLater(b.password, u.pw))); return L.filter((u, i) => ok[i]); },
    async find(b) { const L = await this.candidates(b);
      if (L.length > 1) fail('이 이메일로 가입한 회사가 여러 곳입니다. 회사코드를 적으세요', 409); return L[0] || fail('이메일과 비밀번호를 확인하세요. 회사코드를 적었다면 그것도 확인하세요', 401);
    },
    api: {
      'GET start'(c, b, q, req) { return isDemo(c.s.co) ? { demo: true, off: [], hide: true, steps: [] } : steps(c, req); },
      'POST start'(c, b) {
        const s = c.s, me = mine(s, c.user.id);
        if (Array.isArray(b.off)) { isAdmin(c); const off = MODULES.map(m => m.key).filter(k => b.off.includes(k) && !CORE.includes(k)), r = mine(s, 'company'); s.upd(r.id, { off, lite: b.lite === undefined ? r.lite : !!b.lite }); c.log('system', '쓰는 업무 정하기', off.join(', ') || '모두 사용'); return { msg: '쓰는 업무를 저장했습니다. 언제든 바꿀 수 있습니다' }; }
        if (b.skip) s.upd(me.id, { skip: b.undo ? me.skip.filter(k => k !== b.skip) : [...new Set([...me.skip, String(b.skip).slice(0, 20)])] }); if ('hide' in b) s.upd(me.id, { hide: !!b.hide }); if (b.done === 'pin') s.upd(me.id, { pin: true }); return { ok: 1 };
      },
      'POST invites'(c, b) {
        isAdmin(c); const L = Array.isArray(b.people) ? b.people.filter(p => String(p.name || '').trim()) : [], s = c.s; if (!L.length || L.length > 50) fail('초대할 사람을 1명에서 50명까지 적으세요'); let code = Math.max(1000, ...s.all('employee').map(e => +e.code || 0)); const eyes = s.policy('system', 'fourEyes'), used = new Set();
        return { rows: L.map(p => {
          const name = String(p.name).trim().slice(0, 60), email = String(p.email || '').toLowerCase().trim(), role = Object.hasOwn(ROLES, p.role) || s.all('bundle', x => x.name === p.role).length ? p.role : '일반'; if (email && !/^\S+@\S+\.\S+$/.test(email)) fail(`${name}: 이메일을 확인하세요`); if (email && db.prepare('SELECT 1 FROM users WHERE company=? AND email=?').get(s.co, email)) fail(`${name}: 이미 가입한 이메일입니다`); if (p.dept) s.need(p.dept, 'dept');
          // The same person keeps one employee record: invited twice (the older link stops working), or registered as an employee first and known by the name alone.
          const has = x => db.prepare('SELECT 1 FROM users WHERE company=? AND emp=?').get(s.co, x.id), named = s.all('employee', x => x.name === name && x.status !== '퇴사' && !has(x) && !(email && x.email)); let e = email && s.all('employee', x => x.email === email && x.status !== '퇴사')[0] || (named.length === 1 && !used.has(named[0].id) ? named[0] : undefined); if (e) { used.add(e.id); if (email && !e.email || p.dept && !e.dept) s.upd(e.id, { email: e.email || email || undefined, dept: e.dept || p.dept || undefined }); if (has(e)) fail(`${name}: 이미 계정이 있는 직원입니다`); for (const v of s.all('invite', v => v.emp === e.id && v.status === '대기')) s.del(v.id); } else e = s.ins('employee', { code: String(++code), name, email: email || undefined, dept: p.dept || undefined, joined: today(), kind: '정규직', dependents: 1, group: s.all('workgroup')[0]?.id }, '재직');
          const token = mint(db, 24); s.ins('invite', { hash: sha(token), emp: e.id, role: eyes ? '일반' : role, exp: Date.now() + 7 * 864e5 }, '대기'); c.log('system', '초대 링크 발급', name, eyes ? '일반' : role); return { name, role: eyes ? '일반' : role, token };
        }), msg: eyes ? '권한 승인 정책이 켜져 있어 모두 일반 권한으로 초대했습니다' : undefined };
      },
      'POST pair'(c) { const s = c.s; for (const r of s.all('pair', r => r.user === c.user.id || r.exp < Date.now())) s.del(r.id); const t = mint(db, 24); s.ins('pair', { user: c.user.id, hash: sha(t), exp: Date.now() + 3 * 6e4 }); c.log('system', '휴대폰 연결 QR', c.user.email); return { token: t, sec: 180 }; },
      'GET pair'(c) { return { waiting: c.s.all('pair', r => r.user === c.user.id && r.exp > Date.now()).length > 0 }; },
      'POST pairuse'(c, b, q, req) {
        limit('pair:' + req.ip, 20, 6e5, true); const r = db.prepare("SELECT id,company FROM records WHERE type='pair' AND json_extract(data,'$.hash')=?").get(sha(String(b.token || ''))), s0 = r && new Store(db, r.company), p = s0 && s0.get(r.id), u = p && p.exp > Date.now() && db.prepare('SELECT * FROM users WHERE id=? AND company=? AND active=1').get(p.user, r.company);
        if (!u) limit('pair:' + req.ip, 20, 6e5), fail('QR이 만료됐거나 이미 쓴 것입니다. PC에서 QR을 새로 띄우세요', 404); if (b.look) return { company: company(u.company).name, person: u.name };
        const s = new Store(db, u.company, u); return s.tx(() => { s.del(p.id); s.upd(mine(s, u.id).id, { phone: true }); const dev = device(s, u, req, false); if (!dev.ok) return { device: dev.state, _dev: dev.token }; s.audit('system', '휴대폰 연결', u.email); return { _cookie: session(u), _dev: dev.token, ok: 1 }; });
      },
      'POST recovery'(c, b) { if (isDemo(c.s.co)) fail('체험 회사에서는 만들 수 없습니다', 403); limit('pw:' + c.user.id, 8, 6e5); if (!okPw(b.password, db.prepare('SELECT pw FROM users WHERE id=?').get(c.user.id).pw)) fail('비밀번호가 다릅니다'); c.log('system', '복구 코드 발급', c.user.email); return { key: newKey(c.s, c.user.id) }; },
      'POST recover'(c, b, q, req) {
        limit('rec:' + req.ip, 8, 6e5); const r = db.prepare("SELECT id,company,data FROM records WHERE type='recovery' AND json_extract(data,'$.hash')=?").get(sha(clean(b.key))), u = r && db.prepare('SELECT * FROM users WHERE id=? AND active=1').get(JSON.parse(r.data).user);
        if (!u || u.email !== String(b.email || '').toLowerCase().trim()) fail('이메일이나 복구 코드가 맞지 않습니다', 401); const s = new Store(db, u.company, u); checkPw(b.password, u.email, s.policy('login', 'minPassword'));
        return s.tx(() => { setPw(s, u.id, b.password); s.audit('system', '복구 코드로 비밀번호 변경', u.email); return { key: newKey(s, u.id), code: company(u.company).code }; });
      },
      // Password reset by mail. The answer is the same whether or not the address exists; the mail goes out after the answer.
      'GET forgot'() { return { on: !!mailOn() }; },
      'POST forgot'(c, b, q, req) {
        if (!mailOn()) fail('메일로 비밀번호를 다시 정하는 기능은 아직 설정되지 않았습니다. 복구 코드를 쓰거나 회사 관리자에게 부탁하세요', 503); const email = String(b.email || '').toLowerCase().trim(), code = String(b.code || '').trim(); if (!isMail(email)) fail('이메일을 확인하세요'); limit('forgot:' + req.ip, 10, 36e5); limit('forgot:' + email, 3, 36e5);
        c.after = () => { const L = db.prepare("SELECT u.id, c.code, c.name FROM users u JOIN companies c ON c.id=u.company WHERE u.email=? AND u.active=1 AND c.code<>'000000' AND (?='' OR c.code=?) LIMIT 5").all(email, code, code); if (L.length) return mail(email, '[Dawith ONE] 비밀번호 다시 정하기', `비밀번호를 다시 정하려면 아래 주소를 여세요. 30분 안에 한 번만 쓸 수 있습니다.\n\n${L.map(u => `${plain(u.name)} (회사코드 ${u.code})\n${mailOn().url}/#reset=${mintToken(db, 'reset', { user: u.id }, RESET)}`).join('\n\n')}\n\n요청하지 않았다면 이 메일을 무시하세요. 비밀번호는 바뀌지 않습니다.`); };
        return { msg: '가입한 이메일이라면 비밀번호를 다시 정하는 메일을 보냈습니다. 몇 분 안에 오지 않으면 스팸함을 확인하세요' };
      },
      'POST reset'(c, b, q, req) {
        limit('reset:' + req.ip, 20, 36e5, true); const v = readToken(db, 'reset', b.token), u = v && db.prepare('SELECT * FROM users WHERE id=? AND active=1').get(v.user); if (!u) limit('reset:' + req.ip, 20, 36e5), fail('쓸 수 없는 링크입니다. 비밀번호 찾기를 다시 요청하세요', 404); const co = company(u.company); if (b.look) return { company: co.name, code: co.code, email: u.email };
        const s = new Store(db, u.company, u); checkPw(b.password, u.email, s.policy('login', 'minPassword')); return s.tx(() => { setPw(s, u.id, b.password); verified(u.company, u.email); s.audit('system', '메일로 비밀번호 변경', u.email); return { code: co.code, msg: '비밀번호를 바꿨습니다. 새 비밀번호로 로그인하세요' }; });
      },
      'POST verify'(c, b, q, req) {
        limit('verify:' + req.ip, 20, 36e5, true); const v = readToken(db, 'verify', b.token), co = v && db.prepare('SELECT id,name FROM companies WHERE id=?').get(v.company); if (!co) limit('verify:' + req.ip, 20, 36e5), fail('쓸 수 없는 링크입니다. 로그인한 뒤 확인 메일을 다시 받으세요', 404);
        return db.tx(() => { verified(co.id, v.email); sweep(db, x => x.company === co.id); new Store(db, co.id).audit('system', '가입 이메일 확인', v.email); return { company: co.name, msg: '이메일을 확인했습니다' }; });
      },
      'POST verifymail'(c) { isAdmin(c); if (!mailOn()) fail('확인 메일을 보내는 기능이 아직 설정되지 않았습니다', 503); const to = pending(c.s.co); if (!to) return { msg: '이미 확인한 회사입니다' }; limit('verifymail:' + c.s.co, 3, 36e5); c.after = () => sendVerify(c.s.co, to); return { msg: `${to}(으)로 확인 메일을 보냈습니다` }; },
    },
  };
}
