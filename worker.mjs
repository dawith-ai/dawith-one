// Cloudflare deployment: Durable Objects hold the SQLite databases, one for each company, so the business code is the same as on Node.
import { DurableObject } from 'cloudflare:workers'; import { connect } from 'cloudflare:sockets'; import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { HEADERS } from './server/app.mjs'; import { opsKey } from './server/ops.mjs'; import { createHome, route } from './server/home.mjs';
const isSite = p => /^\/(intro|install|guide|pricing|tools|legal|developers)(\/|$)/.test(p);

// The part of node:sqlite that the app uses, on top of Durable Object storage.
function wrap(storage) {
  let depth = 0; const run = (q, a) => storage.sql.exec(q, ...a);
  return { exec: q => void storage.sql.exec(q), prepare: q => ({ all: (...a) => run(q, a).toArray(), get: (...a) => run(q, a).toArray()[0], run: (...a) => void run(q, a).toArray(), iterate: (...a) => run(q, a) }),
    tx(fn) { if (depth) return fn(); depth++; try { return storage.transactionSync(fn); } finally { depth--; } },
    step(fn) { return depth ? storage.transactionSync(fn) : this.tx(fn); } };
}
// Workers cannot reach private networks, so refusing redirects and literal addresses is enough here.
const send = async (u, body) => { if (/^[\d.]+$|^\[|(^|\.)(localhost|internal|local)$/.test(u.hostname)) return; await fetch(u, { method: 'POST', body, redirect: 'manual', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(5000) }); };

const web = (u, o) => { if (/^[\d.]+$|^\[|(^|\.)(localhost|internal|local)$/.test(new URL(u).hostname)) throw new Error('private address'); return fetch(u, { redirect: 'manual', ...o, headers: { 'user-agent': 'dawith-one', ...o?.headers } }); };

async function dial({ host, port, secure }) {
  let s = connect({ hostname: host, port }, { secureTransport: secure ? 'on' : 'starttls', allowHalfOpen: false }), r, w; const open = () => { r = s.readable.getReader(); w = s.writable.getWriter(); }; await s.opened; open();
  return { read: async () => { const x = await r.read(); return x.done ? null : x.value; }, write: d => w.write(typeof d === 'string' ? new TextEncoder().encode(d) : d), close: () => { s.close().catch(() => {}); }, startTls() { r.releaseLock(); w.releaseLock(); s = s.startTls(); open(); return s.opened; } };
}

// The public address may sit on another host that forwards here (vercel/). Its word on the visitor's address and host counts only with the shared key.
// Decided here at the front door and handed on in our own two headers, always overwritten, because Cloudflare rewrites or drops the usual ones on the way in.
const sum = v => createHash('sha256').update(String(v)).digest();
function front(request, key) {
  const h = new Headers(request.headers), edge = !!key && timingSafeEqual(sum(h.get('x-edge-key')), sum(key));
  h.set('x-visitor', edge && h.get('x-vercel-forwarded-for') || h.get('cf-connecting-ip') || 'local'); h.set('x-public-host', edge && h.get('x-forwarded-host') || new URL(request.url).host); h.delete('x-edge-key'); h.delete('x-home');
  return new Request(request, { headers: h });
}
// One class, two uses: the object "main" and one object per company (server/home.mjs). x-home is set at the front door only.
const stub = (env, name) => env.ERP.get(env.ERP.idFromName(name), { locationHint: 'apac' });
// VAULT_KEY encrypts stored secrets and signs tokens. An installation without one makes its own on the first start and keeps it in the object "main".
let made; const hex = v => { if (!/^[0-9a-f]{64}$/.test(v || '')) throw new Error('VAULT_KEY must be 64 hex characters'); return Buffer.from(v, 'hex'); }, keyOf = async env => env.VAULT_KEY ? hex(env.VAULT_KEY) : hex(made ??= await stub(env, 'main').key());
async function ownKey(storage) {
  let k = await storage.get('vault'); if (k) return k; if (storage.sql.exec("SELECT 1 FROM sqlite_master WHERE name='companies'").toArray().length) throw new Error('VAULT_KEY is missing, and this database was made with one');
  k = randomBytes(32).toString('hex'); await storage.put('vault', k); return k;
}
const toHome = (env, code) => { const o = stub(env, 'home:' + code), call = name => (...a) => o.call(code, name, ...a); return { fetch: r => { const h = new Headers(r.headers); h.set('x-home', code); return o.fetch(new Request(r, { headers: h })); }, knows: b => o.knows(code, b), ops: call('ops'), begin: call('begin'), chunks: call('chunks'), part: call('part'), finish: (...a) => call('finish')(...a), open: call('open') }; };
export class Erp extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      const key = !env.VAULT_KEY && ctx.id.equals(env.ERP.idFromName('main')) ? hex(await ownKey(ctx.storage)) : await keyOf(env);
      this.home = createHome(wrap(ctx.storage), { key, main: () => stub(env, 'main'), home: code => toHome(env, code), send, dial, web, opsKey: env.OPS_KEY, bucket: env.BACKUP, size: () => ctx.storage.sql.databaseSize, later: p => ctx.waitUntil(p) });
      if (await ctx.storage.getAlarm() === null) await ctx.storage.setAlarm(Date.now() + 6e5);
    });
  }
  async fetch(request) {
    const r = await this.home.fetch(request, request.headers.get('x-home') || undefined); if (request.method === 'POST') { const at = this.home.next(), set = at && await this.ctx.storage.getAlarm(); if (at && (!set || at < set)) await this.ctx.storage.setAlarm(at); } return r;
  }
  key() { return this.ctx.storage.get('vault'); }
  where(hash) { return this.home.where(hash); }
  learn(row) { this.home.learn(row); }
  knows(code, b) { return this.home.knows(code, b); }
  call(code, name, ...a) { return this.home.call(code, name, ...a); }
  async alarm() { let more = false; try { more = await this.home.step(); } finally { const at = Date.now() + (more ? 2000 : 6e5); await this.ctx.storage.setAlarm(Math.min(at, this.home.next() || at)); } }
}
export default {
  async fetch(request, env) {
    const url = new URL(request.url), p = url.pathname;
    const ops = /^\/ops(\.html|\.js|\/|$)/.test(p); if (ops && !opsKey(env.OPS_KEY)) return new Response('없는 주소입니다', { status: 404, headers: { ...HEADERS, 'content-type': 'text/plain; charset=utf-8' } });
    if (/^\/(ops\/api\/|api\/|mcp$|oauth\/(register|token)$|\.well-known\/oauth-)/.test(p)) return route(front(request, env.EDGE_KEY), { key: await keyOf(env), main: stub(env, 'main'), home: code => toHome(env, code) });
    const page = ops && p !== '/ops.js' ? '/ops.html' : /\.\w+$/.test(p) ? p : isSite(p) ? '/site.html' : '/index.html', r = await env.ASSETS.fetch(new Request(new URL(page, url), { headers: request.headers })), h = new Headers(r.headers);
    for (const [k, v] of Object.entries(HEADERS)) h.set(k, v); h.set('strict-transport-security', 'max-age=31536000'); return new Response(r.body, { status: r.status, headers: h });
  },
};
