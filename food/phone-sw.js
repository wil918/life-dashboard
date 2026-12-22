// Keeps the phone page's files on the phone, so it opens without the Mac.
// server.py puts the file list and a version made from their contents in place of the two
// names below: any change to a file is a new worker, which fetches the whole set at once.
const FILES = __FILES__;
const CACHE = "food-phone-__VERSION__";

self.addEventListener("install", (e) => e.waitUntil(
  caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: "reload" })))).then(() => self.skipWaiting())));
self.addEventListener("activate", (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith("food-phone-") && k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin) return;
  const path = e.request.mode === "navigate" ? "/food/phone.html" : u.pathname;
  // the plan and the log (/api/) are the page's own business
  if (FILES.includes(path)) e.respondWith(caches.open(CACHE).then((c) => c.match(path)).then((r) => r || fetch(e.request)));
});
