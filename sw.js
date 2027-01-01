// Network first, so updates show straight away; the cache is only for when there is no signal.
const CACHE = 't2c-v3';
const SHELL = ['/', '/styles.css', '/app.js', '/firebase.js', '/shared/recipe.js', '/shared/convert.js', '/shared/expose.js', '/manifest.webmanifest'];
const OUTSIDE = ['https://www.gstatic.com', 'https://fonts.googleapis.com', 'https://fonts.gstatic.com'];

self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || !(url.origin === location.origin || OUTSIDE.includes(url.origin))) return;
  e.respondWith(fetch(e.request).then(res => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
    return res;
  }).catch(async () => (await caches.match(e.request)) || Response.error()));
});
