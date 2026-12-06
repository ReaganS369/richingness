/*
 * Richingness service worker — offline app shell.
 * Data never goes through here: it lives in IndexedDB and syncs via the app itself.
 *  - Navigations: network first, fall back to the cached app shell (the app is local-first).
 *  - Next.js static assets (/_next/static, hashed): cache first.
 *  - Icons/images: stale-while-revalidate.
 *  - Never cached: /admin, /api, /auth, and anything cross-origin (Supabase).
 *
 * Versioning: the app registers `/sw.js?v=<build id>` (components/ServiceWorker.tsx), so every deploy
 * installs a new worker with its own cache name, and activation deletes every older cache — old
 * /_next/static chunks don't pile up. The static cache is also capped as a backstop.
 */
const BUILD = new URL(self.location.href).searchParams.get('v') || 'v1';
const VERSION = `richingness-${BUILD}`;
const SHELL = ['/', '/manifest.webmanifest', '/icons/icon-192.png', '/icons/icon-512.png', '/privacy', '/terms'];
/** Most entries kept in the cache; the oldest are dropped first. */
const MAX_ENTRIES = 150;

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).catch(() => undefined));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => trimCache())
      .then(() => self.clients.claim())
  );
});

/** Drop the oldest entries (cache keys are in insertion order) beyond MAX_ENTRIES, never the shell. */
let trimming = null;
function trimCache() {
  if (trimming) return trimming;
  trimming = caches.open(VERSION).then(async (cache) => {
    const keys = await cache.keys();
    const shell = new Set(SHELL.map((p) => new URL(p, self.location.origin).href));
    const removable = keys.filter((k) => !shell.has(k.url));
    const excess = keys.length - MAX_ENTRIES;
    if (excess > 0) await Promise.all(removable.slice(0, excess).map((k) => cache.delete(k)));
  }).catch(() => undefined).finally(() => { trimming = null; });
  return trimming;
}

function put(req, res) {
  return caches.open(VERSION).then((c) => c.put(req, res)).then(() => trimCache()).catch(() => undefined);
}

function isPrivate(url) {
  return url.pathname.startsWith('/admin') || url.pathname.startsWith('/api') || url.pathname.startsWith('/auth');
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || isPrivate(url)) return;

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok && url.pathname === '/') put('/', res.clone());
          return res;
        })
        .catch(() => caches.match(url.pathname).then((hit) => hit || caches.match('/')))
    );
    return;
  }

  if (url.pathname.startsWith('/_next/static/')) {
    event.respondWith(
      caches.match(req).then((hit) => hit || fetch(req).then((res) => {
        if (res.ok) put(req, res.clone());
        return res;
      }))
    );
    return;
  }

  if (/\.(png|svg|jpg|jpeg|webp|ico|woff2?)$/.test(url.pathname) || url.pathname === '/manifest.webmanifest') {
    event.respondWith(
      caches.match(req).then((hit) => {
        const network = fetch(req).then((res) => {
          if (res.ok) put(req, res.clone());
          return res;
        }).catch(() => hit);
        return hit || network;
      })
    );
  }
});
