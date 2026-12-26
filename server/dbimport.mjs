// Brings records over from a company's old database (shared/dbpull.mjs reads it). Two ways in: this server connects by itself, or a small program on a
// computer in the office reads the database and hands the rows over. Both answer the same questions, so everything below is written once, as generators
// that yield a question and get rows back. Copies remember where they came from (_src), so a later run finds them again and brings only what changed.
import { createHmac, randomUUID } from 'node:crypto'; import { Store, Fail, fail, mint, sha, today } from './db.mjs'; import { E } from '../shared/schema.mjs';
import { KINDS, openDb } from '../shared/dbpull.mjs'; import { guessMap, guessTables, guessVals, groupOf } from '../shared/dbguess.mjs'; import { looseDate, looseNumber } from '../shared/loose.mjs';
const ORDER = ['dept', 'account', 'partner', 'item', 'warehouse', 'employee', 'asset', 'quote', 'order', 'po', 'journal'], HIDE = { order: ['shipto', 'project'], quote: ['opp'], po: ['docNo'], partner: ['lat', 'lng'], asset: ['last'] }, PAGE = 500, DOCS = 200, BAD = 100, f3 = (key, label, type, more) => ({ key, label, type, required: false, ...more });
const JOURNAL = { label: '전표', fields: [f3('date', '전표일자', 'date', { required: true }), f3('no', '전표번호', 'string'), f3('note', '적요', 'string')], lines: [f3('account', '계정과목', 'ref', { ref: 'account', required: true }), f3('debit', '차변 금액', 'number'), f3('credit', '대변 금액', 'number'), f3('side', '차대구분(금액이 한 열일 때)', 'select', { opts: ['차변', '대변'] }), f3('amount', '금액(금액이 한 열일 때)', 'number'), f3('partner', '거래처', 'ref', { ref: 'partner' }), f3('memo', '줄 적요', 'string')] };
export const target = type => type === 'journal' ? JOURNAL : { label: E[type].label, fields: E[type].fields.filter(f => f.type !== 'file' && !HIDE[type]?.includes(f.key)), lines: E[type].lines };
const isDate = v => /^\d{4}-\d\d-\d\d$/.test(v) && !isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v, flat = v => String(v ?? '').replace(/\s/g, '').toLowerCase(), digits = v => String(v ?? '').replace(/\D/g, ''), cell = v => v === null || v === undefined ? '' : String(v).trim(), yes = v => /^(1|y|yes|t|true|예|사용|o)$/i.test(v), say = e => { const m = String(e?.message || e).slice(0, 300); return /[가-힣]/.test(m) ? m : /internal error|proxy request failed/i.test(m) ? 'DB에 연결하지 못했습니다. 주소와 포트, DB 쪽 접속 허용 설정을 확인하세요' : `DB에 연결하지 못했습니다 (${m})`; };
const UNIQUE = new Set(['item', 'account', 'employee']), NATURAL = { item: r => flat(r.code), account: r => flat(r.code), employee: r => flat(r.code), warehouse: r => flat(r.name), dept: r => flat(r.name), partner: r => flat(r.name) };

// The row of a file or an API call, with names and codes in place of our ids.
export function lookup(s) { const m = {}; return (ref, t) => { const L = m[ref] ??= (() => { const x = new Map(); for (const k of ['name', 'code', 'no', 'id']) for (const r of s.all(ref)) if (r[k] !== undefined) x.set(String(r[k]).trim(), r.id); return x; })(); return L.get(String(t).trim()); }; }
export function plainRow(fields, row, find) { const o = { ...row }; for (const f of fields) { const v = o[f.key]; if (v === undefined || v === null || v === '') continue; if (f.type === 'date') o[f.key] = looseDate(v); else if (f.type === 'number') o[f.key] = looseNumber(v); else if (f.ref) o[f.key] = find(f.ref, v) || fail(`${f.label} "${String(v).slice(0, 40)}"을(를) 찾을 수 없습니다`); } return o; }

