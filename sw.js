// Guarda la app en el teléfono para que abra sin internet. Subir VERSION con cada cambio.
const VERSION = 'descarga-1';
const BASE = ['./', 'index.html', 'parser.js', 'manifest.json', 'icono.svg', 'icono.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(VERSION).then(async c => {
  await c.addAll(BASE);
  await c.add('jsqr.js').catch(() => {}); // opcional: solo hace falta en iPhone
  self.skipWaiting();
})));
self.addEventListener('activate', e => e.waitUntil(caches.keys()
  .then(k => Promise.all(k.filter(x => x.startsWith('descarga-') && x !== VERSION).map(x => caches.delete(x))))
  .then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(r => r || fetch(e.request)));
});
