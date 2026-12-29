/**
 * Keeps a copy of the app itself, so it opens at once while the server wakes
 * up or without a connection. Live data is never stored. The build fills in
 * the list of files, so each version brings its own complete copy.
 */
const FILES = __FILES__;
const CACHE = `app-${__VERSION__}`;
const PATIENCE_MS = 2500;

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES.map((url) => new Request(url, { cache: 'reload' })))));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((names) => Promise.all(names.filter((name) => name !== CACHE).map((name) => caches.delete(name)))));
});

/** The newest page if it comes quickly. The host's own "waking up" page lacks our header. */
async function openApp(request) {
  const stored = await (await caches.open(CACHE)).match('/');
  const fresh = fetch(request).then((res) => (res.ok && res.headers.has('X-Transit-Live') ? res : Promise.reject(new Error('Not our page'))));
  if (!stored) return fetch(request);
  const patience = new Promise((resolve) => setTimeout(resolve, PATIENCE_MS, stored));
  return Promise.race([fresh, patience]).catch(() => stored);
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (request.mode === 'navigate') {
    if (url.pathname === '/') event.respondWith(openApp(request));
  } else if (FILES.includes(url.pathname)) {
    event.respondWith(caches.open(CACHE).then((cache) => cache.match(url.pathname)).then((stored) => stored ?? fetch(request)));
  }
});
