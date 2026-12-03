// 静的アセットのみをオフラインキャッシュする。バックエンドAPIは持たないため素通し対象はない。

// js/app.jsのAPP_VERSIONと必ず同じ番号にする(「その他の設定」のバージョン表示で比べる)
const CACHE_NAME = 'training-menu-v86';
// index.htmlで読み込むローカルファイルはすべてここに入れること（漏れるとオフライン起動に失敗する）。
// 動画(media/)は容量が大きくRangeリクエストとも相性が悪いため対象外。
const ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './css/style.css',
  './assets/stamp-record.svg',
  './js/exercises-data.js',
  './js/knowledge-data.js',
  './js/rules.js',
  './js/menu-generator.js',
  './js/storage.js',
  './js/workout-log.js',
  './js/patch-notes.js',
  './js/help-videos.js',
  './js/help-data.js',
  './js/ui.js',
  './js/session-timer.js',
  './js/hold-timer.js',
  './js/cardio-timer.js',
  './js/rest-timer.js',
  './js/sync.js',
  './js/push.js',
  './js/app.js',
  // 使い方の動画の静止画(tools/help-shots/record.mjsで録画。動画を増やした・名前を変えた時はここも直す)。
  // 動画(help-img/*.mp4、合計6MBほど)は大きいので入れない(見た時だけ読み込む。電波が無い時は静止画だけ出る)
  './help-img/promo.webp', // 紹介動画（promo.mp4）の再生前の静止画
  './help-img/flow-plan.webp',
  './help-img/flow-start.webp',
  './help-img/flow-done.webp',
  './help-img/flow-finish.webp',
  './help-img/flow-record.webp',
  './help-img/home.webp',
  './help-img/weekly.webp',
  './help-img/weekly-sheet.webp',
  './help-img/record.webp',
  './help-img/graph.webp',
  './help-img/knowledge.webp',
  './help-img/setup.webp',
  './help-img/custom.webp',
  './help-img/menu.webp',
  './help-img/menu-list.webp',
  './help-img/log.webp',
  './help-img/log-hold.webp',
  './help-img/log-cardio.webp',
  './icons/icon-192.png',
  './icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS)));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    // 古い版のこのアプリのキャッシュだけ消す(同じドメイン(github.io)の他のアプリのキャッシュは消さない。2026-10-08 Codexレビュー指摘)
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('training-menu-') && k !== CACHE_NAME).map((k) => caches.delete(k))))
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  // 使い方の動画(help-img/*.mp4)は横取りせずブラウザに任せる。動画は一部ずつ読む(206応答)ので保存できず、
  // 保存しても一部分を返せないため(Codexレビュー指摘)。電波が無い時は静止画(poster)だけが出る
  if (new URL(event.request.url).pathname.endsWith('.mp4')) return;

  // ネットワーク優先: オンライン時は常に最新のコードを取得し、取れた分だけキャッシュを更新する。
  // オフライン時のみキャッシュにフォールバックする。
  // cache: 'no-store' が必須: 指定しないとブラウザの通常HTTPキャッシュ(GitHub Pagesの
  // Cache-Control: max-age=600)がそのまま使われてしまい、pushしても最大10分は
  // 古いコードが表示され続けるバグがあった。
  event.respondWith(
    fetch(event.request, { cache: 'no-store' })
      .then((res) => {
        // 404/500等のエラー応答で正常なキャッシュを上書きしない。CDNのスクリプト(supabase)は
        // no-corsで読まれ中身が見えない(opaque)応答になるため、それは従来どおり保存する。
        if (res.ok || res.type === 'opaque') {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(event.request))
  );
});

// ===== 有酸素の目標時間のプッシュ通知（2026-10-07〜、送る側はjs/push.jsとsupabase/functions） =====
// iPhoneは、プッシュを受け取ったのに通知を出さないことが続くと受け取りを止めるため、必ず通知を出す。
self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch (e) { data = {}; }
  event.waitUntil(self.registration.showNotification(data.title || '目標時間になりました', {
    body: data.body || '',
    // 種類ごとのtag(有酸素の目標時間/予定の時刻、2026-10-07〜はサーバーが送る)。同じtagの通知は上書き表示になる
    tag: data.tag || 'cardio-target',
    icon: 'icons/icon-192.png',
  }));
});

// 通知を押したら、開いているCompstackを前に出す(無ければ開く)
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    const client = list.find((c) => c.url.startsWith(self.registration.scope));
    if (client) return client.focus();
    return self.clients.openWindow(new URL('./index.html', self.registration.scope).href);
  }));
});
