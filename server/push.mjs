// Web Push without payload: the push only wakes the service worker, which then reads the text from /api/push with the user's own session.
// Business text therefore never passes through Google, Apple or Mozilla.
const b64 = b => Buffer.from(b).toString('base64url'), KEY = { name: 'ECDSA', namedCurve: 'P-256' };
const HOST = /^(fcm\.googleapis\.com|[\w.-]+\.push\.services\.mozilla\.com|web\.push\.apple\.com|[\w.-]+\.notify\.windows\.com)$/;
export const okEndpoint = s => { try { const u = new URL(s); return u.protocol === 'https:' && !u.port && HOST.test(u.hostname) && s.length < 1000; } catch { return false; } };

export function createPush(db, { enc, dec, fetch }) {
  let ready;
  const keys = () => ready ??= (async () => {
    const get = () => db.prepare("SELECT value FROM meta WHERE key='vapid'").get()?.value;
    if (!get()) { const k = await crypto.subtle.generateKey(KEY, true, ['sign', 'verify']); db.prepare("INSERT OR IGNORE INTO meta VALUES('vapid',?)").run(enc(JSON.stringify(await crypto.subtle.exportKey('jwk', k.privateKey)))); }
    const jwk = JSON.parse(dec(get())), pub = b64(Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, 'base64url'), Buffer.from(jwk.y, 'base64url')]));
    return { pub, priv: await crypto.subtle.importKey('jwk', jwk, KEY, false, ['sign']) };
  })().catch(e => { ready = null; throw e; });
  async function one(x) {
    const { pub, priv } = await keys(), u = new URL(x.endpoint), head = b64(JSON.stringify({ typ: 'JWT', alg: 'ES256' })) + '.' + b64(JSON.stringify({ aud: u.origin, exp: Math.floor(Date.now() / 1000) + 43200, sub: x.origin }));
    const sig = b64(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, priv, Buffer.from(head)));
    const r = await fetch(u.href, { method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(8000), headers: { authorization: `vapid t=${head}.${sig}, k=${pub}`, ttl: '86400', urgency: 'high', 'content-length': '0' } });
    if (r.status === 404 || r.status === 410) db.prepare('DELETE FROM pushes WHERE endpoint=?').run(x.endpoint);
  }
  // Users waiting for a push are collected by Store.ins while the business transaction runs.
  async function flush() {
    const users = [...db.pending || []]; db.pending?.clear(); const L = users.flatMap(u => db.prepare('SELECT endpoint,origin FROM pushes WHERE user=?').all(u));
    await Promise.allSettled(L.map(one));
  }
  return { keys, flush };
}
