// حارتنا — offline app. The first online load pulls the whole game into the
// cache (models, audio, textures, the bundle, the icons), so after that it
// launches and plays with the network completely off.
const CACHE = 'hartna-v653';
const CORE = ['./', './index.html', './manifest.webmanifest',
  './icons/icon-192.png', './icons/icon-512.png', './icons/maskable-512.png'];

async function precacheAll(cache) {
  let list = [];
  try {
    const r = await fetch('./precache.json', { cache: 'no-store' });
    if (r && r.ok) list = await r.json();
  } catch (e) { /* offline install: the runtime cache below still fills as it plays */ }
  // small batches: one 404 must not abort the whole install, and 49 MB in one
  // Promise.all hammers the connection
  const queue = list.slice();
  const worker = async () => {
    while (queue.length) {
      const u = queue.shift();
      try {
        const hit = await cache.match(u);
        if (!hit) await cache.add(u);
      } catch (e) { /* keep going */ }
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  await cache.put('./__ready', new Response(String(list.length)));
}

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(CORE).catch(() => {});
    await precacheAll(cache);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin && !/fonts\.(googleapis|gstatic)\.com/.test(url.host)) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    // the page itself is network-first, so a new deploy shows up on the next
    // online launch; offline it comes straight from the cache
    if (req.mode === 'navigate') {
      try {
        const r = await fetch(req);
        if (r && r.ok) cache.put(req, r.clone());
        return r;
      } catch (err) {
        const shell = (await cache.match(req)) || (await cache.match('./index.html')) || (await cache.match('./'));
        if (shell) return shell;
        throw err;
      }
    }
    const hit = await cache.match(req);
    if (hit) {
      fetch(req).then((r) => { if (r && (r.ok || r.type === 'opaque')) cache.put(req, r.clone()); }).catch(() => {});
      return hit;
    }
    try {
      const r = await fetch(req);
      if (r && (r.ok || r.type === 'opaque')) cache.put(req, r.clone());
      return r;
    } catch (err) {
      const any = await cache.match(req, { ignoreSearch: true });
      if (any) return any;
      throw err;
    }
  })());
});
