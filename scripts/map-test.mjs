/**
 * 지도 그리기 도우미 시험: 약속 글 자리(callouts.ts), 세계지도 자르기(geo.ts의 clipRing),
 * 해외 여행 지도에서 국내 공항 빼기(plan.ts), 지도 자료를 지도 자료 저장소에서 받기(geo.ts · geo-store.js)와 그 꼴.
 *   node scripts/map-test.mjs
 * 좌표는 화면 px 가짜 값과 공개 장소(공항 · 역)만 쓴다. 네트워크 · Firebase는 쓰지 않는다.
 * 지도 자료는 옆 폴더의 지도 자료 저장소(../geo, 다른 곳이면 환경 변수 GEO_DIR)를 그 Pages 주소처럼 읽는다(geo-fake.mjs).
 * 없으면 그 시험만 건너뛴다.
 */
import { build } from 'esbuild';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { findGeoDir, geoServer, readGeoJson, skipNote } from './geo-fake.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = await build({
  stdin: {
    contents: [
      "export { placeCallouts, crosses, segHitsBox, distToSeg, overlaps, DOT_R } from './src/components/callouts.ts';",
      'export { clipRing, inRing, coveredCountry, parseGeoKey, PROVINCES_GEO, SEOUL_GU_GEO, JAPAN_PREFS_GEO, japanMunisGeo,',
      "  GEO_BASE, WORLD_LOD, makeGeoStore, memoryCacheStorage, safeCacheStorage } from './src/services/geo.ts';",
      "export { isHomeAirport, mapEntriesOf } from './src/types/plan.ts';",
      "export { dayFramePoints } from './src/components/playFrame.ts';",
      "export { asksToMove, GESTURE_PX } from './src/components/mapLock.ts';",
    ].join('\n'),
    resolveDir: root,
    loader: 'ts',
  },
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node',
  logLevel: 'error',
});
const dir = mkdtempSync(join(tmpdir(), 'plans-map-test-'));
const file = join(dir, 'bundle.mjs');
writeFileSync(file, out.outputFiles[0].text);
const M = await import(pathToFileURL(file).href);
rmSync(dir, { recursive: true, force: true });

let pass = 0;
let fail = 0;
const check = (label, got, want) => {
  const g = JSON.stringify(got);
  const w = JSON.stringify(want);
  if (g === w) pass++;
  else {
    fail++;
    console.log(`실패 · ${label}\n  기대 ${w}\n  실제 ${g}`);
  }
};

// ── 국내 공항 빼기 ─────────────────────────────────────────────
const e = (id, scope, name, extra = {}) => ({ id, name, date: '2025-05-01', scope, lat: 1, lng: 1, ...extra });
const flight = { kind: 'flight', from: '김해', to: '후쿠오카' };
check('국내 공항 · 비행기 교통편(국내 출발)', M.isHomeAirport(e('a', 'domestic', '김해 → 후쿠오카 · LJ 223', { transport: flight })), true);
check('국내 공항 · 이름에 공항', M.isHomeAirport(e('b', 'domestic', '김해공항 도착')), true);
check('국내 공항 · 장소에 공항', M.isHomeAirport(e('c', 'domestic', '체크인', { place: '인천국제공항 제1터미널' })), true);
check('국내 공항 · 해외 공항은 아님', M.isHomeAirport(e('d', 'overseas', '후쿠오카공항', { transport: { kind: 'flight' } })), false);
check('국내 공항 · 국내 역은 아님', M.isHomeAirport(e('f', 'domestic', '부산역', { transport: { kind: 'train' } })), false);
const trip = [
  e('1', 'domestic', '김해 → 후쿠오카', { transport: flight }),
  e('2', 'overseas', '하카타역', { regionCode: 'jp40' }),
  e('3', 'overseas', '고쿠라성', { regionCode: 'jp40' }),
  e('4', 'overseas', '후쿠오카 → 김해', { regionCode: 'jp40', transport: { kind: 'flight' } }),
  e('5', 'domestic', '김해공항 도착'),
];
check('해외 여행 · 국내 공항만 빠짐', M.mapEntriesOf(trip).map((x) => x.id), ['2', '3', '4']);
const jeju = [e('1', 'domestic', '김포 → 제주', { transport: flight }), e('2', 'domestic', '성산일출봉'), e('3', 'domestic', '제주공항')];
check('국내 여행 · 공항도 그대로', M.mapEntriesOf(jeju).map((x) => x.id), ['1', '2', '3']);

