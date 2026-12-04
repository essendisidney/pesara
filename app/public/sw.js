// Pesara service worker.
// - The app's code and fonts have a fingerprint in their file names and never change, so they come
//   straight from the phone's cache after the first visit (this is what makes the app open fast).
// - The page itself is fetched from the network first so members always get the latest version;
//   the saved copy is used when the phone is offline, or when the server takes over 3 seconds.
// - Supabase and M-Pesa calls are never touched.
const CACHE = 'pesara-v37';
const SHELL = ['/', '/manifest.json', '/logo192-b.png', '/logo512-b.png', '/register-sw.js'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

const immutable = (url) => url.pathname.startsWith('/_expo/static/') || url.pathname.startsWith('/assets/');

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;

  if (immutable(url)) {
    e.respondWith(
      caches.match(req).then((hit) => hit || fetch(req).then((res) => {
        if (res.ok && !(res.headers.get('content-type') || '').includes('text/html')) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
        return res;
      })),
    );
    return;
  }

  // The page: network first, but if the server has not answered in 3 seconds and the phone has a
  // saved copy, open that copy now and let the fresh one replace it in the background.
  const network = fetch(req).then((res) => {
    if (res.ok && req.mode === 'navigate') {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put('/', copy));
    }
    return res;
  });
  const saved = () => caches.match(req.mode === 'navigate' ? '/' : req);
  const slow = new Promise((resolve) => setTimeout(() => saved().then((r) => r && resolve(r)), 3000));
  e.waitUntil(network.catch(() => null));
  e.respondWith(
    Promise.race([network, slow]).catch(() => saved().then((r) => r || Response.error())),
  );
});
