// DuoCanvas オフライン用 Service Worker
// 一度開けば、通信なしでも起動・AI 選択まで使えるように、アプリ一式を端末に保存する
const CACHE = 'duocanvas-v1';
const BIG = /\.(tflite|task|wasm)$/;

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    const r = await fetch('./precache.json', { cache: 'no-store' });
    const { files, version } = await r.json();
    // 小さいファイル（画面・プログラム）は先に確実に保存
    await c.addAll(['./', ...files.filter(f => !BIG.test(f)).map(f => './' + f)]);
    await c.put('./__version', new Response(String(version)));
    self.skipWaiting();
    // 大きいモデルは裏で保存（失敗しても使うときに取りに行く）
    Promise.all(files.filter(f => BIG.test(f)).map(f => c.add('./' + f).catch(() => {})));
  })());
});
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  // ページ本体は「ネット優先・だめならキャッシュ」、それ以外は「キャッシュ優先」
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).then(r => { const cp = r.clone(); caches.open(CACHE).then(c => c.put('./', cp)); return r; }).catch(() => caches.match('./')));
    return;
  }
  e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(r => {
    if (r.ok) { const cp = r.clone(); caches.open(CACHE).then(c => c.put(req, cp)); }
    return r;
  })));
});
