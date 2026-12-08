// Kring service worker: makes the app installable and loads the app shell fast. API calls and media are never cached here.
const CACHE = 'kring-shell-v6';
const SHELL = ['/', '/style.css', '/app.js', '/i18n.js', '/i18n-nl.js', '/i18n-world.js', '/i18n-extra.js', '/legal.js', '/icon.svg', '/icon-192.png'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || /^\/(api|media|ad)\//.test(u.pathname)) return;
  // Network first, cache as fallback (so updates arrive right away).
  e.respondWith(fetch(e.request).then((r) => { if (r.ok && SHELL.includes(u.pathname)) { const cp = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, cp)); } return r; })
    .catch(() => caches.match(e.request).then((m) => m || caches.match('/'))));
});

// Phone notifications: the push is empty; we ask Kring what to show (so push services never see content).
self.addEventListener('push', (e) => {
  e.waitUntil(fetch('/api/push/latest', { credentials: 'same-origin' }).then((r) => (r.ok ? r.json() : { title: 'Kring', body: '', url: '/' }))
    .catch(() => ({ title: 'Kring', body: '', url: '/' }))
    .then((n) => self.registration.showNotification(n.title || 'Kring', { body: n.body || '', icon: '/icon-192.png', badge: '/icon-192.png', tag: n.tag || 'kring', renotify: true, data: { url: n.userId ? '/?as=' + n.userId + (n.url || '/').replace(/^\//, '') : n.url || '/' } })));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = e.notification.data?.url || '/';
  e.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then((ws) => { for (const w of ws) { if ('focus' in w) { w.navigate(url).catch(() => {}); return w.focus(); } } return clients.openWindow(url); }));
});
