/*
 * Quorum service worker — hand-written, versioned, no build plugin.
 *
 * Update strategy:
 *   - Does NOT call skipWaiting() automatically inside `install` so a newly
 *     deployed app waits politely until the user taps "Update now" (which posts
 *     `{ type: "SKIP_WAITING" }`). This prevents silently wiping unsaved input.
 *
 * What it caches:
 *   - The offline fallback page and the app manifest / icons (precache).
 *   - Static build assets that the app has already loaded (cache-first).
 *   - HTML pages that have been visited (network-first, falling back to cache).
 *
 * What it never caches:
 *   - Anything that isn't a same-origin GET request. Server Actions, /api/* and
 *     /auth/* always go straight to the network (including /api/version).
 *   - Cross-origin requests such as map tiles, weather or routing services.
 *     Map tiles are never bulk-prefetched or stored for offline use.
 *
 * Today's plan itself is saved separately in IndexedDB by the app (see
 * src/lib/offline/snapshot.ts) and is scoped to the signed-in traveller.
 */

const VERSION = "quorum-v1.0.0";
const PRECACHE = `${VERSION}-precache`;
const PAGES = `${VERSION}-pages`;
const ASSETS = `${VERSION}-assets`;
const OFFLINE_URL = "/offline";

const PRECACHE_URLS = [
  OFFLINE_URL,
  "/manifest.webmanifest",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/icon-maskable-512.png",
  "/icons/apple-touch-icon.png",
  "/icons/icon.svg",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(PRECACHE);
      await Promise.allSettled(
        PRECACHE_URLS.map((url) => cache.add(new Request(url, { cache: "reload" }))),
      );
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keep = new Set([PRECACHE, PAGES, ASSETS]);
      const keys = await caches.keys();
      await Promise.all(keys.filter((key) => !keep.has(key)).map((key) => caches.delete(key)));
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }
  // Cross-origin (map tiles, fonts from other hosts, third-party APIs): leave alone.
  if (url.origin !== self.location.origin) return;
  // Never intercept API routes, auth callbacks, assetlinks, or Next.js dev HMR.
  if (
    url.pathname.startsWith("/api/") ||
    url.pathname.startsWith("/auth/") ||
    url.pathname.startsWith("/.well-known/") ||
    url.pathname.startsWith("/_next/webpack-hmr")
  ) {
    return;
  }
  // Next.js RSC payload fetches: let the app's own offline handling take over.
  if (url.searchParams.has("_rsc")) return;

  // 1. Navigations: network-first with a cached copy, else the offline page.
  if (request.mode === "navigate") {
    event.respondWith(handleNavigation(request, url));
    return;
  }

  // 2. Hashed static assets and icons: cache-first.
  const isStatic =
    url.pathname.startsWith("/_next/static/") ||
    url.pathname.startsWith("/icons/") ||
    url.pathname === "/manifest.webmanifest" ||
    /\.(?:js|css|woff2?|ttf|otf|png|jpe?g|webp|svg|ico)$/i.test(url.pathname);
  if (isStatic) {
    event.respondWith(cacheFirst(request, ASSETS));
    return;
  }

  // 3. Everything else same-origin: try the network, fall back to any cached copy.
  event.respondWith(networkFirst(request, ASSETS));
});

async function handleNavigation(request, url) {
  const cache = await caches.open(PAGES);
  try {
    const response = await fetch(request);
    if (response && response.ok && response.type === "basic") {
      // Only cache clean, authenticated-less HTML pages — never cache redirects to login.
      const finalUrl = new URL(response.url);
      if (!finalUrl.pathname.startsWith("/auth/")) {
        const copy = response.clone();
        cache.put(url.pathname + url.search, copy).catch(() => {});
      }
    }
    return response;
  } catch {
    const cached = (await cache.match(url.pathname + url.search)) || (await cache.match(url.pathname));
    if (cached) return cached;
    const precache = await caches.open(PRECACHE);
    const offline = await precache.match(OFFLINE_URL);
    if (offline) return offline;
    return new Response(
      "<!doctype html><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><title>Offline — Quorum</title><body style='font-family:system-ui;padding:2rem;background:#17171d;color:#f7f7fb'><h1>You’re offline</h1><p>Reconnect to load this page. If you saved today’s plan, open the Today tab from a page you’ve already visited.</p></body>",
      { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } },
    );
  }
}

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  if (cached) return cached;
  try {
    const response = await fetch(request);
    if (response && response.ok && response.type === "basic") {
      cache.put(request, response.clone()).catch(() => {});
    }
    return response;
  } catch (err) {
    const fallback = await cache.match(request, { ignoreSearch: true });
    if (fallback) return fallback;
    throw err;
  }
}

async function networkFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  try {
    const response = await fetch(request);
    if (response && response.ok && response.type === "basic") {
      cache.put(request, response.clone()).catch(() => {});
    }
    return response;
  } catch (err) {
    const cached = await cache.match(request);
    if (cached) return cached;
    throw err;
  }
}
