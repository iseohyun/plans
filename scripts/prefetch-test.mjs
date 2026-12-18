/**
 * 지도 미리 받기 · 지도 받기(오프라인) 시험(WebApp Common GUI 「지도」 「미리 받기」 · 「지도 받기 (오프라인)」).
 * 받기 자체는 지도 자료 받기 모듈(scripts/map-test.mjs)이 본다. 여기서는 앱이 정한 것만 본다(지어낸 플랜만).
 * - 플랜 하나의 지도 자료: 세계지도, 일정이 든 나라의 광역 · 들른 광역의 기초 경계, 나라마다 일정 범위 +0.2°의 큰길 칸
 * - 미리 받을 플랜: 오늘부터 30일 안에 일정이 있는 플랜(진행 중 포함, 끝난 플랜 · 날짜 없는 플랜은 뺌)
 * - 자동 받기 기간(출발 7일 전 ~ 끝나는 날)과 받은 기록을 지울 때(끝나는 날 7일 뒤)
 * - 화면 파일 목록: 같은 곳 파일 · 글꼴만, 서비스 워커 · 개발 서버 모듈 · 지도 자료 · 거리 지도 그림 · Firebase는 뺌
 *   node scripts/prefetch-test.mjs
 */
import { build } from 'esbuild';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = await build({
  stdin: {
    contents: "export * from './src/services/mapPrefetch.ts'; export * from './src/services/offline.ts';",
    resolveDir: root,
    loader: 'ts',
  },
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node',
  logLevel: 'error',
});
const dir = mkdtempSync(join(tmpdir(), 'plans-prefetch-test-'));
const file = join(dir, 'prefetch.mjs');
writeFileSync(file, out.outputFiles[0].text);
const m = await import(pathToFileURL(file).href);
rmSync(dir, { recursive: true, force: true });

let pass = 0;
let fail = 0;
const same = (got, want, name) => {
  const a = JSON.stringify(got);
  const b = JSON.stringify(want);
  if (a === b) pass++;
  else {
    fail++;
    console.log(`실패: ${name}\n  받은 값: ${a}\n  바란 값: ${b}`);
  }
};

// ── 지어낸 플랜 ──
let n = 0;
const entry = (date, extra = {}) => ({ id: `e${++n}`, name: '일정', date, ...extra });
const plan = (id, entries, stays = []) => ({ id, title: id, entries, stays });
const seoul = { scope: 'domestic', regionCode: '11', lat: 37.57, lng: 126.98 };
const busan = { scope: 'domestic', regionCode: '21', lat: 35.1, lng: 129.04 };
const fukuoka = { scope: 'overseas', regionCode: 'jp40', country: '일본', lat: 33.59, lng: 130.4 };
const paris = { scope: 'overseas', country: '프랑스', lat: 48.86, lng: 2.35 };
const round = (box) => box.map((v) => Math.round(v * 100) / 100);

// ── 플랜 하나의 지도 자료 ──
{
  const w = m.planGeoWants(
    plan('p1', [
      entry('2026-12-20', seoul),
      entry('2026-12-21', busan),
      entry('2026-12-22', fukuoka),
      entry('2026-12-23', paris),
      entry('2026-12-24', { scope: 'domestic', regionCode: '39' }), // 제주, 좌표 없음: 경계만
    ]),
  );
  same(w[0], { world: true }, '세계지도는 늘 받는다');
  same(w[1], { country: 'kr', levels: [1, 2], parents: ['11', '21', '39'] }, '한국: 광역 경계와 들른 광역(좌표 없는 일정 포함)의 기초 경계');
  same(round(w[2].roads), [126.78, 34.9, 129.24, 37.77], '한국 큰길: 좌표 있는 일정을 감싼 상자 +0.2°');
  same(w[3], { country: 'jp', levels: [1, 2], parents: ['jp40'] }, '일본: 광역 경계와 들른 도도부현의 시정촌 경계');
  same(round(w[4].roads), [130.2, 33.39, 130.6, 33.79], '일본 큰길: 일본 일정만 감싼 상자 +0.2°');
  same(w.length, 5, '다른 나라(프랑스) 일정은 세계지도만');
  same(m.planGeoWants(plan('p2', [entry('2026-12-20', paris)])), [{ world: true }], '국외(한국 · 일본 밖)만 있으면 세계지도만');
  same(m.planGeoWants(plan('p3', [entry('2026-12-20')])), [{ world: true }], '위치 없는 일정만 있으면 세계지도만');
}