// ── 고리 자르기 ───────────────────────────────────────────────
const sq = [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]];
const area = (r) => Math.abs(r.reduce((s, [x1, y1], i) => { const [x2, y2] = r[(i + 1) % r.length]; return s + x1 * y2 - x2 * y1; }, 0)) / 2;
check('자르기 · 다 안', area(M.clipRing(sq, [-5, -5, 20, 20])), 100);
check('자르기 · 반만', area(M.clipRing(sq, [5, -5, 20, 20])), 50);
check('자르기 · 귀퉁이', area(M.clipRing(sq, [5, 5, 20, 20])), 25);
check('자르기 · 다 밖', M.clipRing(sq, [20, 20, 30, 30]).length, 0);
check('고리 안 · 안', M.inRing(5, 5, sq), true);
check('고리 안 · 밖', M.inRing(15, 5, sq), false);

// ── 약속 글 자리 ──────────────────────────────────────────────
const width = (t) => [...t].reduce((w, c) => w + (c.charCodeAt(0) > 0x1100 ? 11.5 : 6.5), 0);
const R = M.DOT_R;
/** 놓인 글이 지켜야 할 것을 모두 본다: 점 · 이동선 · 다른 글 · 끌줄 */
function audit(label, spots, segs, got) {
  const bad = [];
  const leads = got.map((c) => (c ? [c.p0[0], c.p0[1], c.ax, c.ay] : null));
  got.forEach((c, i) => {
    if (!c) return;
    const hitCircle = (o) => {
      const nx = Math.max(c.box.x0, Math.min(o.x, c.box.x1));
      const ny = Math.max(c.box.y0, Math.min(o.y, c.box.y1));
      return (nx - o.x) ** 2 + (ny - o.y) ** 2 < R * R;
    };
    if (spots.some(hitCircle)) bad.push(`${i} 글이 점을 덮음`);
    if (segs.some((s) => M.segHitsBox(s, c.box))) bad.push(`${i} 글이 이동선을 덮음`);
    got.forEach((d, j) => {
      if (j <= i || !d) return;
      if (M.overlaps(c.box, d.box)) bad.push(`${i}·${j} 글끼리 겹침`);
      if (M.crosses(leads[i], leads[j])) bad.push(`${i}·${j} 끌줄 엇갈림`);
    });
    got.forEach((d, j) => {
      if (j !== i && d && M.segHitsBox(leads[i], d.box)) bad.push(`${i} 끌줄이 ${j} 글을 지남`);
    });
    spots.forEach((o, j) => {
      if (j !== i && M.distToSeg(o.x, o.y, leads[i]) < R) bad.push(`${i} 끌줄이 ${j} 점을 지남`);
    });
    if (Math.hypot(c.ax - spots[i].x, c.ay - spots[i].y) < 29) bad.push(`${i} 끌줄이 너무 짧음`);
  });
  check(`${label} · 규칙`, bad, []);
}

// 하나: 가로지르는 이동선 위에 놓이지 않고 끌줄로 떨어져 놓인다
{
  const spots = [{ x: 200, y: 200, lines: ['하카타역'] }];
  const segs = [[100, 200, 200, 200], [200, 200, 300, 200]];
  const got = M.placeCallouts(spots, segs, null, width);
  check('하나 · 놓임', !!got[0], true);
  audit('하나', spots, segs, got);
}

