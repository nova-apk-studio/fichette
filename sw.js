/* Keeps the app usable offline on your phone. It caches the app only, never your documents. */
const CACHE = 'fichette-3';
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  const mine = url.origin === location.origin && !url.pathname.includes('/batch/') && !url.pathname.includes('/claude/');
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