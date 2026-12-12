// Scorebook offline support.
//
// After one visit with internet, the site opens without it, so the scorekeeper
// can keep a live game in a gym with no Wi-Fi. Only this site's own files are
// cached. Database and photo-scan requests always go to the network and are
// never stored here.
const CACHE = 'scorebook-v3';

const PAGES = ['/track/index.html', '/vb/track/index.html'];

async function cacheApp() {
  const cache = await caches.open(CACHE);
  const res = await fetch('/index.html', { cache: 'no-cache' });
  if (!res.ok) return;
  const html = await res.clone().text();
  await cache.put('/index.html', res);
  const assets = [...new Set([...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map(m => m[1]))];
  const home = ['/manifest.webmanifest', '/track.webmanifest', '/vb-track.webmanifest',
    ...['scorebook', 'bb-tracker', 'vb-tracker'].flatMap(n => [180, 192, 512].map(s => `/icons/${n}-${s}.png`))];
  await cache.addAll(['/favicon.svg', '/favicon-vb.svg', ...home, ...assets]);
  // The trackers' home-screen pages (same app, their own manifest).
  for (const page of PAGES) { const r = await fetch(page, { cache: 'no-cache' }); if (r.ok) await cache.put(page, r); }
}

self.addEventListener('install', event => {
  self.skipWaiting();
  event.waitUntil(cacheApp().catch(() => undefined));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Pages: try the network for the newest version; offline, use the saved app.
  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const res = await fetch(req);
        if (res.ok && (url.pathname === '/' || url.pathname === '/index.html')) {
          (await caches.open(CACHE)).put('/index.html', res.clone());
          cacheApp().catch(() => undefined);
        }
        return res;
      } catch {
        const own = url.pathname.endsWith('/') && url.pathname !== '/' ? await caches.match(`${url.pathname}index.html`) : undefined;
        return own ?? (await caches.match('/index.html')) ?? Response.error();
      }
    })());
    return;
  }

  // Built files have unique names per version, so a saved copy is always right.
  event.respondWith((async () => {
    const hit = await caches.match(req);
    if (hit) return hit;
    const res = await fetch(req);
    if (res.ok && url.pathname.startsWith('/assets/')) (await caches.open(CACHE)).put(req, res.clone());
    return res;
  })());
});
