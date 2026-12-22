// Service Worker para Academia de Natación (PWA instalable segura)
// Política: NUNCA cachea respuestas de Supabase, Server Actions ni páginas autenticadas.
// Solo cachea activos estáticos inmutables y la página /offline para respaldo sin conexión.

const CACHE_NAME = "academia-natacion-static-v1";
const OFFLINE_URL = "/offline";
const PRECACHE_ASSETS = [
  OFFLINE_URL,
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/icon-maskable-512.png",
  "/icons/apple-touch-icon.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;

  // Never intercept non-GET requests (Server Actions, auth POSTs, mutations)
  if (req.method !== "GET") return;

  const url = new URL(req.url);

  // Never intercept cross-origin requests (Supabase API, external hosts)
  if (url.origin !== self.location.origin) return;

  // Never cache API endpoints or auth callbacks
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/auth/")) {
    return;
  }

  // Navigation requests: always network-first, fall back to /offline if network fails
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req).catch(async () => {
        const cachedOffline = await caches.match(OFFLINE_URL);
        return (
          cachedOffline ||
          new Response(
            "<!doctype html><html lang='es'><meta charset='utf-8'><title>Sin conexión</title><body style='font-family:sans-serif;text-align:center;padding:40px'><h2>Sin conexión a internet</h2><p>Verifica tu red y vuelve a intentarlo.</p></body></html>",
            { headers: { "Content-Type": "text/html; charset=utf-8" } }
          )
        );
      })
    );
    return;
  }

  // Cache-first ONLY for immutable Next static chunks and app icons
  if (
    url.pathname.startsWith("/_next/static/") ||
    url.pathname.startsWith("/icons/")
  ) {
    event.respondWith(
      caches.match(req).then((cached) => {
        if (cached) return cached;
        return fetch(req).then((res) => {
          if (res && res.status === 200 && res.type === "basic") {
            const copy = res.clone();
            void caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
          }
          return res;
        });
      })
    );
  }
});
