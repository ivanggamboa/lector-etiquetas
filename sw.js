// Guarda la app en el teléfono para que abra sin internet. Subir VERSION con cada cambio.
// Las cachés "tarjetas" y "compartidos" tienen datos del usuario: no se borran al actualizar.
const VERSION = 'descarga-2';
const BASE = ['./', 'index.html', 'parser.js', 'manifest.json', 'icono.svg', 'icono.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(VERSION).then(async c => {
  await c.addAll(BASE.map(u => new Request(u, { cache: 'reload' })));
  await c.add('jsqr.js').catch(() => {}); // opcional: solo hace falta en iPhone
  self.skipWaiting();
})));
self.addEventListener('activate', e => e.waitUntil(caches.keys()
  .then(k => Promise.all(k.filter(x => x.startsWith('descarga-') && x !== VERSION).map(x => caches.delete(x))))
  .then(() => self.clients.claim())));

// PDF recibidos desde "Compartir" de WhatsApp u otra app: se guardan y la página los carga al abrir.
async function recibir(request) {
  const archivos = (await request.formData()).getAll('pdf');
  const c = await caches.open('compartidos');
  let i = 0;
  for (const a of archivos) await c.put(`compartido/${Date.now()}-${i++}`, new Response(a, { headers: { 'x-nombre': encodeURIComponent(a.name || 'PDF') } }));
  return Response.redirect('./?compartido=1', 303);
}
self.addEventListener('fetch', e => {
  if (e.request.method === 'POST' && new URL(e.request.url).pathname.endsWith('/compartir')) return e.respondWith(recibir(e.request));
  if (e.request.method !== 'GET') return;
  e.respondWith(caches.open(VERSION).then(c => c.match(e.request, { ignoreSearch: true })).then(r => r || fetch(e.request)));
});
