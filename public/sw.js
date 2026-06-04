// App-shell service worker. Caches the UI for offline/instant loads.
// Never caches audio or manifest.json (the schedule + its Date header must be live).
const CACHE = 'forza-radio-v1';
const SHELL = [
  '/', '/index.html', '/styles.css', '/app.js', '/config.js',
  '/icon.svg', '/manifest.webmanifest',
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
  if (e.request.method !== 'GET') return;
  // Let audio and the live schedule go straight to the network.
  if (url.pathname.startsWith('/audio') || url.pathname === '/manifest.json') return;
  // App shell: serve from cache, refresh in the background.
  e.respondWith(
    caches.match(e.request).then((cached) => {
      const network = fetch(e.request).then((res) => {
        if (res.ok && url.origin === location.origin) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy));
        }
        return res;
      }).catch(() => cached);
      return cached || network;
    })
  );
});
