// Reads tables from a company's old database: MySQL, MariaDB, PostgreSQL and Microsoft SQL Server. Nothing here can change that database:
// every statement is a SELECT put together below from table and column names, inside a read-only session where the database has one.
// The server uses the exports. The same file, run by itself with Node on a computer in the office, reads a database the internet cannot reach
// and hands the rows over; there the address and the password of the database never leave that computer.
import { createHash, createHmac, pbkdf2Sync, publicEncrypt, randomBytes, timingSafeEqual, constants } from 'node:crypto';

const MAX = 48 * 1048576, CELL = 2000, sha1 = (...b) => createHash('sha1').update(Buffer.concat(b)).digest(), sha256 = (...b) => createHash('sha256').update(Buffer.concat(b)).digest(), md5 = b => createHash('md5').update(b).digest('hex'), xor = (a, b) => Buffer.from(a.map((x, i) => x ^ b[i % b.length]));
export const KINDS = { mysql: { name: 'MySQL·MariaDB', port: 3306 }, postgres: { name: 'PostgreSQL', port: 5432 }, mssql: { name: 'Microsoft SQL Server', port: 1433 } };
const oops = m => { throw new Error(m); }, GONE = 'DB 서버가 연결을 끊었습니다', PLAIN = 'DB 서버가 암호화 연결(TLS)을 받지 않습니다. DB 서버에서 켜거나, 회사 컴퓨터에서 읽어 오기를 쓰세요';

// Text of a cell. A database without a declared encoding hands over the bytes as they were stored, in Korea usually EUC-KR.
const str = b => { const s = b.toString('utf8'); if (!s.includes('\ufffd')) return s; try { return new TextDecoder('euc-kr', { fatal: true }).decode(b); } catch { return s; } };
// Bytes as they arrive, read by count.
function reader(sock) {
  let buf = Buffer.alloc(0); const need = async n => { if (n > MAX) oops('DB가 보낸 자료가 너무 큽니다'); if (buf.length >= n) return; const L = [buf]; let have = buf.length; while (have < n) { const x = await sock.read(); if (!x) oops(GONE); L.push(Buffer.from(x)); have += x.length; } buf = Buffer.concat(L); };
  return { async take(n) { await need(n); const b = buf.subarray(0, n); buf = buf.subarray(n); return b; } };
}

