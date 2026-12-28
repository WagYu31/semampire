const CACHE_NAME = 'semampire-pos-v52';
const APP_SHELL = [
  '/kasir',
  '/manifest.webmanifest',
  '/manifest-customer.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/images/semampire-logo-wide.png',
  '/images/semampire-logo-square.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL).catch(() => {}))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Never intercept live POS API, SSE streams, or Vite dev HMR modules
  if (
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/@') ||
    url.pathname.startsWith('/src/') ||
    url.pathname.startsWith('/node_modules/')
  ) {
    return;
  }

  // SPA navigation: strict network-first (bypass HTTP cache so iOS Safari PWA always gets latest HTML/JS)
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(new Request(request, { cache: 'no-store' }))
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => {});
          }
          return response;
        })
        .catch(async () => {
          const cached =
            (await caches.match(request)) ||
            (await caches.match(request, { ignoreSearch: true })) ||
            (url.pathname.startsWith('/kasir') && (await caches.match('/kasir', { ignoreSearch: true }))) ||
            (await caches.match('/'));
          return cached || new Response('Offline — buka kembali saat terhubung.', { status: 503 });
        })
    );
    return;
  }

  // Static images, uploaded menu photos, icons, and built assets: stale-while-revalidate
  if (
    url.pathname.startsWith('/images/') ||
    url.pathname.startsWith('/uploads/') ||
    url.pathname.startsWith('/icons/') ||
    url.pathname.startsWith('/assets/') ||
    url.pathname === '/manifest.webmanifest' ||
    url.pathname === '/manifest-customer.webmanifest'
  ) {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(request);
        const networkPromise = fetch(request)
          .then((response) => {
            const ct = response.headers.get('content-type') || '';
            // Never cache HTML fallback pages under /assets/ JS/CSS keys
            if (response.ok && !(url.pathname.startsWith('/assets/') && ct.includes('text/html'))) {
              cache.put(request, response.clone());
            }
            return response;
          })
          .catch(() => cached);
        return cached || networkPromise;
      })
    );
  }
});
