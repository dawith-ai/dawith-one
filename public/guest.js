// The page of a person invited to one chat room without an account. The key stays in this tab only.
const $ = (s, r = document) => r.querySelector(s), esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]), M = $('#main');
addEventListener('hashchange', () => location.hash.length > 20 && location.reload());
if (location.hash.length > 20) { sessionStorage.guest = location.hash.slice(1); history.replaceState({}, '', location.pathname); }
const key = sessionStorage.guest, say = t => { $('#toasts').innerHTML = `<div class="toast bad">${esc(t)}</div>`; setTimeout(() => $('#toasts').innerHTML = '', 5000); };
const call = async (p, o = {}) => { const r = await fetch('/api/guest' + p, { ...o, headers: { authorization: 'Bearer ' + key, 'x-app': '1', ...(sessionStorage.gdev ? { 'x-guest': sessionStorage.gdev } : {}), ...o.headers } }).catch(() => { throw new Error('인터넷 연결을 확인하세요'); }); if (r.ok) return r; const e = new Error((await r.json().catch(() => ({}))).error || '열지 못했습니다'); e.over = r.status === 401; e.ask = r.status === 428; throw e; };
// The room asked for the number sent to the invited address.
const post = async b => (await call('/code', { method: 'POST', body: JSON.stringify(b), headers: { 'content-type': 'application/json' } })).json();
function door() {
  clearInterval(timer); if ($('#gcode')) return; M.innerHTML = `<section class="card pad"><h1>확인번호 넣기</h1><p id="gto">초대받은 이메일로 확인번호를 보냅니다.</p><form id="gcode"><div hidden><label for="gc">확인번호 6자리</label><input id="gc" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="\\d{6}"><button class="b p">들어가기</button></div><button type="button" class="b" data-send>확인번호 받기</button></form></section>`; const f = $('#gcode');
  $('[data-send]').onclick = safe(async e => { e.target.disabled = true; try { const r = await post({}); $('#gto').textContent = `${r.to}(으)로 보냈습니다. 10분 안에 넣으세요.`; e.target.textContent = '다시 받기'; $('div', f).hidden = false; $('#gc').focus(); } finally { e.target.disabled = false; } });
  f.onsubmit = safe(async e => { e.preventDefault(); const r = await post({ code: $('#gc').value }); if (r.bad) return say(r.bad); sessionStorage.gdev = r.dev; M.innerHTML = ''; begin(); });
}
const end = t => { clearInterval(timer); M.innerHTML = `<section class="card pad"><h1>대화를 열 수 없습니다</h1><p>${esc(t)}</p></section>`; };
const at = t => new Date(t).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' }), link = t => esc(t).replace(/https?:\/\/[^\s<]+/g, u => `<a href="${u}" target="_blank" rel="noopener noreferrer">${u}</a>`);
let timer, was = '';
async function load() {
  const v = await (await call('')).json(), s = JSON.stringify(v.list); if (s === was) return; const box = $('.gtalk'), low = !box || box.scrollHeight - box.scrollTop - box.clientHeight < 80; was = s;
  if (!box) { document.title = v.room; M.innerHTML = `<header><b>${esc(v.room)}</b><small>${esc(v.company)} · ${esc(v.me)}님 · ${esc(v.until)}까지</small></header><div class="gtalk" role="log" aria-label="대화"></div><form><label class="b" title="파일">파일<input type="file" class="sr"></label><textarea rows="1" maxlength="5000" placeholder="메시지 쓰기" aria-label="메시지 쓰기"></textarea><button class="b p">보내기</button></form>`; bind(); }
  $('.gtalk').innerHTML = v.list.map(m => `<div class="gsay ${m.mine ? 'own' : ''}"><small>${m.mine ? '' : `<b>${esc(m.author)}</b> `}${at(m.at)}</small>${m.re ? `<small class="re">${esc(m.re)}</small>` : ''}${m.text ? `<p>${link(m.text)}</p>` : ''}${m.file ? `<button class="lk" data-f="${esc(m.file)}">${esc(m.file.split('|')[1])}</button>` : ''}</div>`).join('') || '<p class="empty">첫 메시지를 보내 보세요</p>'; if (low) $('.gtalk').scrollTop = 1e9;
}
const safe = f => async (...a) => { try { await f(...a); } catch (e) { e.over ? end(e.message) : e.ask ? door() : say(e.message); } };
function bind() {
  const f = $('form', M), t = $('textarea', f), i = $('input', f); i.onchange = () => { $('label', f).firstChild.data = i.files[0] ? i.files[0].name.slice(0, 12) : '파일'; };
  f.onsubmit = safe(async e => { e.preventDefault(); const x = i.files[0], b = $('.p', f); if (!t.value.trim() && !x || b.disabled) return; if (x?.size > 10485760) throw new Error('파일은 10MB까지 보낼 수 있습니다'); b.disabled = true; try { let file; if (x) { const r = await (await call('/file?name=' + encodeURIComponent(x.name), { method: 'POST', body: x, headers: { 'content-type': x.type || 'application/octet-stream' } })).json(); file = r.id; } await call('', { method: 'POST', body: JSON.stringify({ text: t.value, file }), headers: { 'content-type': 'application/json' } }); t.value = ''; f.reset(); i.onchange(); await load(); $('.gtalk').scrollTop = 1e9; } finally { b.disabled = false; } });
  t.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && matchMedia('(pointer:fine)').matches) { e.preventDefault(); f.requestSubmit(); } };
  M.onclick = safe(async e => { const b = e.target.closest('[data-f]'); if (!b) return; const [id, name] = b.dataset.f.split('|'), u = URL.createObjectURL(await (await call('/file/' + id)).blob()), a = document.createElement('a'); a.href = u; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(u), 6e4); });
}
if (!key) end('초대받은 주소를 다시 열어 주세요.'); else { begin(); document.addEventListener('visibilitychange', () => document.hidden || $('#gcode') || safe(load)()); }
function begin() { was = ''; safe(load)(); timer = setInterval(() => { if (!document.hidden) load().catch(e => e.over ? end(e.message) : e.ask && door()); }, 5000); }
