// Only this app's caches are cleared: other GitHub Pages sites share this
// origin. When changing files, bump VERSION here AND the ?v= on every
// script/css URL in index.html, the fonts in app.css and the art.
const VERSION = "15";
const CACHE = `money-tracker-v${VERSION}`;
const VERSIONED = ["app.css", "fonts/HazelNotch.woff2",
  "fonts/LedgerText.woff2", "art/spending.svg", "art/landing.svg",
  "art/no-entries.svg", "art/spending-dark.svg", "art/landing-dark.svg",
  "art/no-entries-dark.svg", "icons.js", "check.js", "svg.js", "dialogs.js",
  "repeats.js",
  "installments.js",
  "limits.js", "goals.js", "upi.js", "vault.js", "store.js",
  "expenses.js", "people.js", "faceid.js", "app.js", "sheets.js", "undo.js",
  "spending.js", "purchase.js", "split.js", "pay.js", "limitstick.js",
  "usual.js", "repeats-view.js", "limits-view.js", "returnstick.js",
  "back.js", "person.js", "qr.js", "payme.js", "entry.js",
  "installments-view.js", "goals-view.js",
  "backup.js", "security.js", "setup.js",
  "landing.js", "lock.js"];
const ASSETS = ["./", "./index.html", "./manifest.webmanifest",
  ...VERSIONED.map(name => `./${name}?v=${VERSION}`),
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
  // Not part of the app, and it must not replace the app's offline copy.
  if (new URL(request.url).pathname.endsWith("/pay.html")) return;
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
