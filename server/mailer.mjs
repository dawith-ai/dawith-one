// Outgoing mail. Messages wait in the database, so a mail server that is down never blocks or loses business data.
import { Store, fail } from './db.mjs'; import { smtp, mime, isMail, PORTS } from './smtp.mjs';
const MAX = 5, DAILY = 500;
// Mail the service itself sends: address checks and password links. Off unless every setting is there.
// Links are built from PLATFORM_URL only, because a Host header can be forged.
export function platform(e = process.env) {
  const host = e.PLATFORM_SMTP_HOST, port = Number(e.PLATFORM_SMTP_PORT) || 465, user = e.PLATFORM_SMTP_USER, pass = e.PLATFORM_SMTP_PASS, from = e.PLATFORM_SMTP_FROM || user, url = String(e.PLATFORM_URL || '').replace(/\/+$/, '');
  return host && user && pass && PORTS.includes(port) && isMail(from) && /^(https:\/\/|http:\/\/(localhost|127\.0\.0\.1)(:|$))/.test(url) ? { host, port, user, pass, from, url } : null;
}
export function createMailer(db, { enc, dec, dial, fileOf }) {
  let running = false; const config = s => s.all('mailcfg')[0];
  const save = (s, b) => {
    const o = config(s), host = String(b.host || '').trim().toLowerCase(), port = Number(b.port) || 465, from = String(b.from || '').trim(), user = String(b.user || '').trim(), pass = b.pass && !/^•+$/.test(b.pass) ? enc(String(b.pass)) : o?.pass;
    if (b.off) { if (o) s.del(o.id); return { msg: '외부 메일 발송을 껐습니다' }; }
    if (!/^(?=.{4,253}$)([a-z0-9-]+\.)+[a-z]{2,}$/.test(host)) fail('메일 서버 주소를 확인하세요. 예: smtp.example.com'); if (!PORTS.includes(port)) fail(`포트는 ${PORTS.join(', ')} 중 하나여야 합니다`); if (!isMail(from)) fail('보내는 주소를 확인하세요'); if (!user || !pass) fail('아이디와 비밀번호를 적으세요');
    // A saved password must never be sent to a server other than the one it was entered for.
    if (o && (o.host !== host || o.user !== user) && pass === o.pass) fail('서버나 아이디를 바꿀 때는 비밀번호를 다시 적으세요');
    const v = { host, port, from, user, pass }; o ? s.upd(o.id, v) : s.ins('mailcfg', v); return { msg: '저장했습니다. 시험 메일로 확인하세요' };
  };
  const deliver = (s, m, to) => { const k = config(s) || fail('메일 발송 서버가 설정되지 않았습니다'), co = db.prepare('SELECT name FROM companies WHERE id=?').get(s.co).name, files = [m.file, ...m.files || []].filter(Boolean).map(f => fileOf(s.co, f.split('|')[0])); return smtp(dial, { ...k, pass: dec(k.pass) }, { to, message: mime({ from: k.from, fromName: `${m.fromName} (${co})`, to: list(m.to), cc: list(m.cc), replyTo: isMail(m.from) ? m.from : undefined, subject: m.name, text: m.body, files }) }); };
  const list = v => String(v || '').split(',').map(x => x.trim()).filter(isMail);
  // Puts the outside recipients of a saved mail in the queue; returns false when the company has no mail server.
  const queue = (s, mail, to) => { if (!config(s)) return false; const day = new Date(Date.now() - 864e5).toISOString(); if (s.all('outmail', x => x._at > day).reduce((a, x) => a + x.to.length, 0) + to.length > DAILY) fail(`외부 메일은 하루 ${DAILY}명까지 보낼 수 있습니다`); s.ins('outmail', { mail: mail.id, to, tries: 0, next: 0 }, '대기'); db.outmail = true; return true; };
  async function flush(all) {
    if (running || !all && !db.outmail) return; running = true; db.outmail = false;
    try {
      for (const r of db.prepare("SELECT id,company FROM records WHERE type='outmail' AND status='대기' ORDER BY ord LIMIT 50").all()) {
        const s = new Store(db, r.company), x = s.get(r.id); if (!x || x.next > Date.now()) continue; const m = s.get(x.mail, 'mail'); if (!m) { s.upd(x.id, {}, '실패'); continue; }
        let err; try { await deliver(s, m, x.to); } catch (e) { err = e; }
        s.tx(() => {
          const now = s.get(m.id, 'mail'); if (!err) { s.upd(x.id, { error: undefined, sentAt: new Date().toISOString() }, '보냄'); if (now) s.upd(m.id, { outState: '보냄', outError: undefined }); return; }
          const tries = x.tries + 1, end = err.permanent || tries >= MAX, msg = String(err.message || err).slice(0, 300); s.upd(x.id, { tries, error: msg, next: Date.now() + 6e4 * 4 ** tries }, end ? '실패' : '대기'); if (now) s.upd(m.id, { outState: end ? '실패' : '다시 시도', outError: msg });
          if (end) s.ins('notif', { user: m.owner, text: `외부 메일을 보내지 못했습니다: ${m.name}`, link: 'mail/p:mail?open=' + m.id, at: new Date().toISOString() }, '새');
        });
      }
    } finally { running = false; }
  }
  const test = (s, user) => { if (!isMail(user.email)) fail('내 계정의 이메일이 올바르지 않습니다'); return deliver(s, { from: user.email, fromName: user.name, to: user.email, name: 'Dawith ONE 시험 메일', body: '메일 발송 서버가 연결됐습니다.' }, [user.email]).catch(e => fail(`보내지 못했습니다: ${String(e.message).slice(0, 200)}`)); };
  // One retry, then only the log knows: the person can ask for another mail. Addresses stay out of the log.
  const service = async (to, subject, text) => { const k = platform(); if (!k || !isMail(to)) return; const message = mime({ from: k.from, fromName: 'Dawith ONE', to: [to], subject, text }); for (let i = 0; i < 2; i++) try { return await smtp(dial, k, { to: [to], message }); } catch (e) { if (i || e.permanent) return console.error('platform mail failed', String(e.message).replace(/\S+@\S+/g, '***')); } };
  return { config, save, queue, flush, test, service };
}
