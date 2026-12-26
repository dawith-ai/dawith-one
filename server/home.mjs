// One database per company on Cloudflare. The object named "main" keeps the sample company, companies not moved yet, and a directory
// that knows only which e-mail address belongs to which company code. Every other company lives in an object named after its code.
// Node keeps all companies in one file and does not use this module.
import { createHash, createHmac, timingSafeEqual } from 'node:crypto'; import { gunzipSync } from 'node:zlib';
import { SCHEMA, Fail, fail, sha } from './db.mjs'; import { createHandler, okPwLater, HEADERS } from './app.mjs'; import { snapshot, insert, budget, bytes, CHUNK } from './backup.mjs'; import { createOps, getMeta, setMeta, migrate, logError } from './ops.mjs'; import { seedDemo } from './seed.mjs'; import { tick } from './jobs.mjs';

// ── addressing ── a token says which company it is for; the mark cannot be made without the key, so nobody can open objects at will.
const mac = (key, code) => createHmac('sha256', key).update('home:' + code).digest('hex').slice(0, 12), same = (a, b) => timingSafeEqual(Buffer.from(sha(a)), Buffer.from(sha(b)));
export const tagOf = (key, code) => `T${code}${mac(key, code)}_`;
export const codeIn = (key, text) => { for (const m of String(text || '').matchAll(/T(\d{6})([0-9a-f]{12})_/g)) if (same(m[2], mac(key, m[1]))) return m[1]; };

// ── front door ── runs outside the objects. main and home(code) answer fetch; main.where(hash) finds tokens made before a company moved.
export async function route(request, { key, main, home }) {
  const p = new URL(request.url).pathname; if (/^\/api\/(login|setup|demo|register|forgot|recover|health)$/.test(p) || /^\/(\.well-known\/|oauth\/register$)/.test(p) || p.startsWith('/ops/') && p !== '/ops/api/use') return main.fetch(request);
  if (p === '/api/sso/start') return main.fetch(request);
  let t; if (/^\/api\/(join|pairuse|reset|verify)$|^\/ops\/api\/use$|^\/oauth\/token$/.test(p) && request.method === 'POST') {
    if (Number(request.headers.get('content-length')) > 65536) return main.fetch(request); const text = await request.text(); request = new Request(request, { body: text });
    try { const j = p === '/oauth/token' ? Object.fromEntries(new URLSearchParams(text)) : JSON.parse(text); t = String(j.token || j.refresh_token || j.code || ''); } catch { t = ''; }
  } else t = p === '/api/sso/back' ? new URL(request.url).searchParams.get('state') : p.startsWith('/api/hook/') ? p.slice(10) : p.startsWith('/api/ics/') ? p.slice(9).replace(/\.ics$/, '') : request.headers.get('authorization')?.match(/^Bearer (.+)$/)?.[1] || request.headers.get('cookie')?.match(/(?:^|; )sid=([\w-]+)/)?.[1];
  const code = t && (codeIn(key, t) || await main.where(sha(t))); return (code ? home(code) : main).fetch(request);
}

// Runs a Node-style (req, res) handler against a fetch Request.
export async function bridge(handler, request) {
  const head = Object.fromEntries(request.headers), ip = head['x-visitor']; head.host = head['x-public-host'];
  const on = {}, url = new URL(request.url), body = request.body ? Buffer.from(await request.arrayBuffer()) : null;
  const req = { method: request.method, url: url.pathname + url.search, headers: head, ip, destroy() {}, on(ev, f) { on[ev] = f; if (ev === 'end') queueMicrotask(() => { if (body?.length) on.data?.(body); f(); }); } };
  return new Promise(done => {
    const h = new Headers(); let status = 200, sent = false, ctl; const enc = new TextEncoder(), close = () => { on.close?.(); };
    const start = first => { sent = true; if (first !== undefined) return done(new Response(first, { status, headers: h })); done(new Response(new ReadableStream({ start(c) { ctl = c; }, cancel: close }), { status, headers: h })); };
    const res = { get headersSent() { return sent || res.wrote; }, setHeader: (k, v) => h.set(k, v), writeHead(s, o = {}) { status = s; res.wrote = true; for (const [k, v] of Object.entries(o)) if (Array.isArray(v)) for (const x of v) h.append(k, x); else h.set(k, v); },
      write(x) { if (!sent) start(); try { ctl.enqueue(enc.encode(x)); } catch { close(); } }, end(x = '') { if (sent) try { ctl?.close(); } catch { /* the reader left first */ } else start(x); } };
    handler(req, res);
  });
}

