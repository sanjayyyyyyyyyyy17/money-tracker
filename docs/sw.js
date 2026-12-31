// Bump CACHE whenever any file in this folder changes. Only this app's
// caches are cleared: other GitHub Pages sites share this origin.
const CACHE = "money-tracker-v2";
const ASSETS = ["./", "./index.html", "./manifest.webmanifest", "./app.js", "./app.css",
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
    // Keep the offline copy of the page as new as the last one seen online.
    event.respondWith(fetch(request).then(response => {
      if (response.ok) {
        const fresh = response.clone();
        event.waitUntil(caches.open(CACHE)
          .then(cache => cache.put("./index.html", fresh)));
      }
      return response;
    }).catch(() => cached("./index.html")));
  } else {
    event.respondWith(cached(request)
      .then(hit => hit || fetch(request)));
  }
});
