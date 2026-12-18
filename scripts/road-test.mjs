/**
 * 큰길 따라 잇기 시험: 지도 자료 저장소의 큰길 칸 자료로 실제 길을 찾아 본다. 옆 폴더의 geo 저장소(또는 GEO_DIR)를
 * 그 Pages 주소처럼 읽는 가짜 fetch(geo-fake.mjs)로 앱과 같은 길을 지난다(네트워크 없음). 자료 저장소가 없으면 길 찾기는 건너뛴다.
 *   node scripts/road-test.mjs
 * - 길을 찾아야 하는 구간: 양 끝이 약속 자리와 같고, 길이가 곧은 거리보다 길되 너무 돌아가지 않는다.
 * - 곧은 선이어야 하는 구간: 너무 가까움 · 바다 건너 · 자료가 없는 곳.
 * - 플랜 구간 고르기(roadLegPairs): 비행기 · 기차로 떠나는 구간, 철길 · 뱃길 · 도보 수단은 뺀다.
 * 좌표는 공개된 장소(역 · 공항 · 명소)만 쓴다.
 * TS 원본을 esbuild로 묶어 임시 폴더에서 불러온다(빌드 도구에 이미 들어 있는 esbuild).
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
      "export * from './src/services/roads.ts';",
      "export { roadLegPairs } from './src/components/roadLegs.ts';",
      "export { GEO_BASE } from './src/services/geo.ts';",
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
const dir = mkdtempSync(join(tmpdir(), 'plans-road-test-'));
const file = join(dir, 'roads.mjs');
writeFileSync(file, out.outputFiles[0].text);

const R = await import(pathToFileURL(file).href);
rmSync(dir, { recursive: true, force: true });
// 브라우저의 fetch 대신 지도 자료 저장소 폴더의 파일을 읽는다(앱의 받는 곳은 전역 fetch를 쓴다. Cache Storage는 없어 메모리에 둔다)
const geoDir = findGeoDir();
const srv = geoDir ? geoServer(geoDir, R.GEO_BASE) : null;
if (srv) globalThis.fetch = srv.fetch;

let pass = 0;
let fail = 0;
const ok = (cond, name, detail = '') => {
  if (cond) pass++;
  else fail++;
  console.log(`${cond ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`);
};
const km = (a, b) => Math.hypot((b.lng - a.lng) * Math.cos(((a.lat + b.lat) / 2) * Math.PI / 180), b.lat - a.lat) * 111.2;
const lengthKm = (pts) => pts.slice(1).reduce((s, p, i) => s + km(pts[i], p), 0);
/** 자료 저장소의 큰길 칸(묶음 목록에 적힌 「위도_경도」) */
const cells = new Set(
  geoDir ? readGeoJson(geoDir, readGeoJson(geoDir, 'catalog.json').roads.manifest).files.flatMap((f) => (f.cell ? [f.cell] : [])) : [],
);
const hasCell = (p) => cells.has(`${Math.floor(p.lat)}_${Math.floor(p.lng)}`);

const P = {
  fukuokaAirport: { lat: 33.5868, lng: 130.4474 },
  kokuraStation: { lat: 33.8868, lng: 130.8822 },
  mojikoStation: { lat: 33.9451, lng: 130.9615 },
  hakataStation: { lat: 33.59, lng: 130.4199 },
  nakasu: { lat: 33.5935, lng: 130.4056 },
  dazaifu: { lat: 33.5208, lng: 130.5354 },
  yanagawa: { lat: 33.1652, lng: 130.4192 },
  futamigaura: { lat: 33.6402, lng: 130.1967 },
  gimhae: { lat: 35.1801, lng: 128.9364 },
  seoulStation: { lat: 37.5547, lng: 126.9707 },
  busanStation: { lat: 35.1151, lng: 129.0422 },
  gyeongbokgung: { lat: 37.5796, lng: 126.977 },
  jejuAirport: { lat: 33.5104, lng: 126.4914 },
  seogwipo: { lat: 33.2541, lng: 126.56 },
  mokpo: { lat: 34.8118, lng: 126.3922 },
};

