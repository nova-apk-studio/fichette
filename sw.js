/* Keeps the app usable offline on your phone. It caches the app only, never your documents. */
const CACHE = 'fichette-63';
const FILES = ['./', 'index.html', 'style.css', 'app.js', 'ai.js', 'noai.js', 'source.js', 'extract.js', 'visuals.js', 'demo.js', 'backup.js', 'originals.js', 'library.js', 'theme.js', 'pages.js', 'hold.js', 'drag.js', 'back.js', 'reading.js', 'nas-notes.js', 'frise.js', 'create.js', 'update.js', 'version.json', 'folder.js', 'private.js', 'maps.js', 'toc-cards.js', 'card-size.js', 'night.js', 'elan.js', 'manifest.webmanifest', 'icon-180.png', 'icon-512.png',
  'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js', 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js'];
self.addEventListener('install', event => event.waitUntil(caches.open(CACHE).then(c => Promise.all(FILES.map(f => c.add(f).catch(() => {})))).then(() => self.skipWaiting())));
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  const mine = url.origin === location.origin && !url.pathname.includes('/batch/') && !url.pathname.includes('/claude/') && !url.pathname.includes('/sync/') && !url.pathname.includes('/elan/') && !url.pathname.includes('/update/');
  if (event.request.method !== 'GET' || !(mine || url.hostname === 'cdnjs.cloudflare.com')) return;
  event.respondWith(caches.open(CACHE).then(async cache => {
    try {
      const fresh = await fetch(event.request);
      if (fresh.ok || fresh.type === 'opaque') cache.put(event.request, fresh.clone());
      return fresh;
    } catch {
      return (await cache.match(event.request, { ignoreSearch: true })) || Response.error();
    }
  }));
});