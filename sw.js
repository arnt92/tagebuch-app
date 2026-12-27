/* Macht die App offline nutzbar: sofort aus dem Zwischenspeicher, im Hintergrund aktualisieren. */
'use strict';
const CACHE = 'symptomtagebuch-1';
const OCR = 'symptomtagebuch-ocr-1'; // große, unveränderliche Dateien der Texterkennung, erst bei Bedarf geladen
const FILES = ['./', 'style.css', 'core.js', 'app.js', 'manifest.webmanifest', 'icon-180.png', 'icon-512.png'];
self.addEventListener('install', e => e.waitUntil(
  caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('symptomtagebuch-') && k !== CACHE && k !== OCR).map(k => caches.delete(k))))
    .then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.includes('/ocr/')) {
    e.respondWith(caches.open(OCR).then(async cache => {
      const hit = await cache.match(e.request);
      if (hit) return hit;
      const r = await fetch(e.request);
      if (r.ok) await cache.put(e.request, r.clone()).catch(() => {}); // voller Speicher darf nicht stören
      return r;
    }));
    return;
  }
  e.respondWith(caches.open(CACHE).then(async cache => {
    const key = e.request.mode === 'navigate' ? './' : e.request;
    const hit = await cache.match(key);
    const fresh = fetch(e.request, { cache: 'no-cache' }).then(async r => { if (r.ok) await cache.put(key, r.clone()); return r; });
    if (!hit) return fresh;
    e.waitUntil(fresh.catch(() => {}));
    return hit;
  }));
});
