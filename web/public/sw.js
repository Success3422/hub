/* Hub service worker: offline app shell only.
 *
 * Same-origin GET static assets are cached (cache-first, hashed by
 * Vite). Navigations are network-first with the cached shell as the
 * offline fallback, so SPA deep links keep working. Cross-origin
 * requests (hub-api, Firebase Auth, Paystack, fonts API) and every
 * non-GET request always go to the network and are never cached:
 * no auth or API response ever lands in the cache.
 */
const CACHE = 'hub-shell-v1';
const SHELL = ['./', './index.html', './manifest.webmanifest',
  './favicon.svg', './icon-192.png', './icon-512.png',
  './icon-maskable-512.png', './apple-touch-icon.png', './hero.jpg'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // API/Auth/Paystack

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put('./index.html', copy));
          return res;
        })
        .catch(() => caches.match('./index.html')),
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      const network = fetch(request).then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy));
        }
        return res;
      });
      return cached || network;
    }),
  );
});
