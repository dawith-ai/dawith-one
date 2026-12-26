// Reading old databases over the wire: logins, encryption, what is asked, and that nothing but SELECT ever goes out.
import test from 'node:test'; import assert from 'node:assert/strict'; import { mysql, mssql, officeDial, cert } from './dbfake.mjs'; import { openDb } from '../shared/dbpull.mjs';
const pem = cert(), only = L => assert.deepEqual(L.filter(q => !/^(SELECT|SET) /.test(q)), []), SHOP = "CREATE TABLE tb_cust(cust_id INTEGER PRIMARY KEY, cust_nm varchar(50), memo text, logo blob); INSERT INTO tb_cust VALUES(1,'한빛 \"상사\"',NULL,x'00'),(2,'O''Brien\\',''  ,NULL),(3,'셋','긴 글',NULL);";
const long = 'x'.repeat(5000);

for (const [auth, secure] of [['mysql_native_password'], ['caching_sha2_password'], ['mysql_native_password', pem], ['caching_sha2_password', pem]]) test(`MySQL login by ${auth}${secure ? ' over TLS' : ''}`, { skip: secure === null }, async () => {
  const S = await mysql({ auth, secure, schema: SHOP }); try {
    const db = await openDb(officeDial(), { ...S.conn, plain: !secure }), T = await db.run({ do: 'tables' }); assert.deepEqual(T.map(t => [t.name, t.rows, t.cols.map(c => c.name)]), [['tb_cust', 3, ['cust_id', 'cust_nm', 'memo']]], 'pictures and files are left out');
    assert.deepEqual(await db.run({ do: 'read', table: 'tb_cust', cols: ['cust_nm', 'memo'], key: ['cust_id'], limit: 2 }), [['한빛 "상사"', null], ['O\'Brien\\', '']]); assert.deepEqual(await db.run({ do: 'read', table: 'tb_cust', cols: ['cust_id'], key: ['cust_id'], after: '2' }), [['3']]);
    S.lite.prepare('UPDATE tb_cust SET memo=? WHERE cust_id=3').run(long); assert.equal((await db.run({ do: 'read', table: 'tb_cust', cols: ['memo'], only: [['cust_id', '3']] }))[0][0].length, 2000);
    await assert.rejects(db.run({ do: 'read', table: 'tb_cust', cols: ['logo'] }), /열이 없습니다/); await assert.rejects(db.run({ do: 'read', table: 'x; DROP TABLE tb_cust' }), /표가 없습니다/); await assert.rejects(db.run({ do: 'read', table: 'tb_cust', key: ['1; DROP'] }), /열이 없습니다/); await db.close();
    await assert.rejects(openDb(officeDial(), { ...S.conn, pass: 'no', plain: !secure }), /비밀번호가 맞지/); await assert.rejects(openDb(officeDial(), { ...S.conn, base: 'other', plain: !secure }), /그 이름의 DB가 없거나/);
    if (!secure) await assert.rejects(openDb(officeDial(), S.conn), /암호화 연결/); else { await assert.rejects(openDb(officeDial({ trust: false }), S.conn), /인증서/); const sure = await openDb(officeDial({ trust: false, ca: pem.cert }), S.conn); await sure.close(); }
    only(S.sqls); assert.ok(S.sqls.includes('SET SESSION TRANSACTION READ ONLY')); assert.deepEqual(S.errors, []);
  } finally { S.stop(); }
});

for (const secure of [undefined, pem]) test(`SQL Server${secure ? ' over TLS inside its own packets' : ''}`, { skip: secure === null }, async () => {
  const rows = Array.from({ length: 40 }, (_, i) => [String(i + 1), i % 3 ? `상사 ${i} ${'가'.repeat(i * 10)}` : null]), S = await mssql({ secure, answer: q => /sys\.columns/.test(q) ? [['dbo', '거래처', 'id', 'int', null, '1'], ['dbo', '거래처', '상 호]', 'nvarchar', '상호명', ''], ['dbo', '거래처', '그림', 'image', null, ''], ['old', 'x', 'd', 'datetime', null, ''], ['old', 'x', 'memo', 'ntext', null, '']] : /sys\.partitions/.test(q) ? [['dbo', '거래처', '40', '거래처 목록'], ['old', 'x', null, null]] : /xx/.test(q) ? (() => { throw new Error('Invalid object'); })() : rows }); try {
    const db = await openDb(officeDial(), { ...S.conn, plain: !secure }), T = await db.run({ do: 'tables' }); assert.deepEqual(T, [{ name: '거래처', rows: 40, note: '거래처 목록', cols: [{ name: 'id', type: 'int', pk: true }, { name: '상 호]', type: 'nvarchar', note: '상호명' }] }, { name: 'old.x', cols: [{ name: 'd', type: 'datetime' }, { name: 'memo', type: 'ntext' }] }]);
    assert.deepEqual(await db.run({ do: 'read', table: '거래처', cols: ['id', '상 호]'], key: ['id'], limit: 40 }), rows); assert.match(S.sqls.at(-1), /^SELECT TOP 40 CONVERT\(nvarchar\(4000\),q\.\[id\]\),CONVERT\(nvarchar\(4000\),q\.\[상 호\]\]\]\) FROM \[dbo\]\.\[거래처\] q ORDER BY q\.\[id\]$/);
    await db.run({ do: 'read', table: '거래처', cols: ['id'], only: [['상 호]', "a'; DROP TABLE x --"]] }); assert.match(S.sqls.at(-1), /=N'a''; DROP TABLE x --'$/); await db.run({ do: 'read', table: 'old.x', cols: ['d'], key: ['d'], offset: 40, limit: 20 }); assert.match(S.sqls.at(-1), /ROW_NUMBER\(\) OVER \(ORDER BY q\.\[d\]\) AS rn FROM \[old\]\.\[x\] q\) x WHERE rn>40 AND rn<=60 ORDER BY rn$/);
    await db.run({ do: 'read', table: 'old.x', cols: ['d'], only: [['memo', 'a']], offset: 0 }); assert.match(S.sqls.at(-1), /WHERE CONVERT\(nvarchar\(4000\),q\.\[memo\]\)=N'a' ORDER BY q\.\[d\]$/, 'the old text type cannot be compared'); await assert.rejects(db.run({ do: 'read', table: '거래처', cols: ['id'], only: [['id', 'xx']] }), /DB 오류 208: Invalid object/); await db.close(); assert.deepEqual(S.seen, { user: 'reader', base: 'shop' });
    await assert.rejects(openDb(officeDial(), { ...S.conn, pass: 'no', plain: !secure }), /비밀번호가 맞지/); if (!secure) await assert.rejects(openDb(officeDial(), S.conn), /암호화 연결/); only(S.sqls); assert.deepEqual(S.errors, []);
  } finally { S.stop(); }
});
