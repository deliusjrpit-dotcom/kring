// Kring service worker: makes the app installable and loads the app shell fast. API calls and media are never cached here.
const CACHE = 'kring-shell-v3';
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
