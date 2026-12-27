// Astroia çevrimdışı kabuk (G-0920). sw-push.js bunu importScripts ile yükler (kapsam başına tek servis çalışanı olur).
// Yalnız aynı kökten gelen uygulama dosyaları saklanır; Supabase ve öteki dış istekler ile version.json HİÇ tutulmaz.
// - Sayfa (gezinme): önce ağ, ağ yoksa son index.html.
// - Özetli dosyalar (/_expo/static, /assets): önce önbellek. Eski yayının silinmiş parçasına sunucu index.html döndürür:
//   HTML asla saklanmaz, 404 olarak verilir (uygulama "yeniden dene" diyebilsin, beyaz ekranda kalmasın).
'use strict';

const ON_EK = 'astroia-kabuk-';
const KASA = ON_EK + 'v1';
const EN_COK = 600; // eski yayınların dosyaları birikmesin: en eskiler atılır (yayın başına ~90 betik; yazı tipi ve simgeler düşmesin)
const SAYFA = '/';

const ozetli = (yol) => yol.startsWith('/_expo/static/') || yol.startsWith('/assets/');
const atlanir = (yol) => yol === '/version.json' || yol.startsWith('/sw-');
const htmlMi = (yanit) => /text\/html/i.test(yanit.headers.get('content-type') || '');

async function sakla(anahtar, yanit) {
  try {
    const kasa = await caches.open(KASA);
    await kasa.put(anahtar, yanit);
    const hepsi = await kasa.keys();
    const fazla = hepsi.length - EN_COK;
    if (fazla > 0) await Promise.all(hepsi.filter((i) => new URL(i.url).pathname !== SAYFA).slice(0, fazla).map((i) => kasa.delete(i)));
    return true;
  } catch (e) { return false; /* depolama dolu ya da kapalı: ağdan çalışmaya devam */ }
}

/** Yoksa indirip saklar. */
async function tamamla(yol) {
  try {
    const kasa = await caches.open(KASA);
    if (await kasa.match(yol)) return true;
    const yanit = await fetch(yol);
    if (!yanit.ok || htmlMi(yanit)) return false;
    return await sakla(yol, yanit);
  } catch (e) { return false; }
}

/** Yeni index.html, ilk betikleri de saklanabildiyse yazılır: yarım yayın çevrimdışında boş ekran vermesin. */
async function sayfaSakla(yanit) {
  const metin = await yanit.clone().text();
  const betikler = (metin.match(/src="\/_expo\/static\/[^"<>]{1,200}"/g) || []).map((m) => m.slice(5, -1));
  if (betikler.length === 0) return; // betiksiz HTML (bakım, ağ geçidi giriş sayfası) uygulama kabuğu değildir
  const tamam = await Promise.all(betikler.map(tamamla));
  if (tamam.every(Boolean)) await sakla(SAYFA, yanit);
}

/** Yalnız güncel kasada arar: eski sürümün dosyaları geri gelmesin. */
async function kasadan(istek) {
  try { return await (await caches.open(KASA)).match(istek); } catch (e) { return undefined; }
}

self.addEventListener('activate', (olay) => {
  olay.waitUntil((async () => {
    const adlar = await caches.keys();
    await Promise.all(adlar.filter((a) => a.startsWith(ON_EK) && a !== KASA).map((a) => caches.delete(a)));
  })());
});

self.addEventListener('fetch', (olay) => {
  const istek = olay.request;
  if (istek.method !== 'GET' || istek.headers.has('range')) return;
  const adres = new URL(istek.url);
  if (adres.origin !== self.location.origin || atlanir(adres.pathname)) return;

  if (istek.mode === 'navigate') {
    olay.respondWith((async () => {
      try {
        const yanit = await fetch(istek);
        if (yanit.ok && htmlMi(yanit)) olay.waitUntil(sayfaSakla(yanit.clone()));
        return yanit;
      } catch (e) {
        const eski = await kasadan(SAYFA);
        if (eski) return eski;
        throw e;
      }
    })());
    return;
  }

  olay.respondWith((async () => {
    const sabit = ozetli(adres.pathname);
    if (sabit) {
      const eski = await kasadan(istek);
      if (eski) return eski;
    }
    try {
      const yanit = await fetch(istek);
      if (sabit && yanit.ok && htmlMi(yanit)) return new Response('', { status: 404 });
      if (yanit.status === 200 && !htmlMi(yanit)) olay.waitUntil(sakla(istek, yanit.clone()));
      return yanit;
    } catch (e) {
      const eski = await kasadan(istek);
      if (eski) return eski;
      throw e;
    }
  })());
});

// Gezilmemiş sekmeler de çevrimdışı açılsın (G-0958): derlemenin yazdığı listedeki parçalar, tek tek (bağlantıyı
// doldurmadan) indirilir. Öteki diller, görsel ve video inmez; veri tasarrufunda yalnız Bugün.
async function onYukle(dil, tasarruf) {
  try {
    const yanit = await fetch('/parcalar.json', { cache: 'no-store' });
    if (!yanit.ok || htmlMi(yanit)) return;
    const liste = await yanit.json();
    const yollar = [].concat(liste.bugun, tasarruf ? [] : [liste.temel, liste.dil && Object.prototype.hasOwnProperty.call(liste.dil, dil) ? liste.dil[dil] : []].flat());
    for (const yol of yollar) {
      if (typeof yol === 'string' && yol.length < 300 && yol.startsWith('/_expo/static/')) await tamamla(yol);
    }
  } catch (e) { /* çevrimdışı ya da bozuk liste: gezildikçe saklanır */ }
}

// İlk ziyarette sayfa dosyaları servis çalışanı devralmadan iner: sayfa listesini gönderir, eksikler tamamlanır.
self.addEventListener('message', (olay) => {
  const veri = olay.data;
  if (veri && veri.tur === 'onyukle') { olay.waitUntil(onYukle(veri.dil, veri.tasarruf === true)); return; }
  if (!veri || veri.tur !== 'sakla' || !Array.isArray(veri.yollar)) return;
  const yollar = veri.yollar
    .filter((y) => typeof y === 'string' && y.length < 300 && y.startsWith('/') && !y.startsWith('//') && !atlanir(y))
    .slice(0, EN_COK);
  olay.waitUntil((async () => {
    await Promise.all(yollar.map(tamamla));
    try {
      const yanit = await fetch(SAYFA);
      if (yanit.ok && htmlMi(yanit)) await sayfaSakla(yanit);
    } catch (e) { /* çevrimdışı */ }
  })());
});
