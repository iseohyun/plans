/**
 * plans 서비스 워커. 앱 설치(홈 화면에 추가) 조건을 채우고, 통신이 없을 때도 앱이 열리게 화면 파일을 저장해 둔다
 * (WebApp Common GUI 「지도」 「지도 받기(오프라인)」).
 * - 화면(index.html)은 빌드 파일까지 다 받았을 때만 새 판으로 바꾸고, 4초(느린 망 3초) 안에 못 받으면 저장본으로 연다.
 * - 이 사이트의 다른 GET 요청은 「네트워크 먼저, 안 되면 저장본」. 연결이 있으면 늘 새 판을 받으므로 배포하면 바로 새 판이 보이고
 *   「새 판이 있습니다」 알림(WebApp update-notice)이 필요 없다.
 * - 글꼴(Google Fonts)도 통신 없이 보이게 저장한다. 글꼴 파일(fonts.gstatic.com)은 주소마다 내용이 바뀌지 않아 저장본 먼저.
 * - 로그인 · 일정(Firebase)은 건드리지 않는다(일정은 Firestore 기기 사본이 맡는다). 지도 자료(geo 저장소)는 geo-v1이,
 *   거리 지도 그림(OpenStreetMap)은 이용 규칙상 많이 받아 두지 않는다.
 * - 저장본 이름(plans-v1)은 미리 받기(src/services/offline.ts)도 같이 쓴다.
 * - 빌드 파일(/assets/이름-빌드표시-해시)은 판마다 이름이 바뀐다. 새 화면(index.html)을 저장하면 가장 새 빌드 표시 둘만 남기고
 *   옛 빌드 파일을 지운다. 바로 앞 판을 남기는 것은, 옛 화면이 열려 있는 동안 그 판의 파일이 지워지지 않게 하려는 것.
 */
const CACHE = 'plans-v1';
const FONT_CSS = 'https://fonts.googleapis.com';
const FONT_FILES = 'https://fonts.gstatic.com';
/** 빌드 파일 이름의 빌드 표시(YYYYMMDDvN) */
const TAG = /^\/assets\/.+-(\d{8})v(\d+)-[^/]+$/;

/** 저장본에 남은 빌드 파일 가운데 가장 새 빌드 표시 둘의 것만 남긴다 */
async function sweepBuilds() {
  const cc = await caches.open(CACHE);
  const keys = await cc.keys();
  const tagOf = (k) => {
    const m = TAG.exec(new URL(k.url).pathname);
    return m ? Number(m[1]) * 1000 + Number(m[2]) : null;
  };
  const tags = [...new Set(keys.map(tagOf).filter((t) => t !== null))].sort((a, b) => b - a);
  const keep = new Set(tags.slice(0, 2));
  await Promise.all(keys.filter((k) => tagOf(k) !== null && !keep.has(tagOf(k))).map((k) => cc.delete(k)));
}

/** 통신이 붙어 있지만 느릴 때(사람이 몰린 곳) 기다리는 시간. 넘으면 저장해 둔 화면을 연다 */
const PAGE_WAIT = 3000;
const FILES_WAIT = 4000;
const within = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('느림')), ms))]);

/** 새 화면(index.html)이 부르는 빌드 파일을 모두 저장한 뒤에만 새 화면을 저장한다. 그래야 저장본만으로 늘 열린다 */
async function takePage(req) {
  const res = await fetch(req);
  if (!res.ok) return res;
  const cc = await caches.open(CACHE);
  const html = await res.clone().text();
  const files = [...new Set([...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]))];
  await Promise.all(files.map(async (f) => {
    if (await cc.match(f, { ignoreVary: true })) return;
    const got = await fetch(f);
    if (!got.ok) throw new Error(f);
    await cc.put(f, got);
  }));
  await cc.put('/', res.clone());
  await sweepBuilds();
  return res;
}

async function openPage(req, keep) {
  const cc = await caches.open(CACHE);
  const saved = await cc.match('/', { ignoreVary: true });
  const fresh = takePage(req);
  keep(fresh);
  if (!saved) return fresh.catch(() => fetch(req));
  // 저장본이 있으면 새 판은 정한 시간까지만 기다린다. 늦게 온 새 판은 다음에 열 때 쓴다
  return within(fresh, navigator.connection?.effectiveType === '4g' ? FILES_WAIT : PAGE_WAIT).catch(() => saved);
}

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) =>
  e.waitUntil(
    caches
      .keys()
      // 이 앱의 옛 저장본만 지운다(geo-v1 같은 다른 저장본은 그대로)
      .then((ks) => Promise.all(ks.filter((k) => k.startsWith('plans-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  ),
);

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const u = new URL(req.url);
  const own = u.origin === location.origin;
  if (!own && u.origin !== FONT_CSS && u.origin !== FONT_FILES) return;
  // 저장(과 옛 빌드 지우기)이 끝날 때까지 워커가 꺼지지 않게 붙잡는다. 저장에 실패해도(공간 부족 등) 응답은 그대로 돌려준다
  const keep = (p) => e.waitUntil(p.catch(() => {}));
  const store = (res) => {
    if (res.ok || res.type === 'opaque') {
      const copy = res.clone();
      const html = own && (req.mode === 'navigate' || u.pathname === '/' || u.pathname === '/index.html');
      keep(caches.open(CACHE).then((cc) => cc.put(req, copy)).then(() => (html ? sweepBuilds() : undefined)));
    }
    return res;
  };

  if (own && req.mode === 'navigate' && (u.pathname === '/' || u.pathname === '/index.html')) {
    e.respondWith(openPage(req, keep));
    return;
  }
  // 빌드 파일은 이름에 내용 표시가 있어 바뀌지 않으므로 저장본 먼저. 글꼴 목록(CSS)도 화면을 붙잡지 않게 저장본 먼저
  if (!own || TAG.test(u.pathname)) {
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then(store)));
    return;
  }
  e.respondWith(
    fetch(req)
      .then(store)
      .catch(() =>
        caches
          .match(req, { ignoreVary: true })
          // 주소 없는 화면(#home 등)도 모두 같은 index.html이다
          .then((r) => r || (req.mode === 'navigate' ? caches.match('/', { ignoreVary: true }) : undefined))
          .then((r) => r || Response.error()),
      ),
  );
});

// 위치 추적 알림(src/components/rideTrack.ts)을 누르면 열려 있는 화면으로 돌아간다
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then((ws) => (ws[0] ? ws[0].focus() : self.clients.openWindow('/'))));
});
