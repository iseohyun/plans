/** 주소 · 장소 찾기(services/geocode.ts, kakaoSearch.ts). 네트워크 안 씀. node scripts/geocode-test.mjs */
import { build } from 'esbuild';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const load = async (key) => {
  const out = await build({ stdin: { contents: "export * from './src/services/geocode.ts';", resolveDir: root, loader: 'ts' }, bundle: true, write: false, format: 'esm', logLevel: 'error', define: { 'import.meta.env': JSON.stringify(key ? { VITE_KAKAO_JS_KEY: key } : {}) } });
  return import(`data:text/javascript;base64,${Buffer.from(`${out.outputFiles[0].text}\n// ${key} ${Math.random()}`).toString('base64')}`);
};
let pass = 0;
const fails = [];
const eq = (got, want, name) => (JSON.stringify(got) === JSON.stringify(want) ? pass++ : fails.push(`${name}\n    나온 값 ${JSON.stringify(got)}\n    바란 값 ${JSON.stringify(want)}`));

const road = (lat, zip) => ({ display_name: `가나로, 다라동, 부산광역시, ${zip}, 대한민국`, lat: `${lat}`, lon: '129', address: { road: '가나로', country_code: 'kr' } });
let osm = [];
let asked = 0;
globalThis.fetch = async () => (asked++, { ok: true, json: async () => osm });
// 카카오 SDK 흉내
let ok = true;
const calls = [];
const data = { address: {}, place: {} };
globalThis.document = { createElement: () => ({ remove() {} }), head: { appendChild: (el) => queueMicrotask(() => (ok ? el.onload() : el.onerror())) } };
const reply = (kind) => (q, done) => { calls.push(kind); const rows = data[kind][q] ?? []; done(rows, rows.length ? 'OK' : 'ZERO_RESULT'); };
globalThis.window = { kakao: { maps: { load: (f) => f(), services: { Status: { OK: 'OK', ZERO_RESULT: 'ZERO_RESULT' }, Geocoder: class { addressSearch = reply('address'); }, Places: class { keywordSearch = reply('place'); } } } } };
console.error = () => {};

const plain = await load('');
eq(['범어천로 62', '남산동 92-1', '충장로3가 12', '테헤란로4길 6'].map(plain.hasNumber), [true, true, true, true], '번호로 끝나는 주소');
eq(['범어천로', '범어사역', '스튜디오 54', '세종대로 사거리'].map(plain.hasNumber), [false, false, false, false], '번호가 없는 말');
osm = [road(35.1, 46219), road(35.2, 46224), road(35.3, 46219)];
const r = await plain.searchPlace('부산 가나로 62');
eq([r.length, r[0].rough, 'number' in r[0], calls.length], [1, true, false, 0], '키가 없으면 Nominatim, 같은 길은 하나로 · 길까지만');
eq((await plain.searchPlace('가나로')).length, 3, '번호 없이 찾으면 그대로');
osm = [{ ...road(35.1, 46219), address: { house_number: '62' } }];
eq((await plain.searchPlace('부산 가나로 62 ')).length, 1, '같은 검색은 다시 묻지 않음');

const k = await load('KEY');
data.address['부산 가나로 62'] = [{ address_name: '부산 가나구 가나로 62', x: '129.5', y: '35.5', address_type: 'ROAD_ADDR', road_address: { building_name: '가나주차장' } }];
data.place['가나역'] = [{ place_name: '가나역 1호선', address_name: '부산 가나구 1', road_address_name: '부산 가나구 가나로 1', x: '129.6', y: '35.6' }];
data.address['부산 가나로'] = [{ address_name: '부산 가나구 가나로', x: '129', y: '35', address_type: 'ROAD' }];
asked = 0;
const a = await k.searchPlace('부산 가나로 62');
eq([a.map((x) => [x.label, x.lat, x.lng, x.countryCode, x.rough ?? false]), asked, k.creditOf(a).text], [[['가나주차장, 부산 가나구 가나로 62', 35.5, 129.5, 'kr', false]], 0, '검색: 카카오맵'], '주소는 카카오에서 번지까지 하나로');
eq((await k.searchPlace('가나역'))[0].label, '가나역 1호선, 부산 가나구 가나로 1', '장소 이름');
eq((await k.searchPlace('부산 가나로'))[0].rough, true, '길까지만 찾은 것');
osm = [road(1, 11111)];
eq([(await k.searchPlace('없는 곳'))[0].source ?? null, asked], [null, 1], '카카오에 없으면 Nominatim');
calls.length = 0;
await k.searchPlace('가나 타워', true);
eq(calls, [], '해외는 카카오를 거치지 않음');
ok = false;
const bad = await load('BAD');
eq((await bad.searchPlace('부산 가나로 62')).length, 1, '카카오를 못 쓰면 Nominatim으로');
for (const f of fails) console.log(`실패: ${f}`);
console.log(`주소 · 장소 찾기: 통과 ${pass}, 실패 ${fails.length}`);
process.exit(fails.length ? 1 : 0);
