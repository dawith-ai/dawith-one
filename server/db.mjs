import { randomUUID, createHash, randomBytes } from 'node:crypto'; import { SITED } from '../shared/schema.mjs'; import { DEFAULTS, POLICIES } from '../shared/policies.mjs';

export class Fail extends Error { constructor(msg, code = 400) { super(msg); this.code = code; } }
export const fail = (m, c) => { throw new Fail(m, c); };
// db.tag marks tokens with the company they belong to, where every company has its own database (home.mjs).
export const mint = (db, n, lead = '') => (db.tag || '') + lead + randomBytes(n).toString('base64url');
export const sha = s => createHash('sha256').update(s).digest('hex');
// Business dates are Korean dates regardless of the server's own time zone.
export const today = () => new Date(Date.now() + 9 * 36e5).toISOString().slice(0, 10);
// A mistyped cycle of a billion days must not stop a whole list from opening, so counting ends with the calendar.
const END = Date.UTC(9999, 11, 31);
export const addDays = (d, n) => new Date(Math.min(Date.parse(d) + n * 864e5, END)).toISOString().slice(0, 10);
export const addMonths = (d, n) => { const [y, m, day] = d.split('-').map(Number); if (y * 12 + m + n > 9999 * 12) return '9999-12-31'; const t = new Date(Date.UTC(y, m - 1 + n, 1)); const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate(); return new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), Math.min(day || 1, last))).toISOString().slice(0, 10); };
export const dayDiff = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);

export const SCHEMA = `CREATE TABLE IF NOT EXISTS companies(id TEXT PRIMARY KEY, code TEXT UNIQUE, name TEXT, info TEXT DEFAULT '{}', created TEXT);
  CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, company TEXT REFERENCES companies(id), email TEXT, name TEXT, pw TEXT, role TEXT, perms TEXT DEFAULT '{}', emp TEXT, active INT DEFAULT 1, UNIQUE(company,email));
  CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY, user TEXT, expires INT);
  CREATE TABLE IF NOT EXISTS records(id TEXT PRIMARY KEY, company TEXT, type TEXT, status TEXT, data TEXT, by TEXT, at TEXT, updated TEXT, ord INTEGER);
  CREATE INDEX IF NOT EXISTS rec_type ON records(company,type,ord);
  CREATE INDEX IF NOT EXISTS rec_state ON records(type,status);
  CREATE TABLE IF NOT EXISTS seqs(company TEXT, key TEXT, n INT, PRIMARY KEY(company,key));
  CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY, company TEXT, at TEXT, user TEXT, module TEXT, action TEXT, target TEXT, detail TEXT, prev TEXT, hash TEXT);
  CREATE INDEX IF NOT EXISTS audit_co ON audit(company,id);
  CREATE TABLE IF NOT EXISTS files(id TEXT PRIMARY KEY, company TEXT, name TEXT, mime TEXT, size INT, blob BLOB, by TEXT, at TEXT);
  CREATE TABLE IF NOT EXISTS chunks(file TEXT, n INT, blob BLOB, PRIMARY KEY(file,n));
  CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY, value TEXT);
  CREATE TABLE IF NOT EXISTS pushes(endpoint TEXT PRIMARY KEY, company TEXT, user TEXT, origin TEXT, at TEXT);`;

// All reads and writes are bound to one company, so tenant isolation cannot be forgotten by a caller.
// ponytail: documents are JSON rows scanned per type; add generated columns/indexes when a tenant passes ~50k rows of one type.
// Parsed rows per company and type. Every reader shares them, so they are frozen: copy a record before changing it.
// Bounded over all companies by characters of JSON (parsed rows take 2 to 2.5 bytes for each); what was read longest ago goes first,
// and a type larger than the bound is never kept. Code that writes `records` with its own SQL must call db.cache?.clear() afterwards.
export class Cache {
  constructor(max = globalThis.navigator?.userAgent === 'Cloudflare-Workers' ? 16e6 : 96e6) { this.max = max; this.clear(); }
  clear() { this.m = new Map(); this.size = 0; }
  get(k) { const e = this.m.get(k); if (e) { this.m.delete(k); this.m.set(k, e); } return e; }
  add(k, rows, size) { if (size > this.max) return; const e = { rows, size: 0 }; this.m.set(k, e); this.grow(e, size); }
  grow(e, n) { e.size += n; this.size += n; for (const [k, o] of this.m) { if (this.size <= this.max) break; this.m.delete(k); this.size -= o.size; } }
}
const freeze = o => { for (const k in o) if (o[k] && typeof o[k] === 'object') freeze(o[k]); return Object.freeze(o); };
// A transaction that fails takes the cache with it, also when it was started with db.tx instead of Store.tx.
// Objects on Cloudflare can share one process and its memory, so they share one cache; keys start with the company id.
let pool; const guard = db => { const tx = db.tx; db.cache = globalThis.navigator?.userAgent === 'Cloudflare-Workers' ? pool ??= new Cache() : new Cache(); db.tx = fn => { try { return tx(fn); } catch (e) { db.cache.clear(); db.pending?.clear(); throw e; } }; const step = db.step?.bind(db); db.step = fn => { if (!step) return db.tx(fn); try { return step(fn); } catch (e) { db.cache.clear(); throw e; } }; };