// ── MySQL and MariaDB ──
async function mysql(sock, cfg) {
  let R = reader(sock), seq = 0, tls = false;
  const recv = async () => { const L = []; for (;;) { const h = await R.take(4), n = h.readUIntLE(0, 3); seq = h[3] + 1 & 255; L.push(await R.take(n)); if (n < 0xffffff) return L.length > 1 ? Buffer.concat(L) : L[0]; } };
  const send = b => { const h = Buffer.alloc(4); h.writeUIntLE(b.length, 0, 3); h[3] = seq; seq = seq + 1 & 255; return sock.write(Buffer.concat([h, b])); };
  const bad = p => { const no = p.readUInt16LE(1), m = p.subarray(p[3] === 35 ? 9 : 3).toString('utf8'); oops(no === 1045 ? '아이디나 비밀번호가 맞지 않거나, 이 주소에서의 접속이 허용되지 않은 계정입니다' : no === 1049 || no === 1044 ? '그 이름의 DB가 없거나 볼 권한이 없습니다' : no === 1130 ? 'DB 서버가 이 주소에서 오는 접속을 막고 있습니다' : `DB 오류 ${no}: ${m.slice(0, 200)}`); };
  const hello = await recv(); if (hello[0] === 255) bad(hello); if (hello[0] !== 10) oops('MySQL 서버가 아닙니다. DB 종류와 포트를 확인하세요');
  let i = hello.indexOf(0, 1) + 5; const s1 = hello.subarray(i, i + 8); i += 9; const low = hello.readUInt16LE(i), high = hello.length > i + 7 ? hello.readUInt16LE(i + 5) : 0, caps = (low | high << 16) >>> 0; i += 18; let salt = Buffer.concat([s1, hello.subarray(i, i + 12)]); const rest = hello.subarray(i + 13), end = rest.indexOf(0), first = caps & 0x80000 ? rest.subarray(0, end < 0 ? rest.length : end).toString() : 'mysql_native_password';
  // long flag, 4.1 protocol, transactions, 4.1 login, login method by name, database at login
  const flags = 0x4 | 0x200 | 0x2000 | 0x8000 | 0x80000 | 0x8, head = tlsOn => { const b = Buffer.alloc(32); b.writeUInt32LE((flags | (tlsOn ? 0x800 : 0)) >>> 0, 0); b.writeUInt32LE(0xffffff, 4); b[8] = high ? 45 : 33; return b; };
  if (caps & 0x800) { await send(head(true)); await sock.startTls(); R = reader(sock); tls = true; } else if (!cfg.plain) oops(PLAIN);
  const pw = Buffer.from(cfg.pass || ''), way = name => {
    if (name === 'mysql_native_password') { if (!pw.length) return Buffer.alloc(0); const a = sha1(pw); return xor(a, sha1(salt, sha1(a))); }
    if (name === 'caching_sha2_password') { if (!pw.length) return Buffer.alloc(0); const a = sha256(pw); return xor(a, sha256(sha256(a), salt)); }
    if (name === 'mysql_clear_password' && tls) return Buffer.concat([pw, Buffer.from([0])]);
    if (name === 'sha256_password' && tls) return Buffer.concat([pw, Buffer.from([0])]);
    oops(`이 DB 계정의 로그인 방식(${name})은 쓸 수 없습니다. 아이디를 확인하고, 맞다면 비밀번호 방식(mysql_native_password 또는 caching_sha2_password)의 읽기 전용 계정을 만드세요`);
  };
  let method = /^(mysql_native_password|caching_sha2_password)$/.test(first) ? first : 'mysql_native_password'; const a = way(method), z = s => Buffer.concat([Buffer.from(s), Buffer.from([0])]); await send(Buffer.concat([head(tls), z(cfg.login), Buffer.from([a.length]), a, z(cfg.base), z(method)]));
  for (;;) {
    const p = await recv(); if (p[0] === 0) break; if (p[0] === 255) bad(p);
    if (p[0] === 254) { if (p.length === 1) oops('아주 오래된 비밀번호 방식의 계정입니다. 새 계정을 만드세요'); const e = p.indexOf(0, 1); method = p.subarray(1, e).toString(); salt = p.subarray(e + 1, e + 21); await send(way(method)); }
    else if (p[0] === 1 && p[1] === 4) { if (tls) await send(Buffer.concat([pw, Buffer.from([0])])); else { await send(Buffer.from([2])); const k = await recv(); await send(publicEncrypt({ key: k.subarray(1).toString(), padding: constants.RSA_PKCS1_OAEP_PADDING }, xor(Buffer.concat([pw, Buffer.from([0])]), salt))); } }
    else if (p[0] !== 1) oops('DB 로그인 응답을 읽지 못했습니다');
  }
  const len = (b, o) => { const x = b[o]; return x < 251 ? [x, o + 1] : x === 251 ? [null, o + 1] : x === 252 ? [b.readUInt16LE(o + 1), o + 3] : x === 253 ? [b.readUIntLE(o + 1, 3), o + 4] : [Number(b.readBigUInt64LE(o + 1)), o + 9]; }, eof = p => p[0] === 254 && p.length < 9;
  const query = async sql => {
    seq = 0; await send(Buffer.concat([Buffer.from([3]), Buffer.from(sql)])); const p = await recv(); if (p[0] === 255) bad(p); if (p[0] === 0) return []; if (p[0] === 251) oops('DB 응답이 올바르지 않습니다');
    const [n] = len(p, 0); for (let k = 0; k < n; k++) await recv(); await recv(); const rows = [];
    for (;;) { const r = await recv(); if (r[0] === 255) bad(r); if (eof(r)) return rows; const row = []; for (let k = 0, o = 0; k < n; k++) { const [l, at] = len(r, o); row.push(l === null ? null : str(r.subarray(at, at + l))); o = at + (l || 0); } rows.push(row); }
  };
  await query('SET NAMES utf8mb4').catch(() => query('SET NAMES utf8')); await query("SET SESSION sql_mode=''"); await query('SET SESSION TRANSACTION READ ONLY').catch(() => {}); return { query, bye: () => { seq = 0; return send(Buffer.from([1])); } };
}

