/* FoodGrid service worker: keeps the staff POS app shell available offline.
 * API data and queued orders are handled in the page (src/lib/offline), not here. */
const STATIC = "fg-static-v1";
const PAGES = "fg-pages-v1";
const IMAGES = "fg-images-v1";
const KEEP = [STATIC, PAGES, IMAGES];

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(names.filter((n) => n.startsWith("fg-") && !KEEP.includes(n)).map((n) => caches.delete(n)));
      await self.clients.claim();
    })()
  );
});

// Cache a page and the hashed Next.js assets it references, so it renders offline even if never opened before.
async function cachePage(url) {
  try {
    const res = await fetch(url, { credentials: "same-origin" });
    if (!res.ok) return;
    const html = await res.clone().text();
    const pages = await caches.open(PAGES);
    await pages.put(url, res);
    const assets = new Set(html.match(/\/_next\/static\/[^"'\\\s)]+/g) || []);
    const statics = await caches.open(STATIC);
    await Promise.all(
      [...assets].map(async (a) => {
        if (await statics.match(a)) return;
        try {
          const r = await fetch(a);
          if (r.ok) await statics.put(a, r);
        } catch (e) {}
      })
    );
  } catch (e) {}
}

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "warm") {
    event.waitUntil(Promise.all((event.data.urls || []).map(cachePage)));
  }
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  // Hashed build assets never change: cache first.
  if (url.origin === self.location.origin && url.pathname.startsWith("/_next/static/")) {
    event.respondWith(
      caches.open(STATIC).then(async (cache) => {
        const hit = await cache.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (res.ok) cache.put(req, res.clone());
        return res;
      })
    );
    return;
  }

  // Page loads: network first, fall back to the last copy of that page.
  if (req.mode === "navigate" && url.origin === self.location.origin) {
    event.respondWith(
      (async () => {
        const pages = await caches.open(PAGES);
        try {
          const res = await Promise.race([
            fetch(req),
            new Promise((_, rej) => setTimeout(() => rej(new Error("slow")), 4000)),
          ]);
          if (res.ok) pages.put(url.pathname, res.clone());
          return res;
        } catch (e) {
          const hit = (await pages.match(url.pathname)) || (await pages.match(req));
          if (hit) return hit;
          return new Response("You are offline and this page has not been saved on this device yet.", {
            status: 503,
            headers: { "content-type": "text/plain" },
          });
        }
      })()
    );
    return;
  }

  // Menu photos and other images: show the last copy while refreshing in the background.
  if (req.destination === "image") {
    event.respondWith(
      caches.open(IMAGES).then(async (cache) => {
        const hit = await cache.match(req);
        const refresh = fetch(req)
          .then((res) => {
            if (res.ok || res.type === "opaque") cache.put(req, res.clone());
            return res;
          })
          .catch(() => hit);
        return hit || refresh;
      })
    );
  }
});
