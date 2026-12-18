/**
 * 좌표 → 지역 판정 시험(regionLookup.ts · geo.ts)과 지역 이름(regions.ts의 regionLabel · planFocus.ts의 areaOf).
 * 경계 자료는 public/geo의 실제 파일을 읽는다(fetch를 파일 읽기로 바꿈). 네트워크 · Firebase는 쓰지 않는다.
 *   node scripts/region-test.mjs
 * 좌표는 모두 공개된 장소(역 · 공항 · 관광지)다. 집 주소 같은 개인 자리는 넣지 않는다.
 */
import { build } from 'esbuild';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = await build({
  stdin: {
    contents: [
      "export { lookupRegion } from './src/services/regionLookup.ts';",
      "export { loadGeo, pickFeature, japanMunisGeo } from './src/services/geo.ts';",
      "export { regionLabel, japanPrefShort, isJapanRegion } from './src/constants/regions.ts';",
      "export { areaOf } from './src/components/planFocus.ts';",
      "export { draftFrom, entryInputFrom } from './src/components/EntryForm.tsx';",
    ].join('\n'),
    resolveDir: root,
    loader: 'ts',
  },
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node',
  jsx: 'automatic',
  logLevel: 'error',
  plugins: [
    {
      name: 'css-stub',
      setup(b) {
        b.onResolve({ filter: /\.css$/ }, (a) => ({ path: a.path, namespace: 'css-stub' }));
        b.onLoad({ filter: /.*/, namespace: 'css-stub' }, () => ({ contents: 'export default {};', loader: 'js' }));
      },
    },
  ],
});
const dir = mkdtempSync(join(tmpdir(), 'plans-region-test-'));
const file = join(dir, 'bundle.mjs');
writeFileSync(file, out.outputFiles[0].text);

// 경계 자료 받기 → public 아래 파일 읽기
const fetched = [];
globalThis.fetch = async (url) => {
  const path = join(root, 'public', String(url));
  fetched.push(String(url));
  const ok = existsSync(path);
  return { ok, status: ok ? 200 : 404, json: async () => JSON.parse(readFileSync(path, 'utf8')) };
};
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

// [이름, 위도, 경도, 힌트, 기대(scope · regionCode · country)]
const places = [
  ['서울시청', 37.5663, 126.9779, {}, { scope: 'domestic', regionCode: '11', sigunguCode: '11020' }],
  ['부산역', 35.1151, 129.0422, {}, { scope: 'domestic', regionCode: '21' }],
  ['제주공항', 33.5104, 126.4914, {}, { scope: 'domestic', regionCode: '39' }],
  ['독도', 37.2417, 131.8661, {}, { scope: 'domestic', regionCode: '37' }],
  ['울릉도', 37.4844, 130.9057, {}, { scope: 'domestic', regionCode: '37' }],
  ['하카타역', 33.5902, 130.4207, {}, { scope: 'overseas', regionCode: 'jp40', country: '일본' }],
  ['도쿄역', 35.6812, 139.7671, {}, { scope: 'overseas', regionCode: 'jp13', country: '일본' }],
  ['하네다공항', 35.5494, 139.7798, {}, { scope: 'overseas', regionCode: 'jp13', country: '일본' }],
  ['삿포로역', 43.0687, 141.3508, {}, { scope: 'overseas', regionCode: 'jp01', country: '일본' }],
  ['교토역', 34.9858, 135.7588, {}, { scope: 'overseas', regionCode: 'jp26', country: '일본' }],
  ['간사이공항', 34.4347, 135.244, {}, { scope: 'overseas', regionCode: 'jp27', country: '일본' }],
  ['나하 국제거리', 26.2155, 127.6853, {}, { scope: 'overseas', regionCode: 'jp47', country: '일본' }],
  ['쓰시마 이즈하라', 34.2027, 129.2877, {}, { scope: 'overseas', regionCode: 'jp42', country: '일본' }],
  ['타이베이101', 25.034, 121.5645, {}, { scope: 'overseas' }],
  ['상하이', 31.2304, 121.4737, {}, { scope: 'overseas' }],
  ['호놀룰루', 21.3069, -157.8583, {}, { scope: 'overseas' }],
  ['검색이 일본: 후쿠오카', 33.5902, 130.4207, { countryCode: 'jp' }, { scope: 'overseas', regionCode: 'jp40', country: '일본' }],
  ['검색이 일본: 게라마 바다', 26.2, 127.3, { countryCode: 'jp' }, { scope: 'overseas', regionCode: 'jp47', country: '일본' }],
  ['검색이 미국이면 따름', 35.6812, 139.7671, { countryCode: 'us' }, { scope: 'overseas' }],
  ['검색 행정구역 이름', 35.1, 129.0, { countryCode: 'kr', adminNames: ['부산광역시'] }, { scope: 'domestic', regionCode: '21' }],
];
for (const [name, lat, lng, hints, want] of places) check(`지역 · ${name}`, await M.lookupRegion(lat, lng, hints), want);

