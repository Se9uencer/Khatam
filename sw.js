const CACHE  = 'khatam-v3';
const CONFIG = 'khatam-config';
const SHELL  = ['/', '/index.html', '/manifest.json', '/icon-192.png', '/icon-512.png'];

// ── Install ───────────────────────────────────────────────────────────────────
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)));
  self.skipWaiting();
});

// ── Activate ──────────────────────────────────────────────────────────────────
self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE && k !== CONFIG).map(k => caches.delete(k)))
    )
  );
  self.clients.claim();
});

// ── Message: page tells SW to save the Firebase URL ───────────────────────────
self.addEventListener('message', async e => {
  if (e.data && e.data.type === 'SAVE_CONFIG' && e.data.db) {
    const cache = await caches.open(CONFIG);
    await cache.put('/sw-config', new Response(JSON.stringify({ db: e.data.db }), {
      headers: { 'Content-Type': 'application/json' }
    }));
  }
});

// ── Fetch ─────────────────────────────────────────────────────────────────────
self.addEventListener('fetch', e => {
  const parsed = new URL(e.request.url);

  // PWA cold launch: navigating to / with no db in hash → redirect to saved config
  if (e.request.mode === 'navigate'
      && parsed.pathname === '/'
      && !parsed.hash.includes('db=')) {
    e.respondWith(
      caches.open(CONFIG).then(async configCache => {
        const saved = await configCache.match('/sw-config');
        if (saved) {
          const { db } = await saved.json();
          if (db) {
            return Response.redirect(
              parsed.origin + '/#db=' + encodeURIComponent(db), 302
            );
          }
        }
        // No config yet — serve the setup screen normally
        return caches.match('/index.html').then(c => c || fetch(e.request));
      })
    );
    return;
  }

  // Firebase — network first, offline fallback
  if (parsed.hostname.includes('firebaseio.com')) {
    e.respondWith(
      fetch(e.request).catch(() =>
        new Response(JSON.stringify({ participants: [] }), {
          headers: { 'Content-Type': 'application/json' }
        })
      )
    );
    return;
  }

  // External CDN (fonts etc.) — stale-while-revalidate
  if (parsed.origin !== self.location.origin) {
    e.respondWith(
      caches.open(CACHE).then(c =>
        c.match(e.request).then(cached => {
          const fresh = fetch(e.request).then(r => { c.put(e.request, r.clone()); return r; });
          return cached || fresh;
        })
      )
    );
    return;
  }

  // App shell — cache first
  e.respondWith(
    caches.match(e.request).then(cached =>
      cached || fetch(e.request).then(r => {
        caches.open(CACHE).then(c => c.put(e.request, r.clone()));
        return r;
      })
    )
  );
});
