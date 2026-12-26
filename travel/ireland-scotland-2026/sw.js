// The encrypted companion has its own service worker below this scope.
const PREFIX = 'ireland-scotland-2026-v';
const CACHE = PREFIX + '2';
const ASSETS = ['./index.html', './manifest.webmanifest', './icon.svg'];
const files = new Set(ASSETS.map(path => new URL(path, self.registration.scope).href));

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll([...files].map(url => new Request(url, {cache: 'reload'})));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith(PREFIX) && key !== CACHE)
      .map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  url.search = '';
  if (url.href === self.registration.scope) url.pathname += 'index.html';
  if (!files.has(url.href)) return;

  event.respondWith((async () => {
    try {
      const cache = await caches.open(CACHE);
      const hit = await cache.match(url.href);
      if (hit) return hit;
    } catch {
      // Storage may be unavailable in a restricted browser session.
    }
    return fetch(event.request);
  })());
});