export function createDbImport(db, { key, enc, dec, dialDb, isAdmin, isDemo, create, patch, journalOf, person, limit, gate, host }) {
  const live = new Map(), asks = new Map(), hot = new Map(), busy = new Set(), list = s => s.all('dbsource'), schemaOf = (s, id) => s.all('dbschema', x => x.src === id)[0], mark = v => createHmac('sha256', key).update('src:' + v).digest('base64url').slice(0, 10);
  const ctx = (co, k) => { const s0 = new Store(db, co), u = person(s0, k.by); if (!u || u.role !== 'admin') fail('이 DB를 연결한 관리자가 더는 관리자가 아닙니다. 다른 관리자가 연결 정보를 다시 저장하세요', 403); const s = new Store(db, co, u); return { user: u, emp: u.emp, s, quiet: true, log: (m, a, t, d) => s.audit(m, a, t, d) }; };
  const conf = k => ({ kind: k.kind, host: k.host, port: k.port, base: k.base, login: k.login, pass: k.pass && dec(k.pass) });

  // ── reading ── one page of one kind of record: [{ key, head, lines }] and where the next page starts.
  function* page(k, type, tables, cur = {}, size) {
    const m = k.maps[type], T = target(type), tb = tables.find(t => t.name === m.table) || fail(`"${m.table}" 표가 없습니다. 표를 다시 고르세요`), pk = tb.cols.filter(c => c.pk).map(c => c.name), only = m.only?.col ? [[m.only.col, m.only.val]] : [], uniq = L => [...new Set(L.filter(Boolean))], obj = (cols, r) => Object.fromEntries(cols.map((c, i) => [c, r[i]])), pick = (map, r) => Object.fromEntries(Object.entries(map).map(([f, c]) => [f, cell(r[c])]));
    if (T.lines && m.line.table === m.table) {
      const cols = uniq([...m.join, ...Object.values(m.cols), ...Object.values(m.line.cols), ...pk]), at = cur.offset || 0, n = Math.min(1000, size * 5), R = (yield { do: 'read', table: m.table, cols, only, key: uniq([...m.join, ...pk]), offset: at, limit: n }).map(r => obj(cols, r)), id = r => m.join.map(c => cell(r[c])).join('|'), G = new Map(); for (const r of R) G.has(id(r)) ? G.get(id(r)).push(r) : G.set(id(r), [r]);
      let used = R.length; if (R.length === n) { const last = [...G.keys()].at(-1); if (G.size < 2) fail(`한 문서(${last})에 줄이 ${n}개가 넘습니다`); used -= G.get(last).length; G.delete(last); } return { recs: [...G].map(([key, L]) => ({ key, head: pick(m.cols, L[0]), lines: L.map(r => pick(m.line.cols, r)) })), next: { offset: at + used }, done: R.length < n };
    }
    const cols = uniq([...pk, ...(m.join || []), ...Object.values(m.cols)]), one = pk.length === 1, R = (yield { do: 'read', table: m.table, cols, only, key: pk, limit: size, ...(one ? cur.after !== undefined && { after: cur.after } : { offset: cur.offset || 0 }) }).map(r => obj(cols, r)), nat = m.cols.code || m.cols.no || m.cols.name;
    const recs = R.map(r => ({ key: (pk.length ? pk : [nat]).map(c => cell(r[c])).join('|'), head: pick(m.cols, r), raw: r })), next = one ? { after: R.at(-1)?.[pk[0]] ?? cur.after } : { offset: (cur.offset || 0) + R.length }, done = R.length < size;
    if (T.lines && R.length) {
      const L = m.line, lt = tables.find(t => t.name === L.table) || fail(`"${L.table}" 표가 없습니다. 표를 다시 고르세요`), lp = lt.cols.filter(c => c.pk).map(c => c.name), lc = uniq([...L.link, ...Object.values(L.cols), ...lp]), G = new Map(); let part = 50; for (let i = 0; i < recs.length;) { const some = recs.slice(i, i + part), rows = yield { do: 'read', table: L.table, cols: lc, in: { cols: L.link, vals: some.map(x => m.join.map(c => cell(x.raw[c]))) }, key: lp }; if (rows.length >= 20000) { if (part === 1) fail('한 문서에 줄이 너무 많습니다'); part = Math.max(1, part >> 2); continue; } for (const r of rows.map(r => obj(lc, r))) { const id = L.link.map(c => cell(r[c])).join('|'); G.has(id) ? G.get(id).push(r) : G.set(id, [r]); } i += part; }
      for (const x of recs) x.lines = (G.get(m.join.map(c => cell(x.raw[c])).join('|')) || []).map(r => pick(L.cols, r));
    }
    return { recs, next, done };
  }

  // What is already here, by where it came from and by its own number or name. Built once for a kind of record and kept while a run goes through its pages.
  const kept = new Map(), index = (s, k, type, tag) => {
    const had = kept.get(k.id); if (tag && had?.tag === tag) return had; const key = NATURAL[type], x = { tag, src: new Map(), nat: new Map(), biz: new Map(), nos: new Set(), codes: new Set(), taken: new Set(), find: lookup(s), from: {}, J: type === 'journal' ? new Set(s.all('journal', j => j.source === '옮겨 오기').map(j => j.srcId)) : null }, alive = new Set(list(s).map(x => x.id));
    for (const r of s.all(type)) { if (E[type].lines && r.no) x.nos.add(String(r.no)); if (r.code) x.codes.add(r.code); if (r._src && alive.has(r._src.k.split('|')[0])) { x.src.set(r._src.k, { id: r.id, h: r._src.h }); continue; } const p = { id: r.id, bizno: digits(r.bizno) }; if (key && key(r)) x.nat.set(key(r), p); if (type === 'partner' && p.bizno) x.biz.set(p.bizno, p); } if (tag) kept.set(k.id, x); return x;
  };
  // ── writing ── every record is judged by itself: what cannot be entered is listed with its reason and the rest goes in.
  function writer(c, k, type, stat, pass, look) {
    const s = c.s, m = k.maps[type], T = target(type), d = E[type], own = `${k.id}|${m.table}|`, key = NATURAL[type], { src, nat, biz, nos, codes, taken, find, from, J } = index(s, k, type, !look && k.job && `${k.job.id}|${type}|${pass}`);
    // A record typed in by hand, or left from an earlier connection, that is plainly the same one.
    const twin = b => { if (!key) return; const no = type === 'partner' && digits(b.bizno), a = no && biz.get(no), n = nat.get(key(b)); return a && !taken.has(a.id) ? a : n && !taken.has(n.id) && !(no && n.bizno) ? n : undefined; };
    // Old tables point at each other by an id that only they know, so a reference may be such an id, a code or a name.
    const refer = (ref, t, col) => { const byKey = () => { const w = from[ref] ??= new Map(s.all(ref).filter(r => r._src?.k.startsWith(k.id + '|')).map(r => [r._src.k, r.id])), tb = k.maps[ref]?.table; return tb && w.get(`${k.id}|${tb}|${t}`); }, idish = /(id|idx|seq|sn)$/i.test(col); return idish ? byKey() || find(ref, t) : find(ref, t) || byKey(); };
    const conv = (f, raw, at, map) => {
      const t = cell(raw), fixed = map.fixed?.[f.key]; if (!t) return fixed; if (f.type === 'number') return Number(looseNumber(t)); if (f.type === 'bool') return yes(t) ? 'true' : ''; if (f.type === 'date') { const v = looseDate(t); return !isDate(v) && !f.required || /^(0|1900-01-01)/.test(v) ? undefined : v; }
      if (f.type === 'select') { const v = map.vals?.[f.key]?.[t] || (f.opts.includes(t) ? t : fixed); if (!v && f.required) fail(`${f.label}의 "${t.slice(0, 30)}"을(를) 무엇으로 넣을지 정하세요`); if (!v) at.lost(f, t); return v; }
      if (f.ref) { const v = refer(f.ref, t, map.cols[f.key] || ''); const soon = !v && look && k.maps[f.ref] && k.maps[f.ref].on !== false; if (soon && f.required) fail(`${target(f.ref).label}를 가져오면 함께 들어갑니다`, 425); if (!v && f.required) fail(`${f.label} "${t.slice(0, 40)}"을(를) 찾을 수 없습니다`); if (!v && !soon) at.lost(f, t); return v; } return t;
    };
    const bodyOf = (fields, map, raw, at) => { const o = {}; for (const f of fields) if (f.key in map.cols || map.fixed?.[f.key]) { const v = conv(f, raw[f.key], at, map); if (v !== undefined && v !== '') o[f.key] = v; } return o; };
    const add = {
      made: 0, changed: 0, same: 0, locked: 0,
      put(x) {
        const lost = new Set(), at = { lost: (f, t) => { lost.add(f.key); (stat.lost[f.key] ??= { label: f.label, n: 0, eg: t.slice(0, 40), ref: !!f.ref }).n++; } }, id = own + x.key; if (!x.key.replaceAll('|', '')) fail('번호나 이름이 비어 있습니다');
        if (type === 'journal') { const body = bodyOf(T.fields, m, x.head, at), srcId = `${body.date}|${body.no || x.key}`; if (J.has(srcId)) { add.same++; return; } const lines = x.lines.map(l => { const o = bodyOf(T.lines, m.line, l, at), v = o.amount && !o.debit && !o.credit ? { [o.side === '대변' ? 'credit' : o.side === '차변' ? 'debit' : fail('차변인지 대변인지 알 수 없습니다')]: o.amount } : { debit: o.debit || 0, credit: o.credit || 0 }, dr = v.debit || 0, cr = v.credit || 0; return { account: o.account, debit: Math.max(0, dr) + Math.max(0, -cr), credit: Math.max(0, cr) + Math.max(0, -dr), partner: o.partner, memo: o.memo }; }).filter(l => l.debit || l.credit); if (!lines.length) fail('금액이 있는 줄이 없습니다'); if (!isDate(body.date || '')) fail('전표일자를 읽지 못했습니다'); journalOf(s, { date: body.date, kind: '일반', note: body.note || lines[0].memo || `옮겨 온 전표 ${body.no || ''}`, source: '옮겨 오기', srcId, lines }); J.add(srcId); add.made++; return; }
        const body = bodyOf(T.fields, m, x.head, at); if (type === 'account' && !body.group) body.group = groupOf(body.code); if (type === 'partner') body.kind ??= '매출·매입처'; if (type === 'order' || type === 'quote' || type === 'po') { if (!x.lines.length) fail('품목 줄이 없습니다'); body.lines = x.lines.map((l, i) => { try { return bodyOf(T.lines, m.line, l, at); } catch (e) { throw e instanceof Fail && e.code !== 425 ? new Fail(`${i + 1}번째 줄 ${e.message}`) : e; } }).filter(l => l.item); }
        const ended = { order: '종결', po: '종결', quote: '발송' }[type], over = !!(ended && m.close && body.date && body.date < m.close), h = Object.fromEntries(Object.keys(m.cols).filter(f => !lost.has(f)).map(f => [f, mark(x.head[f])])); if (x.lines) h.lines = mark(JSON.stringify(x.lines)); const had = src.get(id);
        const ch = had && Object.keys(h).filter(f => h[f] !== had.h[f]); if (had && !ch.length) { add.same++; return; } const r = had && s.get(had.id); if (r) {
          src.set(id, { id: r.id, h: { ...had.h, ...h } }); // A document brought over as finished was never worked on here, so it may still follow the old database.
          const was = r.moved && r.status === ended ? d.st[0] : r.status; if (d.lock?.split(',').includes(was)) { s.upd(r.id, { _src: { k: id, h } }); add.locked++; return; } if (was !== r.status) s.upd(r.id, {}, was);
          patch(c, d, s.get(r.id), Object.fromEntries(ch.map(f => [f, body[f] ?? '']))); s.upd(r.id, { _src: { k: id, h: { ...r._src.h, ...h } }, ...(r.moved && { moved: over || undefined }) }, r.moved && over ? ended : undefined); add.changed++; return;
        }
        const old = twin(body); if (old) { taken.add(old.id); s.upd(old.id, { _src: { k: id, h } }); src.set(id, { id: old.id, h }); add.same++; return; } if (d.lines && body.no && nos.has(body.no)) { add.same++; return; } nos.add(body.no);
        if (UNIQUE.has(type) && codes.has(body.code)) fail(`이미 쓰는 ${d.fields.find(f => f.key === 'code').label}입니다`); codes.add(body.code); const n = create(c, d, body); s.upd(n.id, { _src: { k: id, h }, ...(over && { moved: true }) }, over ? ended : undefined); src.set(id, { id: n.id, h }); add.made++;
      },
    };
    return add;
  }
  const nameOf = x => cell(x.head.name || x.head.no || x.head.code) || x.key;
  function putAll(c, k, type, recs, stat, pass, each) { const w = writer(c, k, type, stat, pass, !!each); for (const x of recs) { const was = { ...w }; let why, wait; try { w.put(x); } catch (e) { if (!(e instanceof Fail)) throw e; why = e.message; wait = e.code === 425; if (pass === 1) { stat.badN++; if (stat.bad.length < BAD) stat.bad.push({ name: nameOf(x).slice(0, 60), why: why.slice(0, 160) }); } } each?.(x, why, wait ? 'wait' : ['made', 'changed', 'same', 'locked'].find(f => w[f] > was[f])); } stat.made += w.made; if (pass === 1) { stat.changed += w.changed; stat.same += w.same; stat.locked += w.locked; stat.read += recs.length; } }

  // ── one step of a run ── the place reached is saved after every page, so a run survives a closed window or a restart.
  function* step(co, id) {
    const s = new Store(db, co), k = s.need(id, 'dbsource'), j = k.job, type = j.types[j.i], tables = schemaOf(s, id).tables; ctx(co, k); const p = yield* page(k, type, tables, j.cur, target(type).lines ? DOCS : PAGE);
    try { db.tx(() => {
      const now = s.get(id); if (now?.job?.id !== j.id) return; gate(db, co); const c = ctx(co, now), stat = structuredClone(now.job.stat), x = stat[type] ??= { made: 0, changed: 0, same: 0, locked: 0, read: 0, badN: 0, bad: [], lost: {} }; if (now.job.pass === 2 && !Object.keys(now.job.cur || {}).length) x.lost = {};
      putAll(c, now, type, p.recs, x, now.job.pass); let job = { ...now.job, stat, cur: p.next, at: Date.now() };
      if (p.done) { job = { ...job, cur: {}, i: job.i + 1 }; if (job.i >= job.types.length && job.pass === 1) { const again = job.types.filter(t => Object.values(stat[t]?.lost || {}).some(l => l.ref)); if (again.length) job = { ...job, pass: 2, i: 0, types: again }; } }
      if (job.i < job.types.length) { s.upd(id, { job, error: undefined }); return; }
      const sum = f => Object.values(stat).reduce((t, x) => t + x[f], 0); s.upd(id, { job: undefined, error: undefined, warned: undefined, done: { at: Date.now(), auto: job.auto, stat } }); c.log('system', '기존 DB에서 가져오기', now.name, `새로 ${sum('made')}건, 바뀜 ${sum('changed')}건, 못 넣음 ${sum('badN')}건`); if (job.auto && sum('badN')) s.ins('notif', { user: now.by, text: `${now.name}에서 ${sum('badN')}건을 가져오지 못했습니다`, link: 'system/p:dbimport', at: new Date().toISOString() }, '새');
    }); } catch (e) { kept.delete(id); throw e; } if (!s.get(id)?.job) kept.delete(id);
  }
  const startJob = (s, k, auto, types) => { const L = ORDER.filter(t => k.maps?.[t] && k.maps[t].on !== false && (!types || types.includes(t))); if (!L.length) fail('가져올 표를 먼저 고르세요'); return s.upd(k.id, { error: undefined, day: today(), job: { id: randomUUID(), types: L, i: 0, cur: {}, pass: 1, stat: {}, auto: !!auto, at: Date.now() } }); };
  const broke = (s, id, e) => { if (s.get(id)) s.upd(id, { error: say(e), job: undefined }); }, HOUR = () => new Date(Date.now() + 324e5).getUTCHours(), due = k => k.auto && !k.job && k.day !== today() && HOUR() >= 3 && !!Object.keys(k.maps || {}).length;

  // What the first rows would become, without keeping any of it.
  function* trial(co, id, type) {
    const s = new Store(db, co), k = s.need(id, 'dbsource'); if (!k.maps?.[type]) fail('표를 먼저 고르세요'); const p = yield* page(k, type, schemaOf(s, id).tables, {}, 20), out = [], ROLL = {}, stat = { made: 0, changed: 0, same: 0, locked: 0, read: 0, badN: 0, bad: [], lost: {} };
    try { db.tx(() => { putAll(ctx(co, k), k, type, p.recs.slice(0, 20), stat, 1, (x, why, did) => out.push({ name: nameOf(x), sub: x.lines ? `${x.lines.length}줄` : '', did: why && did !== 'wait' ? 'bad' : did, why })); throw ROLL; }); } catch (e) { if (e !== ROLL) throw e; } return { rows: out, lost: Object.values(stat.lost) };
  }
  function* sample(co, id, table) {
    const s = new Store(db, co), T = schemaOf(s, id).tables, t = T.find(t => t.name === table) || fail('없는 표입니다'), rows = yield { do: 'read', table, limit: 5 }; return { rows, cols: t.cols, guess: Object.fromEntries(ORDER.map(k => [k, guessMap(k, target(k), t, T)])) };
  }
  function* values(co, id, { table, col, type, field, line }) { const t = target(type), f = (line ? t.lines : t.fields).find(f => f.key === field && f.opts) || fail('없는 항목입니다'), T = schemaOf(new Store(db, co), id).tables.find(t => t.name === table), L = (yield { do: 'distinct', table, col }).map(r => cell(r[0])).filter(Boolean); return { values: L, vals: guessVals(f.opts, L, T?.cols.find(c => c.name === col)?.note) }; }
  function* scan(co, id) {
    let T = yield { do: 'tables' }; const all = T.length; T = T.map(t => ({ name: t.name, rows: t.rows, note: t.note, cols: t.cols })).filter(t => t.cols.length).sort((a, b) => (b.rows !== 0) - (a.rows !== 0)); let n = 0; T = T.filter(t => (n += JSON.stringify(t).length) < 1.2e6).sort((a, b) => a.name < b.name ? -1 : 1);
    if (!T.length) fail('볼 수 있는 표가 없습니다. DB 계정에 조회 권한이 있는지 확인하세요'); const s = new Store(db, co), o = schemaOf(s, id), v = { src: id, tables: T, all, at: Date.now() }; db.tx(() => { o ? s.upd(o.id, v) : s.ins('dbschema', v); s.upd(id, { error: undefined }); }); return { n: T.length };
  }

  // ── way one: this server connects ──
  async function direct(k, make, until = 0) {
    if (busy.has(k.id)) fail('지금 읽는 중입니다. 잠시 뒤 다시 하세요', 409); busy.add(k.id); let conn; try {
      try { conn = await openDb(dialDb, conf(k)); } catch (e) { fail(say(e)); } for (;;) { const g = make(); let x = g.next(); while (!x.done) { let rows, err; try { rows = await conn.run(x.value); } catch (e) { err = new Fail(say(e)); } x = err ? g.throw(err) : g.next(rows); } if (Date.now() >= until || !make.more?.()) return x.value; }
    } finally { busy.delete(k.id); await conn?.close(); }
  }
  async function work(co, id, ms) { const s = new Store(db, co), make = () => step(co, id); make.more = () => !!s.get(id)?.job; try { await direct(s.need(id, 'dbsource'), make, Date.now() + ms); } catch (e) { if (e.code !== 409) broke(s, id, e); if (!(e instanceof Fail)) throw e; } }
  // ── way two: the program in the office asks for work ──
  const put = (co, k, gen) => { if (k.via !== 'agent') return direct(k, gen); if (Date.now() - (k.seen || 0) > 9e4) fail('회사 컴퓨터의 프로그램이 켜져 있지 않습니다. 프로그램을 켜고 다시 하세요', 409); for (const [i, a] of asks) if (a.at < Date.now() - 6e5) asks.delete(i); const id = randomUUID(); asks.set(id, { co, src: k.id, gen, at: Date.now() }); return { wait: id }; };
  function agent(k0, body) {
    const co = k0.company, id = k0.id, s = new Store(db, co); let k = s.get(id), cur = live.get(id); if (cur?.id !== body.id) cur = undefined; if (!cur && live.has(id)) { const a = asks.get(live.get(id).ask); if (a) a.took = false; live.delete(id); } if (Date.now() - (k.seen || 0) > 3e4 || k.kind !== body.kind) k = s.upd(id, { seen: Date.now(), kind: Object.hasOwn(KINDS, body.kind) ? body.kind : k.kind });
    const end = (v, e) => { if (cur.ask) { const a = asks.get(cur.ask); if (a) e ? a.error = say(e) : a.result = v; } else if (e) broke(s, id, e); live.delete(id); cur = undefined; }, move = f => { try { const x = f(); if (x.done) end(x.value); else { cur.id = randomUUID(); live.set(id, cur); return { task: x.value, id: cur.id, note: cur.note }; } } catch (e) { const ask = cur.ask; end(null, e); if (!(e instanceof Fail) && !ask) throw e; } };
    if (cur) { const r = move(() => body.error ? cur.gen.throw(new Fail(String(body.error).slice(0, 300))) : cur.gen.next(Array.isArray(body.rows) ? body.rows : [])); if (r) return r; }
    for (let i = 0; i < 50; i++) {
      k = s.get(id); const a = [...asks].find(([, a]) => a.src === id && !a.took); if (a) { a[1].took = true; cur = { ask: a[0], gen: a[1].gen() }; } else if (!schemaOf(s, id) && !k.error) cur = { gen: scan(co, id), note: '표 목록을 읽습니다.' }; else { if (due(k)) { try { ctx(co, k); startJob(s, k, true); } catch (e) { s.upd(id, { day: today() }); broke(s, id, e); } } k = s.get(id); if (!k.job) break; cur = { gen: step(co, id), note: `${target(k.job.types[k.job.i]).label} 자료를 읽습니다.` }; }
      const r = move(() => cur.gen.next()); if (r) return r;
    }
    return { wait: Date.now() - (hot.get(id) || 0) < 18e4 ? 2 : 60 };
  }

  const shown = (s, k) => ({ id: k.id, name: k.name, via: k.via, kind: k.kind, host: k.host, port: k.port, base: k.base, login: k.login, on: k.via === 'agent' ? Date.now() - (k.seen || 0) < 9e4 : true, seen: k.seen, maps: k.maps || {}, auto: !!k.auto, error: k.error, done: k.done, job: k.job && { types: k.job.types, i: k.job.i, pass: k.job.pass, stat: Object.fromEntries(Object.entries(k.job.stat).map(([t, x]) => [t, { made: x.made, read: x.read, badN: x.badN }])) } });
  const one = (c, id) => { isAdmin(c); return c.s.need(id, 'dbsource'); };
  // A choice of tables is checked against the real tables here, so a later question never holds a name that is not there.
  function checked(type, m, tables) {
    if (!ORDER.includes(type)) fail('가져올 수 없는 자료입니다'); const T = target(type), tb = n => tables.find(t => t.name === n) || fail('없는 표입니다'), t = tb(m.table), col = (t, n) => t.cols.some(c => c.name === n) ? n : fail(`${t.name} 표에 "${String(n).slice(0, 40)}" 열이 없습니다`), part = (fields, x, t) => { const o = { cols: {}, fixed: {}, vals: {} }; for (const f of fields) { if (x.cols?.[f.key]) o.cols[f.key] = col(t, x.cols[f.key]); if (f.opts && f.opts.includes(x.fixed?.[f.key])) o.fixed[f.key] = x.fixed[f.key]; if (f.opts && x.vals?.[f.key]) o.vals[f.key] = Object.fromEntries(Object.entries(x.vals[f.key]).filter(([a, v]) => f.opts.includes(v) && a.length < 200).slice(0, 60)); if (f.required && !o.cols[f.key] && !o.fixed[f.key] && !(type === 'account' && f.key === 'group')) fail(`${f.label}에 넣을 열을 고르세요`); } return o; };
    const o = { on: m.on !== false, table: t.name, ...part(T.fields, m, t), only: m.only?.col ? { col: col(t, m.only.col), val: String(m.only.val ?? '').slice(0, 200) } : undefined }; if (!t.cols.some(c => c.pk) && !o.cols.code && !o.cols.no && !o.cols.name) fail('줄을 구분할 번호나 이름 열을 고르세요'); if (!T.lines) return o;
    const lt = tb(m.line?.table), pairs = (m.join || []).map((j, i) => [j, m.line?.link?.[i]]).filter(p => p[0] && p[1]).slice(0, 4); if (!pairs.length) fail('문서와 품목 줄을 잇는 열을 고르세요'); o.join = pairs.map(p => col(t, p[0])); o.line = { table: lt.name, link: pairs.map(p => col(lt, p[1])), ...part(T.lines, m.line, lt) }; if (type === 'journal' && !(o.line.cols.debit && o.line.cols.credit) && !(o.line.cols.amount && o.line.cols.side)) fail('차변·대변 금액 열을 고르거나, 금액과 차대구분 열을 고르세요'); if (type !== 'journal') o.close = isDate(m.close || '') ? m.close : undefined; return o;
  }
  return {
    api: {
      'GET dbsource'(c) { isAdmin(c); return { list: list(c.s).map(k => shown(c.s, k)), kinds: KINDS, mssql: !!dialDb?.mssql, direct: !!dialDb, cloud: host === 'cloudflare' }; },
      'GET dbsource/:id'(c, b, q, req, id) { const k = one(c, id), x = schemaOf(c.s, id); hot.set(id, Date.now()); return { ...shown(c.s, k), tables: x?.tables.map(t => ({ name: t.name, rows: t.rows, note: t.note, cols: t.cols })), left: x ? x.all - x.tables.length : 0, types: ORDER.map(t => ({ key: t, ...target(t) })), guess: x && !q.lite ? Object.fromEntries(ORDER.map(t => [t, guessTables(t, target(t), x.tables)]).filter(g => g[1])) : undefined }; },
      async 'POST dbsource'(c, b) {
        isAdmin(c); const s = c.s, o = b.id && s.need(b.id, 'dbsource'); if (b.off) { if (!o) fail('없는 연결입니다'); const x = schemaOf(s, o.id); if (x) s.del(x.id); s.del(o.id); live.delete(o.id); c.log('system', '기존 DB 연결 끊기', o.name); return { msg: '연결을 끊었습니다. 가져온 자료는 그대로 있습니다' }; }
        if (o && b.scan) { limit('dbscan:' + o.id, 6, 6e4); return put(s.co, o, () => scan(s.co, o.id)); } if (!o && list(s).length >= 5) fail('연결은 5개까지 만들 수 있습니다');
        const via = b.via === 'agent' ? 'agent' : 'direct', name = String(b.name || '').trim().slice(0, 40) || (via === 'agent' ? '회사 컴퓨터의 DB' : String(b.base || '').slice(0, 40)); if (via === 'agent') { const token = 'dwd_' + mint(db, 24), v = { name, via, by: c.user.id, hash: sha(token), seen: undefined, error: undefined }; const k = o ? s.upd(o.id, v) : s.ins('dbsource', { ...v, maps: {} }); live.delete(k.id); c.log('system', o ? '기존 DB 연결 다시 만들기' : '기존 DB 연결', name); return { id: k.id, token, msg: '프로그램을 내려받아 회사 컴퓨터에서 켜세요' }; }
        const kind = Object.hasOwn(KINDS, b.kind) ? b.kind : fail('DB 종류를 고르세요'), h = String(b.host || '').trim().toLowerCase(), port = Number(b.port) || KINDS[kind].port, login = String(b.login || '').trim(), base = String(b.base || '').trim(), given = b.pass && !/^•+$/.test(b.pass); if (kind === 'mssql' && !dialDb?.mssql) fail('Cloudflare에 설치한 회사는 SQL Server에 바로 연결할 수 없습니다. 회사 컴퓨터에서 읽어 오기를 고르세요'); if (!/^[a-z0-9.\-:_]{1,253}$/.test(h)) fail('DB 주소를 확인하세요. 예: db.example.com'); if (!(port > 0 && port < 65536) || port === 25) fail('포트를 확인하세요'); if (!login || !base) fail('DB 이름과 아이디를 적으세요'); if (!given && !o) fail('비밀번호를 적으세요'); if (!given && (o.host !== h || o.login !== login || o.port !== port)) fail('주소나 아이디를 바꿀 때는 비밀번호를 다시 적으세요');
        limit('dbopen:' + s.co, 10, 6e4); const v = { name, via, kind, host: h, port, base, login, pass: given ? enc(String(b.pass)) : o.pass, by: c.user.id, error: undefined }; let conn, made, g, it; try { conn = await openDb(dialDb, conf(v)); } catch (e) { fail(say(e)); }
        try { g = db.tx(() => { const k = o ? s.upd(o.id, v) : s.ins('dbsource', { ...v, maps: {} }); c.log('system', '기존 DB 연결', name, `${kind} ${h}`); return k.id; }), it = scan(s.co, g); made = !o; it.next(); let T; try { T = await conn.run({ do: 'tables' }); } catch (e) { fail(say(e)); } const r = it.next(T).value; made = false; return { id: g, msg: `연결했습니다. 표 ${r.n}개를 찾았습니다` }; } finally { if (made) db.tx(() => s.del(g)); await conn.close(); }
      },
      'POST dbask/:id'(c, b, q, req, id) { const k = one(c, id), co = c.s.co; limit('dbask:' + id, 90, 6e4); hot.set(id, Date.now()); const t = String(b.table || ''); return put(co, k, b.do === 'values' ? () => values(co, id, b) : b.do === 'try' ? () => trial(co, id, String(b.type)) : () => sample(co, id, t)); },
      'GET dbask/:id'(c, b, q, req, id) { isAdmin(c); const a = asks.get(id); if (!a || a.co !== c.s.co) fail('프로그램이 다시 켜졌습니다. 한 번 더 하세요', 409); hot.set(a.src, Date.now()); if (a.error) { asks.delete(id); fail(a.error); } if (a.result) { asks.delete(id); return a.result; } return { wait: id }; },
      'POST dbmap/:id'(c, b, q, req, id) { const k = one(c, id), x = schemaOf(c.s, id) || fail('표 목록을 먼저 읽으세요'); if (k.job) fail('가져오는 동안에는 바꿀 수 없습니다', 409); if ('auto' in b) { c.s.upd(id, { auto: !!b.auto, day: b.auto && k.done ? today() : undefined }); return { msg: b.auto ? '매일 새벽 3시가 지나면 바뀐 자료를 가져옵니다' : '저절로 가져오기를 껐습니다' }; } const maps = { ...k.maps }; if (b.map) maps[b.type] = checked(b.type, b.map, x.tables); else delete maps[b.type]; c.s.upd(id, { maps }); return { msg: '저장했습니다' }; },
      'POST dbrun/:id'(c, b, q, req, id) { let k = one(c, id); if (b.stop) { c.s.upd(id, { job: undefined }); return { msg: '멈췄습니다. 이미 가져온 자료는 그대로 있습니다' }; } if (k.job) return { msg: '이미 가져오는 중입니다' }; if (k.via === 'agent' && Date.now() - (k.seen || 0) > 9e4) fail('회사 컴퓨터의 프로그램이 켜져 있지 않습니다. 프로그램을 켜고 다시 하세요', 409); hot.set(id, Date.now()); if (k.by !== c.user.id) c.s.upd(id, { by: c.user.id }); startJob(c.s, k, false, Array.isArray(b.types) ? b.types : undefined); return { msg: '가져오기를 시작했습니다' }; },
      async 'POST dbstep/:id'(c, b, q, req, id) { const k = one(c, id); hot.set(id, Date.now()); if (k.via === 'direct' && k.job) await work(c.s.co, id, 4000).catch(e => { if (!(e instanceof Fail)) throw e; }); return shown(c.s, c.s.need(id, 'dbsource')); },
      'POST dbagent'(c, b, q, req) { limit('dba:' + req.ip, 900, 6e4); const t = req.headers.authorization?.match(/^Bearer (dwd_[\w-]+)$/)?.[1], k = t && db.prepare("SELECT id,company FROM records WHERE type='dbsource' AND json_extract(data,'$.hash')=?").get(sha(t)) || fail('끊긴 연결입니다. 회사 화면에서 프로그램을 다시 내려받으세요', 401); gate(db, k.company); return agent(k, b); },
    },
    // Runs by itself: the daily copy, and a run whose window was closed.
    async flush() {
      for (const r of db.prepare("SELECT id,company FROM records WHERE type='dbsource'").all()) { const s = new Store(db, r.company), k = s.get(r.id); if (!k || isDemo(r.company)) continue; try { if (k.auto && !k.warned && Date.now() - (k.done?.at || Date.parse(k._at)) > 3 * 864e5) { s.upd(k.id, { warned: true }); s.ins('notif', { user: k.by, text: `${k.name}에서 사흘 넘게 자료를 가져오지 못했습니다`, link: 'system/p:dbimport', at: new Date().toISOString() }, '새'); } if (k.via !== 'direct') continue; if (due(k)) { try { ctx(r.company, k); gate(db, r.company); startJob(s, k, true); } catch (e) { s.upd(k.id, { day: today() }); broke(s, k.id, e); } } const j = s.get(k.id)?.job; if (j && !busy.has(k.id) && (j.auto || Date.now() - j.at > 3e4)) await work(r.company, k.id, 25000); } catch (e) { if (!(e instanceof Fail)) throw e; } }
    },
  };
}
