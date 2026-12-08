/* SayText service worker — 앱 껍데기만 캐시. 외부 CDN/API는 건드리지 않음. */
const VERSION = '44';
const CACHE = 'saytext-shell-v' + VERSION;
const PREFIX = 'saytext-shell-';
const SHELL = [
  './',
  './index.html',
  './styles.css?v=' + VERSION,
  './app.js?v=' + VERSION,
  './manifest.webmanifest',
  './icon-192.png',
  './icon-512.png',
  './icon-180.png',
  './icon-maskable-512.png'
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE).then((c) =>
      /* 한 파일이 없어도 나머지는 캐시한다 (addAll은 하나만 실패해도 전부 버린다). */
      Promise.all(SHELL.map((u) => c.add(new Request(u, { cache: 'reload' })).catch(() => {})))
    ).catch(() => {}).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    /* 앱 껍데기 캐시만 정리한다. 모델·음성 캐시(saytext-supertonic3-v1, saytext-audio-v1)는 지우지 않는다. */
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k.indexOf(PREFIX) === 0 && k !== CACHE).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  let url;
  try { url = new URL(req.url); } catch (err) { return; }
  // 외부 도메인(CDN, API, 중계 서버, 모델 파일)은 서비스 워커가 가로채지 않는다.
  if (url.origin !== self.location.origin) return;
  // 기기 안 음성 캐시 키로만 쓰는 가상 주소는 네트워크로 나가지 않는다.
  if (url.pathname.indexOf('/__saytext_audio/') >= 0) return;

  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req, { cache: 'no-store' })
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put('./index.html', copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match('./index.html').then((r) => r || caches.match('./')))
    );
    return;
  }

  e.respondWith(
    caches.match(req).then((cached) => {
      if (cached) {
        /* 캐시본을 바로 주고, 뒤에서 최신본으로 조용히 갱신한다. */
        fetch(req).then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
          }
        }).catch(() => {});
        return cached;
      }
      return fetch(req).then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
        }
        return res;
      });
    })
  );
});