// ── PostgreSQL ──
async function postgres(sock, cfg) {
  let R; const i32 = n => { const b = Buffer.alloc(4); b.writeInt32BE(n); return b; }, z = s => Buffer.concat([Buffer.from(s), Buffer.from([0])]), send = (t, ...b) => { const d = Buffer.concat(b); return sock.write(Buffer.concat([Buffer.from(t), i32(d.length + 4), d])); };
  await sock.write(Buffer.concat([i32(8), i32(80877103)])); R = reader(sock); const yes = (await R.take(1)).toString(); if (yes === 'S') { await sock.startTls(); R = reader(sock); } else if (yes !== 'N') oops('PostgreSQL 서버가 아닙니다. DB 종류와 포트를 확인하세요'); else if (!cfg.plain) oops(PLAIN);
  const recv = async () => { const h = await R.take(5); return [String.fromCharCode(h[0]), await R.take(h.readInt32BE(1) - 4)]; };
  const bad = b => { const f = {}; for (let i = 0; b[i];) { const e = b.indexOf(0, i + 1); f[String.fromCharCode(b[i])] = b.subarray(i + 1, e).toString(); i = e + 1; } oops(/^28/.test(f.C) ? '아이디나 비밀번호가 맞지 않거나, 이 주소에서의 접속이 허용되지 않은 계정입니다' : f.C === '3D000' ? '그 이름의 DB가 없거나 볼 권한이 없습니다' : `DB 오류 ${f.C}: ${String(f.M).slice(0, 200)}`); };
  const p = Buffer.concat([i32(196608), ...['user', cfg.login, 'database', cfg.base, 'client_encoding', 'UTF8', 'application_name', 'dawith-one'].map(z), Buffer.from([0])]); await sock.write(Buffer.concat([i32(p.length + 4), p]));
  const pass = String(cfg.pass || ''); let proof, first, nonce;
  for (;;) {
    const [t, b] = await recv(); if (t === 'E') bad(b); if (t === 'Z') break; if (t !== 'R') continue; const k = b.readInt32BE(0);
    if (k === 0) { if (proof) oops('DB 서버를 확인하지 못했습니다'); }
    else if (k === 3) { if (yes !== 'S') oops('DB가 암호화 없이 비밀번호를 요구해 멈췄습니다'); await send('p', z(pass)); }
    else if (k === 5) await send('p', z('md5' + md5(Buffer.concat([Buffer.from(md5(Buffer.from(pass + cfg.login))), b.subarray(4, 8)]))));
    else if (k === 10) { if (!b.subarray(4).toString().split('\0').includes('SCRAM-SHA-256')) oops('이 DB 계정의 로그인 방식은 쓸 수 없습니다'); nonce = randomBytes(18).toString('base64'); first = `n=,r=${nonce}`; const m = Buffer.from('n,,' + first); await send('p', z('SCRAM-SHA-256'), i32(m.length), m); }
    else if (k === 11) {
      const server = b.subarray(4).toString(), v = Object.fromEntries(server.split(',').map(x => [x[0], x.slice(2)])); if (!v.r?.startsWith(nonce) || !(+v.i > 0) || +v.i > 1e6) oops('DB 로그인 응답이 올바르지 않습니다'); const mac = (key, x) => createHmac('sha256', key).update(x).digest(), salted = pbkdf2Sync(pass.normalize('NFKC'), Buffer.from(v.s, 'base64'), +v.i, 32, 'sha256'), ck = mac(salted, 'Client Key'), last = `c=biws,r=${v.r}`, all = `${first},${server},${last}`;
      proof = mac(mac(salted, 'Server Key'), all); await send('p', Buffer.from(`${last},p=${xor(ck, mac(sha256(ck), all)).toString('base64')}`));
    } else if (k === 12) { const got = Buffer.from(b.subarray(4).toString().match(/v=([^,]+)/)?.[1] || '', 'base64'); if (!proof || got.length !== proof.length || !timingSafeEqual(got, proof)) oops('DB 서버를 확인하지 못했습니다'); proof = null; }
    else oops('이 DB 계정의 로그인 방식은 쓸 수 없습니다. 비밀번호 방식의 읽기 전용 계정을 만드세요');
  }
  const query = async sql => { await send('Q', z(sql)); const rows = []; let err; for (;;) { const [t, b] = await recv(); if (t === 'E') err = b; else if (t === 'Z') { if (err) bad(err); return rows; } else if (t === 'D') { const row = []; for (let k = 0, n = b.readInt16BE(0), o = 2; k < n; k++) { const l = b.readInt32BE(o); o += 4; row.push(l < 0 ? null : str(b.subarray(o, o + l))); o += Math.max(0, l); } rows.push(row); } } };
  await query('BEGIN TRANSACTION READ ONLY'); await query('SET LOCAL standard_conforming_strings=on'); await query("SET LOCAL statement_timeout='90s'"); await query("SET LOCAL datestyle='ISO'"); return { query, bye: () => send('X') };
}

