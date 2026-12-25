const CACHE = 'admin-dkm-v3';
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(['/', '/manifest.webmanifest', '/icon.svg']))
      .then(() => self.skipWaiting()),
  );
});
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;

  const cacheOk = (response) => {
    // Hanya jawaban bagus yang disimpan; error tidak menimpa salinan sehat.
    if (response && response.ok && response.type === 'basic') {
      const copy = response.clone();
      caches.open(CACHE).then((cache) => cache.put(event.request, copy));
    }
    return response;
  };

  if (event.request.mode === 'navigate') {
    // Halaman: jaringan dulu, luring pakai kerangka tersimpan (query ?demo=1 tetap terbaca aplikasi).
    event.respondWith(
      fetch(event.request).then(cacheOk)
        .catch(() => caches.match(event.request, { ignoreSearch: true })
          .then((cached) => cached || caches.match('/'))),
    );
    return;
  }

  // Berkas aplikasi (nama ber-hash): salinan dulu, segarkan di belakang.
  event.respondWith(
    caches.match(event.request).then((cached) => {
      const network = fetch(event.request).then(cacheOk).catch(() => cached);
      return cached || network;
    }),
  );
});
