'use strict';
const base = self.registration.scope;
const prefisso = 'cartoncini-browser:' + base + ':';
const archivio = prefisso + 'v3-pelle-3';
const url = nome => new URL(nome, base).href;
const file = ['index.html','mobile.js','segnale.js','rtc.js','qrcode.js','ui.css','telefono.css','hotspot.css','Atkinson-Regular.ttf','Atkinson-Bold.ttf'].map(url);
self.addEventListener('install', e => e.waitUntil((async () => {
    const cache = await caches.open(archivio);
    await cache.addAll(file.map(u => new Request(u, {cache:'reload'})));
    await self.skipWaiting();
})()));
self.addEventListener('activate', e => e.waitUntil((async () => {
    for (const nome of await caches.keys()) if (nome.startsWith(prefisso) && nome !== archivio) await caches.delete(nome);
    await self.clients.claim();
})()));
self.addEventListener('fetch', e => {
    if (e.request.method !== 'GET') return;
    const u = new URL(e.request.url);
    u.hash = '';
    const chiave = (u.href === base || u.href === url('index.html')) ? file[0] : u.href;
    if (file.includes(chiave)) e.respondWith(caches.open(archivio).then(async c => (await c.match(chiave)) || Response.error()));
});