// 국내만 찍으면 일본 자료는 받지 않는다
fetched.length = 0;
await M.lookupRegion(36.35, 127.38);
check('대전은 일본 자료를 받지 않음', fetched.filter((u) => u.includes('japan')), []);

// 시정촌(지도가 경로 약속이 든 곳을 칠할 때)
const munis = async (pref, lat, lng) => M.pickFeature(await M.loadGeo(M.japanMunisGeo(pref)), lng, lat)?.feature.properties.name;
check('시정촌 · 하카타역', await munis('jp40', 33.5902, 130.4207), '福岡市博多区');
check('시정촌 · 도쿄역', await munis('jp13', 35.6812, 139.7671), '千代田区');
const kariwa = (await M.loadGeo(M.japanMunisGeo('jp15'))).find((f) => f.properties.code === 'jp15504');
check('시정촌 · 가시와자키 안에 박힌 가리와 조각', await munis('jp15', kariwa.properties.center[1], kariwa.properties.center[0]), '刈羽村');
check('도도부현 수', (await M.loadGeo('/geo/japan-prefs-geo.json')).length, 47);
const dokdo = (await M.loadGeo('/geo/japan-prefs-geo.json')).filter((f) => {
  const [x0, y0, x1, y1] = f.properties.bbox;
  return x0 <= 131.87 && x1 >= 131.86 && y0 <= 37.25 && y1 >= 37.23 && M.pickFeature([f], 131.8661, 37.2417).distance === 0;
});
check('일본 자료에 독도 없음', dokdo.length, 0);

// 코드 · 이름
check('일본 코드', ['jp01', 'jp47', 'jp00', 'jp48', 'jp40133', '40', ''].map(M.isJapanRegion), [true, true, false, false, false, false, false]);
check('현 이름', ['jp01', 'jp13', 'jp40', 'jp47', '11'].map(M.japanPrefShort), ['홋카이도', '도쿄', '후쿠오카', '오키나와', '']);
check('지역 표시 · 일본', M.regionLabel({ scope: 'overseas', regionCode: 'jp40', country: '일본' }), '일본 후쿠오카');
check('지역 표시 · 나라 없이 일본 코드', M.regionLabel({ scope: 'overseas', regionCode: 'jp13' }), '일본 도쿄');
check('지역 표시 · 미국', M.regionLabel({ scope: 'overseas', country: '미국' }), '미국');
check('지역 표시 · 서울', M.regionLabel({ scope: 'domestic', regionCode: '11', sigunguCode: '11010' }), '서울 종로구');
const entry = (x) => ({ id: 'e', name: '시험', date: '2027-03-02', ...x });
check('지역 이름 · 일본', M.areaOf(entry({ lat: 33.59, lng: 130.42, scope: 'overseas', regionCode: 'jp40', country: '일본' })), '후쿠오카');
check('지역 이름 · 다른 나라', M.areaOf(entry({ lat: 21.3, lng: -157.8, scope: 'overseas', country: '미국' })), '미국');
check('지역 이름 · 사람이 정한 이름이 먼저', M.areaOf(entry({ scope: 'overseas', regionCode: 'jp40', area: '텐진' })), '텐진');

// 일정 상자: 국외인데 지역 코드가 없으면(일본 자료 전에 저장) 저장할 때 다시 정한다
check('상자 · 예전 국외 일정은 다시 정함', M.draftFrom(entry({ lat: 33.59, lng: 130.42, scope: 'overseas' })).region, undefined);
check('상자 · 일본 일정은 그대로', M.draftFrom(entry({ lat: 33.59, lng: 130.42, scope: 'overseas', regionCode: 'jp40' })).region, { scope: 'overseas', regionCode: 'jp40' });
check('상자 · 국내 일정은 그대로', M.draftFrom(entry({ lat: 37.57, lng: 126.98, scope: 'domestic', regionCode: '11', sigunguCode: '11020' })).region, { scope: 'domestic', regionCode: '11', sigunguCode: '11020' });
const draft = { ...M.draftFrom(entry({ lat: 33.59, lng: 130.42 })), country: undefined };
check('상자 · 나라 이름은 경계 자료에서', M.entryInputFrom(draft, { scope: 'overseas', regionCode: 'jp40', country: '일본' }).country, '일본');
check('상자 · 검색한 나라 이름이 먼저', M.entryInputFrom({ ...draft, country: '日本' }, { scope: 'overseas', regionCode: 'jp40', country: '일본' }).country, '日本');

console.log(`통과 ${pass} · 실패 ${fail}`);
process.exit(fail ? 1 : 0);