async function expectRoute(name, a, b, maxRatio = 2.6) {
  if (!hasCell(a) || !hasCell(b)) return console.log(`- ${name}: 도로 자료가 없는 칸이라 건너뜀`);
  const t0 = performance.now();
  const path = await R.roadPath(a, b);
  const ms = Math.round(performance.now() - t0);
  if (!path) return ok(false, `${name}: 길을 찾음`, `${ms}ms`);
  const direct = km(a, b);
  const len = lengthKm(path);
  ok(path[0] === a && path[path.length - 1] === b, `${name}: 양 끝이 약속 자리`);
  ok(len >= direct * 0.999 && len <= direct * maxRatio, `${name}: 길이 ${len.toFixed(1)}km (곧은 거리 ${direct.toFixed(1)}km, ${path.length}점, ${ms}ms)`);
}
async function expectStraight(name, a, b) {
  const path = await R.roadPath(a, b);
  ok(path === null, `${name}: 곧은 선`, path ? `${path.length}점이 나옴` : '');
}

if (!srv) console.log(skipNote('큰길 길 찾기'));
else {
console.log('— 일본(후쿠오카현)');
await expectRoute('후쿠오카공항 → 고쿠라역', P.fukuokaAirport, P.kokuraStation);
await expectRoute('고쿠라역 → 모지코역', P.kokuraStation, P.mojikoStation);
await expectRoute('하카타역 → 다자이후', P.hakataStation, P.dazaifu);
await expectRoute('다자이후 → 야나가와', P.dazaifu, P.yanagawa);
await expectRoute('나카스 → 이토시마 후타미가우라', P.nakasu, P.futamigaura);
await expectStraight('하카타역 → 나카스(1.4km, 너무 가까움)', P.hakataStation, P.nakasu);
await expectStraight('김해공항 → 후쿠오카공항(바다 건너)', P.gimhae, P.fukuokaAirport);
await expectStraight('바다 한가운데 → 고쿠라역(큰길에서 너무 멂)', { lat: 34.5, lng: 130.5 }, P.kokuraStation);
const again = await R.roadPath(P.fukuokaAirport, P.kokuraStation);
ok(again === (await R.roadPath(P.fukuokaAirport, P.kokuraStation)), '같은 구간은 한 번 찾은 길을 다시 쓴다');

console.log('— 한국');
await expectRoute('서울역 → 부산역', P.seoulStation, P.busanStation, 1.8);
await expectRoute('경복궁 → 서울역', P.gyeongbokgung, P.seoulStation, 3);
await expectRoute('제주공항 → 서귀포', P.jejuAirport, P.seogwipo);
if (hasCell(P.jejuAirport) && hasCell(P.mokpo)) await expectStraight('목포 → 제주공항(바다 건너)', P.mokpo, P.jejuAirport);

console.log('— 받기');
const tiles = srv.log.filter((u) => /^roads\/\d+_\d+\.json\?v=/.test(u));
ok(tiles.length > 0 && tiles.length === new Set(tiles).size, `칸 파일은 판을 붙여 한 번씩 받는다(${tiles.length}칸)`);
ok(!srv.log.some((u) => u.startsWith('roads/index.json')), '칸 목록은 묶음 목록(roads/manifest.json)으로 안다');
}

console.log('— 플랜 구간 고르기');
const e = (id, date, time, lat, lng, extra = {}) => ({ id, name: id, date, time, lat, lng, ...extra });
const entries = [
  e('a', '2027-01-26', '15:00', P.gimhae.lat, P.gimhae.lng),
  e('b', '2027-01-26', '18:30', P.fukuokaAirport.lat, P.fukuokaAirport.lng),
  e('c', '2027-01-26', '20:00', P.kokuraStation.lat, P.kokuraStation.lng, { move: { by: '신칸센', min: 50 } }),
  e('d', '2027-01-27', '09:30', 33.8844, 130.8743),
  e('t', '2027-01-27', '12:00', P.hakataStation.lat, P.hakataStation.lng, { transport: { kind: 'train' } }),
  e('f', '2027-01-27', '14:00', P.dazaifu.lat, P.dazaifu.lng),
  e('g', '2027-01-27', '16:00', P.yanagawa.lat, P.yanagawa.lng, { move: { by: '버스' } }),
];
const keys = R.roadLegPairs(entries).map((p) => p.key);
ok(keys.includes('a>b'), '김해 → 후쿠오카공항은 고르되(길 찾기에서 바다 건너라 곧은 선)', keys.join(' '));
ok(!keys.includes('b>c'), '이동 수단이 신칸센이면 뺀다');
ok(keys.includes('c>d') && keys.includes('d>t'), '보통 구간은 고른다');
ok(!keys.includes('t>f'), '기차 교통편에서 떠나는 구간은 뺀다');
ok(keys.includes('f>g'), '버스는 길로 본다');

console.log(`\n${pass}개 통과, ${fail}개 실패`);
process.exit(fail ? 1 : 0);
