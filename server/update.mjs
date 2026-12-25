// New versions and backup care. A company installed with the Cloudflare button owns a copy of the source on its own GitHub;
// a commit there is what redeploys it. With a token for that one repository the server writes the commit itself.
import { createHash } from 'node:crypto'; import { Store, fail, today, addDays } from './db.mjs'; import { VERSION, newer } from '../shared/version.mjs'; import { getMeta, setMeta } from './ops.mjs';
const SOURCE = 'dawith-ai/dawith-one', KEEP = /^(wrangler\.jsonc$|\.github\/)/, DAY = 864e5;
const blobSha = d => createHash('sha1').update(`blob ${d.length}\0`).update(d).digest('hex');
const plain = d => { const t = d.toString('utf8'); return !t.includes('\0') && Buffer.from(t).equals(d) ? t : null; };

export async function untar(gz) {
  const raw = Buffer.from(await new Response(new Blob([gz]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()), out = new Map(), str = (a, n) => raw.toString('utf8', a, a + n).split('\0')[0]; let long = '';
  for (let p = 0; p + 512 <= raw.length && raw[p];) {
    const size = parseInt(str(p + 124, 12).trim() || '0', 8), type = String.fromCharCode(raw[p + 156]), body = raw.subarray(p + 512, p + 512 + size); if (!(size >= 0) || body.length < size) throw new Error('bad archive');
    if (type === 'x') long = body.toString().match(/\d+ path=([^\n]*)\n/)?.[1] || ''; else { if (type === '0' || type === '\0') { const pre = str(p + 345, 155), name = (long || (pre ? pre + '/' : '') + str(p, 100)).split('/').slice(1).join('/'); if (name && !name.split('/').includes('..')) out.set(name, { data: body, exec: !!(parseInt(str(p + 100, 8), 8) & 0o100) }); } if (type !== 'g') long = ''; }
    p += 512 + Math.ceil(size / 512) * 512;
  }
  return out;
}

export function createUpdate(db, { enc, dec, web, isAdmin, isDemo, limit, host, auto }) {
  const cfg = s => s.all('updcfg')[0], ours = () => ['on', 'demo'].includes(process.env.SIGNUP), go = async (u, o = {}) => { try { return await web(u, { ...o, redirect: 'manual', signal: AbortSignal.timeout(30000) }); } catch { fail('GitHub에 연결하지 못했습니다. 잠시 뒤 다시 하세요', 502); } };
  const look = async () => { const r = await go(`https://raw.githubusercontent.com/${SOURCE}/main/package.json`), j = r.ok && await r.json().catch(() => null); if (!/^\d+\.\d+\.\d+$/.test(j?.version || '')) fail('새 버전을 확인하지 못했습니다', 502); const v = { version: j.version, news: (Array.isArray(j.news) ? j.news : []).slice(0, 8).map(x => String(x).slice(0, 200)), at: Date.now() }; setMeta(db, 'latest', v); return v; };
  const gh = k => async (path, method = 'GET', body) => { const r = await go(`https://api.github.com/repos/${k.repo}${path}`, { method, body: body && JSON.stringify(body), headers: { 'user-agent': 'dawith-one', authorization: `Bearer ${dec(k.token)}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', ...(body ? { 'content-type': 'application/json' } : {}) } }), j = await r.json().catch(() => ({})); if (r.ok) return j; fail(r.status === 401 ? 'GitHub 토큰이 맞지 않거나 기한이 지났습니다. 새로 만들어 다시 연결하세요' : r.status === 403 || r.status === 404 ? '저장소를 찾지 못했거나 토큰에 쓰기 권한이 없습니다. 저장소 이름과 Contents 권한을 확인하세요' : r.status === 409 || r.status === 422 ? '저장소가 그사이 바뀌었거나 보호되어 있습니다. 다시 해 보고, 계속되면 GitHub의 브랜치 보호를 확인하세요' : `GitHub 오류(${r.status})입니다. 잠시 뒤 다시 하세요`); };
  const head = async (g, branch) => { const sha = (await g(`/git/ref/heads/${branch}`)).object.sha, tree = (await g(`/git/commits/${sha}`)).tree.sha, t = await g(`/git/trees/${tree}?recursive=1`); if (t.truncated) fail('저장소에 파일이 너무 많습니다'); return { sha, tree, files: new Map(t.tree.filter(x => x.type === 'blob').map(x => [x.path, x.sha])) }; };
  // Nothing changes in the repository until the last call moves the branch, and that call refuses to overwrite newer work.
  const commit = async (g, branch, H, tree, message) => { const t = await g('/git/trees', 'POST', { base_tree: H.tree, tree }), c = await g('/git/commits', 'POST', { message, tree: t.sha, parents: [H.sha] }); await g(`/git/refs/heads/${branch}`, 'PATCH', { sha: c.sha, force: false }); };
  const known = H => H.files.has('worker.mjs') && H.files.has('server/home.mjs') && H.files.has('wrangler.jsonc');
  const care = (s, admin) => {
    if (!admin || isDemo(s.co)) return undefined; const a = auto?.() || { on: false }, me = s.all('setup', x => x.user === 'care')[0], last = me ? me.backup : db.prepare("SELECT max(at) t FROM audit WHERE company=? AND action='백업 내려받기'").get(s.co).t?.slice(0, 10), T = today(), born = db.prepare('SELECT created FROM companies WHERE id=?').get(s.co).created.slice(0, 10), l = getMeta(db, 'latest');
    if (!me) s.ins('setup', { user: 'care', backup: last || undefined }); const old = !last || last < addDays(T, -30), quiet = me?.quiet > T || born > addDays(T, -3);
    return { backup: quiet ? undefined : a.on && !a.ok ? 'broken' : !a.on && old ? 'none' : undefined, last: last || undefined, auto: a, update: !ours() && l && newer(l.version, VERSION) && s.policy('system', 'updateCheck') ? l.version : undefined };
  };
  return {
    care, saved(s) { const r = s.all('setup', x => x.user === 'care')[0]; r ? s.upd(r.id, { backup: today() }) : s.ins('setup', { user: 'care', backup: today() }); },
    async flush() { if (ours() || Date.now() - (getMeta(db, 'latest')?.at || 0) < DAY || Date.now() - (getMeta(db, 'looked') || 0) < 36e5) return; const L = db.prepare('SELECT id FROM companies').all().filter(c => !isDemo(c.id)); if (!L.some(c => new Store(db, c.id).policy('system', 'updateCheck'))) return; setMeta(db, 'looked', Date.now()); await look().catch(() => {}); },
    api: {
      'GET update'(c) { isAdmin(c); const k = cfg(c.s), l = getMeta(db, 'latest'); return { version: VERSION, latest: l?.version, news: l?.news || [], at: l?.at, newer: !!l && newer(l.version, VERSION), host, ours: ours(), repo: k?.repo, asked: k?.asked && k.asked.version !== VERSION && newer(k.asked.version, VERSION) ? k.asked : undefined, care: care(c.s, true) }; },
      async 'POST update'(c, b) {
        isAdmin(c); const s = c.s, k = cfg(s), keep = v => s.tx(() => { const o = cfg(s); return o ? s.upd(o.id, v) : s.ins('updcfg', v); }), need = () => k || fail('GitHub 저장소를 먼저 연결하세요');
        if (b.act === 'later') { s.tx(() => { care(s, true); const r = s.all('setup', x => x.user === 'care')[0]; s.upd(r.id, { quiet: addDays(today(), 7) }); }); return { msg: '7일 뒤에 다시 알려 드립니다' }; }
        limit('update:' + s.co, 20, 6e5);
        if (b.act === 'check') { const l = await look(); return { msg: newer(l.version, VERSION) ? `새 버전 ${l.version}이 있습니다` : '최신 버전을 쓰고 있습니다' }; }
        if (b.act === 'unlink') { if (k) s.tx(() => s.del(k.id)); c.log('system', '설정', '업데이트 저장소 연결 끊기'); return { msg: '연결을 끊었습니다. GitHub에서 토큰도 지우세요' }; }
        if (b.act === 'link') {
          const repo = String(b.repo || '').trim().replace(/^https:\/\/github\.com\//, '').replace(/(\.git)?\/?$/, ''); if (!/^[\w.-]{1,100}\/[\w.-]{1,100}$/.test(repo)) fail('저장소를 회사이름/저장소이름처럼 적거나 GitHub 주소를 붙여 넣으세요'); if (!String(b.token || '').trim()) fail('GitHub 토큰을 넣으세요'); if (repo.toLowerCase() === SOURCE) fail('원본이 아니라 내 GitHub에 복사된 저장소를 적으세요');
          const v = { repo, token: enc(String(b.token).trim().slice(0, 300)) }, g = gh(v), r = await g(''); if (r.permissions && !r.permissions.push) fail('이 토큰으로는 저장소에 쓸 수 없습니다. Contents 권한을 Read and write로 만드세요'); if (!known(await head(g, r.default_branch))) fail('이 저장소에는 Dawith ONE이 없습니다. Cloudflare에 설치할 때 만들어진 저장소를 고르세요');
          keep({ ...v, branch: r.default_branch, asked: undefined }); c.log('system', '설정', '업데이트 저장소 연결', repo); return { msg: '저장소를 연결했습니다' };
        }
        if (b.act === 'run') {
          need(); const l = await look(); if (!newer(l.version, VERSION)) fail('이미 최신 버전입니다'); const g = gh(k), H = await head(g, k.branch); if (!known(H)) fail('이 저장소에는 Dawith ONE이 없습니다');
          const r = await go(`https://codeload.github.com/${SOURCE}/tar.gz/refs/heads/main`), z = r.ok && await r.arrayBuffer(); if (!z || z.byteLength > 1e7) fail('새 버전을 내려받지 못했습니다', 502); let F; try { F = await untar(z); } catch { fail('내려받은 파일이 온전하지 않습니다. 다시 하세요', 502); } let v; try { v = JSON.parse(F.get('package.json').data).version; } catch { /* checked below */ } if (!F.has('worker.mjs') || !newer(v, VERSION)) fail('내려받은 파일이 새 버전이 아닙니다. 잠시 뒤 다시 하세요', 502);
          const tree = []; for (const [path, f] of F) { if (KEEP.test(path) || H.files.get(path) === blobSha(f.data)) continue; const t = plain(f.data), mode = f.exec ? '100755' : '100644'; tree.push(t === null ? { path, mode, type: 'blob', sha: (await g('/git/blobs', 'POST', { content: f.data.toString('base64'), encoding: 'base64' })).sha } : { path, mode, type: 'blob', content: t }); }
          if (tree.length) await commit(g, k.branch, H, tree, `Update Dawith ONE to ${v}`); keep({ asked: { version: v, at: Date.now() } }); c.log('system', '업데이트', `${VERSION} → ${v}`); return { msg: tree.length ? `${v}을(를) 저장소에 올렸습니다. Cloudflare가 몇 분 안에 바꿉니다` : `저장소는 이미 ${v}입니다. Cloudflare의 배포 상태를 확인하세요` };
        }
        // Adds the bucket to the settings of this installation. Deploying without the bucket fails and leaves the running version alone.
        if (b.act === 'autobackup') {
          need(); if (!b.made) fail('백업 저장소를 먼저 만드세요'); const g = gh(k), H = await head(g, k.branch), sha = H.files.get('wrangler.jsonc') || fail('저장소에 wrangler.jsonc가 없습니다'), text = Buffer.from((await g(`/git/blobs/${sha}`)).content, 'base64').toString(); if (/^\s*"r2_buckets"/m.test(text)) return { msg: '이미 켜 두었습니다. Cloudflare의 배포 상태를 확인하세요' }; if (!/^\s*\{/m.test(text)) fail('wrangler.jsonc를 읽지 못했습니다. 운영 안내대로 직접 넣으세요');
          await commit(g, k.branch, H, [{ path: 'wrangler.jsonc', mode: '100644', type: 'blob', content: text.replace(/^\s*\{/m, x => x + '\n  "r2_buckets": [{ "binding": "BACKUP", "bucket_name": "dawith-one-backup" }],') }], 'Turn on the daily backup'); c.log('system', '자동 백업 켜기', k.repo); return { msg: '자동 백업을 켰습니다. 몇 분 뒤 첫 백업을 합니다' };
        }
        fail('알 수 없는 처리입니다');
      },
    },
  };
}
