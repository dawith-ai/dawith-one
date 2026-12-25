// Incoming mail from outside. Each person connects their own mailbox; new messages are copied in, the original stays on the mail server.
import { Store, fail } from './db.mjs'; import { imap, parseMail } from './imap.mjs';
const EVERY = 3 * 6e4, HOST = /^(?=.{4,253}$)([a-z0-9-]+\.)+[a-z]{2,}$/;
export function createInbox(db, { enc, dec, dial, putFile, cleanName, room, classify }) {
  let running = false; const whose = (c, group) => { if (!group) return c.user.id; if (c.user.role !== 'admin') fail('관리자만 할 수 있습니다', 403); return 'group:' + c.s.need(group, 'mailgroup').id; }, mine = (s, user) => s.all('mailbox', x => x.user === user)[0];
  async function pull(co, id) {
    const s = new Store(db, co), k = s.get(id); let r; if (!k) return 0;
    try { r = await imap(dial, { host: k.host, user: k.login, pass: dec(k.pass) }, { since: k.last || 0, validity: k.validity }); } catch (e) { s.tx(() => { if (s.get(id)) s.upd(id, { at: Date.now(), error: String(e.message || e).slice(0, 300), stop: !!e.permanent, tries: (k.tries || 0) + 1 }); }); throw e; }
    const M = r.mails.filter(m => m.raw).map(m => ({ ...parseMail(m.raw), over: m.over })); return s.tx(() => {
      if (!s.get(id)) return 0; const moved = k.good && r.validity !== k.validity, have = new Set(s.all('mail', m => m.owner === k.user && m.msgid).map(m => m.msgid)), G = k.user.startsWith('group:') && s.get(k.user.slice(6), 'mailgroup'), u = G || db.prepare('SELECT email FROM users WHERE id=?').get(k.user); let n = 0, free = room(co);
      for (const m of M) { if (m.id && have.has(m.id) || !m.from || moved && !(Date.parse(m.at) > k.good - 36e5)) continue; if (m.id) have.add(m.id); const files = [], lost = []; for (const f of m.files.slice(0, 20)) if (f.data.length <= free) { free -= f.data.length; const name = cleanName(f.name); files.push(`${putFile(co, k.user, name, f.mime, f.data)}|${name}`); } else lost.push(f.name); s.ins('mail', { from: m.from, fromName: m.fromName, to: m.to || u?.email || '', cc: m.cc, name: m.name.slice(0, 300), body: (m.over ? '[메일이 커서 제목만 가져왔습니다. 원래 메일함에서 여세요]' : m.body.slice(0, 200000)) + (lost.length ? `\n\n[보관 한도를 넘어 가져오지 못한 첨부: ${lost.join(', ')}]` : ''), file: files[0], files: files.slice(1), msgid: m.id, at: m.at, outside: true, owner: k.user, folder: classify(s, m) }, m.spam ? '스팸' : '받음'); n++; }
      s.upd(id, { last: r.last, validity: r.validity, at: Date.now(), good: Date.now(), error: undefined, tries: 0, stop: undefined, left: r.left }); if (n && k.last) for (const to of G ? G.members : [k.user]) s.ins('notif', { user: to, text: `${G ? G.name + ' 공용메일에 ' : ''}새 메일 ${n}통이 왔습니다`, link: 'mail/p:mail', at: new Date().toISOString() }, '새'); return n;
    });
  }
  return {
    api: {
      'GET mailbox'(c, b, q) { const k = mine(c.s, whose(c, q.group)); return k ? { on: true, host: k.host, login: k.login, pass: '••••••••', error: k.error, stop: !!k.stop, at: k.at } : { on: false, login: c.user.email }; },
      async 'POST mailbox'(c, b) {
        const s = c.s, who = whose(c, b.group), o = mine(s, who); if (b.off) { if (o) s.del(o.id); c.log('mail', '설정', '외부 메일 받기 끔'); return { msg: '외부 메일 받기를 껐습니다. 이미 받은 메일은 그대로 있습니다' }; }
        if (b.now) { if (!o) fail('먼저 메일함을 연결하세요'); if (Date.now() - (o.at || 0) < 1e4) fail('방금 확인했습니다. 잠시 뒤 다시 하세요', 429); let n; try { n = await pull(s.co, o.id); } catch (e) { fail(String(e.message).slice(0, 300)); } return { n, msg: n ? `새 메일 ${n}통을 받았습니다` : '새 메일이 없습니다' }; }
        const host = String(b.host || '').trim().toLowerCase(), login = String(b.login || '').trim(), given = b.pass && !/^•+$/.test(b.pass); if (!HOST.test(host)) fail('받는 메일 서버 주소를 확인하세요. 예: imap.example.com'); if (!login || !given && !o) fail('아이디와 비밀번호를 적으세요'); if (!given && (o.host !== host || o.login !== login)) fail('서버나 아이디를 바꿀 때는 비밀번호를 다시 적으세요');
        const pass = given ? enc(String(b.pass)) : o.pass; try { await imap(dial, { host, user: login, pass: dec(pass) }, { max: 0 }); } catch (e) { fail(`연결하지 못했습니다: ${String(e.message).slice(0, 250)}`); }
        const same = o && o.host === host && o.login === login, id = s.tx(() => { const now = mine(s, who), v = { user: who, host, login, pass, error: undefined, stop: undefined, tries: 0, ...(same ? {} : { last: 0, validity: undefined, good: undefined }) }; c.log('mail', '설정', '외부 메일 받기 연결', host); return now ? (s.upd(now.id, v), now.id) : s.ins('mailbox', v).id; }); const n = await pull(s.co, id).catch(() => 0); return { n, msg: `연결했습니다. 최근 메일 ${n}통을 가져왔습니다` };
      },
    },
    async flush() {
      if (running) return; running = true;
      try { const due = db.prepare("SELECT id,company,data FROM records WHERE type='mailbox'").all().map(r => ({ ...r, k: JSON.parse(r.data) })).filter(r => !r.k.stop && Date.now() - (r.k.at || 0) > (r.k.left ? 0 : EVERY * 2 ** Math.min(6, r.k.tries || 0)) && (r.k.user.startsWith('group:') || db.prepare('SELECT 1 x FROM users WHERE id=? AND active=1').get(r.k.user))).sort((a, b) => (a.k.at || 0) - (b.k.at || 0)).slice(0, 40); await Promise.all([0, 1, 2, 3].map(async () => { for (let r; r = due.shift();) await pull(r.company, r.id).catch(() => {}); })); } finally { running = false; }
    },
  };
}
