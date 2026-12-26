// Company backup and restore. Secrets (sign-in codes, mail password, invite links) are left out; records keep their ids so every link survives.
// The second half of this file is the operator's copy: every row of a company, kept in a bucket, for putting a lost company back.
import { randomUUID, createHash } from 'node:crypto'; import { gzipSync, gunzipSync } from 'node:zlib'; import { fail, today, addDays } from './db.mjs'; import { gate, getMeta, setMeta, MIGRATIONS } from './ops.mjs';
const SKIP = ['mfa', 'mailcfg', 'invite', 'outmail', 'jobmark', 'apikey', 'device', 'permreq', 'roomhook', 'chatlater', 'auditcut', 'aigrant', 'recovery', 'pair', 'setup', 'mailbox', 'ssocfg', 'ssostate', 'scim', 'guest', 'linkcfg', 'updcfg', 'icslink', 'dbsource', 'dbschema'], LIMIT = 40 * 1048576;
export const CHUNK = 1500000;
// Attachments are split into parts of about 40 MB, newest first. The first part also carries the records and the activity log; `at` keeps later parts in step when files are added meanwhile.
// One-to-one talks, personal mail, and the alerts that quote them. Company copies leave them out unless the company decided otherwise and its people can see that.
const privy = L => { const dm = new Set(L.filter(r => r.type === 'channel' && r.data.kind === 'dm').map(r => r.id)); return r => r.type === 'mail' || dm.has(r.id) || r.type === 'message' && dm.has(r.data.channel) || r.type === 'notif' && String(r.data.link || '').startsWith('messenger/'); };
const rows = (db, co) => db.prepare('SELECT type,id,status,data,by,at,updated FROM records WHERE company=? ORDER BY ord').all(co).map(r => ({ ...r, data: JSON.parse(r.data) }));
export function dump(s, company, withFiles, bytes, part = 1, at = new Date().toISOString(), withPrivate = false) {
  const every = rows(s.db, s.co).filter(r => !SKIP.includes(r.type)), secret = privy(every), records = withPrivate ? every : every.filter(r => !secret(r)), used = withPrivate ? null : new Set((JSON.stringify(company) + JSON.stringify(records)).match(/[\w-]{8,80}/g)); // a file nobody refers to may have come from a deleted private message
  const db = s.db, all = db.prepare('SELECT id,name,mime,size,by,at FROM files WHERE company=? AND at<=? ORDER BY at DESC, id').all(s.co, String(at)).filter(f => !used || used.has(f.id)), audit = part === 1 ? db.prepare('SELECT at,user,module,action,target,detail,prev,hash FROM audit WHERE company=? ORDER BY id').all(s.co) : [];
  // The size of the log is counted for every part, so that all parts agree on where they split.
  let n = 1, size = db.prepare('SELECT coalesce(sum(length(detail)+length(target)+220),0) n FROM audit WHERE company=? AND at<=?').get(s.co, String(at)).n; const files = []; if (withFiles) for (const f of all) { if (size && size + f.size > LIMIT) { n++; size = 0; } size += f.size; if (n === part) files.push({ ...f, data: bytes(s.co, f.id).data.toString('base64') }); }
  const head = { format: 'dawith-one/2', at, part, parts: n }; if (part !== 1) { if (!(part <= n)) fail('없는 백업 조각입니다', 404); return { ...head, more: true, company: { code: company.code, name: company.name }, files }; }
  return { ...head, company, users: db.prepare('SELECT id,email,name,role,perms,emp FROM users WHERE company=?').all(s.co), records, seqs: db.prepare('SELECT key,n FROM seqs WHERE company=?').all(s.co), audit, private: { in: withPrivate, messages: every.filter(r => r.type === 'message' && secret(r)).length, mails: every.filter(r => r.type === 'mail').length }, files, filesLeftOut: all.length - files.length };
}
const chunk = (db, id, d) => { for (let i = 0; i * CHUNK < d.length; i++) db.prepare('INSERT INTO chunks VALUES(?,?,?)').run(id, i, d.subarray(i * CHUNK, (i + 1) * CHUNK)); };
export function restore(s, me, b) {
  const db = s.db, str = v => typeof v === 'string', put = map => { let n = 0; const L = (Array.isArray(b.files) ? b.files : []).filter(f => str(f?.id) && str(f.data) && !db.prepare('SELECT 1 FROM files WHERE id=?').get(f.id)); gate(db, s.co, { bytes: L.reduce((t, f) => t + Math.floor(f.data.length * .75), 0) }); for (const f of L) { const d = Buffer.from(f.data, 'base64'); db.prepare('INSERT INTO files VALUES(?,?,?,?,?,?,?,?)').run(f.id, s.co, String(f.name).slice(0, 150), String(f.mime).slice(0, 100), d.length, new Uint8Array(0), map[f.by] || f.by || me.id, f.at || new Date().toISOString()); chunk(db, f.id, d); n++; } return n; };
  // A later part only adds its attachments; the records came with the first one.
  if (b?.format === 'dawith-one/2' && b.more === true) return { records: 0, files: put({}), users: 0 };
  if (!/^dawith-one\/[12]$/.test(b?.format) || !Array.isArray(b.records) || !b.records.every(r => r && str(r.type) && str(r.id) && r.id.length < 80 && r.data && typeof r.data === 'object')) fail('Dawith ONE 백업 파일이 아닙니다');
  const ids = new Set(b.records.map(r => r.id)); if (ids.size !== b.records.length) fail('백업 파일의 자료 번호가 겹칩니다');
  for (const r of b.records) if (db.prepare('SELECT 1 FROM records WHERE id=? AND company<>?').get(r.id, s.co)) fail('이 백업은 같은 서버의 다른 회사 자료입니다. 원래 회사에서 복원하거나 새 서버에 넣으세요');
  // The person restoring keeps their own account; other people come back without a password and need a new one from the administrator.
  const map = {}, emps = new Set(b.records.filter(r => r.type === 'employee').map(r => r.id)), users = Array.isArray(b.users) ? b.users.filter(u => u && str(u.id) && str(u.email) && str(u.name)) : [], add = [];
  for (const u of users) { const same = db.prepare('SELECT id FROM users WHERE company=? AND email=?').get(s.co, u.email); if (same) { if (same.id !== u.id) map[u.id] = same.id; db.prepare('UPDATE users SET emp=? WHERE id=?').run(emps.has(u.emp) ? u.emp : null, same.id); continue; } let id = u.id; if (db.prepare('SELECT 1 FROM users WHERE id=?').get(id)) map[id] = id = randomUUID(); add.push([id, s.co, u.email, u.name, '', u.role === 'admin' ? 'admin' : 'user', str(u.perms) ? u.perms : '{}', emps.has(u.emp) ? u.emp : null]); }
  const fix = v => { let t = JSON.stringify(v); for (const [a, z] of Object.entries(map)) t = t.replaceAll(`"${a}"`, `"${z}"`); return t; };
  // A copy without private talks and mail must not wipe the ones that are here.
  const now0 = b.private?.in === false ? rows(db, s.co) : [], safe = new Set(now0.filter(privy(now0)).map(r => r.id)); if (b.records.some(r => safe.has(r.id))) fail('백업 파일의 내용이 맞지 않습니다');
  const del = db.prepare('DELETE FROM records WHERE id=?'); for (const r of db.prepare(`SELECT id FROM records WHERE company=? AND type NOT IN (${SKIP.map(() => '?').join(',')})`).all(s.co, ...SKIP)) if (!safe.has(r.id)) del.run(r.id); db.prepare('DELETE FROM seqs WHERE company=?').run(s.co); for (const u of add) db.prepare('INSERT INTO users VALUES(?,?,?,?,?,?,?,?,0)').run(...u);
  for (const u of db.prepare('SELECT id,emp FROM users WHERE company=?').all(s.co)) if (u.emp && !emps.has(u.emp)) db.prepare('UPDATE users SET emp=NULL WHERE id=?').run(u.id);
  let ord = db.prepare('SELECT coalesce(max(ord),0) m FROM records').get().m; const now = new Date().toISOString(), ins = db.prepare('INSERT INTO records VALUES(?,?,?,?,?,?,?,?,?)');
  for (const r of b.records) if (!SKIP.includes(r.type)) ins.run(r.id, s.co, r.type, r.status ?? null, fix(r.data), map[r.by] || r.by || me.id, r.at || now, r.updated || r.at || now, ++ord); db.ord = ord;
  for (const q of Array.isArray(b.seqs) ? b.seqs : []) if (str(q?.key)) db.prepare('INSERT INTO seqs VALUES(?,?,?)').run(s.co, q.key, Number(q.n) || 1);
  const files = put(map);
  db.cache?.clear(); return { records: b.records.length, files, users: add.length };
}