// 붐비는 곳: 8곳이 반지름 30px 안에 모이고 차례로 이어진다
{
  const spots = Array.from({ length: 8 }, (_, i) => ({
    x: 300 + 26 * Math.cos((i * Math.PI) / 4),
    y: 300 + 26 * Math.sin((i * Math.PI) / 4),
    lines: [`장소 이름 ${i + 1}`],
  }));
  const segs = spots.slice(1).map((b, i) => [spots[i].x, spots[i].y, b.x, b.y]);
  const got = M.placeCallouts(spots, segs, null, width);
  check('붐빔 · 다 놓임', got.filter(Boolean).length, 8);
  audit('붐빔', spots, segs, got);
}

// 한 줄로 늘어선 약속(동쪽으로 35px마다), 한 곳은 두 줄(같은 자리에 모인 약속)
{
  const spots = Array.from({ length: 7 }, (_, i) => ({ x: 60 + 35 * i, y: 200 + (i % 2) * 6, lines: i === 3 ? ['4 고쿠라역', '6 고쿠라역 신칸센'] : [`역 앞 ${i + 1}`] }));
  const segs = spots.slice(1).map((b, i) => [spots[i].x, spots[i].y, b.x, b.y]);
  const got = M.placeCallouts(spots, segs, null, width);
  check('줄지은 약속 · 다 놓임', got.filter(Boolean).length, 7);
  audit('줄지은 약속', spots, segs, got);
}

// 마구 흩어진 25곳을 차례로 잇는 경로(같은 씨앗이라 늘 같은 배치)
{
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const spots = Array.from({ length: 25 }, (_, i) => ({ x: 100 + rnd() * 300, y: 100 + rnd() * 300, lines: [`약속 ${i + 1}`] }));
  const segs = spots.slice(1).map((b, i) => [spots[i].x, spots[i].y, b.x, b.y]);
  const got = M.placeCallouts(spots, segs, null, width);
  const placed = got.filter(Boolean).length;
  check('흩어진 25곳 · 대부분 놓임(20곳 이상)', placed >= 20, true);
  audit('흩어진 25곳', spots, segs, got);
}

// 글 없는 점(강조 밖 약속)은 비켜 가기만 한다
{
  const spots = [{ x: 100, y: 100, lines: ['서울역'] }, { x: 140, y: 100, lines: [] }, { x: 100, y: 60, lines: [] }];
  const got = M.placeCallouts(spots, [], null, width);
  check('글 없는 점 · 글 없음', [!!got[0], got[1], got[2]], [true, null, null]);
  audit('글 없는 점', spots, [], got);
}

// 먼저 자리를 줄 점(재생 중)은 가까운 자리를 먼저 갖는다
{
  const spots = [{ x: 100, y: 100, lines: ['가'] }, { x: 112, y: 100, lines: ['나'], first: true }];
  const got = M.placeCallouts(spots, [], null, width);
  const dist = (c, s) => Math.round(Math.hypot(c.ax - s.x, c.ay - s.y));
  check('먼저 · 가장 가까운 거리', dist(got[1], spots[1]), 30);
  audit('먼저', spots, [], got);
}

// 놓을 데가 없으면(사방이 이동선) 글을 뺀다
{
  const spots = [{ x: 100, y: 100, lines: ['아주 긴 장소 이름입니다'] }];
  const segs = [];
  for (let k = -200; k <= 200; k += 8) segs.push([-200, 100 + k, 400, 100 + k]);
  const got = M.placeCallouts(spots, segs, null, width);
  check('자리 없음 · 뺌', got[0], null);
}

