/* Service worker: keeps the map, its data and code so the site opens at once
   and works offline. `make site` fills in the file list and a hash of the
   files, so each build gets its own cache. There is no state to lose, so a
   new build takes over as soon as it is installed; an open page keeps the
   code it started with and the next visit gets the new one. */

const PREFIX = 'my-footprints:' + self.registration.scope + ':';
const CACHE = PREFIX + '@BUILD_ID@';
const FILES = ['./'/*@FILES@*/];
const URLS = FILES.map((path) => new URL(path, self.registration.scope).href);

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE)
    .then((c) => c.addAll(URLS.map((url) => new Request(url, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys
      .filter((k) => k.startsWith(PREFIX) && k !== CACHE)
      .map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  url.search = '';
  url.hash = '';
  /* the page, with or without index.html and a query */
  const page = req.mode === 'navigate' && (url.href === URLS[0] || url.href === URLS[0] + 'index.html');
  const key = page ? URLS[0] : url.href;
  if (!URLS.includes(key)) return;
  e.respondWith(caches.open(CACHE)
    .then((c) => c.match(key))
    .then((hit) => hit || fetch(req)));
});
