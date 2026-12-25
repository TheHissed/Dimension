// Stores the app's own files on the device so that it opens with no connection. Change VERSION with every update.
const VERSION = 'spending-11';
const FILES = ['./', 'index.html', 'local.js', 'parse.js', 'reader.js', 'logos.js', 'icons.js', 'app.js', 'pdf.min.js', 'pdf.worker.min.js', 'manifest.webmanifest', 'icon-180.png', 'icon-512.png'];
self.addEventListener('install', (e) => e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES.map((f) => new Request(f, {cache: 'reload'})))).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('spending-') && k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => { if (e.request.method === 'GET') e.respondWith(caches.match(e.request, {ignoreSearch: true}).then((r) => r || fetch(e.request))); });