// ── 재생: 그날 이동 경로에 맞출 점 ───────────────────────────
{
  const stops = [
    { id: 'a', date: '2026-12-10', lat: 37.0, lng: 127.0 },
    { id: 'b', date: '2026-12-10', lat: 37.1, lng: 127.1, path: [{ lat: 37.05, lng: 127.2 }] },
    { id: 'c', date: '2026-12-11', lat: 37.5, lng: 127.5, path: [{ lat: 37.3, lng: 127.4 }] },
    { id: 'd', date: '2026-12-11', lat: 37.6, lng: 127.6 },
    { id: 'e', date: '2026-12-12', lat: 38.0, lng: 128.0 },
  ];
  const key = (pts) => pts.map((p) => `${p.lat},${p.lng}`).sort().filter((v, i, a) => a.indexOf(v) === i);
  check('그날 · 첫날은 그날 약속과 그 사이 길', key(M.dayFramePoints(stops, 'a')), ['37,127', '37.05,127.2', '37.1,127.1']);
  check('그날 · 둘째 날은 전날 마지막 약속에서 오는 길까지', key(M.dayFramePoints(stops, 'd')), ['37.1,127.1', '37.3,127.4', '37.5,127.5', '37.6,127.6']);
  check('그날 · 같은 날이면 같은 범위', key(M.dayFramePoints(stops, 'c')), key(M.dayFramePoints(stops, 'd')));
  check('그날 · 없는 약속은 빈 목록', M.dayFramePoints(stops, 'x'), []);
}

// ── 지도 고정: 켤지 물을 손짓 ─────────────────────────────────
{
  check('고정 · 조금 움직인 것은 누르기', M.asksToMove(M.GESTURE_PX - 1, 0, false), false);
  check('고정 · 손가락으로 옆으로 밀면 묻는다', M.asksToMove(12, 3, false), true);
  check('고정 · 손가락으로 세로로 쓸면 화면이 굴러간다', M.asksToMove(3, 20, false), false);
  check('고정 · 손가락 대각선(옆 = 세로)은 화면 굴리기', M.asksToMove(10, -10, false), false);
  check('고정 · 마우스로 끌면 세로라도 묻는다', M.asksToMove(0, 20, true), true);
}

