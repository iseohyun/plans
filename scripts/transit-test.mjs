/**
 * 정적 교통 자료 연동 시험(services/transit.ts · services/nearStation.ts).
 * 옆 폴더의 transit 저장소(또는 TRANSIT_DIR)를 GitHub Pages 주소처럼 읽는 가짜 fetch로
 * 전 세계 공항 · 한국 철도역(정밀 좌표 보강) · 버스터미널 · 열차/항공 시간표 매칭 ·
 * 다국가(일본 · 대만 · 태국) 철도역 검색을 검증한다.
 *   node scripts/transit-test.mjs
 */
import { build } from 'esbuild';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const transitDir = process.env.TRANSIT_DIR ? resolve(process.env.TRANSIT_DIR) : resolve(root, '..', 'transit');
if (!existsSync(join(transitDir, 'catalog.json'))) {
  console.log(`건너뜀: transit 저장소(${transitDir}) 없음`);
  process.exit(0);
}

const out = await build({
  stdin: {
    contents: [
      "export * from './src/services/transit.ts';",
      "export * from './src/services/nearStation.ts';",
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

const tmp = mkdtempSync(join(tmpdir(), 'plans-transit-test-'));
const modFile = join(tmp, 'mod.mjs');
writeFileSync(modFile, out.outputFiles[0].text);

// 전역 fetch를 로컬 transit 폴더로 연결
const origFetch = globalThis.fetch;
globalThis.fetch = async (url) => {
  const u = new URL(typeof url === 'string' ? url : url.url);
  const rel = decodeURIComponent(u.pathname.replace(/^\/transit\//, '').replace(/^\//, ''));
  const file = join(transitDir, rel);
  if (!file.startsWith(transitDir) || !existsSync(file)) return new Response('not found', { status: 404 });
  return new Response(readFileSync(file), { status: 200 });
};

let pass = 0;
const fails = [];
const ok = (cond, name) => (cond ? pass++ : fails.push(name));

try {
  const m = await import(pathToFileURL(modFile).href);

  // 1) 좌표 → 국가 판정
  ok(m.transitCountryAt([37.5547, 126.9707]) === 'kr', '서울역 → kr');
  ok(m.transitCountryAt([35.6812, 139.7671]) === 'jp', '도쿄역 → jp');
  ok(m.transitCountryAt([25.0478, 121.517]) === 'tw', '타이베이역 → tw');
  ok(m.transitCountryAt([13.7563, 100.5018]) === 'th', '방콕 → th');
  ok(m.transitCountryAt([48.8566, 2.3522]) === null, '파리 → null');

  // 1-2) 한국 · 일본 자료의 모든 역이 제 나라로 판정되는지(규슈 · 쓰시마 · 산인이 한국으로 잡히던 것)
  for (const [cc, files] of [['jp', ['rail/stations', 'subway/stations', 'bus/terminals', 'air/airports']], ['kr', ['rail/stations', 'subway/stations', 'bus/terminals', 'air/airports']]]) {
    for (const f of files) {
      const doc = JSON.parse(readFileSync(join(transitDir, 'countries', cc, `${f}.json`), 'utf8'));
      const rows = (Object.values(doc).find((v) => Array.isArray(v) && v[0]?.lat !== undefined) ?? []).filter((s) => typeof s.lat === 'number');
      const wrong = rows.filter((s) => m.transitCountryAt([s.lat, s.lng]) !== cc);
      ok(rows.length > 0 && !wrong.length, `${cc} ${f} 나라 판정: ${rows.length}곳 중 ${wrong.length}곳 틀림(${wrong.slice(0, 5).map((s) => `${s.name} ${s.lat},${s.lng}`).join(' / ')})`);
    }
  }
  for (const [name, at, cc] of [['쓰시마 북쪽', [34.70, 129.44], 'jp'], ['고토', [32.69, 128.84], 'jp'], ['부산 영도', [35.05, 129.08], 'kr'], ['거제 남쪽', [34.70, 128.6], 'kr'], ['마라도', [33.12, 126.27], 'kr'], ['거문도', [34.03, 127.31], 'kr'], ['울릉도', [37.5, 130.87], 'kr'], ['독도', [37.24, 131.87], 'kr']]) {
    ok(m.transitCountryAt(at) === cc, `${name} → ${cc}`);
  }

  // 2) 공항 이름 포맷 · IATA 추출 · 열차 등급 정규화
  ok(m.extractIata('인천국제공항(ICN)') === 'ICN', '인천국제공항(ICN) → ICN');
  ok(m.extractIata('NRT Narita') === 'NRT', 'NRT Narita → NRT');
  ok(m.normalizeTrainCarrier('KTX-산천') === 'KTX', 'KTX-산천 → KTX');
  ok(m.normalizeTrainCarrier('KTX-이음') === 'KTX-이음', 'KTX-이음 유지');
  ok(m.normalizeTrainCarrier('무궁화') === '무궁화호', '무궁화 → 무궁화호');

  // 3) 가까운 공항 찾기 (인천공항 부근 / 도쿄 부근)
  const nearIcn = await m.nearestAirports([37.4602, 126.4407], 3);
  ok(nearIcn.length === 3 && nearIcn[0].value.includes('ICN'), `인천 근처 최근접 공항: ${nearIcn[0]?.value}`);
  const nearTokyoAir = await m.nearestAirports([35.5494, 139.7798], 3);
  ok(nearTokyoAir[0].value.includes('HND'), `하네다 근처 최근접 공항: ${nearTokyoAir[0]?.value}`);

  // 4) 가까운 버스터미널 찾기 (동서울 부근)
  const nearBus = await m.nearestBusTerminals([37.5346, 127.0942], 5);
  ok(nearBus.length > 0 && nearBus.some((b) => b.value.includes('동서울')), `동서울 근처 터미널 매칭(${nearBus[0]?.value})`);

  // 5) 한국 철도역 정밀 좌표(공주역 근처 · 부산역 근처 · ITX 등급)
  const nearGongju = await m.nearestStationsWithTransit([36.3324, 127.0938], 'KTX', '용산', 3);
  ok(nearGongju[0]?.name === '공주' && nearGongju[0].km < 2 && nearGongju[0].reach.length > 0, `공주역 정밀 좌표(${nearGongju[0]?.name} ${nearGongju[0]?.km?.toFixed(2)}km)`);
  const nearItx = await m.nearestStationsWithTransit([37.8848, 127.7169], 'ITX-청춘', '', 5);
  ok(nearItx.length > 0 && nearItx.some((s) => s.name.includes('춘천')), `ITX-청춘 춘천역 매칭(${nearItx[0]?.name})`);

  // 6) 열차 시간표 매칭 (번호 / 출도착역)
  const [ttDoc, krStations] = await Promise.all([m.loadKrRailTimetables(), m.loadRailStations('kr')]);
  const byRoute = m.matchKrTrain(ttDoc, krStations, { from: '서울', to: '부산' });
  ok(byRoute.length >= 3 && byRoute.every((h) => h.from === '서울' && h.to === '부산' && h.dep && h.arr), `서울→부산 열차 매칭(${byRoute.length}편)`);
  const byNo = m.matchKrTrain(ttDoc, krStations, { number: byRoute[0].no });
  ok(byNo.length >= 1 && byNo[0].no === byRoute[0].no, `열차 번호(${byRoute[0].no}) 역조회 성공`);

  // 7) 항공 정기편 매칭 (출도착 IATA / 편명)
  const airDoc = await m.loadKrAirSchedules();
  const icnNrt = m.matchKrFlight(airDoc, { from: '인천국제공항(ICN)', to: 'NRT' });
  ok(icnNrt.length >= 1 && icnNrt[0].from === 'ICN' && icnNrt[0].to === 'NRT', `ICN→NRT 정기편 매칭(${icnNrt.length}편)`);
  const byFlt = m.matchKrFlight(airDoc, { number: icnNrt[0].no });
  ok(byFlt.length >= 1 && byFlt[0].no === icnNrt[0].no, `편명(${icnNrt[0].no}) 조회 성공`);

  // 8) 대만/태국/일본 해외 역 검색 (catalog에 준비된 나라만)
  const cat = JSON.parse(readFileSync(join(transitDir, 'catalog.json'), 'utf8'));
  if (cat.countries?.jp?.status === 'ready') {
    const nearTokyo = await m.nearestStationsWithTransit([35.6812, 139.7671], '', '', 5);
    ok(nearTokyo.length > 0 && nearTokyo.some((s) => /도쿄|東京/.test(s.label || s.name)), `도쿄역 검색(${nearTokyo[0]?.label})`);
  }
  if (cat.countries?.tw?.status === 'ready') {
    const nearTaipei = await m.nearestStationsWithTransit([25.0478, 121.517], '', '', 5);
    ok(nearTaipei.length > 0 && nearTaipei.some((s) => /타이베이|台北|臺北/.test(s.label || s.name)), `타이베이역 검색(${nearTaipei[0]?.label})`);
  }
} finally {
  globalThis.fetch = origFetch;
  rmSync(tmp, { recursive: true, force: true });
}

console.log(`교통 연동 시험: 통과 ${pass} · 실패 ${fails.length}`);
if (fails.length) {
  console.log(fails.map((f) => `  실패: ${f}`).join('\n'));
  process.exit(1);
}