// Operator copy. db/<date>/<company>/ holds the rows of that day, files/<company>/ every attachment once (they never change), so a day costs only what is new.
// Unlike the company's own file it keeps password hashes and encrypted secrets, or nobody could sign in after a disaster. Sessions are left out.
const TABLES = { companies: 'id', files: 'at', users: 'id', records: 'type,ord', seqs: 'key', audit: 'id' }, PART = 4e6, KEEP = 30, LEAVE = { files: ['blob'], audit: ['id'] }, hash = d => createHash('sha256').update(d).digest('hex');
export const LABEL = /^\d{4}-\d\d-\d\d(-before-\d{6})?$/;
// One alarm or request may only do so much; the rest is picked up by the next one.
export const budget = (ops = 400, ms = 20000) => { const t = Date.now(); return { n: 0, out() { return this.n >= ops || Date.now() - t > ms; } }; };
const cols = (db, t) => db.prepare(`PRAGMA table_info(${t})`).all().map(c => c.name).filter(c => !LEAVE[t]?.includes(c)), own = t => t === 'companies' ? 'id' : 'company';
const list = async (bucket, prefix, delimiter) => { const a = []; let cursor; do { const r = await bucket.list({ prefix, delimiter, cursor }); a.push(...delimiter ? r.delimitedPrefixes.map(p => p.slice(prefix.length, -1)) : r.objects.map(o => o.key)); cursor = r.truncated ? r.cursor : undefined; } while (cursor); return a; };
const manifest = async (bucket, date, co) => { const o = await bucket.get(`db/${date}/${co}/manifest.json`); return o && JSON.parse(await o.text()); };
const wipe = async (bucket, keys) => { for (let i = 0; i < keys.length; i += 1000) await bucket.delete(keys.slice(i, i + 1000)); };
export const bytes = (db, id) => Buffer.concat([Buffer.from(db.prepare('SELECT blob FROM files WHERE id=?').get(id).blob || []), ...db.prepare('SELECT blob FROM chunks WHERE file=? ORDER BY n').all(id).map(x => Buffer.from(x.blob))]);

