/**
 * 국내 대중교통 세 가지 추천(services/cityTransit.ts) 시험. 옆 폴더의 transit 저장소(또는 TRANSIT_DIR)를 가짜 fetch로 읽는다.
 *   node scripts/city-transit-test.mjs [-v]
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
  stdin: { contents: "export * from './src/services/cityTransit.ts'; export * from './src/services/transitRecommend.ts'; export * from './src/services/moveOptions.ts';", resolveDir: root, loader: 'ts' },
  bundle: true, write: false, format: 'esm', platform: 'node', logLevel: 'error', define: { 'import.meta.env': '{}' },
});
const tmp = mkdtempSync(join(tmpdir(), 'plans-city-test-'));
writeFileSync(join(tmp, 'mod.mjs'), out.outputFiles[0].text);
globalThis.fetch = async (url) => {
  const u = new URL(typeof url === 'string' ? url : url.url);
  const file = join(transitDir, decodeURIComponent(u.pathname.replace(/^\/transit\//, '')));
  return existsSync(file) && u.hostname === 'iseohyun.github.io' ? new Response(readFileSync(file)) : new Response('', { status: 404 });
};
let pass = 0;
const fails = [];
const ok = (cond, name) => (cond ? pass++ : fails.push(name));

try {
  const m = await import(pathToFileURL(join(tmp, 'mod.mjs')).href);
  // 공개된 장소만 쓴다
  const P = {
    부산역: [35.1151, 129.0414], 해운대역: [35.1636, 129.1588], 광안리: [35.1532, 129.1187], 태종대: [35.0597, 129.0798],
    서면: [35.1577, 129.0592], 다대포: [35.0469, 128.9655], 용호동: [35.1145, 129.1115], 송정: [35.1786, 129.1997], 기장: [35.2444, 129.2222],
  };
  const pt = (n) => ({ name: n, lat: P[n][0], lng: P[n][1], time: '10:00' });
  const kinds = (r) => new Set(r.title.split(' → ').map((x) => (x.startsWith('버스') ? 'bus' : 'subway')));
  let mixed = 0;
  let twoBuses = 0;
  for (const [a, b] of [['부산역', '해운대역'], ['광안리', '태종대'], ['용호동', '송정'], ['다대포', '광안리'], ['태종대', '서면'], ['기장', '부산역'], ['용호동', '해운대역']]) {
    for (const means of ['subway', 'both', 'bus']) {
      const name = `${a}→${b} ${means}`;
      const t0 = performance.now();
      const { list, note } = await m.recommendPublicTransit(pt(a), pt(b), means);
      const ms = performance.now() - t0;
      const city = list.filter((r) => r.id.startsWith('city-'));
      const s = city.map((r) => ({ ...m.moveScore(m.moveFromRecommendation(r)), r }));
      if (process.argv.includes('-v')) {
        console.log(`\n[${name}] ${Math.round(ms)}ms ${note}`);
        for (const x of s) console.log(`  ${x.min}분 환승${x.transfers} ${x.yen}원 걷기${x.walk} | ${x.r.title} | ${x.r.badges ?? '-'} | ${x.r.detail}`);
      }
      ok(ms < 3000, `${name}: 3초 안`);
      ok(city.length <= 3, `${name}: 셋까지`);
      ok(new Set(city.map((r) => r.title)).size === city.length, `${name}: 서로 다른 길`);
      if (means !== 'both') ok(city.every((r) => [...kinds(r)].join() === means), `${name}: 고른 수단만`);
      for (const [label, key] of [['최소시간', 'min'], ['최소환승', 'transfers'], ['최소비용', 'yen']]) {
        const w = s.filter((x) => x.r.badges?.includes(label));
        if (city.length) ok(w.length === 1 && s.every((x) => x[key] >= w[0][key]), `${name}: ${label}`);
      }
      for (const x of s) {
        const steps = m.buildMoveSteps(pt(a), pt(b), m.moveFromRecommendation(x.r));
        const rides = steps.filter((q) => q.kind === 'bus' || q.kind === 'subway').length;
        ok(rides === x.transfers + 1, `${name}: ${x.r.title} 구간 ${rides} = 환승 ${x.transfers} + 1`);
        if (kinds(x.r).size === 2) mixed++;
        if (means === 'bus' && x.transfers === 1) twoBuses++;
      }
    }
  }
  // 이름만 같은 좌천역(1호선 · 동해선, 26km)에서 갈아타지 않고, 교대(1호선 교대앞) · 부전에서 갈아탄다
  const gj = (await m.recommendPublicTransit(pt('기장'), pt('부산역'), 'subway')).list[0];
  ok(gj.min >= 50 && ['교대역', '부전역'].includes(gj.info.subwayLegs[0].toName), `기장→부산역은 교대 · 부전역에서 갈아탄다(${gj.min}분, ${gj.info.subwayLegs[0].toName})`);
  ok(mixed > 0, '섞어 타는 길이 나온다');
  ok(twoBuses > 0, '한 번 갈아타는 버스가 나온다');
  ok((await m.recommendPublicTransit({ name: '도쿄', lat: 35.68, lng: 139.76 }, { name: '신주쿠', lat: 35.69, lng: 139.7 }, 'both')) === null, '일본은 예전 방식');
  const seoul = await m.recommendPublicTransit({ name: '서울역', lat: 37.5547, lng: 126.9707 }, { name: '강남역', lat: 37.4979, lng: 127.0276 }, 'both');
  if (process.argv.includes('-v')) console.log(seoul.note, seoul.list.map((r) => [r.title, r.min, r.badges]));
  ok(seoul.list[0]?.badges?.[0] === '최소시간' && /자료가 없/.test(seoul.note), '버스 자료가 없는 곳은 지하철과 알림');
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
for (const f of fails) console.log(`✗ ${f}`);
console.log(`대중교통 추천: 통과 ${pass}, 실패 ${fails.length}`);
process.exit(fails.length ? 1 : 0);
