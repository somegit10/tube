// Keeps the site usable offline. Pages, code and data: network first, so a weekly catalog refresh shows up at once,
// with the last good copy as the fallback. Catalog parts carry a content hash (?v=…), so once fetched they are kept.
// Only this site's own files are cached; YouTube's player and thumbnails are never touched.
const CACHE = "tube-" + new URL(self.registration.scope).pathname + "-v1";
const SHELL = ["./", "index.html", "app.js", "data.js", "theme.js", "paths.json", "manifest.webmanifest"];
self.addEventListener("install", e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener("activate", e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith("tube-" + new URL(self.registration.scope).pathname) && k !== CACHE)
  .map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener("fetch", e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== "GET" || u.origin !== location.origin || !u.pathname.startsWith(new URL(self.registration.scope).pathname)) return;
  if (u.searchParams.has("v")) {   // hashed catalog part: cache first
    e.respondWith(caches.open(CACHE).then(c => c.match(r).then(hit => hit || fetch(r).then(res => { if (res.ok) c.put(r, res.clone()); return res; }))));
    return;
  }
  e.respondWith(fetch(r).then(res => { if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(r, copy)); } return res; })
    .catch(() => caches.match(r, { ignoreSearch: r.mode === "navigate" }).then(hit => hit || caches.match("index.html"))));
});
