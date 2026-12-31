// Bump CACHE whenever any file in this folder changes. Only this app's
// caches are cleared: other GitHub Pages sites share this origin.
const CACHE = "money-tracker-v1";
const ASSETS = ["./", "./index.html", "./manifest.webmanifest",
  "./icons/icon-192.png", "./icons/icon-512.png",
  "./icons/apple-touch-icon.png"];

self.addEventListener("install", event => {
  // "reload" skips the HTTP cache, so a new CACHE never stores stale files.
  event.waitUntil(caches.open(CACHE)
    .then(cache => cache.addAll(
      ASSETS.map(url => new Request(url, { cache: "reload" }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener("activate", event => {
  event.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(key => key.startsWith("money-tracker-") && key !== CACHE)
      .map(key => caches.delete(key))))
    .then(() => self.clients.claim()));
});

const cached = url => caches.open(CACHE).then(cache => cache.match(url));

self.addEventListener("fetch", event => {
  const { request } = event;
  if (request.method !== "GET" ||
      new URL(request.url).origin !== self.location.origin) return;
  if (request.mode === "navigate") {
    event.respondWith(fetch(request).catch(() => cached("./index.html")));
  } else {
    event.respondWith(cached(request)
      .then(hit => hit || fetch(request)));
  }
});
