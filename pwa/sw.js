// Service worker: keeps the app itself available offline. Data is handled by db.js.
// Pages and scripts are always fetched from the network first, so uploading a new version
// is enough; nothing here needs a version bump unless the file list changes.
const CACHE = "yahdav-4";
const CODE = ["./", "config.js", "migrate-local.js", "db.js", "pwa.js", "pwa.css", "manifest.webmanifest"];
const STATIC = ["fonts/heebo-hebrew-wght-normal.woff2", "fonts/heebo-latin-wght-normal.woff2", "icons/icon-192.png", "icons/icon-512.png", "icons/apple-touch-icon.png", "icons/icon.svg", "sketch/etzion.webp", "sketch/chuppah.webp",
  "sketch/be-bar.webp", "sketch/be-bg.webp", "sketch/be-bride.webp", "sketch/be-chair0.webp", "sketch/be-chair1.webp", "sketch/be-chair2.webp", "sketch/be-chair3.webp", "sketch/be-chairg0.webp", "sketch/be-chairg1.webp", "sketch/be-chairg2.webp", "sketch/be-chairg3.webp", "sketch/be-chuppah.webp", "sketch/be-ketubah.webp", "sketch/be-kitchen.webp", "sketch/be-mech.webp", "sketch/be-place.webp", "sketch/be-plant.webp", "sketch/be-round-e.webp", "sketch/be-round-k.webp", "sketch/be-round-m.webp", "sketch/be-round-r.webp", "sketch/be-round-w.webp", "sketch/be-stage.webp", "sketch/be-station.webp", "sketch/be-table-e.webp", "sketch/be-table-k.webp", "sketch/be-table-m.webp", "sketch/be-table-r.webp", "sketch/be-table-w.webp"];
const abs = p => new URL(p, self.registration.scope).href;

self.addEventListener("install", e => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then(c => c.addAll([...CODE, ...STATIC].map(p => new Request(abs(p), { cache: "reload" })))));
});
self.addEventListener("activate", e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith("yahdav-") && k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));

// Fetches the current version into the cache; "changed" tells whether it differs from the cached one.
async function refresh(url) {
  const res = await fetch(url, { cache: "no-cache" });
  if (!res.ok || res.redirected) return { res, changed: false };
  const c = await caches.open(CACHE), old = await c.match(url);
  const changed = !!old && (await old.text()) !== (await res.clone().text());
  await c.put(url, res.clone());
  return { res, changed };
}
const announce = async () => (await self.clients.matchAll()).forEach(c => c.postMessage("updated"));

async function networkFirst(e, url) {
  const cached = await caches.match(url), net = refresh(url);
  if (!cached) return (await net).res;
  let late = false;
  e.waitUntil(net.then(r => { if (late && r.changed) return announce() }, () => {}));
  const fresh = net.then(r => r.res.ok ? r.res : null, () => null);
  const res = await Promise.race([fresh, new Promise(r => setTimeout(r, 3000, null))]);
  if (res) return res;
  late = true;
  return cached;
}

self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  url.search = url.hash = "";
  const href = url.href === abs("index.html") ? abs("./") : url.href;
  if (CODE.some(p => abs(p) === href)) e.respondWith(networkFirst(e, href));
  else if (STATIC.some(p => abs(p) === href)) e.respondWith(caches.match(href).then(r => r || fetch(e.request)));
});

self.addEventListener("message", e => {
  if (e.data !== "check") return;
  e.waitUntil(Promise.all(CODE.map(p => refresh(abs(p)))).then(rs => { if (rs.some(r => r.changed)) return announce() }, () => {}));
});