export class Store {
  constructor(db, company, user = { id: 'system', name: '시스템' }) { if (!db.cache) guard(db); this.db = db; this.co = company; this.user = user; this.st = {}; }
  q(sql) { return this.st[sql] ??= this.db.prepare(sql); }
  row(r) { return r && { ...JSON.parse(r.data), id: r.id, type: r.type, status: r.status, _by: r.by, _at: r.at, _up: r.updated }; }
  // Raw rows are cached per company and type; every write below keeps the cache in step and a rollback clears it.
  rows(type) {
    const k = this.co + '|' + type, e = this.db.cache.get(k); if (e) return e.rows; let n = 0;
    const rows = this.q('SELECT * FROM records WHERE company=? AND type=? ORDER BY ord').all(this.co, type).map(r => { n += r.data.length; return freeze(this.row(r)); }); this.db.cache.add(k, rows, n); return rows;
  }
  // Rows whose field `key` is `v`, in record order. The index lives with the cached rows and is dropped at the next write.
  by(type, key, v) { this.rows(type); const e = this.db.cache.m.get(this.co + '|' + type); return e ? this.seen(type, ((e.by ??= {})[key] ??= Map.groupBy(e.rows, r => r[key])).get(v) || []).slice() : this.all(type, r => r[key] === v); }
  // Puts one written row (or, without `now`, a deletion) into a type that is cached; other types are read when next needed.
  sync(old, now) { const c = this.db.cache, e = c.m.get(this.co + '|' + (now || old).type); if (!e) return; if (old) e.at ??= new Map(e.rows.map((r, i) => [r.id, i])); const i = old ? e.at.get(old.id) : e.rows.length; if (i === undefined) return c.clear(); e.by = null; if (now) { e.rows[i] = freeze(this.row(now)); e.at?.set(now.id, i); } else { e.rows.splice(i, 1); e.at = null; } c.grow(e, (now?.data.length || 0) - (old?.data.length || 0)); }
  seen(type, a) { return this.view && SITED.has(type) ? a.filter(r => (r.corp && r.corp !== this.head ? r.corp : 'main') === this.view) : a; }
  all(type, f) { const a = this.seen(type, this.rows(type)); return f ? a.filter(f) : a.slice(); }
  site(id, view) { this.head = this.all('corp', c => c.kind === '본점')[0]?.id; const c = id && id !== 'main' && this.get(id, 'corp'); if (id && id !== 'main' && c?.kind !== '지점') fail('사업자를 다시 고르세요'); this.corp = c?.id; if (view) this.view = id || undefined; }
  raw(id) { return typeof id === 'string' && id ? this.q('SELECT * FROM records WHERE company=? AND id=?').get(this.co, id) : undefined; }
  get(id, type) { const r = this.row(this.raw(id)); return r && (!type || r.type === type) ? r : null; }
  need(id, type) { return this.get(id, type) || fail('자료를 찾을 수 없습니다', 404); }
  ins(type, data, status = null, id = randomUUID()) {
    const at = new Date().toISOString(), ord = this.db.ord = (this.db.ord ?? this.q('SELECT coalesce(max(ord),0) m FROM records').get().m) + 1;
    if (SITED.has(type) && !data.corp) { const corp = (data.employee || data.warehouse) && this.get(data.employee || data.warehouse)?.corp || this.corp; if (corp) data = { ...data, corp }; }
    const r = { id, company: this.co, type, status, data: JSON.stringify(clean(data)), by: this.user.id, at, updated: at, ord };
    this.q('INSERT INTO records VALUES(?,?,?,?,?,?,?,?,?)').run(...Object.values(r)); this.sync(null, r); if (type === 'notif') (this.db.pending ??= new Set()).add(data.user);
    return this.row(r);
  }
  upd(id, patch, status) {
    const o = this.raw(id) || fail('자료를 찾을 수 없습니다', 404), r = this.row(o), x = { ...o, data: JSON.stringify(clean({ ...r, ...patch })), status: status === undefined ? r.status : status, updated: new Date().toISOString() };
    this.q('UPDATE records SET data=?, status=?, updated=? WHERE company=? AND id=?').run(x.data, x.status, x.updated, this.co, id); this.sync(o, x); return this.row(x);
  }
  del(id) { const o = this.raw(id); if (!o) return; this.q('DELETE FROM records WHERE company=? AND id=?').run(this.co, id); this.sync(o); }
  // Many at once: keeping the cache in step row by row would cost the whole list for each.
  wipe(ids) { const q = this.q('DELETE FROM records WHERE company=? AND id=?'); for (const id of ids) q.run(this.co, id); this.db.cache.clear(); }
  seq(key, date) {
    const k = key + (date ? date.replaceAll('-', '') : '');
    this.q('INSERT INTO seqs VALUES(?,?,1) ON CONFLICT(company,key) DO UPDATE SET n=n+1').run(this.co, k);
    return `${key}-${date ? date.replaceAll('-', '') + '-' : ''}${String(this.q('SELECT n FROM seqs WHERE company=? AND key=?').get(this.co, k).n).padStart(3, '0')}`;
  }
  // A number typed by hand that looks like one of ours moves the counter on, so the next automatic number is not the same.
  took(no) { const m = /^([A-Z]{2})-(\d{8})-(\d{3,9})$/.exec(no); if (m) this.q('INSERT INTO seqs VALUES(?,?,?) ON CONFLICT(company,key) DO UPDATE SET n=max(n,excluded.n)').run(this.co, m[1] + m[2], +m[3]); }
  next(key) { this.q('INSERT INTO seqs VALUES(?,?,1) ON CONFLICT(company,key) DO UPDATE SET n=n+1').run(this.co, key); return this.q('SELECT n FROM seqs WHERE company=? AND key=?').get(this.co, key).n; }
  tx(fn) { return this.db.tx(fn); }
  // One piece of a longer job: when it fails, only that piece is taken back and the reason is handed over.
  step(fn, no) { try { return this.db.step(fn); } catch (e) { no?.(e); return null; } }
  audit(module, action, target, detail = '') {
    const prev = this.q('SELECT hash FROM audit WHERE company=? ORDER BY id DESC LIMIT 1').get(this.co)?.hash || this.all('auditcut')[0]?.hash || '', at = new Date().toISOString(), d = String(detail).slice(0, 500);
    this.q('INSERT INTO audit(company,at,user,module,action,target,detail,prev,hash) VALUES(?,?,?,?,?,?,?,?,?)').run(this.co, at, this.user.name, module, action, target, d, prev, sha([prev, at, this.user.name, module, action, target, d].join('|')));
  }
  // Old rows leave after the retention period; the hash of the last removed row keeps the rest of the chain checkable.
  auditCut(before) { const r = this.q('SELECT id,hash FROM audit WHERE company=? AND at<? ORDER BY id DESC LIMIT 1').get(this.co, before); if (!r) return 0; const n = this.q('SELECT count(*) n FROM audit WHERE company=? AND id<=?').get(this.co, r.id).n; this.q('DELETE FROM audit WHERE company=? AND id<=?').run(this.co, r.id); const o = this.all('auditcut')[0], v = { hash: r.hash, before }; o ? this.upd(o.id, v) : this.ins('auditcut', v); return n; }
  auditOk() { let prev = this.all('auditcut')[0]?.hash || ''; for (const r of this.q('SELECT * FROM audit WHERE company=? ORDER BY id').all(this.co)) { if (r.prev !== prev || r.hash !== sha([prev, r.at, r.user, r.module, r.action, r.target, r.detail].join('|'))) return r.id; prev = r.hash; } return 0; }
  // Company policy; a value that is no longer one of the choices falls back (an old "true" means the strictest choice).
  policy(module, key) { const v = this.all('setting').find(x => x.module === module)?.values?.[key] ?? DEFAULTS[module][key], o = POLICIES[module].find(x => x[0] === key)[3]?.o; return !o || o.includes(v) ? v : v === true ? o.at(-1) : DEFAULTS[module][key]; }
  // Remarks that do not stop the work; the request handler sends them along with the answer.
  warn(t) { (this.warns ??= new Set()).add(t); }
}
const clean = d => { const o = {}; for (const [k, v] of Object.entries(d)) if (!['id', 'type', 'status', '_by', '_at', '_up'].includes(k) && v !== undefined && v !== null && v !== '') o[k] = v; return o; };
// One address, or a block such as 203.0.113.0/24. Anything after a space is the company's own note.
export function ipIn(list, ip) {
  const n = a => { const p = String(a).split('.'); return p.length === 4 && p.every(x => /^\d{1,3}$/.test(x) && +x < 256) ? p.reduce((t, x) => t * 256 + +x, 0) : NaN; }, me = n(ip);
  return String(list).split(',').map(x => x.trim().split(/\s/)[0]).filter(Boolean).some(x => { const [a, bits] = x.split('/'); if (bits === undefined) return x === ip; const w = +bits, k = 2 ** (32 - w); return /^\d{1,2}$/.test(bits) && w >= 8 && w <= 32 && Math.floor(n(a) / k) === Math.floor(me / k); });
}
