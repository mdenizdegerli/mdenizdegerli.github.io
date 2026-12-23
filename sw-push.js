// Astroia web push servis çalışanı (G-0340). Yalnız `webPush` bayrağı açıkken ve kullanıcı bildirimi AÇ dediğinde kaydedilir
// (src/features/bildirimler/webPush.ts). Önbellek/çevrimdışı işi YAPMAZ: yalnız push ve bildirime dokunma.
// Yük (sunucu mantik.ts yukOlustur): { baslik, govde, url, etiket }. Yol yalnız uygulama içi ("/..." ) olabilir.
'use strict';

self.addEventListener('install', () => { self.skipWaiting(); });
self.addEventListener('activate', (olay) => { olay.waitUntil(self.clients.claim()); });

function guvenliYol(yol) {
  return typeof yol === 'string' && /^\/(?!\/)[\w\-./]{0,100}(?:\?[\w=&\-]{0,60})?$/.test(yol) ? yol : '/';
}

self.addEventListener('push', (olay) => {
  let veri = {};
  try { veri = olay.data ? olay.data.json() : {}; } catch (e) { veri = {}; }
  const baslik = typeof veri.baslik === 'string' && veri.baslik ? veri.baslik.slice(0, 80) : 'Astroia';
  const govde = typeof veri.govde === 'string' ? veri.govde.slice(0, 160) : '';
  olay.waitUntil(self.registration.showNotification(baslik, {
    body: govde,
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    tag: typeof veri.etiket === 'string' ? veri.etiket.slice(0, 32) : 'astroia',
    data: { url: guvenliYol(veri.url) },
  }));
});

self.addEventListener('notificationclick', (olay) => {
  olay.notification.close();
  const hedef = new URL(guvenliYol(olay.notification.data && olay.notification.data.url), self.location.origin).href;
  olay.waitUntil((async () => {
    const pencereler = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const p of pencereler) {
      if (new URL(p.url).origin !== self.location.origin) continue;
      try { await p.focus(); if ('navigate' in p) await p.navigate(hedef); return; } catch (e) { /* sıradakini dene */ }
    }
    await self.clients.openWindow(hedef);
  })());
});
