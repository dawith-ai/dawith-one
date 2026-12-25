// Things that belong to this phone or PC: service worker, notifications, position, shared files.
import { api, toast, S } from './ui.js';
// Chrome offers installation once per page load; keep the offer for the install button.
export const installer = { event: null }; addEventListener('beforeinstallprompt', e => { e.preventDefault(); installer.event = e; });
export const canPush = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
export function startWorker(go) { if (!('serviceWorker' in navigator)) return; navigator.serviceWorker.register('/sw.js').catch(() => {}); navigator.serviceWorker.addEventListener('message', e => { if (typeof e.data?.go === 'string') go(e.data.go); }); }
export const pushState = async () => canPush() ? (await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription()) || null : null;
export async function pushOn() {
  if (await Notification.requestPermission() !== 'granted') throw new Error('브라우저에서 알림이 막혀 있습니다. 사이트 설정에서 알림을 허용하세요');
  const reg = await navigator.serviceWorker.ready, { key } = await api('pushkey'), old = await reg.pushManager.getSubscription(), raw = Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
  const sub = old || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: raw }).catch(() => { throw new Error('이 브라우저가 알림 서버에 연결하지 못했습니다'); });
  try { return await api('push', { endpoint: sub.endpoint }); } catch (e) { await sub.unsubscribe(); throw e; }
}
export async function pushOff() { const s = await pushState(); if (!s) return; await api('push', { endpoint: s.endpoint, off: true }).catch(() => {}); await s.unsubscribe(); }
// Position is read only when the company turned the policy on; a refusal does not block punching.
export const place = on => on && navigator.geolocation ? new Promise(ok => navigator.geolocation.getCurrentPosition(p => ok({ lat: p.coords.latitude, lng: p.coords.longitude }), () => { toast('위치 없이 기록합니다'); ok({}); }, { timeout: 8000, maximumAge: 60000 })) : {};
export async function shared() {
  if (!('caches' in window)) return null; const c = await caches.open('share'), m = await (await c.match('/share/meta'))?.json(); if (!m || Date.now() - m.at > 36e5) return null;
  m.files = await Promise.all(m.files.map(async (f, i) => new File([await (await c.match('/share/' + i)).blob()], f.name || 'shared', { type: f.type }))); return m;
}
export const clearShared = () => 'caches' in window && caches.delete('share');

// ── screen guards set by company policy: idle sign-out, PIN lock, watermark ──
const pinHash = async (pin, salt) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(salt + pin)))].map(b => b.toString(16).padStart(2, '0')).join('');
const pinKey = u => 'pin:' + u;
export const hasPin = u => !!localStorage[pinKey(u)];
export async function setPin(u, pin) { if (!/^\d{4,8}$/.test(pin)) throw new Error('PIN은 숫자 4~8자리로 정하세요'); const salt = crypto.randomUUID(); localStorage[pinKey(u)] = salt + ':' + await pinHash(pin, salt); }
let guards = false; export let lockNow = () => {};
// A company that insists on the lock but left the minutes at 0 gets five.
export const lockMin = () => S.policy.login?.lockMin || (S.policy.login?.lockMust ? 5 : 0);
export function startGuards(out) {
  if (guards) return; guards = true; const P = () => S.policy.login || {}, u = S.me.user.id; let last = Date.now(), locked = false; const seen = +sessionStorage.seen || 0;
  const touch = () => { if (locked) return; last = Date.now(); sessionStorage.seen = last; }; for (const e of ['pointerdown', 'keydown', 'wheel', 'touchstart']) addEventListener(e, touch, { passive: true, capture: true });
  const lock = () => {
    if (locked || !hasPin(u)) return; locked = true; let bad = 0; const d = document.createElement('dialog'); d.className = 'lock'; d.innerHTML = '<form><h2>화면이 잠겼습니다</h2><p>PIN을 입력하세요</p><input type="password" inputmode="numeric" maxlength="8" autocomplete="off" aria-label="PIN" required><p class="neg" role="alert"></p><div class="fa"><button type="button" class="b" data-lo>로그아웃</button><button class="b p">열기</button></div></form>';
    d.oncancel = e => e.preventDefault(); d.addEventListener('close', () => { if (locked) d.showModal(); }); document.body.append(d); d.showModal(); d.querySelector('[data-lo]').onclick = out;
    d.querySelector('form').onsubmit = async e => { e.preventDefault(); const i = d.querySelector('input'), [salt, h] = localStorage[pinKey(u)].split(':'); if (await pinHash(i.value, salt) === h) { locked = false; touch(); d.remove(); } else { i.value = ''; if (++bad >= 5) return out(); d.querySelector('.neg').textContent = `PIN이 다릅니다. ${5 - bad}번 더 틀리면 로그아웃합니다`; } };
  };
  lockNow = lock; if (lockMin() > 0 && hasPin(u) && seen && Date.now() - seen > lockMin() * 6e4) lock(); if (!locked) touch();
  // Until a PIN is chosen on this device the screen stays behind the dialog.
  let asking; const must = () => { if (asking || !P().lockMust || hasPin(u)) return; asking = document.createElement('dialog'); asking.className = 'lock'; asking.innerHTML = '<form><h2>화면 잠금 PIN을 정하세요</h2><p>회사에서 화면 잠금을 쓰도록 정했습니다. 자리를 비우면 화면을 가리고, 이 PIN으로 다시 엽니다.</p><input type="password" inputmode="numeric" maxlength="8" autocomplete="off" aria-label="숫자 4~8자리" placeholder="숫자 4~8자리" required><p class="neg" role="alert"></p><div class="fa"><button type="button" class="b" data-lo>로그아웃</button><button class="b p">저장</button></div></form>'; const d = asking; d.oncancel = e => e.preventDefault(); d.addEventListener('close', () => { if (asking) d.showModal(); }); document.body.append(d); d.showModal(); d.querySelector('[data-lo]').onclick = out; d.querySelector('form').onsubmit = async e => { e.preventDefault(); try { await setPin(u, d.querySelector('input').value); asking = null; d.remove(); toast('PIN을 저장했습니다'); } catch (x) { d.querySelector('.neg').textContent = x.message; } }; }; must();
  const check = () => { const idle = (Date.now() - last) / 6e4, p = P(); if (p.idleMin > 0 && idle >= p.idleMin) return out(); if (lockMin() > 0 && idle >= lockMin()) lock(); must(); }; setInterval(check, 10000); document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
  if (lockMin() > 0 && !P().lockMust && !hasPin(u)) toast('회사에서 화면 잠금을 쓰도록 정했습니다. 내 프로필 설정에서 PIN을 만드세요', 1);
  if (P().watermark) { const c = document.createElement('canvas'), x = c.getContext('2d'), w = document.createElement('div'); c.width = 340; c.height = 200; x.font = '15px sans-serif'; x.fillStyle = 'rgba(120,130,150,.16)'; x.rotate(-.35); x.fillText(`${S.me.user.name} ${S.me.user.email}`, -10, 150); x.fillText(S.me.today, 40, 175); w.className = 'wmk'; w.setAttribute('aria-hidden', 'true'); w.style.backgroundImage = `url(${c.toDataURL()})`; document.body.append(w); }
}
