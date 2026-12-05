// Service worker: app funciona sem internet e guarda os pedaços de mapa já vistos
const APP = 'redes-app-v10';
const TILES = 'redes-tiles-v2';
const SHELL = ['./', './index.html', './app.js', './manifest.webmanifest',
  './vendor/leaflet/leaflet.js', './vendor/leaflet/leaflet.css',
  './icons/icon-192.png', './icons/icon-512.png'];
const TILE_HOSTS = ['tile.openstreetmap.org', 'server.arcgisonline.com'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(APP).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(
    keys.filter(k => k !== APP && k !== TILES).map(k => caches.delete(k))
  )).then(() => self.clients.claim()));
});
let puts = 0;
async function trimTiles() {
  const c = await caches.open(TILES);
  const keys = await c.keys();
  if (keys.length > 4000) for (const k of keys.slice(0, keys.length - 3500)) await c.delete(k);
}
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (TILE_HOSTS.includes(url.hostname) && req.mode === 'cors') return; // imagem para impressão: vai direto à internet
  if (TILE_HOSTS.includes(url.hostname)) {
    e.respondWith(caches.open(TILES).then(async c => {
      const hit = await c.match(req);
      // mostra o pedaço guardado na hora e busca a versão nova por trás (nomes de rua corrigidos aparecem na próxima vez)
      const net = fetch(req).then(res => { if (res.ok || res.type === 'opaque') { c.put(req, res.clone()); if (++puts % 200 === 0) trimTiles(); } return res; }).catch(() => null);
      if (hit) { e.waitUntil(net); return hit; }
      return (await net) || Response.error();
    }));
    return;
  }
  if (url.origin === self.location.origin) {
    // busca a versão nova na internet; sem internet usa a cópia guardada
    e.respondWith(caches.open(APP).then(async c => {
      try { const res = await fetch(req, {cache: 'no-cache'}); if (res.ok) c.put(req, res.clone()); return res; }
      catch (err) { return (await c.match(req, {ignoreSearch: true})) || c.match('./index.html'); }
    }));
  }
});
