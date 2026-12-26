// Groupware odds and ends: a calendar address for phones, shared mailboxes and mail folders, the messenger inbox, job bundles, screen counters.
import { Store, fail, mint, sha, today, addDays, ipIn } from './db.mjs'; import { MODULES } from '../shared/menu.mjs'; import { ROLES } from '../shared/roles.mjs'; import { briefOf, briefAll, BRIEF } from './domain.mjs';
const PARTS = ['내 일정', '내 예약', '내 휴가', '업무 마감', '회사 휴일'], UX = ['open', 'back', 'rage', 'fail', 'zero', 'deny', 'phone'], MAILBOX = /^\S+@\S+\.\S+$/;

// ── iCalendar ── times are Korean; the file carries them in UTC so that every calendar app agrees.
const text = v => String(v ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n').replace(/[\x00-\x08\x0b-\x1f]/g, ''), flat = d => d.replaceAll('-', '');
const fold = l => { const out = []; let b = Buffer.from(l), n = 75; while (b.length > n) { let k = n; while ((b[k] & 0xc0) === 0x80) k--; out.push(b.subarray(0, k)); b = b.subarray(k); n = 74; } return [...out, b].map(x => x.toString()).join('\r\n '); };
const utc = (d, t) => new Date(Date.parse(`${d}T${t}:00Z`) - 324e5).toISOString().replace(/[-:]|\.\d{3}/g, '');
export function calendar(name, L) {
  const at = v => new Date(v || Date.now()).toISOString().replace(/[-:]|\.\d{3}/g, ''), one = e => ['BEGIN:VEVENT', `UID:${e.id}@dawith-one`, `DTSTAMP:${at(e.at)}`, ...(e.from ? [`DTSTART:${utc(e.date, e.from)}`, `DTEND:${utc(e.date, e.to && e.to > e.from ? e.to : e.from.slice(0, 2) < '23' ? String(+e.from.slice(0, 2) + 1).padStart(2, '0') + e.from.slice(2) : '23:59')}`] : [`DTSTART;VALUE=DATE:${flat(e.date)}`, `DTEND;VALUE=DATE:${flat(addDays(e.end || e.date, 1))}`]), `SUMMARY:${text(e.name)}`, ...(e.place ? [`LOCATION:${text(e.place)}`] : []), ...(e.note ? [`DESCRIPTION:${text(e.note.slice(0, 500))}`] : []), 'END:VEVENT'];
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Dawith ONE//KO', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', `X-WR-CALNAME:${text(name)}`, 'X-WR-TIMEZONE:Asia/Seoul', 'REFRESH-INTERVAL;VALUE=DURATION:PT1H', ...L.flatMap(one), 'END:VCALENDAR', ''].map(fold).join('\r\n');
}
function events(s, u, parts) {
  const a = addDays(today(), -60), z = addDays(today(), 400), on = k => parts.includes(k), at = r => r._up || r._at, L = [];
  if (on('내 일정')) for (const r of s.all('schedule', r => r._by === u.id && r.date >= a && r.date <= z)) L.push({ id: r.id, at: at(r), date: r.date, from: r.from, to: r.to, name: r.name, place: r.place, note: r.note });
  if (!u.emp) return L; const mine = r => r.employee === u.emp;
  if (on('내 예약')) for (const r of s.all('reservation', r => mine(r) && r.status === '승인' && r.date >= a && r.date <= z)) L.push({ id: r.id, at: at(r), date: r.date, from: r.from, to: r.to, name: `${r.name || '예약'} (${r.resource})`, place: r.resource });
  if (on('내 휴가')) for (const r of s.by('leave', 'employee', u.emp)) if (r.status === '승인' && r.to >= a && r.from <= z) L.push({ id: r.id, at: at(r), date: r.from, end: r.to, name: r.kind });
  if (on('업무 마감')) for (const r of s.by('task', 'assignee', u.emp)) if (r.due >= a && r.due <= z && !['완료', '보류'].includes(r.status)) L.push({ id: r.id, at: at(r), date: r.due, name: `마감: ${r.name}` });
  if (on('회사 휴일')) for (const r of s.all('holiday', r => r.kind !== '정상 근무' && r.date <= z && (r.end || r.date) >= a)) L.push({ id: r.id, at: at(r), date: r.date, end: r.end, name: r.name });
  return L;
}

export function createOffice(db, { limit, gate, chans, isDemo, lvl, isAdmin }) {
  const user = (s, id) => db.prepare('SELECT id,name,email,emp FROM users WHERE id=? AND company=? AND active=1').get(id, s.co), linkOf = c => c.s.all('icslink', x => x.user === c.user.id)[0];
  const groupsOf = c => c.s.all('mailgroup', g => g.members.includes(c.user.id)), set = c => c.s.all('mailset', x => x.user === c.user.id)[0], cap = v => Math.min(1000, Math.max(0, Math.round(Number(v)) || 0));
  const office = {
    // Mail a person may open: their own, and that of the shared mailboxes they belong to.
    owns: (c, m) => m.owner === c.user.id || String(m.owner).startsWith('group:') && !!c.s.get(m.owner.slice(6), 'mailgroup')?.members.includes(c.user.id),
    groupAt: (s, a) => s.all('mailgroup', g => g.email === a)[0], groupsOf,
    api: {
      'GET icslink'(c) { const k = linkOf(c); return { on: !!k, parts: k?.parts || PARTS.slice(0, 4), all: PARTS, last: k?.last, allowed: c.s.policy('system', 'calLink') }; },
      'POST icslink'(c, b) {
        const o = linkOf(c), parts = PARTS.filter(p => Array.isArray(b.parts) && b.parts.includes(p)); if (b.off) { if (o) c.s.del(o.id); c.log('portal', '달력 연결 끊기', c.user.name); return { msg: '달력 연결을 끊었습니다. 전에 만든 주소는 더 이상 열리지 않습니다' }; }
        if (isDemo(c.s.co)) fail('여러 사람이 함께 쓰는 체험 회사에서는 만들 수 없습니다', 403); if (!c.s.policy('system', 'calLink')) fail('달력 연결을 쓰지 않는 회사입니다', 403); if (!parts.length) fail('달력에 보일 것을 고르세요'); if (o && b.keep) { c.s.upd(o.id, { parts }); return { msg: '달력에 보일 것을 바꿨습니다. 휴대폰에는 다음에 새로 읽을 때 반영됩니다' }; }
        const t = mint(db, 32), v = { user: c.user.id, hash: sha(t), parts, last: undefined }; o ? c.s.upd(o.id, v) : c.s.ins('icslink', v); c.log('portal', '달력 연결 만들기', c.user.name); return { token: t, msg: '달력 주소를 만들었습니다' };
      },
      'GET ics/:token'(c, b, q, req, token) {
        const r = db.prepare("SELECT id,company FROM records WHERE type='icslink' AND json_extract(data,'$.hash')=?").get(sha(token.replace(/\.ics$/, ''))); if (!r) { limit('ics:' + req.ip, 30, 6e4); fail('없는 주소입니다', 404); } limit('ics:' + r.id, 30, 6e4); const s = new Store(db, r.company), k = s.get(r.id), u = user(s, k.user); gate(db, r.company, { method: 'GET', path: 'ics' }); if (!u || !s.policy('system', 'calLink')) fail('없는 주소입니다', 404);
        if (k.last !== today()) s.upd(k.id, { last: today() }); return { _raw: Buffer.from(calendar(`${db.prepare('SELECT name FROM companies WHERE id=?').get(s.co).name} ${u.name}`, events(s, u, k.parts))), headers: { 'content-type': 'text/calendar; charset=utf-8', 'content-disposition': 'inline; filename="dawith-one.ics"' } };
      },

      'GET mailset'(c) { const adm = c.user.role === 'admin'; return { people: [...db.prepare('SELECT name,email,emp FROM users WHERE company=? AND active=1 ORDER BY name').all(c.s.co).map(u => ({ name: u.name, email: u.email, dept: c.s.get(c.s.get(u.emp)?.dept)?.name })), ...c.s.all('mailgroup').map(g => ({ name: g.name, email: g.email, dept: '공용메일' }))], folders: set(c)?.folders || [], groups: groupsOf(c).map(g => ({ id: g.id, name: g.name, email: g.email })), ...(adm ? { all: c.s.all('mailgroup').map(g => ({ id: g.id, name: g.name, email: g.email, members: g.members, box: !!c.s.all('mailbox', k => k.user === 'group:' + g.id).length })), users: db.prepare('SELECT id,name FROM users WHERE company=? AND active=1').all(c.s.co) } : {}) }; },
      'POST mailfolder'(c, b) {
        const o = set(c), L = o?.folders || [], name = String(b.name || '').trim().slice(0, 30), put = folders => o ? c.s.upd(o.id, { folders }) : c.s.ins('mailset', { user: c.user.id, folders }); if (!name) fail('메일함 이름을 적으세요');
        if (b.off) { put(L.filter(x => x !== name)); for (const m of c.s.all('mail', m => m.owner === c.user.id && m.box === name)) c.s.upd(m.id, { box: undefined }); return { msg: '메일함을 지웠습니다. 안에 있던 메일은 받은편지함으로 돌아갑니다' }; }
        if (b.to) { const to = String(b.to).trim().slice(0, 30); if (!L.includes(name)) fail('없는 메일함입니다'); if (!to || L.includes(to)) fail('다른 이름을 적으세요'); put(L.map(x => x === name ? to : x)); for (const m of c.s.all('mail', m => m.owner === c.user.id && m.box === name)) c.s.upd(m.id, { box: to }); return { msg: '이름을 바꿨습니다' }; }
        if (L.includes(name)) fail('이미 있는 메일함입니다'); if (L.length >= 30) fail('메일함은 30개까지 만들 수 있습니다'); put([...L, name]); return { msg: '메일함을 만들었습니다' };
      },
      'POST mailgroup'(c, b) {
        isAdmin(c); const s = c.s, o = b.id && s.need(b.id, 'mailgroup'); if (b.off) { if (!o) fail('없는 공용메일입니다'); if (s.all('mail', m => m.owner === 'group:' + o.id).length && !b.sure) return { ask: `${o.name}에 받은 메일이 있습니다. 공용메일을 지우면 그 메일도 함께 지워집니다.` }; for (const m of s.all('mail', m => m.owner === 'group:' + o.id)) s.del(m.id); for (const k of s.all('mailbox', k => k.user === 'group:' + o.id)) s.del(k.id); s.del(o.id); c.log('mail', '공용메일 삭제', o.name); return { msg: '공용메일을 지웠습니다' }; }
        const name = String(b.name || '').trim().slice(0, 40), email = String(b.email || '').trim().toLowerCase(), ok = new Set(db.prepare('SELECT id FROM users WHERE company=? AND active=1').all(s.co).map(u => u.id)), members = [...new Set(Array.isArray(b.members) ? b.members : [])].filter(x => ok.has(x));
        if (!name) fail('이름을 적으세요'); if (!MAILBOX.test(email) || email.length > 120) fail('주소를 확인하세요'); if (!members.length) fail('함께 볼 사람을 고르세요'); if (db.prepare('SELECT 1 FROM users WHERE company=? AND email=?').get(s.co, email) || s.all('mailgroup', g => g.email === email && g.id !== o?.id).length) fail('이미 쓰는 주소입니다');
        const v = { name, email, members }; o ? s.upd(o.id, v) : s.ins('mailgroup', v); c.log('mail', o ? '공용메일 변경' : '공용메일 만들기', name, `${members.length}명`); return { msg: '공용메일을 저장했습니다' };
      },

      // Threads I take part in, what I asked to be reminded of, and today's list, in one place.
      'GET inbox'(c) {
        const s = c.s, me = c.user.id, ok = Object.fromEntries(chans(c).map(x => [x.id, x])), names = Object.fromEntries(db.prepare('SELECT id,name FROM users WHERE company=?').all(s.co).map(u => [u.id, u.name])), from = new Date(Date.now() - 30 * 864e5).toISOString(), M = s.all('message', m => ok[m.channel] && !m.deleted), by = Object.groupBy(M.filter(m => m.parent), m => m.parent), T = [];
        for (const m of M) { const L = by[m.id]; if (!L || L.at(-1)._at < from || m.user !== me && !L.some(x => x.user === me)) continue; const z = L.at(-1), x = ok[m.channel]; T.push({ id: m.id, channel: x.id, room: x.kind === 'dm' ? x.members.filter(i => i !== me).map(i => names[i]).join(', ') || '나와의 채팅' : '# ' + x.name, text: (m.text || '파일').slice(0, 100), n: L.length, last: `${z.author}: ${(z.text || '파일').slice(0, 100)}`, at: z._at, wait: z.user !== me }); }
        const p = s.all('chatpref', x => x.user === me)[0], u = user(s, me);
        return { threads: T.sort((a, b) => a.at < b.at ? 1 : -1).slice(0, 50), later: s.all('chatlater', x => x.user === me && x.status === '예약').sort((a, b) => a.at < b.at ? -1 : 1).map(x => ({ id: x.id, text: x.text.slice(0, 200), at: x.at, remind: x.remind, name: s.get(x.channel)?.name })), brief: u?.emp ? briefOf(s, u, today(), p?.parts, briefAll(s, today())) : [], saved: s.all('saved', x => x._by === me).map(x => s.get(x.message, 'message')).filter(m => m && !m.deleted && ok[m.channel]).reverse().slice(0, 50).map(m => ({ id: m.id, channel: m.channel, text: `${m.author}: ${(m.text || '파일').slice(0, 200)}`, at: m._at })), parts: p?.parts || BRIEF.slice(0, 3), all: BRIEF };
      },

      // Job bundles: ready-made and company-made sets of permission levels.
      'GET bundles'(c) { isAdmin(c); return [...Object.entries(ROLES).filter(([k]) => k !== '전체 관리자').map(([name, perms]) => ({ name, perms })), ...c.s.all('bundle').map(b => ({ id: b.id, name: b.name, perms: b.perms }))]; },
      'POST bundles'(c, b) { isAdmin(c); if (b.off) { c.s.del(c.s.need(b.off, 'bundle').id); return { msg: '직무 묶음을 지웠습니다. 이미 준 권한은 그대로입니다' }; } const name = String(b.name || '').replace(/[,|]/g, ' ').trim().slice(0, 30), perms = Object.fromEntries(MODULES.map(m => [m.key, Math.min(3, Math.max(0, Math.round(Number(b.perms?.[m.key])) || 0))])); if (!name) fail('이름을 적으세요'); if (Object.hasOwn(ROLES, name)) fail('기본 묶음과 다른 이름을 적으세요'); const o = c.s.all('bundle', x => x.name === name)[0]; o ? c.s.upd(o.id, { perms }) : c.s.ins('bundle', { name, perms }); c.log('system', '직무 묶음 저장', name); return { msg: `${name} 직무 묶음을 저장했습니다` }; },

      // Counts per screen and day. Nothing here says who, and the names of screens come from the menu only.
      'POST ux'(c, b) {
        if (!c.s.policy('system', 'uxCount') || isDemo(c.s.co)) return {}; limit('ux:' + c.user.id, 30, 6e5); const known = new Set(MODULES.flatMap(m => m.groups.flatMap(g => g.items.map(i => `${m.key}/${i[1].split('?')[0]}`)))), t = today(), day = Object.fromEntries(c.s.all('uxday', r => r.date === t).map(r => [r.screen, r]));
        for (const [screen, v] of Object.entries(b.screens && typeof b.screens === 'object' ? b.screens : {}).slice(0, 60)) { if (!known.has(screen) || !v) continue; const o = day[screen], x = Object.fromEntries(UX.map(k => [k, (o?.[k] || 0) + cap(v[k])])); o ? c.s.upd(o.id, x) : c.s.ins('uxday', { date: t, screen, ...x }); } return {};
      },
    },
  };
  return office;
}
export { ipIn };
