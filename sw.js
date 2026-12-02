/* A release is installed atomically and can be activated from the header. */
importScripts('./precache.js');
const PREFIX = `duojazz-app:${self.registration.scope}:`;
const CACHE = PREFIX + PRECACHE_VERSION;
const CATALOG_CACHE = `duojazz-catalog:${self.registration.scope}`;
const urls = new Set(PRECACHE_URLS.map(path => new URL(path, self.registration.scope).href));
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll([...urls].map(url => new Request(url, { cache: 'reload' })));
  })());
});
self.addEventListener('message', event => {
  if (event.data === 'ACTIVATE_UPDATE') event.waitUntil(self.skipWaiting());
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith(PREFIX) && key !== CACHE) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});
function isCatalogScript(url) {
  return url.pathname.endsWith('/catalog/ireal-tunes.js');
}
async function matchCatalogCache(url) {
  try {
    const cache = await caches.open(CATALOG_CACHE);
    return await cache.match(url.href);
  } catch {
    return undefined;
  }
}
async function networkFirstCatalog(request, url) {
  try {
    const response = await fetch(request);
    if (response && response.status === 200) {
      try {
        const cache = await caches.open(CATALOG_CACHE);
        await cache.put(url.href, response.clone());
      } catch { /* Keep the network response when CacheStorage is unavailable. */ }
      return response;
    }
    return await matchCatalogCache(url) || response;
  } catch {
    const cached = await matchCatalogCache(url);
    if (cached) return cached;
    return new Response('', { status: 504, statusText: 'Catalog unavailable' });
  }
}
self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // Never cache auth or API responses.
  url.search = ''; url.hash = '';
  if (isCatalogScript(url)) {
    event.respondWith(networkFirstCatalog(request, url));
    return;
  }
  const base = new URL(self.registration.scope);
  if (request.mode === 'navigate' && url.pathname === base.pathname) {
    url.pathname += 'index.html';
  }
  if (!urls.has(url.href)) return;
  event.respondWith((async () => {
    try {
      const cache = await caches.open(CACHE);
      const cached = await cache.match(url.href);
      if (cached) return cached;
    } catch { /* Fall back to network if CacheStorage is unavailable or fails. */ }
    return fetch(request);
  })());
});