// Reads a company in one go without waiting for anything, so the books in the copy always agree with each other.
export function snapshot(db, co) {
  const parts = [], count = {}; let buf = [], size = 0; const cut = () => { if (buf.length) parts.push(gzipSync(buf.join('\n'))); buf = []; size = 0; }, add = x => { const l = JSON.stringify(x); buf.push(l); if ((size += l.length) > PART) cut(); };
  for (const [t, order] of Object.entries(TABLES)) { count[t] = 0; for (const r of db.prepare(`SELECT ${cols(db, t).map(c => `"${c}"`)} FROM ${t} WHERE ${own(t)}=? ORDER BY ${order}`).iterate(co)) { add([t, r]); count[t]++; } }
  const l = getMeta(db, 'ops:' + co); if (l) add(['limits', l]); cut(); return { parts, count, files: db.prepare('SELECT id,size FROM files WHERE company=?').all(co).map(f => [f.id, f.size]) };
}
// false: the budget ran out while copying attachments; call again to go on.
const held = (db, id) => db.prepare('SELECT 1 FROM files WHERE id=?').get(id) || db.prepare('SELECT 1 FROM chunks WHERE file=? LIMIT 1').get(id);
// Puts the rows of a snapshot back. The attachments themselves must be in chunks already.
export function insert(db, co, parts) {
  const n = { records: 0, files: 0, missing: 0 }, here = id => held(db, id);
  const ins = {}; for (const d of parts) for (const line of gunzipSync(d).toString().split('\n')) {
    const [t, r] = JSON.parse(line); if (t === 'limits') { if (!getMeta(db, 'ops:' + co)) setMeta(db, 'ops:' + co, r); continue; } if (!Object.hasOwn(TABLES, t) || r[own(t)] !== co) fail('백업에 다른 회사 자료가 섞여 있습니다');
    if (t === 'files') { if (!here(r.id)) { n.missing++; continue; } n.files++; if (db.prepare('SELECT 1 FROM files WHERE id=?').get(r.id)) continue; r.blob = new Uint8Array(0); }
    if (t === 'records') n.records++; const q = ins[t] ??= (c => { const s = db.prepare(`INSERT INTO ${t}(${c.map(x => `"${x}"`)}) VALUES(${c.map(() => '?')})`); return o => s.run(...c.map(x => o[x] ?? null)); })([...cols(db, t), ...t === 'files' ? ['blob'] : []]); q(r);
  }
  return n;
}
export async function backupCompany(db, bucket, co, label, limit = budget()) {
  const have = new Set((await list(bucket, `files/${co}/`)).map(k => k.split('/')[2])), up = async id => { limit.n++; await bucket.put(`files/${co}/${id}`, bytes(db, id)); have.add(id); };
  for (const f of db.prepare('SELECT id FROM files WHERE company=?').all(co)) if (!have.has(f.id)) { if (limit.out()) return false; await up(f.id); }
  const c = db.prepare('SELECT code,name FROM companies WHERE id=?').get(co), s = snapshot(db, co), dir = `db/${label}/${co}/`, parts = [], old = await manifest(bucket, label, co), run = Date.now().toString(36); for (const [id] of s.files) if (!have.has(id)) await up(id);
  for (const [i, d] of s.parts.entries()) { const k = `${dir}${run}-${String(i + 1).padStart(4, '0')}.ndjson.gz`; limit.n++; await bucket.put(k, d); parts.push([k, hash(d)]); }
  // Written last: a copy without this file is not finished and is never offered. A second copy on the same day replaces the first only here.
  await bucket.put(dir + 'manifest.json', JSON.stringify({ format: 'dawith-one-ops/1', schema: getMeta(db, 'schema') ?? 1, at: new Date().toISOString(), id: co, ...c, count: s.count, files: s.files, parts })); if (old) await wipe(bucket, old.parts.map(p => p[0]).filter(k => !parts.some(p => p[0] === k))); return true;
}
export async function listBackups(bucket, date) {
  if (!date) return { dates: (await list(bucket, 'db/', '/')).sort().reverse() }; const L = []; for (const co of await list(bucket, `db/${date}/`, '/')) { const m = await manifest(bucket, date, co); if (m) L.push({ id: co, code: m.code, name: m.name, at: m.at, records: m.count.records, users: m.count.users, files: m.files.length, bytes: m.files.reduce((t, f) => t + f[1], 0) }); } return { date, companies: L };
}
// Puts a company back as it was that day, whether it still exists here or not. What is here now is copied first. { more } means call again.
export async function restoreCompany(db, bucket, co, date, { code, limit = budget() } = {}) {
  const m = await manifest(bucket, date, co) || fail('이 날짜의 백업이 없습니다', 404), now = MIGRATIONS.length + 1; if (code !== m.code) fail('확인란에 회사코드를 똑같이 적으세요'); if (m.schema > now) fail('더 새로운 프로그램에서 만든 백업입니다. 프로그램을 먼저 올리세요');
  if (db.prepare('SELECT 1 FROM companies WHERE code=? AND id<>?').get(m.code, co)) fail('같은 회사코드를 쓰는 다른 회사가 있습니다'); for (const [id] of m.files) if (db.prepare('SELECT 1 FROM files WHERE id=? AND company<>?').get(id, co)) fail('백업의 첨부가 다른 회사에 있습니다');
  const parts = []; for (const [k, h] of m.parts) { const o = await bucket.get(k), d = o && Buffer.from(await o.arrayBuffer()); if (!d || hash(d) !== h) fail('백업 파일이 없거나 손상됐습니다. 다른 날짜를 고르세요'); parts.push(d); }
  // Attachments come first and one at a time. Until the rows below exist nobody can see them.
  const stored = new Set((await list(bucket, `files/${co}/`)).map(k => k.split('/')[2])), here = id => held(db, id);
  for (const [id] of m.files) if (stored.has(id) && !here(id)) { if (limit.out()) return { more: true }; limit.n++; const d = Buffer.from(await (await bucket.get(`files/${co}/${id}`)).arrayBuffer()); db.tx(() => { if (!here(id)) chunk(db, id, d); }); }
  if (db.prepare('SELECT 1 FROM companies WHERE id=?').get(co) && !await backupCompany(db, bucket, co, `${today()}-before-${new Date(Date.now() + 324e5).toISOString().slice(11, 19).replaceAll(':', '')}`, limit)) return { more: true };
  let n; const keep = new Set(m.files.map(f => f[0])), kst = new Date(Date.now() + 324e5).toISOString().slice(0, 16);
  try {
    db.tx(() => {
      for (const f of db.prepare('SELECT id FROM files WHERE company=?').all(co)) if (!keep.has(f.id)) { db.prepare('DELETE FROM chunks WHERE file=?').run(f.id); db.prepare('DELETE FROM files WHERE id=?').run(f.id); }
      db.prepare('DELETE FROM sessions WHERE user IN (SELECT id FROM users WHERE company=?)').run(co); for (const t of ['records', 'seqs', 'audit', 'users', 'companies']) db.prepare(`DELETE FROM ${t} WHERE ${own(t)}=?`).run(co);
      n = insert(db, co, parts);
      // Mail and messages that were waiting that night may have gone out since, so they are not sent a second time.
      db.prepare("UPDATE records SET status='실패' WHERE company=? AND type='outmail' AND status='대기'").run(co); db.prepare("UPDATE records SET status='임시' WHERE company=? AND type='mail' AND status='예약' AND json_extract(data,'$.sendAt')<=?").run(co, kst); db.prepare("DELETE FROM records WHERE company=? AND type='chatlater' AND json_extract(data,'$.at')<=?").run(co, kst);
      for (let v = m.schema; v < now; v++) MIGRATIONS[v - 1](db, co);
    });
  } finally { db.ord = undefined; db.cache?.clear(); }
  return { ...n, name: m.name };
}
// Runs only after a day's copy is complete, so a broken backup never eats the good ones. An attachment stays while any kept day lists it.
export async function prune(db, bucket) {
  // A database looks only after its own companies: in the shared bucket the others would look like companies that are gone.
  const mine = db.code ? db.prepare('SELECT id FROM companies').all().map(c => c.id) : null, away = mine || !db.prepare("SELECT 1 FROM sqlite_master WHERE name='homes'").get() ? new Set() : new Set(db.prepare('SELECT id FROM homes').all().map(h => h.id)), folders = async p => (await list(bucket, p, '/')).filter(co => mine ? mine.includes(co) : !away.has(co));
  const kept = [], old = addDays(today(), -KEEP), safe = new Set(); // the newest daily copy of each company that is still here stays however old it is
  for (const l of (await list(bucket, 'db/', '/')).sort().reverse()) { if (l.slice(0, 10) >= old) { kept.push(l); if (l.length === 10) for (const co of await folders(`db/${l}/`)) if (await manifest(bucket, l, co)) safe.add(co); continue; }
    let any = false; for (const co of await folders(`db/${l}/`)) { if (l.length === 10 && !safe.has(co) && db.prepare('SELECT 1 FROM companies WHERE id=?').get(co) && await manifest(bucket, l, co)) { safe.add(co); any = true; } else await wipe(bucket, await list(bucket, `db/${l}/${co}/`)); } if (any) kept.push(l); }
  for (const co of await folders('files/')) { const L = (await list(bucket, `files/${co}/`)).filter(k => !db.prepare('SELECT 1 FROM files WHERE id=?').get(k.split('/')[2])); if (!L.length) continue; const used = new Set(); for (const l of kept) for (const f of (await manifest(bucket, l, co))?.files || []) used.add(f[0]); await wipe(bucket, L.filter(k => !used.has(k.split('/')[2]))); }
}
