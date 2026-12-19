// App-shell service worker. NETWORK-FIRST: when online you always get the freshly
// deployed files (no hard-refresh needed); the cache is only an offline fallback.
// Audio, the live manifest, and the API always bypass the SW entirely.
const CACHE = 'forza-radio-v4';
const SHELL = [
  '/', '/index.html', '/styles.css', '/app.js', '/config.js',
  '/icon.svg', '/manifest.webmanifest',
  '/fonts/barlow-condensed-latin-800-italic.woff2', '/fonts/dm-sans-latin-wght-normal.woff2',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  // Audio, the live schedule, and the API must always be live — never the SW.
  if (url.pathname.startsWith('/audio') || url.pathname.startsWith('/api/') || url.pathname === '/manifest.json') return;
  // App shell: network-first so a new deploy shows immediately. Cache the fresh
  // copy as we go; fall back to it only when the network is unavailable.
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        // Only cache a complete 200. `res.ok` is also true for 206 Partial
        // Content (Range requests), which Cache.put() cannot store and throws on.
        if (res.status === 200) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy)).catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(e.request).then((cached) => cached || caches.match('/')))
  );
});
