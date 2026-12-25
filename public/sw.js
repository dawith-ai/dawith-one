// Business data is never cached. The worker only keeps the offline page, holds shared files until the app picks them up, and shows notifications.
const V = 'shell-1', SHARE = 'share';
self.addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(['/offline.html', '/logo.svg'])).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== V && x !== SHARE).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (u.origin !== location.origin) return;
  if (e.request.method === 'POST' && u.pathname === '/share-target') return e.respondWith(take(e.request));
  if (e.request.mode === 'navigate') e.respondWith(fetch(e.request).catch(() => caches.match('/offline.html')));
  else if (u.pathname === '/logo.svg') e.respondWith(fetch(e.request).catch(() => caches.match('/logo.svg')));
});
async function take(req) {
  const f = await req.formData().catch(() => new FormData()), files = f.getAll('media').filter(x => x.size), c = await (await caches.delete(SHARE), caches.open(SHARE));
  await c.put('/share/meta', new Response(JSON.stringify({ at: Date.now(), text: ['title', 'text', 'url'].map(k => f.get(k)).filter(Boolean).join('\n'), files: files.map(x => ({ name: x.name, type: x.type })) })));
  await Promise.all(files.map((x, i) => c.put('/share/' + i, new Response(x)))); return Response.redirect('/portal/p:share', 303);
}
self.addEventListener('push', e => e.waitUntil((async () => {
  let n = {}; try { const r = await fetch('/api/push'); if (r.ok) n = await r.json(); } catch { /* offline or signed out: show the generic text */ }
  await self.registration.showNotification(n.title || 'Dawith ONE', { body: n.body || '새 소식이 있습니다', tag: n.tag || 'dw', renotify: true, icon: '/icons/192.png', badge: '/icons/badge.png', data: n.url || '/' });
})()));
self.addEventListener('notificationclick', e => { e.notification.close(); e.waitUntil((async () => { const u = new URL(e.notification.data, location.origin).href, w = (await self.clients.matchAll({ type: 'window' }))[0]; if (w) { await w.focus(); w.postMessage({ go: e.notification.data }); } else await self.clients.openWindow(u); })()); });