// ── Microsoft SQL Server ── every column is asked for as text, so only one value type has to be read.
async function mssql(sock, cfg) {
  let R = reader(sock); const send = async (type, d) => { for (let i = 0, n = 1; i < d.length || i === 0; i += 4088, n++) { const part = d.subarray(i, i + 4088), h = Buffer.from([type, i + 4088 >= d.length ? 1 : 0, 0, 0, 0, 0, n & 255, 0]); h.writeUInt16BE(part.length + 8, 2); await sock.write(Buffer.concat([h, part])); } };
  const recv = async () => { const L = []; for (;;) { const h = await R.take(8); L.push(await R.take(h.readUInt16BE(2) - 8)); if (h[1] & 1) return Buffer.concat(L); } };
  const opts = [[0, Buffer.from([16, 0, 0, 0, 0, 0])], [1, Buffer.from([1])], [2, Buffer.from([0])], [3, Buffer.alloc(4)], [4, Buffer.from([0])]], table = Buffer.alloc(opts.length * 5 + 1); let at = table.length; opts.forEach(([k, v], i) => { table[i * 5] = k; table.writeUInt16BE(at, i * 5 + 1); table.writeUInt16BE(v.length, i * 5 + 3); at += v.length; }); table[table.length - 1] = 255;
  await send(0x12, Buffer.concat([table, ...opts.map(o => o[1])])); const pre = await recv(); let enc = 2; for (let i = 0; pre[i] !== 255 && i < pre.length; i += 5) if (pre[i] === 1) enc = pre[pre.readUInt16BE(i + 1)]; if (enc !== 2) { await sock.startTls({ tds: true }); R = reader(sock); } else if (!cfg.plain) oops(PLAIN);
  const u = s => Buffer.from(String(s || ''), 'utf16le'), hide = b => Buffer.from(b.map(x => ((x << 4 | x >> 4) & 255) ^ 0xa5)), parts = [u('dawith'), u(cfg.login), hide(u(cfg.pass)), u('dawith-one'), u(cfg.host), Buffer.alloc(0), u('dawith-one'), Buffer.alloc(0), u(cfg.base)], head = Buffer.alloc(94); head.writeUInt32LE(0x74000004, 4); head.writeUInt32LE(4096, 8); head[24] = 0xe0; head[25] = 0x03; head.writeUInt32LE(0x412, 32);
  let off = 94; parts.forEach((b, i) => { head.writeUInt16LE(off, 36 + i * 4); head.writeUInt16LE(b.length / 2, 38 + i * 4); off += b.length; }); for (const p of [78, 82, 86]) head.writeUInt16LE(off, p); head.writeUInt32LE(off, 0); await send(0x10, Buffer.concat([head, ...parts]));
  // Tokens of one answer. An answer can hold several errors; the first says what went wrong.
  const read = b => {
    let i = 0, cols = 0, ack = false, err; const rows = [], str = n => { const s = b.subarray(i, i + n * 2).toString('utf16le'); i += n * 2; return s; }, cell = () => { const n = b.readUInt16LE(i); i += 2; if (n === 0xffff) return null; const s = b.subarray(i, i + n).toString('utf16le'); i += n; return s; };
    while (i < b.length) {
      const t = b[i++]; if (t === 0xaa) { const e = i + 2 + b.readUInt16LE(i), no = b.readInt32LE(i + 2); i += 8; const n = b.readUInt16LE(i); i += 2; err ??= [no, str(n)]; i = e; } else if (t === 0xad) { ack = true; i += 2 + b.readUInt16LE(i); } else if ([0xab, 0xe3, 0xa9].includes(t)) i += 2 + b.readUInt16LE(i); else if (t === 0x79) i += 4; else if (t === 0xfd || t === 0xfe || t === 0xff) i += 12;
      else if (t === 0x81) { cols = b.readUInt16LE(i); i += 2; if (cols === 0xffff) cols = 0; for (let k = 0; k < cols; k++) { i += 6; if (b[i] !== 0xe7) oops('DB 응답을 읽지 못했습니다'); i += 8; i += 1 + b[i] * 2; } }
      else if (t === 0xd1) rows.push(Array.from({ length: cols }, cell)); else if (t === 0xd2) { const map = b.subarray(i, i + Math.ceil(cols / 8)); i += map.length; rows.push(Array.from({ length: cols }, (_, k) => map[k >> 3] >> (k & 7) & 1 ? null : cell())); } else oops('DB 응답을 읽지 못했습니다');
    }
    if (err) oops(err[0] === 18456 ? '아이디나 비밀번호가 맞지 않습니다' : err[0] === 4060 ? '그 이름의 DB가 없거나 볼 권한이 없습니다' : `DB 오류 ${err[0]}: ${err[1].slice(0, 200)}`); return { rows, ack };
  };
  if (!read(await recv()).ack) oops('DB 로그인에 실패했습니다'); const lead = Buffer.alloc(22); lead.writeUInt32LE(22, 0); lead.writeUInt32LE(18, 4); lead.writeUInt16LE(2, 8); lead.writeUInt32LE(1, 18);
  const query = async sql => { await send(1, Buffer.concat([lead, u(sql)])); return read(await recv()).rows; }; await query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED; SET LOCK_TIMEOUT 20000; SET DATEFORMAT ymd'); return { query };
}

