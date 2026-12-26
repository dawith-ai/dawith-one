import assert from 'node:assert/strict'; import { randomBytes, webcrypto } from 'node:crypto'; import { openDb } from '../server/sqlite.mjs'; import { createApp } from '../server/http.mjs';
process.env.SIGNUP = 'on'; // the tests make many companies in one place
export async function start(seed, pushFetch, dial, dialDb) {
  const db = openDb(':memory:'); if (seed) (await import('../server/seed.mjs')).seedDemo(db);
  const srv = createApp(db, { key: randomBytes(32), fetch: pushFetch, dial, dialDb }); srv.keepAliveTimeout = 6e4; await new Promise(r => srv.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${srv.address().port}`;
  const client = (headers = {}) => { let cookie = ''; const c = async (path, body, method) => { const r = await fetch(base + '/api/' + path, { method: method || (body === undefined ? 'GET' : 'POST'), headers: { ...(cookie && { cookie }), 'x-app': '1', 'content-type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) }); const k = r.headers.get('set-cookie'); if (k) cookie = k.split(';')[0]; const j = await r.json(); return Object.assign(j, { _status: r.status }); }; c.ok = async (...a) => { const r = await c(...a); if (r._status !== 200) throw new Error(`${a[0]} → ${r._status} ${r.error}`); return r; }; return c; };
  return { db, srv, base, client, stop: () => { srv.closeAllConnections(); srv.close(); db.close(); } };
}
// Sum of posted ledger balance per account code (debit positive).
export function balances(db, company) {
  const rows = t => db.prepare('SELECT id,status,data FROM records WHERE company=? AND type=?').all(company, t).map(r => ({ id: r.id, status: r.status, ...JSON.parse(r.data) })), code = Object.fromEntries(rows('account').map(a => [a.id, a.code])), o = {};
  for (const j of rows('journal')) { const d = j.lines.reduce((t, l) => t + (l.debit || 0) - (l.credit || 0), 0); if (d) throw new Error(`${j.no} is out of balance by ${d}`); if (j.status !== '임시') for (const l of j.lines) o[code[l.account]] = (o[code[l.account]] || 0) + (l.debit || 0) - (l.credit || 0); }
  return o;
}
// ── a small identity provider ──
export async function idp(over = {}) {
  const how = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) }, K = await webcrypto.subtle.generateKey(how, true, ['sign', 'verify']), O = await webcrypto.subtle.generateKey(how, true, ['sign', 'verify']), P = { issuer: 'https://id.example.com', email: 'boss@example.com', codes: {}, calls: [], ...over }, b = x => Buffer.from(JSON.stringify(x)).toString('base64url');
  P.sign = async (c, k = K, head = {}) => { const s = b({ alg: 'RS256', kid: 'k1', ...head }) + '.' + b(c); return s + '.' + Buffer.from(await webcrypto.subtle.sign(how, k.privateKey, Buffer.from(s))).toString('base64url'); }; P.other = O; P.keys = [{ ...await webcrypto.subtle.exportKey('jwk', K.publicKey), kid: 'k1', use: 'sig' }];
  P.claims = nonce => ({ iss: P.issuer, aud: 'client-1', exp: Date.now() / 1000 + 300, iat: Date.now() / 1000, sub: 'u1', email: P.email, email_verified: true, name: '새 직원', nonce, ...P.extra }); const send = (x, s = 200) => new Response(JSON.stringify(x), { status: s });
  P.fetch = async (u, o) => { P.calls.push(u); assert.equal(o.redirect, 'manual'); if (u.endsWith('/.well-known/openid-configuration')) return send({ issuer: P.issuer, authorization_endpoint: P.issuer + '/auth', token_endpoint: P.issuer + '/token', jwks_uri: P.issuer + '/keys', ...P.meta }); if (u.endsWith('/keys')) return send({ keys: P.keys }); if (u.endsWith('/token')) { const f = new URLSearchParams(o.body), k = P.codes[f.get('code')]; delete P.codes[f.get('code')]; if (!k || Buffer.from(await webcrypto.subtle.digest('SHA-256', Buffer.from(f.get('code_verifier')))).toString('base64url') !== k.challenge || o.headers.authorization !== 'Basic ' + Buffer.from('client-1:s3cret').toString('base64')) return send({ error: 'invalid_grant' }, 400); return send({ id_token: await (P.make || (n => P.sign(P.claims(n))))(k.nonce) }); } return send({}, 404); };
  return P;
}
