// sw.js — SHO-fy service worker: offline app shell, network-first for API.

const VERSION = 'nagham-v11';
const SHELL = [
  './',
  './index.html',
  './styles.css',
  './styles-extra.css',
  './styles-v2.css',
  './manifest.webmanifest',
  './app.js',
  './icons/favicon.ico',
  './icons/favicon-32.png',
  './icons/logo-mark.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './js/core.js',
  './js/catalog.js',
  './js/audius.js',
  './js/store.js',
  './js/player.js',
  './js/soundcloud.js',
  './js/soundcloud-api.js',
  './js/itunes.js',
  './js/radio.js',
  './js/archive.js',
  './js/youtube.js',
  './js/youtube-search.js',
  './js/youtube-stream.js',
  './js/icons.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(VERSION)
      .then((cache) => cache.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== VERSION).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // Network-first for everything same-origin; fall back to cache when offline.
  event.respondWith(
    fetch(req)
      .then((res) => {
        const copy = res.clone();
        if (req.mode === 'navigate') {
          caches.open(VERSION).then((cache) => cache.put('./index.html', copy));
        } else if (res.ok) {
          caches.open(VERSION).then((cache) => cache.put(req, copy));
        }
        return res;
      })
      .catch(() =>
        caches.match(req).then((hit) => hit || caches.match('./index.html'))
      )
  );
});
