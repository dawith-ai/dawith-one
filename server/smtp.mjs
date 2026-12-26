// Sends one message over SMTP. TLS is mandatory: either from the start (465) or by STARTTLS. `dial` hides the difference between Node and Workers sockets.
import { randomUUID } from 'node:crypto';
export const PORTS = [465, 587, 2525];
export const isMail = a => typeof a === 'string' && a.length < 255 && /^[^\s<>"(),:;@\\\x00-\x1f\x7f-\uffff]+@[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?\.[a-z0-9-]{2,}$/i.test(a);
const b64 = v => Buffer.from(v).toString('base64'), wrap = s => s.replace(/.{76}(?=.)/g, '$&\r\n'), flat = v => String(v ?? '').replace(/[\r\n\0]+/g, ' ').trim();
// Header words are split on character boundaries so that each encoded word stays under 75 characters.
const word = v => { v = flat(v); if (/^[\x20-\x7e]*$/.test(v)) return v; const o = []; let c = ''; for (const ch of v) { if (Buffer.byteLength(c + ch) > 42) { o.push(c); c = ''; } c += ch; } if (c) o.push(c); return o.map(x => `=?UTF-8?B?${b64(x)}?=`).join('\r\n '); };
export function mime({ from, fromName, to, cc, replyTo, subject, text, files = [], date = new Date() }) {
  const id = `<${randomUUID()}@${from.split('@')[1]}>`, box = 'b' + randomUUID().replaceAll('-', ''), name = x => /^[\x20-\x7e]*$/.test(flat(x)) ? `"${flat(x).replace(/["\\]/g, '')}"` : word(x), body = `Content-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${wrap(b64(text || ''))}`;
  const head = [`From: ${fromName ? name(fromName) + ' ' : ''}<${from}>`, `To: ${to.join(', ')}`, cc?.length && `Cc: ${cc.join(', ')}`, replyTo && `Reply-To: <${replyTo}>`, `Subject: ${word(subject)}`, `Date: ${date.toUTCString().replace('GMT', '+0000')}`, `Message-ID: ${id}`, 'MIME-Version: 1.0'].filter(Boolean);
  if (!files.length) return `${head.join('\r\n')}\r\n${body}\r\n`; const fn = f => `UTF-8''${encodeURIComponent(flat(f.name)).replace(/['()*]/g, c => '%' + c.charCodeAt(0).toString(16))}`;
  return `${head.join('\r\n')}\r\nContent-Type: multipart/mixed; boundary="${box}"\r\n\r\n--${box}\r\n${body}\r\n${files.map(f => `--${box}\r\nContent-Type: application/octet-stream\r\nContent-Transfer-Encoding: base64\r\nContent-Disposition: attachment; filename*=${fn(f)}\r\n\r\n${wrap(b64(f.data))}\r\n`).join('')}--${box}--\r\n`;
}
export async function smtp(dial, cfg, { to, message }) {
  let sock; const stop = setTimeout(() => sock?.close(), 25000);
  try {
    sock = await dial({ host: cfg.host, port: cfg.port, secure: cfg.port === 465 }); let buf = '';
    const reply = async () => { for (;;) { const m = buf.match(/^(?:\d{3}-[^\n]*\n)*(\d{3})(?: [^\n]*)?\r?\n/); if (m) { buf = buf.slice(m[0].length); return { code: +m[1], text: m[0].trim() }; } const x = await sock.read(); if (!x) throw new Error('메일 서버가 연결을 끊었습니다'); buf += Buffer.from(x).toString('latin1'); if (buf.length > 65536) throw new Error('메일 서버 응답이 올바르지 않습니다'); } };
    const say = async (line, ok, what) => { if (line !== null) await sock.write(line + '\r\n'); const r = await reply(); if (![].concat(ok).includes(r.code)) { const e = new Error(`${what} (${r.code} ${r.text.replace(/^\d{3}[- ]/, '').slice(0, 160)})`); e.permanent = r.code >= 500; throw e; } return r; };
    const hello = () => say('EHLO dawith-one', 250, '메일 서버가 인사를 거절했습니다'); await say(null, 220, '메일 서버가 연결을 거절했습니다'); let h = await hello();
    if (cfg.port !== 465) { if (!/STARTTLS/i.test(h.text)) throw new Error('이 메일 서버는 암호화 연결을 지원하지 않습니다'); await say('STARTTLS', 220, '암호화를 시작하지 못했습니다'); if (buf) throw new Error('메일 서버 응답이 올바르지 않습니다'); await sock.startTls(); h = await hello(); }
    if (/AUTH[^\n]*PLAIN/i.test(h.text)) await say('AUTH PLAIN ' + b64(`\0${cfg.user}\0${cfg.pass}`), 235, '메일 서버 로그인에 실패했습니다'); else { await say('AUTH LOGIN', 334, '메일 서버 로그인에 실패했습니다'); await say(b64(cfg.user), 334, '메일 서버 로그인에 실패했습니다'); await say(b64(cfg.pass), 235, '메일 서버 로그인에 실패했습니다'); }
    await say(`MAIL FROM:<${cfg.from}>`, 250, '보내는 주소를 거절했습니다'); for (const a of to) await say(`RCPT TO:<${a}>`, [250, 251], `${a} 주소를 거절했습니다`); await say('DATA', 354, '본문을 거절했습니다');
    await sock.write(message.replace(/^\./gm, '..')); await say('.', 250, '메일을 거절했습니다'); await sock.write('QUIT\r\n').catch(() => {});
  } finally { clearTimeout(stop); sock?.close(); }
}