// ── the same questions in each dialect ── UNSORTED: types some databases cannot compare or sort, so their text is used.
const UNSORTED = /^(n?text|xml|json)$/, BIN = /blob|binary|bytea|image|geometry|geography|hierarchyid|rowversion|timestamp$|point|polygon|linestring|vector|sql_variant/i, SAY = {
  mysql: { id: n => '`' + n.replaceAll('`', '``') + '`', lit: v => "'" + v.replace(/[\\']/g, m => m === '\\' ? '\\\\' : "''").replaceAll('\0', '') + "'", text: (c, t) => t === 'bit' ? `(${c}+0)` : c, bin: t => t !== 'timestamp' && BIN.test(t) },
  postgres: { id: n => '"' + n.replaceAll('"', '""') + '"', lit: v => "'" + v.replaceAll("'", "''").replaceAll('\0', '') + "'", text: c => c + '::text', bin: t => !/^timestamp/.test(t) && BIN.test(t) },
  mssql: { id: n => '[' + n.replaceAll(']', ']]') + ']', lit: v => "N'" + v.replaceAll("'", "''").replaceAll('\0', '') + "'", text: (c, t) => /^(date|datetime|datetime2|smalldatetime|datetimeoffset|time)$/.test(t) ? `CONVERT(nvarchar(40),${c},121)` : /money/.test(t) ? `CONVERT(nvarchar(40),${c},2)` : /^(float|real)$/.test(t) ? `CONVERT(nvarchar(60),CONVERT(decimal(38,8),${c}))` : `CONVERT(nvarchar(4000),${c})`, bin: t => BIN.test(t) },
};
const LIST = {
  mysql: ["SELECT table_schema,table_name,column_name,data_type,column_comment,IF(column_key='PRI','1','') FROM information_schema.columns WHERE table_schema=DATABASE() ORDER BY table_name,ordinal_position", 'SELECT table_schema,table_name,table_rows,table_comment FROM information_schema.tables WHERE table_schema=DATABASE()'],
  postgres: ["SELECT n.nspname,c.relname,a.attname,t.typname,col_description(c.oid,a.attnum),CASE WHEN EXISTS(SELECT 1 FROM pg_index i WHERE i.indrelid=c.oid AND i.indisprimary AND a.attnum=ANY(i.indkey)) THEN '1' ELSE '' END FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped JOIN pg_type t ON t.oid=a.atttypid WHERE c.relkind IN ('r','v','m','p','f') AND n.nspname NOT IN ('pg_catalog','information_schema') AND has_table_privilege(c.oid,'SELECT') ORDER BY 1,2,a.attnum", "SELECT n.nspname,c.relname,CASE WHEN c.relkind='v' THEN '-1' ELSE c.reltuples::bigint::text END,obj_description(c.oid) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE c.relkind IN ('r','v','m','p','f') AND n.nspname NOT IN ('pg_catalog','information_schema')"],
  mssql: ["SELECT CONVERT(nvarchar(128),s.name),CONVERT(nvarchar(128),o.name),CONVERT(nvarchar(128),c.name),CONVERT(nvarchar(128),t.name),CONVERT(nvarchar(400),p.value),CONVERT(nvarchar(1),CASE WHEN EXISTS(SELECT 1 FROM sys.indexes i JOIN sys.index_columns k ON k.object_id=i.object_id AND k.index_id=i.index_id WHERE i.is_primary_key=1 AND i.object_id=o.object_id AND k.column_id=c.column_id) THEN '1' ELSE '' END) FROM sys.objects o JOIN sys.schemas s ON s.schema_id=o.schema_id JOIN sys.columns c ON c.object_id=o.object_id JOIN sys.types t ON t.user_type_id=c.system_type_id LEFT JOIN sys.extended_properties p ON p.class=1 AND p.major_id=o.object_id AND p.minor_id=c.column_id AND p.name='MS_Description' WHERE o.type IN ('U','V') AND o.is_ms_shipped=0 ORDER BY s.name,o.name,c.column_id", "SELECT CONVERT(nvarchar(128),s.name),CONVERT(nvarchar(128),o.name),CONVERT(nvarchar(40),(SELECT SUM(rows) FROM sys.partitions r WHERE r.object_id=o.object_id AND r.index_id IN (0,1))),CONVERT(nvarchar(400),p.value) FROM sys.objects o JOIN sys.schemas s ON s.schema_id=o.schema_id LEFT JOIN sys.extended_properties p ON p.class=1 AND p.major_id=o.object_id AND p.minor_id=0 AND p.name='MS_Description' WHERE o.type IN ('U','V') AND o.is_ms_shipped=0"],
};
// A table is known by "schema.table"; the default schema is left out.
const HOME = { postgres: 'public', mssql: 'dbo' };
export async function openDb(dial, cfg) {
  const sock = await dial({ host: cfg.host, port: cfg.port, kind: cfg.kind }); let stop; const watch = ms => { clearTimeout(stop); stop = setTimeout(() => sock.close(), ms); }, close = async () => { clearTimeout(stop); try { await db?.bye?.(); } catch { /* already gone */ } sock.close(); }; let db; const kind = cfg.kind, D = SAY[kind];
  watch(20000); try { db = await { mysql, postgres, mssql }[kind](sock, cfg); } catch (e) { await close(); throw e.message === GONE ? new Error('DB 서버가 응답하지 않습니다. DB 종류와 포트를 확인하세요') : e; } clearTimeout(stop); let types;
  const tables = async () => {
    const [C, T] = [await db.query(LIST[kind][0]), await db.query(LIST[kind][1])], M = new Map(), name = (s, t) => kind === 'mysql' || s === HOME[kind] ? t : `${s}.${t}`; for (const [s, t, c, type, note, pk] of C) { const n = name(s, t); if (!M.has(n)) M.set(n, { name: n, schema: s, table: t, cols: [] }); M.get(n).cols.push({ name: c, type: String(type).toLowerCase(), ...(note && { note: note.slice(0, 80) }), ...(pk && { pk: true }) }); }
    for (const [s, t, n, note] of T) { const x = M.get(name(s, t)); if (x) { const k = Number(n); if (n !== null && k >= 0) x.rows = k; if (note) x.note = note.slice(0, 80); } } types = M; return [...M.values()];
  };
  const run = async q => { watch(100000); try { return await answer(q); } finally { clearTimeout(stop); } }, answer = async q => {
    if (q.do === 'tables') return (await tables()).map(({ schema, table, ...t }) => ({ ...t, cols: t.cols.filter(c => !D.bin(c.type)) }));
    if (!types) await tables(); const t = types.get(q.table) || oops(`"${q.table}" 표가 없습니다`), full = `${kind === 'mysql' ? '' : D.id(t.schema) + '.'}${D.id(t.table)} q`, col = n => t.cols.find(c => c.name === n && !D.bin(c.type)) || oops(`"${q.table}" 표에 "${n}" 열이 없습니다`), /* qualified: a bare name in ORDER BY would mean the text in the result */ raw = n => { const c = 'q.' + D.id(col(n).name); return UNSORTED.test(col(n).type) ? D.text(c, col(n).type) : c; }, txt = n => D.text('q.' + D.id(col(n).name), col(n).type), limit = Math.min(1000, Math.max(1, q.limit | 0 || 5)), cut = rows => rows.map(r => r.map(v => v === null ? null : v.length > CELL ? v.slice(0, CELL) : v));
    if (q.do === 'distinct') { const x = txt(q.col); return cut(await db.query(kind === 'mssql' ? `SELECT DISTINCT TOP 50 ${x} FROM ${full} WHERE ${raw(q.col)} IS NOT NULL` : `SELECT DISTINCT ${x} FROM ${full} WHERE ${raw(q.col)} IS NOT NULL LIMIT 50`)); }
    if (q.do !== 'read') oops('모르는 요청입니다'); const cols = q.cols?.length ? q.cols : t.cols.filter(c => !D.bin(c.type)).map(c => c.name), key = (q.key || []).map(raw), W = []; if (q.after !== undefined && key.length === 1) W.push(`${key[0]}>${D.lit(String(q.after))}`); for (const [c, v] of q.only || []) W.push(v === '' ? `(q.${D.id(col(c).name)} IS NULL OR ${txt(c)}='')` : `${raw(c)}=${D.lit(String(v))}`); if (q.in) W.push(!q.in.vals.length ? '1=0' : q.in.cols.length === 1 ? `${raw(q.in.cols[0])} IN (${q.in.vals.map(v => D.lit(String(v[0]))).join(',')})` : `(${q.in.vals.map(v => `(${q.in.cols.map((c, i) => `${raw(c)}=${D.lit(String(v[i]))}`).join(' AND ')})`).join(' OR ')})`);
    const pick = cols.map(txt), where = W.length ? ' WHERE ' + W.join(' AND ') : '', order = key.length ? key : q.offset !== undefined ? cols.slice(0, 4).map(raw) : [], by = order.length ? ' ORDER BY ' + order.join(',') : '', skip = q.offset | 0, all = q.in && !q.limit;
    if (kind !== 'mssql') return cut(await db.query(`SELECT ${pick.join(',')} FROM ${full}${where}${by}${all ? ' LIMIT 20000' : ` LIMIT ${limit}${skip ? ` OFFSET ${skip}` : ''}`}`));
    if (!skip) return cut(await db.query(`SELECT TOP ${all ? 20000 : limit} ${pick.join(',')} FROM ${full}${where}${by}`));
    return cut(await db.query(`SELECT ${pick.map((_, i) => 'c' + i).join(',')} FROM (SELECT ${pick.map((p, i) => `${p} AS c${i}`).join(',')},ROW_NUMBER() OVER (${by.trim() || 'ORDER BY (SELECT 1)'}) AS rn FROM ${full}${where}) x WHERE rn>${skip} AND rn<=${skip + limit} ORDER BY rn`));
  };
  return { run, close };
}

// ── sockets on Node ── trust: accept the self-made certificate that a database inside the office usually has, and old TLS versions.
export function nodeDial(net, tls, { Duplex }, { trust, address, ca } = {}) {
  return async ({ host, port }) => {
    const wait = (s, ev) => new Promise((ok, no) => { s.setTimeout(20000, () => s.destroy(new Error('DB 서버가 응답하지 않습니다'))); s.once(ev, () => { s.setTimeout(0); ok(s); }); s.once('error', e => no(new Error(WHY[e.code] || e.message))); s.once('close', () => no(new Error('DB 서버가 연결을 끊었습니다'))); });
    let raw = await wait(net.connect({ host: address || host, port }), 'connect'), s = raw, Q = [], w, end; const hook = x => { s = x; Q = []; end = undefined; const fin = e => { end = e instanceof Error ? e : end || true; if (w) { const { ok, no } = w; w = null; e instanceof Error ? no(e) : ok(null); } }; x.on('data', d => { if (w) { const { ok } = w; w = null; ok(d); } else Q.push(d); }); x.on('error', fin); x.on('close', () => fin()); x.on('end', () => fin()); }; raw.removeAllListeners(); hook(raw);
    return {
      read: () => Q.length ? Promise.resolve(Q.shift()) : end ? end instanceof Error ? Promise.reject(end) : Promise.resolve(null) : new Promise((ok, no) => w = { ok, no }), write: d => new Promise((ok, no) => s.write(d, e => e ? no(e) : ok())), close: () => { s.destroy(); raw.destroy(); },
      async startTls({ tds } = {}) {
        raw.removeAllListeners(); let under = raw, open = false; const o = { servername: net.isIP(host) ? undefined : host, ...(ca && { ca }), ...(trust && { rejectUnauthorized: false, minVersion: 'TLSv1', ciphers: 'DEFAULT@SECLEVEL=0' }), ...(tds && { maxVersion: 'TLSv1.2' }) };
        // SQL Server wraps the TLS greeting in its own packets; after the greeting TLS runs on the bare socket.
        if (tds) { let left = 0, head = Buffer.alloc(0); under = new Duplex({ read() {}, write(d, _, cb) { if (open) return raw.write(d, cb); const h = Buffer.from([0x12, 1, 0, 0, 0, 0, 0, 0]); h.writeUInt16BE(d.length + 8, 2); raw.write(Buffer.concat([h, d]), cb); }, destroy(e, cb) { raw.destroy(); cb(e); } }); raw.on('data', d => { while (d.length) { if (open) { under.push(d); return; } if (!left) { const n = 8 - head.length; head = Buffer.concat([head, d.subarray(0, n)]); d = d.subarray(n); if (head.length < 8) return; left = head.readUInt16BE(2) - 8; head = Buffer.alloc(0); continue; } const part = d.subarray(0, left); left -= part.length; d = d.subarray(part.length); under.push(part); } }); raw.on('error', e => under.destroy(e)); raw.on('close', () => under.push(null)); }
        const t = tls.connect({ socket: under, ...o }); await wait(t, 'secureConnect'); open = true; t.removeAllListeners('close'); t.removeAllListeners('error'); hook(t);
      },
    };
  };
}
const WHY = { ECONNREFUSED: '그 주소와 포트에서 DB가 응답하지 않습니다', ENOTFOUND: '그런 주소가 없습니다', EHOSTUNREACH: '그 주소에 닿지 않습니다', ETIMEDOUT: 'DB 서버가 응답하지 않습니다', DEPTH_ZERO_SELF_SIGNED_CERT: 'DB 서버의 인증서를 믿을 수 없습니다(직접 만든 인증서). 공인 인증서를 쓰거나, 회사 컴퓨터에서 읽어 오기를 쓰세요', SELF_SIGNED_CERT_IN_CHAIN: 'DB 서버의 인증서를 믿을 수 없습니다(직접 만든 인증서). 공인 인증서를 쓰거나, 회사 컴퓨터에서 읽어 오기를 쓰세요', UNABLE_TO_VERIFY_LEAF_SIGNATURE: 'DB 서버의 인증서를 확인하지 못했습니다', ERR_TLS_CERT_ALTNAME_INVALID: 'DB 서버의 인증서가 이 주소의 것이 아닙니다', CERT_HAS_EXPIRED: 'DB 서버의 인증서 기한이 지났습니다' };

// ── the program for the office computer ── LINK is filled in when the file is downloaded from the company's own screen.
const LINK = null;
async function main() {
  const [net, tls, stream, fs, path, dgram, rl] = await Promise.all(['node:net', 'node:tls', 'node:stream', 'node:fs', 'node:path', 'node:dgram', 'node:readline/promises'].map(m => import(m))), say = (...a) => console.log(new Date().toLocaleTimeString('ko-KR'), ...a), file = path.join(path.dirname(process.argv[1]), 'dawith-db.json');
  let k = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {}; const link = LINK || k.link || oops('회사 화면의 "기존 DB에서 가져오기"에서 내려받은 파일로 실행하세요');
  const ask = async () => {
    if (!process.stdin.isTTY) oops('처음 한 번은 터미널(명령 창)에서 직접 실행해 DB 정보를 적어야 합니다'); const r = rl.createInterface({ input: process.stdin, output: process.stdout }), q = async (t, d) => (await r.question(`${t}${d ? ` [${d}]` : ''}: `)).trim() || d || '';
    console.log('\n읽어 올 DB를 적으세요. 이 정보는 이 컴퓨터에만 있고 밖으로 보내지 않습니다.\n'); const kind = { 1: 'mysql', 2: 'postgres', 3: 'mssql' }[await q('종류  1) MySQL·MariaDB  2) PostgreSQL  3) Microsoft SQL Server', '1')] || oops('1, 2, 3 가운데 하나를 적으세요'), v = { kind, host: await q('주소(이 컴퓨터면 그대로 Enter)', 'localhost'), port: await q('포트', String(KINDS[kind].port)), base: await q('DB 이름'), login: await q('아이디(읽기 전용 계정을 권합니다)') };
    process.stdout.write('비밀번호(화면에 보이지 않습니다): '); const hush = process.stdout.write; process.stdout.write = () => true; const pass = await r.question(''); process.stdout.write = hush; console.log(''); const keep = /^y/i.test(await q('다음부터 묻지 않게 비밀번호를 이 컴퓨터에 저장할까요? 저장하지 않으면 켤 때마다 묻습니다 (y/N)', 'N')); r.close(); return { v: { ...v, port: +v.port }, pass, keep };
  };
  // A named instance (SERVER\NAME) listens on a port that only the SQL Server Browser knows.
  const find = c => { const [host, inst] = c.host.split('\\'); if (!inst) return c; return new Promise((ok, no) => { const u = dgram.createSocket('udp4'), t = setTimeout(() => { u.close(); no(new Error(`${inst} 인스턴스를 찾지 못했습니다. 주소에 이름을 빼고 포트를 직접 적으세요`)); }, 4000); u.on('error', no); u.on('message', m => { clearTimeout(t); u.close(); const port = m.toString('latin1').match(/;tcp;(\d+)/i)?.[1]; port ? ok({ ...c, host, port: +port }) : no(new Error(`${inst} 인스턴스가 TCP 접속을 받지 않습니다`)); }); u.send(Buffer.concat([Buffer.from([4]), Buffer.from(inst), Buffer.from([0])]), 1434, host); }); };
  // Without encryption only inside the office: the password would travel in the open.
  const near = h => h === 'localhost' || !h.includes('.') || /^(127|10|192\.168|172\.(1[6-9]|2\d|3[01]))\./.test(h) || h === '::1' || /\.(local|lan|internal)$/.test(h), open = async () => { const c = await find({ ...k.db, pass: k.pass ?? pass }), n = near(c.host); return openDb(nodeDial(net, tls, stream, { trust: n }), { ...c, plain: n }); };
  let pass = process.env.DB_PASSWORD, db; const again = process.argv.includes('--reset');
  if (!k.db || again || k.pass === undefined && pass === undefined) for (;;) { const a = await ask(); k = { link, db: a.v, ...(a.keep && { pass: a.pass }) }; pass = a.pass; try { db = await open(); await db.run({ do: 'tables' }); break; } catch (e) { console.log(`\n연결하지 못했습니다: ${e.message}\n`); } }
  k.link = link; fs.writeFileSync(file, JSON.stringify(k), { mode: 0o600 }); fs.chmodSync(file, 0o600); say(`DB에 연결할 준비가 됐습니다. 이제 회사 화면에서 이어 가세요. 이 창을 닫으면 가져오기도 멈춥니다.`);
  const once = process.argv.includes('--once'); let out, said, idle = 0, down = 0;
  for (;;) {
    let r; try { const x = await fetch(link.at + '/api/dbagent', { method: 'POST', headers: { 'content-type': 'application/json', 'x-app': '1', authorization: 'Bearer ' + link.token }, body: JSON.stringify({ kind: k.db.kind, ...out }), signal: AbortSignal.timeout(90000) }); r = await x.json(); if (x.status === 401 || x.status === 404 || x.status === 403) { say(r.error || '연결이 끊겼습니다'); process.exit(1); } if (!x.ok) throw new Error(r.error); if (down) say('다시 이어졌습니다.'); down = 0; out = undefined; } catch (e) { if (!down++) say('회사 화면에 닿지 않아 다시 시도합니다:', e.message); await new Promise(ok => setTimeout(ok, Math.min(300, 5 * 2 ** down) * 1000)); continue; }
    if (r.task) { idle = 0; try { db ??= await open(); out = { id: r.id, rows: await db.run(r.task) }; } catch (e) { out = { id: r.id, error: String(e.message || e).slice(0, 300) }; await db?.close(); db = undefined; } if (r.note && r.note !== said) say(said = r.note); continue; }
    if (once && idle++ > 2) { await db?.close(); return say('끝났습니다.'); } if (db && !(r.wait < 10)) { await db.close(); db = undefined; } await new Promise(ok => setTimeout(ok, (once ? Math.min(3, r.wait) : r.wait) * 1000));
  }
}
if (globalThis.process?.argv?.[1] && !globalThis.navigator?.userAgent?.includes('Cloudflare')) { const { pathToFileURL } = await import('node:url'), { realpathSync } = await import('node:fs'); let me; try { me = pathToFileURL(realpathSync(process.argv[1])).href; } catch { /* started another way */ } if (me === import.meta.url) main().catch(e => { console.error('\n' + e.message); process.exit(1); }); }