// ── 미리 받을 플랜: 오늘부터 30일 안 ──
{
  const today = '2026-12-19';
  const has = (plans) => m.prefetchWants(plans, today).filter((w) => w.country).map((w) => w.parents.join());
  same(has([plan('ended', [entry('2026-12-18', seoul)])]), [], '어제 끝난 플랜은 받지 않는다');
  same(has([plan('now', [entry('2026-12-15', busan), entry('2026-12-20', busan)])]), ['21'], '진행 중인 플랜은 받는다');
  same(has([plan('d30', [entry('2027-01-18', seoul)])]), ['11'], '30일 뒤에 시작하는 플랜은 받는다');
  same(has([plan('d31', [entry('2027-01-19', seoul)])]), [], '31일 뒤에 시작하는 플랜은 받지 않는다');
  same(
    has([plan('stay', [entry('2027-01-25', seoul)], [{ id: 's1', name: '숙소', checkIn: '2027-01-10', checkOut: '2027-01-12' }])]),
    ['11'],
    '숙박이 30일 안이면 받는다(플랜 기간은 일정과 숙박을 모두 덮음)',
  );
  same(m.prefetchWants([plan('nodate', [])], today), [], '날짜 없는 플랜만 있으면 받을 것이 없다');
  same(m.prefetchWants([], today), [], '플랜이 없으면 받을 것이 없다');
}

// ── 자동 받기 기간 · 받은 기록을 지울 때 ──
{
  const p = plan('trip', [entry('2026-12-26', seoul), entry('2026-12-28', seoul)]);
  same(m.inAutoWindow(p, '2026-12-18'), false, '출발 8일 전은 자동 받기 기간 밖');
  same(m.inAutoWindow(p, '2026-12-19'), true, '출발 7일 전부터 자동 받기');
  same(m.inAutoWindow(p, '2026-12-28'), true, '끝나는 날까지 자동 받기');
  same(m.inAutoWindow(p, '2026-12-29'), false, '끝난 다음 날은 자동 받기 기간 밖');
  same(m.inAutoWindow(plan('nodate', []), '2026-12-19'), false, '날짜 없는 플랜은 자동으로 받지 않는다');
  same(m.offlineExpired(p, '2027-01-04'), false, '끝나는 날 7일 뒤까지는 받은 기록을 둔다');
  same(m.offlineExpired(p, '2027-01-05'), true, '끝나는 날 8일 뒤에 받은 기록을 지운다');
  same(m.offlineExpired(plan('nodate', []), '2030-01-01'), false, '날짜 없는 플랜의 받은 기록은 지우지 않는다');
}

// ── 화면 파일 목록 ──
{
  const site = 'https://plans.example.test';
  const doc = {
    querySelectorAll: (sel) =>
      sel.startsWith('script')
        ? [{ src: `${site}/assets/index-20261219v6-abc.js` }]
        : [
            { href: `${site}/assets/index-20261219v6-def.css` },
            { href: `${site}/assets/leaflet-20261219v6-ghi.js` },
            { href: 'https://fonts.googleapis.com/css2?family=Noto+Sans+KR' },
            { href: `${site}/manifest.webmanifest` },
            { href: `${site}/icon-192.png?v=2` },
          ],
  };
  const entries = [
    `${site}/icons.svg#i-share`,
    'https://fonts.gstatic.com/s/notosanskr/v1/a.woff2',
    'https://iseohyun.github.io/geo/catalog.json',
    'https://tile.openstreetmap.org/5/27/12.png',
    'https://firestore.googleapis.com/google.firestore.v1.Firestore/Listen/channel',
    `${site}/sw.js`,
    `${site}/@vite/client`,
    `${site}/src/main.tsx`,
    `${site}/node_modules/.vite/deps/react.js`,
    'http://localhost:5173/assets/other.js',
  ].map((name) => ({ name }));
  same(
    m.shellUrls(doc, entries, `${site}/#plan/abc`).sort(),
    [
      '/',
      '/assets/index-20261219v6-abc.js',
      '/assets/index-20261219v6-def.css',
      '/assets/leaflet-20261219v6-ghi.js',
      '/icon-192.png?v=2',
      '/icons.svg',
      '/manifest.webmanifest',
      'https://fonts.googleapis.com/css2?family=Noto+Sans+KR',
      'https://fonts.gstatic.com/s/notosanskr/v1/a.woff2',
    ].sort(),
    '같은 곳 파일과 글꼴만(주소의 # 뒤는 버림)',
  );
}

// ── 크기 글 ──
same([m.fmtBytes(500), m.fmtBytes(1536), m.fmtBytes(3.4 * 1024 * 1024)], ['1KB', '2KB', '3.4MB'], '크기는 KB · MB로');

console.log(`\n지도 미리 받기 · 오프라인: 통과 ${pass}, 실패 ${fail}`);
process.exit(fail ? 1 : 0);
