// 離線程式：手機裡的版本優先，App 一律立刻開啟，訊號再差也不會卡住。
// 更新靠瀏覽器背景比對 sw.js：內容一變就把整包檔案下載進新倉庫，全部成功才切換，
// 中途失敗就繼續用舊版，不會新舊檔案混在一起。
// CACHE 的版本號由 stamp.py 依檔案內容自動產生（git commit 時自動跑），不要手改。
const CACHE = 'luopan-30b0eb46';
const FILES = ['./', './index.html', './manifest.json', './icon-192.png', './icon-512.png', './lunar.js', './almanac.js', './sun.js', './floor.js'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE)
    .then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('luopan-') && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    const hit = await c.match(e.request, { ignoreSearch: true });
    if (hit) return hit;
    if (e.request.mode === 'navigate') {
      const page = await c.match('./');
      if (page) return page;
    }
    return fetch(e.request);
  })());
});
// 說明頁的「離線狀態」用：回報版本與缺了哪些檔案
self.addEventListener('message', e => {
  if (!e.data || e.data.type !== 'status' || !e.ports[0]) return;
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    const missing = [];
    for (const f of FILES) if (!(await c.match(f))) missing.push(f);
    e.ports[0].postMessage({ version: CACHE.slice(7), total: FILES.length, missing });
  })());
});