// ── 지도 자료(지도 자료 저장소에서 받기) ─────────────────────
// 앱은 경계 · 세계지도 · 큰길을 지도 자료 저장소(geo)의 Pages에서 받는다. 시험은 네트워크 대신 옆 폴더의 geo 저장소(또는 GEO_DIR)를
// 그 주소의 서버처럼 읽는 가짜 fetch와 메모리 Cache Storage로, 앱과 같은 길(catalog.json → 파일 ?v=<hash> → hash 맞추기)을 지난다.
check('자료 · 자료 저장소 주소', M.GEO_BASE, 'https://iseohyun.github.io/geo/');
check('자료 · 열쇠', [M.PROVINCES_GEO, M.SEOUL_GU_GEO, M.JAPAN_PREFS_GEO, M.japanMunisGeo('jp40')], ['kr/1', 'kr/2/11/fine', 'jp/1', 'jp/2/jp40']);
check('자료 · 열쇠 나누기', [M.parseGeoKey('kr/1'), M.parseGeoKey('kr/2/11/fine')], [
  { country: 'kr', level: 1, lod: 'detail' },
  { country: 'kr', level: 2, parent: '11', lod: 'fine' },
]);
check('세계지도 · 자세히 그리는 나라(1단계만)', ['kr/1', 'jp/1', 'kr/2/11/fine', 'jp/2/jp40'].map(M.coveredCountry), ['kr', 'jp', null, null]);
const geoDir = findGeoDir();
if (!geoDir) {
  console.log(skipNote('세계지도 받기'));
} else {
  const make = (srv, caches = M.memoryCacheStorage()) =>
    M.makeGeoStore({ fetchImpl: srv.fetch, cachesImpl: caches, pc: true, onlineTarget: null, retryAfterMs: 0 });
  const server = () => geoServer(geoDir, M.GEO_BASE);
  const catalog = readGeoJson(geoDir, 'catalog.json');
  const entry = catalog.world.files.find((f) => f.lod === M.WORLD_LOD);

  const srv = server();
  const caches = M.memoryCacheStorage();
  const store = make(srv, caches);
  const world = await store.world(M.WORLD_LOD);
  check('세계지도 · 받는 순서(자료 목록 → 자세한 판에 판 붙여)', srv.log, ['catalog.json', `${entry.path}?v=${entry.hash}`]);
  const byCode = Object.fromEntries(world.features.map((f) => [f.properties.code, f.properties]));
  check('세계지도 · 이웃 나라 이름', ['kr', 'kp', 'jp', 'cn', 'ru', 'tw'].map((c) => byCode[c]?.name), ['대한민국', '북한', '일본', '중국', '러시아', '대만']);
  check('세계지도 · 모든 나라에 코드 · 가운데 · 상자', world.features.every((f) => f.properties.code && f.properties.center?.length === 2 && f.properties.bbox?.length === 4), true);
  check('세계지도 · 나라 수', world.features.length, 244);
  check('세계지도 · 미리 받기는 끔', store.policy().auto, false);
  check('세계지도 · 저장한 묶음', (await store.usage()).map((g) => g.key).sort(), ['catalog', 'world']);

  // 같은 화면에서 다시 쓰면 받지 않는다(메모리)
  srv.log.length = 0;
  check('세계지도 · 다시 쓰면 받지 않음', (await store.world(M.WORLD_LOD)).features.length === 244 && srv.log.length === 0, true);
  // 앱을 다시 열었는데 연결이 없으면 저장한 목록 · 판으로 그린다
  srv.offline = true;
  check('세계지도 · 연결이 없으면 저장한 판', (await make(srv, caches).world(M.WORLD_LOD)).features.length, 244);
  // 처음인데 연결이 없으면 받지 못한다(행정구역 지도는 이웃 나라 땅 없이 그린다)
  const first = await make(srv).world(M.WORLD_LOD).then(() => null, (e) => e);
  check('세계지도 · 처음이고 연결이 없으면 받지 못함', first instanceof Error, true);
  srv.offline = false;

  // 받은 파일이 목록의 hash와 다르면(중간에 끊김 · 다른 판) 쓰지도 저장하지도 않는다
  const bad = server();
  bad.broken.add(entry.path);
  const badStore = make(bad);
  const err = await badStore.world(M.WORLD_LOD).then(() => null, (e) => e);
  check('세계지도 · hash가 다르면 받지 않음', /목록과 다릅니다/.test(err?.message ?? ''), true);
  bad.broken.clear();
  check('세계지도 · 맞는 판은 다시 받음', (await badStore.world(M.WORLD_LOD)).features.length, 244);

  // Cache Storage가 없거나(보안 연결이 아닌 주소) 열리지 않거나(저장을 막은 창) 저장이 실패해도(공간 모자람) 받은 자료로 그린다
  const warn = console.warn;
  console.warn = () => {};
  const noOpen = { open: async () => { throw new Error('SecurityError'); }, delete: async () => false };
  let tried = 0;
  const full = {
    open: async () => ({
      match: async () => undefined,
      put: async () => { tried++; throw new Error('QuotaExceededError'); },
      keys: async () => [],
      delete: async () => false,
    }),
    delete: async () => false,
  };
  check('저장소 · Cache Storage 없음', (await make(server(), M.safeCacheStorage(undefined)).world(M.WORLD_LOD)).features.length, 244);
  check('저장소 · 열리지 않음', (await make(server(), M.safeCacheStorage(noOpen)).world(M.WORLD_LOD)).features.length, 244);
  check('저장소 · 저장이 실패해도 그림', (await make(server(), M.safeCacheStorage(full)).world(M.WORLD_LOD)).features.length === 244 && tried > 0, true);
  console.warn = warn;
}

console.log(`통과 ${pass} · 실패 ${fail}`);
process.exit(fail ? 1 : 0);
