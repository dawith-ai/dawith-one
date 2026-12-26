import http from 'node:http'; import https from 'node:https'; import fs from 'node:fs'; import path from 'node:path'; import dns from 'node:dns/promises'; import net from 'node:net'; import tls from 'node:tls'; import zlib from 'node:zlib'; import { Duplex } from 'node:stream';
import { createHandler, TYPES } from './app.mjs'; import { nodeDial } from '../shared/dbpull.mjs';
const ROOT = path.resolve(import.meta.dirname, '..');
export const isSite = p => /^\/(intro|install|guide|pricing|tools|legal|developers)(\/|$)/.test(p);

// Only public addresses are allowed, and the checked address is pinned so DNS cannot change in between.
const PRIVATE = address => /^(0|10|127|169\.254|172\.(1[6-9]|2\d|3[01])|192\.168|2(2[4-9]|[34]\d|5[0-5])|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7]))\./.test(address) || net.isIPv6(address) && /^(::|f[cde]|::ffff)/i.test(address);
async function send(u, body) {
  const { address, family } = await dns.lookup(u.hostname.replace(/^\[|\]$/g, '')); if (PRIVATE(address)) return;
  await new Promise((ok, no) => https.request(u, { method: 'POST', timeout: 5000, lookup: (h, o, cb) => o.all ? cb(null, [{ address, family }]) : cb(null, address, family), headers: { 'content-type': 'application/json' } }, x => { x.resume(); ok(); }).on('timeout', function () { this.destroy(); }).on('error', no).end(body));
}
// The same rule for reading from an address that a person typed in. The caller follows redirects itself, so each step is checked.
async function web(u, { method = 'GET', headers = {}, body } = {}) {
  u = new URL(u); const { address, family } = await dns.lookup(u.hostname.replace(/^\[|\]$/g, '')); if (PRIVATE(address)) throw new Error('private address');
  return new Promise((ok, no) => { const r = (u.protocol === 'https:' ? https : http).request(u, { method, timeout: 10000, lookup: (h, o, cb) => o.all ? cb(null, [{ address, family }]) : cb(null, address, family), headers: { 'user-agent': 'dawith-one', ...headers, ...(body ? { 'content-length': Buffer.byteLength(body) } : {}) } }, x => { const L = []; let n = 0; x.on('data', d => { n += d.length; if (n > 1e7) r.destroy(new Error('too large')); else L.push(d); }); x.on('end', () => ok(new Response([204, 205, 304].includes(x.statusCode) ? null : Buffer.concat(L), { status: x.statusCode, headers: Object.entries(x.headers).flatMap(([k, v]) => [v].flat().map(z => [k, z])) }))); x.on('error', no); }); r.setTimeout(10000, () => r.destroy(new Error('timeout'))); r.on('error', no); r.end(body); });
}
// Socket for the mail client, with the same address rule. MAIL_PRIVATE=1 allows a mail server inside the office network.
export async function dial({ host, port, secure }) {
  const { address } = await dns.lookup(host); if (PRIVATE(address) && process.env.MAIL_PRIVATE !== '1') throw new Error('사내망 주소의 메일 서버에는 연결하지 않습니다');
  const ca = process.env.MAIL_CA && fs.readFileSync(process.env.MAIL_CA), up = (o, ev) => new Promise((ok, no) => { const s = ev === 'connect' ? net.connect(o) : tls.connect(o); s.setTimeout(15000, () => s.destroy(new Error('메일 서버가 응답하지 않습니다'))); s.once(ev, () => ok(s)); s.once('error', no); });
  let s = await up({ host: address, port, servername: host, ...(ca ? { ca } : {}) }, secure ? 'secureConnect' : 'connect'), Q = [], wait, end = null; const hook = () => { s.on('data', d => { wait ? (wait.ok(d), wait = null) : Q.push(d); }); const fin = e => { end = e || true; if (wait) { e instanceof Error ? wait.no(e) : wait.ok(null); wait = null; } }; s.on('error', fin); s.on('close', () => end || fin()); }; hook();
  return { read: () => Q.length ? Promise.resolve(Q.shift()) : end ? end instanceof Error ? Promise.reject(end) : Promise.resolve(null) : new Promise((ok, no) => wait = { ok, no }), write: d => new Promise((ok, no) => s.write(d, e => e ? no(e) : ok())), close: () => s.destroy(),
    async startTls() { const raw = s; raw.removeAllListeners(); s = await up({ socket: raw, servername: host, ...(ca ? { ca } : {}) }, 'secureConnect'); Q = []; end = null; hook(); } };
}
// The same rule for a company's old database. DB_PRIVATE=1 allows one inside the office network, where a self-made certificate is usual; DB_CA names a certificate to trust.
export const dialDb = Object.assign(async ({ host, port }) => {
  let address; try { const L = await dns.lookup(host, { all: true }); address = (L.find(a => a.family === 4) || L[0]).address; } catch { throw new Error('그런 주소가 없습니다'); } const near = PRIVATE(address); if (near && process.env.DB_PRIVATE !== '1') throw new Error('회사 안의 DB 주소입니다. 회사 컴퓨터에서 읽어 오기를 고르거나, 이 서버에 DB_PRIVATE=1을 넣고 다시 시작하세요');
  return nodeDial(net, tls, { Duplex }, { address, trust: near && !process.env.DB_CA, ca: process.env.DB_CA && fs.readFileSync(process.env.DB_CA) })({ host, port });
}, { mssql: true });
// Cloudflare compresses by itself; a company's own server does it here. A long answer is held back until it is packed, off the main thread.
const TEXT = /^(application\/json|text\/(html|css|javascript)|image\/svg|application\/manifest)/, gz = req => /\bgzip\b/.test(req.headers['accept-encoding'] || '');
function slim(req, res) {
  if (!gz(req)) return; const head = res.writeHead, end = res.end;
  res.writeHead = function (code, h = {}) { if (code !== 200 || h.etag || !/^application\/json/.test(h['content-type'] || '')) return head.call(res, code, h);
    Object.defineProperty(res, 'headersSent', { value: true, configurable: true });
    res.end = body => { res.end = end; if (typeof body !== 'string' || body.length < 2000) { head.call(res, code, h); return end.call(res, body); }
      res.end = () => res; zlib.gzip(body, { level: 5 }, (e, b) => { res.end = end; if (res.destroyed) return; head.call(res, code, e ? h : { ...h, 'content-encoding': 'gzip', vary: 'accept-encoding', 'content-length': b.length }); end.call(res, e ? body : b); }); return res; }; return res; };
}
function files(res, url) {
  const p = url.pathname, shared = p.startsWith('/shared/'), f = path.join(ROOT, shared ? '' : 'public', p), base = path.join(ROOT, shared ? 'shared' : 'public');
  const t = f.startsWith(base + path.sep) && fs.existsSync(f) && fs.statSync(f).isFile() ? f : path.extname(p) ? null : path.join(ROOT, 'public', isSite(p) ? 'site.html' : 'index.html'); if (!t) { res.writeHead(404); return res.end('없는 파일입니다'); }
  const type = TYPES[path.extname(t)] || 'application/octet-stream', st = fs.statSync(t), pack = gz(res.req) && TEXT.test(type), tag = `"${st.size.toString(36)}-${Math.round(st.mtimeMs).toString(36)}${pack ? '-g' : ''}"`, h = { 'cache-control': 'no-cache', etag: tag, vary: 'accept-encoding' };
  if (res.req.headers['if-none-match'] === tag) { res.writeHead(304, h); return res.end(); }
  res.writeHead(200, { ...h, 'content-type': type + '; charset=utf-8', ...(pack && { 'content-encoding': 'gzip' }) }); const from = fs.createReadStream(t); pack ? from.pipe(zlib.createGzip()).pipe(res) : from.pipe(res);
}
export const createApp = (db, { key, fetch, dial: d = dial, dialDb: dd = dialDb, auto, host = 'node' }) => { const h = createHandler(db, { key, send, files, dial: d, dialDb: dd, fetch, web: fetch || web, auto, host }); return Object.assign(http.createServer((req, res) => { slim(req, res); return h(req, res); }), { flush: h.flush }); };
