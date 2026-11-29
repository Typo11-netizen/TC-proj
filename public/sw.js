// Bump this version whenever you want to discard old cached files.
const CACHE = 'studydesk-v11';
const SHELL = [
  './', './index.html', './style.css', './script.js', './manifest.json',
  './syllabus-data.mjs', './module-links.mjs', './vendor/katex.min.js', './vendor/Roboto-Black.ttf', './vendor/STIXTwoMath-Regular.woff2',
];
const NETWORK_WAIT_MS = 3000;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(SHELL.map((url) => new Request(url, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((k) => k.startsWith('studydesk-') && k !== CACHE).map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

// Network first (so redeploys show up), cache when offline or the network is slow.
// AI requests (/api/) are never intercepted or cached.
self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;

  const network = fetch(request).then(async (response) => {
    if (response.ok) {
      const cache = await caches.open(CACHE);
      await cache.put(request, response.clone());
    }
    return response;
  });
  event.waitUntil(network.catch(() => {}));

  event.respondWith((async () => {
    const cached = await caches.match(request, { ignoreSearch: true })
      || (request.mode === 'navigate' ? await caches.match('./index.html') : undefined);
    if (!cached) return network;
    const timeout = new Promise((resolve) => setTimeout(() => resolve(cached), NETWORK_WAIT_MS));
    return Promise.race([network.then((r) => (r.ok ? r : cached)), timeout]).catch(() => cached);
  })());
});