// ── packing ── everything a company owns, in an order that gives the same digest in both places.
export function pack(db, co) {
  const s = snapshot(db, co), users = new Set(db.prepare('SELECT id FROM users WHERE company=?').all(co).map(u => u.id)), h = createHash('sha256'); for (const p of s.parts) h.update(gunzipSync(p));
  const extra = { sessions: db.prepare('SELECT s.id,s.user,s.expires FROM sessions s JOIN users u ON u.id=s.user WHERE u.company=? ORDER BY s.id').all(co).map(r => ({ ...r })), pushes: db.prepare('SELECT endpoint,company,user,origin,at FROM pushes WHERE company=? ORDER BY endpoint').all(co).map(r => ({ ...r })), meta: db.prepare("SELECT key,value FROM meta WHERE key LIKE 'tok:%' OR key LIKE 'reset:%' ORDER BY key").all().map(r => ({ ...r })).filter(r => { const v = JSON.parse(r.value); return users.has(v.user) || v.company === co; }) };
  h.update(JSON.stringify(extra)); return { ...s, extra, digest: h.digest('hex') };
}
function unpack(db, co, parts, extra) {
  const n = insert(db, co, parts); for (const [t, L] of [['sessions', extra.sessions], ['pushes', extra.pushes], ['meta', extra.meta]]) for (const r of L) { const k = Object.keys(r); db.prepare(`INSERT INTO ${t}(${k}) VALUES(${k.map(() => '?')})`).run(...Object.values(r)); }
  db.ord = undefined; db.cache?.clear(); return n;
}
const drop = (db, co) => { const own = 'IN (SELECT id FROM users WHERE company=?)'; db.prepare(`DELETE FROM sessions WHERE user ${own}`).run(co); for (const r of pack(db, co).extra.meta) db.prepare('DELETE FROM meta WHERE key=?').run(r.key); for (const t of ['pushes', 'files', 'records', 'seqs', 'audit', 'users']) db.prepare(`DELETE FROM ${t} WHERE company=?`).run(co); db.prepare('DELETE FROM companies WHERE id=?').run(co); db.prepare('DELETE FROM meta WHERE key=?').run('ops:' + co); db.ord = undefined; db.cache?.clear(); };
const reply = async f => { try { return { ok: await f() }; } catch (e) { if (!(e instanceof Fail)) throw e; return { error: e.message, code: e.code }; } }, open = r => 'error' in r ? fail(r.error, r.code) : r.ok;
const json = (s, x) => new Response(JSON.stringify(x), { status: s, headers: { ...HEADERS, 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });

// The inside of one object, for both kinds. main() and home(code) are stubs of the other objects.
export function createHome(db, { key, main, home, send, dial, dialDb = dial, fetch, web, opsKey, bucket, size, later = p => p }) {
  db.exec(SCHEMA); migrate(db); db.exec('CREATE TABLE IF NOT EXISTS homes(code TEXT PRIMARY KEY, id TEXT, name TEXT, created TEXT, backup TEXT); CREATE TABLE IF NOT EXISTS homemail(email TEXT, code TEXT, PRIMARY KEY(email,code)); CREATE TABLE IF NOT EXISTS moved(hash TEXT PRIMARY KEY, code TEXT); CREATE TABLE IF NOT EXISTS archive(code TEXT, part INT, n INT, blob BLOB, PRIMARY KEY(code,part,n)); CREATE TABLE IF NOT EXISTS parts(part INT PRIMARY KEY, blob BLOB)');
  const all = (q, ...a) => db.prepare(q).all(...a), one = (q, ...a) => db.prepare(q).get(...a), run = (q, ...a) => db.prepare(q).run(...a);
  let handler, ops, busy = false; const be = code => { if (code) { db.code = code; db.tag = tagOf(key, code); if (!getMeta(db, 'home')) setMeta(db, 'home', { code, live: false }); } else if (!one("SELECT 1 x FROM companies WHERE code='000000'")) seedDemo(db); handler = createHandler(db, { key, send, dial, dialDb, fetch, web, host: 'cloudflare', auto: () => ops.state(), taken: () => !!one('SELECT 1 x FROM homes'), ssoHomes: () => code ? [] : all("SELECT key FROM meta WHERE key LIKE 'sso:%'").map(r => r.key.slice(4)), files: res => { res.writeHead(404); res.end(); } }); ops = createOps(db, { key: opsKey, bucket, size, secure: true, remote: code ? undefined : remote, others: code ? undefined : () => { const r = one("SELECT min(coalesce(backup,'')) b, count(*) n FROM homes WHERE id IS NOT NULL"); return r.n ? r.b || '0' : ''; } }); };
  const self = () => getMeta(db, 'home'), local = request => bridge((q, r) => ops.handle(q, r) || handler(q, r), request);
  const setUp = code => { const h = self(); if (h && code && code !== h.code) throw new Error('wrong company object'); if (!handler) be(code || h?.code); };

  // ── a company's own object ──
  const live = () => { const h = self(); if (!h.live) setMeta(db, 'home', { ...h, live: true }); };
  // Tells the directory when the people or the name changed. A failure is repeated by the next change or the next alarm.
  async function sync() {
    const c = one('SELECT id,name,created FROM companies'); if (!c || !self()?.live) return; const row = JSON.stringify({ code: db.code, ...c, backup: getMeta(db, 'backup')?.last, sso: handler.sso(c.id), emails: all('SELECT email FROM users WHERE active=1 ORDER BY email').map(u => u.email) });
    if (getMeta(db, 'synced') !== sha(row)) try { await main().learn(JSON.parse(row)); setMeta(db, 'synced', sha(row)); } catch (e) { logError(db, e, { job: 'directory', co: c.id }); }
  }
  const own = {
    begin(code) { setUp(code); if (self().live) fail('이미 전용 DB를 쓰는 회사입니다'); const co = one('SELECT id FROM companies'); db.tx(() => { if (co) drop(db, co.id); run('DELETE FROM parts'); }); return all('SELECT DISTINCT file FROM chunks').map(r => r.file); },
    chunks(L) { if (self().live) fail('이미 전용 DB를 쓰는 회사입니다'); db.tx(() => { for (const [file, n, blob] of L) run('INSERT OR REPLACE INTO chunks VALUES(?,?,?)', file, n, new Uint8Array(blob)); }); },
    part(i, blob) { run('INSERT OR REPLACE INTO parts VALUES(?,?)', i, new Uint8Array(blob)); },
    finish(co, n, extra, vapid) { if (self().live) fail('이미 전용 DB를 쓰는 회사입니다'); const L = all('SELECT part,blob FROM parts ORDER BY part'), m = []; for (const r of L) (m[Math.floor(r.part / 1000)] ??= []).push(Buffer.from(r.blob)); if (m.length !== n) fail('자료 조각이 모자랍니다'); db.tx(() => { unpack(db, co, m.map(x => Buffer.concat(x)), extra); if (vapid) run("INSERT OR REPLACE INTO meta VALUES('vapid',?)", vapid); run('DELETE FROM parts'); }); return pack(db, co).digest; },
    open() { live(); },
    async knows(b) { return (await Promise.all(all('SELECT pw FROM users WHERE email=? AND active=1', b.email).map(u => okPwLater(b.password, u.pw)))).some(Boolean); },
    async ops(name, b) { if (name === 'restore') { live(); } const r = await ops.run(name, b); await sync(); return r; },
  };

  // ── the directory ──
  const at = id => one('SELECT * FROM homes WHERE id=?', String(id || '')), ask = async (h, name, b) => open(await home(h.code).ops(name, b));
  async function desk(request, p) {
    const text = await request.text(), again = b => new Request(request, { body: b === undefined ? text : JSON.stringify(b) }); let b; try { b = JSON.parse(text); } catch { return local(again()); } if (!b || typeof b !== 'object') return local(again());
    const email = String(b.email || '').toLowerCase().trim(), code = String(b.code || '').trim(), ip = request.headers.get('x-visitor'), H = all("SELECT code FROM homemail WHERE email=? AND (?='' OR code=?) ORDER BY code LIMIT 5", email, code, code).map(r => r.code);
    if (p === 'register') { const c = handler.signup(b, ip); let n; do n = String(100000 + crypto.getRandomValues(new Uint32Array(1))[0] % 900000); while (one('SELECT 1 x FROM companies WHERE code=?', n) || one('SELECT 1 x FROM homes WHERE code=?', n)); run('INSERT INTO homes VALUES(?,?,?,?,?)', n, null, c.name, new Date().toISOString(), null); let r; try { r = await home(n).fetch(again()); return r; } finally { if (!r?.ok) run('DELETE FROM homes WHERE code=? AND id IS NULL', n); } }
    if (p === 'forgot') { const r = await local(again()); if (r.ok) for (const c of H) later(home(c).fetch(again({ ...b, code: c }))); return r; }
    if (p === 'recover') { const r = await local(again()); if (r.status === 401) for (const c of H) { const x = await home(c).fetch(again()); if (x.ok || x.status === 400) return x; } return r; }
    if (!H.length) return local(again());
    // Counted here for all companies together, so that trying one address in many companies gains nothing.
    const right = handler.guess(email, ip), here = await handler.knows({ email, code, password: b.password }), yes = (await Promise.all(H.map(async c => await home(c).knows({ email, password: String(b.password || '') }) && c))).filter(Boolean);
    if (yes.length || here) right(); if (yes.length + here > 1) fail('이 이메일로 가입한 회사가 여러 곳입니다. 회사코드를 적으세요', 409); if (!yes.length && !here) fail('이메일과 비밀번호를 확인하세요. 회사코드를 적었다면 그것도 확인하세요', 401);
    return yes.length ? home(yes[0]).fetch(again({ ...b, code: yes[0] })) : local(again());
  }
  // A backup that started before the switch would save the emptied company over the good copy, so the two never run together.
  // Moves one company out. Nothing is removed here until the copy has the same digest as what is here at that very moment.
  async function move(id) {
    const c = one('SELECT id,code,name FROM companies WHERE id=?', String(id || '')) || fail('회사를 찾을 수 없습니다', 404); if (c.code === '000000') fail('체험 회사는 옮기지 않습니다'); if (busy) fail('다른 회사를 옮기는 중입니다. 끝난 뒤 다시 하세요', 409); if (ops.busy()) fail('백업이나 복원이 진행 중입니다. 끝난 뒤 다시 하세요', 409); busy = true;
    try {
      const to = home(c.code), have = new Set(open(await to.begin(c.code))), limit = budget(300, 20000); const waiting = () => one("SELECT 1 x FROM records WHERE company=? AND type='outmail' AND status='대기'", id) && fail('보내는 중인 외부 메일이 있습니다. 몇 분 뒤 다시 하세요', 409); waiting();
      const send = async f => { const d = bytes(db, f), L = []; for (let i = 0; i === 0 || i * CHUNK < d.length; i++) L.push([f, i, d.subarray(i * CHUNK, (i + 1) * CHUNK)]); limit.n++; open(await to.chunks(L)); have.add(f); };
      for (let turn = 0; turn < 3; turn++) {
        for (const f of all('SELECT id FROM files WHERE company=?', id)) if (!have.has(f.id)) { if (limit.out()) return { more: true }; await send(f.id); }
        const s = pack(db, id); for (const [i, p] of s.parts.entries()) for (let k = 0; k * CHUNK < p.length; k++) open(await to.part(i * 1000 + k, p.subarray(k * CHUNK, (k + 1) * CHUNK)));
        const got = open(await to.finish(id, s.parts.length, s.extra, one("SELECT value FROM meta WHERE key='vapid'")?.value)); if (got !== s.digest) throw new Error('copy differs from the original');
        const now = pack(db, id); if (now.digest !== got || now.files.some(f => !have.has(f[0]))) { open(await to.begin(c.code)); continue; } waiting();
        db.tx(() => {
          run('DELETE FROM archive WHERE code=?', c.code); for (const [i, p] of [...now.parts, Buffer.from(JSON.stringify(now.extra))].entries()) for (let k = 0; k * CHUNK < p.length; k++) run('INSERT INTO archive VALUES(?,?,?,?)', c.code, i, k, p.subarray(k * CHUNK, (k + 1) * CHUNK));
          setMeta(db, 'archived:' + c.code, { at: Date.now(), id, parts: now.parts.length, files: now.files.map(f => f[0]) }); const hash = h => typeof h === 'string' && run('INSERT OR REPLACE INTO moved VALUES(?,?)', h, c.code);
          for (const x of now.extra.sessions) hash(x.id); for (const x of now.extra.meta) hash(x.key.split(':').at(-1)); for (const r of all("SELECT data FROM records WHERE company=? AND type IN ('apikey','invite','pair','roomhook','aigrant','scim','ssostate','guest','icslink')", id)) { const v = JSON.parse(r.data); for (const k of ['hash', 'code', 'access', 'refresh', 'was']) if (/^[0-9a-f]{64}$/.test(v[k])) hash(v[k]); }
          const L = all('SELECT email FROM users WHERE company=? AND active=1', id).map(u => u.email), created = one('SELECT created FROM companies WHERE id=?', id).created; drop(db, id); learn({ code: c.code, id, name: c.name, created, emails: L });
        });
        handler.drop(id); await wake(); return { msg: `${c.name}을(를) 전용 DB로 옮겼습니다. 자료 ${s.count.records.toLocaleString('ko-KR')}건과 첨부 ${s.files.length.toLocaleString('ko-KR')}개가 원본과 같습니다` };
      }
      fail('옮기는 동안 자료가 계속 바뀌었습니다. 사용이 뜸한 시간에 다시 하세요', 409);
    } finally { busy = false; }
  }
  // The switch is already final when a moved company is told to start its own jobs, so a lost call is repeated by the alarm.
  async function wake() { for (const r of all("SELECT key,value FROM meta WHERE key LIKE 'archived:%'")) { const v = JSON.parse(r.value); if (!v.open) try { open(await home(r.key.slice(9)).open()); setMeta(db, r.key, { ...v, open: true }); } catch (e) { logError(db, e, { job: 'open', co: v.id }); } } }
  function learn(r) { db.tx(() => { run('INSERT OR REPLACE INTO homes VALUES(?,?,?,?,?)', r.code, r.id, r.name, r.created, r.backup || null); run('DELETE FROM homemail WHERE code=?', r.code); run('DELETE FROM meta WHERE key=?', 'sso:' + r.code); if (r.sso) setMeta(db, 'sso:' + r.code, 1); for (const e of r.emails) run('INSERT OR REPLACE INTO homemail VALUES(?,?)', e, r.code); }); }
  // The original of a moved company stays packed for two weeks, in case the move has to be undone.
  function forget(days = 14) { for (const r of all("SELECT key,value FROM meta WHERE key LIKE 'archived:%'")) { const v = JSON.parse(r.value); if (Date.now() - v.at < days * 864e5) continue; db.tx(() => { for (const f of v.files) if (!one('SELECT 1 x FROM files WHERE id=?', f)) run('DELETE FROM chunks WHERE file=?', f); run('DELETE FROM archive WHERE code=?', r.key.slice(9)); run('DELETE FROM meta WHERE key=?', r.key); }); } run("DELETE FROM homes WHERE id IS NULL AND created<?", new Date(Date.now() - 36e5).toISOString()); }
  // The operator page asks here about every company; what concerns a moved one is passed on.
  async function remote(name, b, mine) {
    const H = all('SELECT * FROM homes WHERE id IS NOT NULL ORDER BY created DESC');
    if (name === 'move') return move(b.id); if (busy && ['backup', 'restore'].includes(name)) fail('회사를 옮기는 중입니다. 끝난 뒤 다시 하세요', 409); const h = at(b.id); if (['limit', 'reset', 'restore'].includes(name) && h) return ask(h, name, b);
    if (name === 'restore' && !one('SELECT 1 x FROM companies WHERE id=?', String(b.id))) { if (!/^\d{6}$/.test(b.code || '')) fail('확인란에 회사코드를 똑같이 적으세요'); return ask({ code: b.code }, name, b); }
    const r = await mine(); if (name !== 'companies' && name !== 'backup') return r;
    const L = await Promise.all(H.map(async h => { try { return [h, await ask(h, name, b)]; } catch (e) { logError(db, e, { job: 'home' }); return [h]; } })), ok = L.map(x => x[1]).filter(Boolean), B = [r.backup, ...ok.map(x => x.backup)];
    const local = r.companies ? r.companies.some(c => !c.demo) : one("SELECT 1 x FROM companies WHERE code<>'000000'"), U = (local ? B : B.slice(1)).length ? (local ? B : B.slice(1)) : B, last = U.map(x => x.last || '').sort()[0] || undefined, backup = { ...r.backup, last, at: U.map(x => x.at || '').sort().at(-1) || undefined, companies: U.reduce((a, x) => a + (x.companies || 0), 0), missed: U.reduce((a, x) => a + (x.missed || 0), 0) + L.length - ok.length, ok: U.every(x => x.ok) && ok.length === L.length };
    if (name === 'backup') return { more: r.more || ok.some(x => x.more), backup };
    const E = [r.errors, ...ok.map(x => x.errors)].filter(Boolean); return { ...r, backup, homes: true, size: (r.size || 0) + ok.reduce((a, x) => a + (x.size || 0), 0), errors: E.length ? { day: r.today, n: E.filter(x => x.day === r.today).reduce((a, x) => a + x.n, 0), last: E.flatMap(x => x.last).sort((a, z) => a.at < z.at ? 1 : -1).slice(0, 20) } : null, companies: [...L.flatMap(([h, x]) => x ? x.companies.map(c => ({ ...c, own: true })) : [{ id: h.id, code: h.code, name: h.name, created: h.created, limit: {}, state: '응답 없음', own: true }]), ...r.companies] };
  }

  return {
    // code: which company this object is for; undefined for main.
    async fetch(request, code) {
      setUp(code); const p = new URL(request.url).pathname.match(/^\/api\/(login|register|forgot|recover)$/)?.[1];
      if (!db.code) try { const u = new URL(request.url), L = u.pathname === '/api/sso/start' ? handler.ssoCodes() : [], k = u.searchParams.get('code') || (L.length === 1 ? L[0] : ''); if (k && one('SELECT 1 x FROM homes WHERE code=? AND id IS NOT NULL', k)) { u.searchParams.set('code', k); return await home(k).fetch(new Request(u, request)); } return p && request.method === 'POST' ? await desk(request, p) : await local(request); } catch (e) { if (!(e instanceof Fail)) logError(db, e, { method: request.method, url: request.url }); return json(e instanceof Fail ? e.code : 500, { error: e instanceof Fail ? e.message : '서버에서 처리하지 못했습니다' }); }
      if (!one('SELECT 1 x FROM companies') && p !== 'register') return json(401, { error: '로그인이 필요합니다' }); live(); const r = await local(request); if (request.method !== 'GET' || request.url.includes('/api/sso/back')) await sync(); return r;
    },
    where(hash) { setUp(); return one('SELECT code FROM moved WHERE hash=?', String(hash))?.code || null; },
    learn, forget: d => { setUp(); forget(d); },
    // Calls between objects. An expected refusal travels as data, because an error loses its kind on the way.
    call: (code, name, ...a) => { setUp(code); return reply(() => own[name](...a)); }, knows(code, b) { setUp(code); return own.knows(b); },
    // The next time something was asked to be sent, so the server can wake for it.
    next() { if (!db.code) return 0; const now = new Date(Date.now() + 324e5).toISOString().slice(0, 16), at = one("SELECT min(CASE type WHEN 'mail' THEN json_extract(data,'$.sendAt') ELSE json_extract(data,'$.at') END) t FROM records WHERE type IN ('mail','chatlater') AND status='예약' AND CASE type WHEN 'mail' THEN json_extract(data,'$.sendAt') ELSE json_extract(data,'$.at') END>?", now)?.t; return at ? Date.parse(at + ':00+09:00') + 500 : 0; },
    async step() { setUp(); if (self() && !self().live) return false; tick(db); await handler.flush(); if (!db.code) { forget(); await wake(); } const more = busy || await ops.step(); if (db.code) await sync(); return more; },
  };
}
