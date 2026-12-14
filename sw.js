// Busca sempre a versão mais nova; usa a cópia guardada só quando estiver sem internet.
const CACHE = 'financas-v1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith((e.request.mode === 'navigate' ? fetch(e.request) : fetch(e.request.url, { cache: 'no-cache' }))
    .then((resp) => { const c = resp.clone(); caches.open(CACHE).then((x) => x.put(e.request, c)); return resp; })
    .catch(() => caches.match(e.request)));
});
