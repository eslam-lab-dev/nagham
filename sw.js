// sw.js — SHO-fy service worker: offline app shell, network-first for API.

const VERSION = 'nagham-v11';
const SHELL = [
  './',
  './index.html',
  './styles.css',
  './styles-extra.css',
  './styles-v2.css',
  './app.js',
  './js/core.js',
  './js/catalog.js',
  './js/audius.js',
  './js/itunes.js',
  './js/radio.js',
  './js/archive.js',
  './js/store.js',
  './js/player.js',
  './js/soundcloud.js',
  './js/soundcloud-api.js',
  './js/youtube.js',
  './js/youtube-search.js',
  './js/youtube-stream.js',
  './js/icons.js',
  './manifest.webmanifest',
  './icons/favicon.ico',
  './icons/favicon-32.png',
  './icons/logo-mark.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(VERSION)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== VERSION).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Cross-origin requests (Audius API + streams, SoundCloud widget) go straight to the network.
  // They are network-first by definition and never cached here.
  if (url.origin !== self.location.origin) return;

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(VERSION).then((cache) => cache.put('./index.html', copy));
          return res;
        })
        .catch(() =>
          caches.match('./index.html').then((cached) => cached || caches.match('./')),
        ),
    );
    return;
  }

  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;
      return fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(VERSION).then((cache) => cache.put(req, copy));
          }
          return res;
        })
        .catch(() => cached);
    }),
  );
});
