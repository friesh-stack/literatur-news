/* Literarisches Trio – Service Worker für die installierbare Autoren-App.
   Netz zuerst, Zwischenspeicher nur als Rückfall, damit Inhalte immer aktuell sind. */
const CACHE = "lz-app-v1";
const SHELL = ["autoren-app.html","autoren-app.en.webmanifest","autoren-app.de.webmanifest", "i18n.json", "dienste.json", "bilder/app-192.png"];
self.addEventListener("install", e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).catch(() => {})); self.skipWaiting(); });
self.addEventListener("activate", e => { e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== CACHE).map(x => caches.delete(x))))); self.clients.claim(); });
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin) return;
  if (!SHELL.some(p => u.pathname.endsWith("/" + p)) && !u.pathname.endsWith("/news.json") && !u.pathname.endsWith("/termine.json")) return;
  e.respondWith(fetch(e.request).then(r => { const c = r.clone(); caches.open(CACHE).then(x => x.put(e.request, c)); return r; }).catch(() => caches.match(e.request)));
});
