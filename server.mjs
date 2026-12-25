import fs from 'node:fs'; import path from 'node:path'; import { randomBytes } from 'node:crypto';
import { openDb } from './server/sqlite.mjs'; import { createApp } from './server/http.mjs'; import { HEADERS } from './server/app.mjs'; import { seedDemo } from './server/seed.mjs'; import { tick } from './server/jobs.mjs'; import { today } from './server/db.mjs'; import { createOps, migrate, logError } from './server/ops.mjs';
const dir = path.resolve(process.env.DATA_DIR || path.join(import.meta.dirname, 'data')); fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
const kf = path.join(dir, 'vault.key'); if (!process.env.VAULT_KEY && !fs.existsSync(kf)) fs.writeFileSync(kf, randomBytes(32).toString('hex'), { mode: 0o600 });
const key = Buffer.from(process.env.VAULT_KEY || fs.readFileSync(kf, 'utf8').trim(), 'hex'); if (key.length !== 32) throw new Error('VAULT_KEY must be 64 hex characters');
const db = openDb(path.join(dir, 'erp.db')), bdir = path.join(dir, 'backup'); fs.mkdirSync(bdir, { recursive: true, mode: 0o700 });
migrate(db, { before: v => { const f = path.join(bdir, `before-format-${v}-${Date.now()}.db`); db.prepare('VACUUM INTO ?').run(f); fs.chmodSync(f, 0o600); } });
if (process.env.DEMO !== 'off' && !db.prepare("SELECT 1 FROM companies WHERE code='000000'").get()) { console.log('체험 회사 데이터를 만드는 중입니다…'); seedDemo(db); }
const port = Number(process.env.PORT) || 4300, host = process.env.HOST || '127.0.0.1';
// One copy of the database per day, the last seven kept. On Cloudflare the platform keeps 30 days of history by itself.
const copies = () => fs.readdirSync(bdir).filter(x => /^erp-\d{4}-\d\d-\d\d\.db$/.test(x)).sort();
function backup() { const f = path.join(bdir, `erp-${today()}.db`); if (fs.existsSync(f)) return; db.prepare('VACUUM INTO ?').run(f); fs.chmodSync(f, 0o600); for (const old of copies().slice(0, -7)) fs.unlinkSync(path.join(bdir, old)); }
// BACKUP_DIR: the same per-company copies as on Cloudflare, in a folder instead of a bucket (another disk, or files fetched from the bucket).
function folder(root) {
  const at = k => { const f = path.resolve(root, k); if (!f.startsWith(root + path.sep)) throw new Error('bad backup key'); return f; };
  return {
    async put(k, d) { const f = at(k); fs.mkdirSync(path.dirname(f), { recursive: true, mode: 0o700 }); fs.writeFileSync(f + '.tmp', d, { mode: 0o600 }); fs.renameSync(f + '.tmp', f); }, async delete(L) { for (const k of [L].flat()) fs.rmSync(at(k), { force: true }); },
    async get(k) { const f = at(k); if (!fs.existsSync(f)) return null; const d = fs.readFileSync(f); return { text: async () => d.toString(), arrayBuffer: async () => d }; },
    async list({ prefix, delimiter }) { const d = path.join(root, prefix), L = fs.existsSync(d) ? fs.readdirSync(d, { recursive: !delimiter, withFileTypes: true }) : []; return delimiter ? { delimitedPrefixes: L.filter(x => x.isDirectory() && fs.readdirSync(path.join(d, x.name)).length).map(x => prefix + x.name + '/') } : { objects: L.filter(x => x.isFile() && !x.name.endsWith('.tmp')).map(x => ({ key: path.relative(root, path.join(x.parentPath, x.name)).split(path.sep).join('/') })) }; },
  };
}
const TYPE = { 'ops.js': 'text/javascript', 'ops.html': 'text/html' }, page = (res, f) => { for (const [k, v] of Object.entries(HEADERS)) res.setHeader(k, v); res.writeHead(200, { 'content-type': TYPE[f] + '; charset=utf-8', 'cache-control': 'no-cache' }); res.end(fs.readFileSync(path.join(import.meta.dirname, 'public', f))); };
const ops = createOps(db, { key: process.env.OPS_KEY, bucket: process.env.BACKUP_DIR && folder(path.resolve(process.env.BACKUP_DIR)), disk: () => copies().at(-1)?.slice(4, 14), page, size: () => db.prepare('PRAGMA page_count').get().page_count * db.prepare('PRAGMA page_size').get().page_size, secure: process.env.SECURE_COOKIE === '1' });
const app = createApp(db, { key, auto: ops.state }), [main] = app.listeners('request'); app.removeAllListeners('request');
app.on('request', (req, res) => { req.ip = (process.env.TRUST_PROXY === '1' && req.headers['x-forwarded-for']?.split(',').at(-1).trim()) || req.socket.remoteAddress.replace('::ffff:', ''); ops.handle(req, res) || main(req, res); });
const cycle = async () => { tick(db); try { backup(); } catch (e) { logError(db, e, { job: 'copy' }); } app.flush(); while (await ops.step()); }; cycle(); setInterval(cycle, 6e4).unref();
app.listen(port, host, () => console.log(`Dawith ONE  http://${host}:${port}`));
