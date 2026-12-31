/**
 * 일본 철도 편 찾기 시험(services/transitous.ts와 교통편 후보 · 이동 단계 · 지도 선).
 * 지어낸 응답을 주는 가짜 fetch만 쓴다(네트워크 안 씀).
 *   node scripts/transitous-test.mjs
 *   node scripts/transitous-test.mjs --live   실제 서버로 공개된 장소 네 구간만 찾아 본다
 */
import { build } from 'esbuild';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = await build({
  stdin: {
    contents: ['transitous', 'transitRecommend'].map((f) => `export * from './src/services/${f}.ts';`).join('\n') + "\nexport { buildLegSegments, buildFocusedStepParts } from './src/components/mapViewport.ts';",
    resolveDir: root,
    loader: 'ts',
  },
  bundle: true, write: false, format: 'esm', platform: 'node', logLevel: 'error',
  define: { 'import.meta.env': '{}' },
});
const tmp = mkdtempSync(join(tmpdir(), 'plans-transitous-test-'));
writeFileSync(join(tmp, 'mod.mjs'), out.outputFiles[0].text);

let pass = 0;
const fails = [];
const eq = (got, want, name) => {
  const [a, b] = [JSON.stringify(got), JSON.stringify(want)];
  if (a === b) pass++;
  else fails.push(`${name}\n    나온 값 ${a}\n    바란 값 ${b}`);
};

const DAY = 86_400_000;
const today = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
const plus = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const weekday = (d) => new Date(`${d}T00:00:00Z`).getUTCDay();
const iso = (d, t) => new Date(`${d}T${t}:00+09:00`).toISOString();

const A = { name: '가', lat: 35.6896, lng: 139.7006 };
const B = { name: '나', lat: 34.9671, lng: 135.7727 };
const place = (name, lat, lon) => ({ name, lat, lon });
const leg = (d, mode, a, b, t0, t1, more = {}) => ({
  mode, from: a, to: b, startTime: iso(d, t0), endTime: iso(d, t1),
  duration: (Date.parse(iso(d, t1)) - Date.parse(iso(d, t0))) / 1000, ...more,
});
const P = [place('START', A.lat, A.lng), place('甲', 35.69, 139.7), place('乙', 35.68, 139.767), place('丙', 34.985, 135.758), place('END', B.lat, B.lng)];
const trip = (d, t, code = 'のぞみ253号') => ({
  startTime: iso(d, t[0]), endTime: iso(d, t[5]), duration: (Date.parse(iso(d, t[5])) - Date.parse(iso(d, t[0]))) / 1000,
  legs: [
    leg(d, 'WALK', P[0], P[1], t[0], t[1], { distance: 200 }),
    leg(d, 'REGIONAL_RAIL', P[1], P[2], t[1], t[2], { agencyName: 'JR', routeShortName: '594540', routeLongName: '', headsign: '【快速】乙', routeColor: 'ff5c1e', intermediateStops: [P[1], P[2]] }),
    leg(d, 'WALK', P[2], P[2], t[2], t[2]),
    leg(d, 'HIGHSPEED_RAIL', P[2], P[3], t[3], t[4], { agencyName: 'JR', routeShortName: code, legGeometry: { points: '_p~iF~ps|U_ulLnnqC_mqNvxq`@', precision: 5 } }),
    leg(d, 'WALK', P[3], P[4], t[4], t[5], { distance: 420 }),
  ],
});

const asked = [];
let answer = () => ({ itineraries: [] });
const origFetch = globalThis.fetch;
const live = process.argv.includes('--live');
if (live) {
  // 서버는 이름 없는 요청(Node 기본 User-Agent)을 거절한다. 브라우저는 Referer로 통과한다
  globalThis.fetch = (url, init = {}) => origFetch(url, { ...init, headers: { ...init.headers, 'User-Agent': 'plans-live-test/1' } });
} else {
  globalThis.fetch = async (url) => {
    const u = new URL(String(url));
    if (u.hostname !== 'api.transitous.org') return new Response('not found', { status: 404 });
    const q = Object.fromEntries(u.searchParams);
    asked.push(q);
    const r = answer(q);
    return r instanceof Response ? r : Response.json(r, { status: r.error ? 400 : 200 });
  };
}

try {
  const m = await import(pathToFileURL(join(tmp, 'mod.mjs')).href);
  if (live) {
    const d = plus(today, 14);
    const pairs = [
      ['신주쿠역 → 후시미이나리', { ...A, date: d, end: '10:00' }, { ...B, date: d }],
      ['나하공항역 → 슈리역(먼 날)', { name: '나하공항역', lat: 26.2064, lng: 127.6523, date: plus(today, 200), end: '10:00' }, { name: '슈리역', lat: 26.2193, lng: 127.7255 }],
      ['하카타 → 벳푸(대중교통)', { name: '하카타', lat: 33.5902, lng: 130.4207, date: d, end: '10:00' }, { name: '벳푸', lat: 33.2795, lng: 131.5005, date: d }, 'bus'],
      ['우메다 → 난바(대중교통)', { name: '우메다', lat: 34.7025, lng: 135.4959, date: d, end: '10:00' }, { name: '난바', lat: 34.6636, lng: 135.5018, date: d }, 'bus'],
    ];
    for (const [name, from, to, mode = 'train'] of pairs) {
      console.log(`\n${name}`);
      for (const r of await m.recommendTransitRoutes({ mode, from, to })) {
        const w = m.buildMoveSteps(from, to, m.moveFromRecommendation(r)).filter((s) => s.kind === "transfer").map((s) => s.min);
        console.log(`  환승 분 [${w}] ${r.title} | ${r.summary} | ${r.detail} | ${r.min}분 | ${JSON.stringify(r.info).length}자 | ${r.info.guidance ?? r.info.headwayText ?? ''}`);
      }
      await new Promise((ok) => setTimeout(ok, 2000));
    }
  } else {
    // 1) 언제로 찾을지
    const d = '2027-01-13';
    eq(m.railQueryTime({ ...A, date: d, time: '10:00', end: '11:30' }, { ...B, date: d, time: '15:00' }), { date: d, time: '11:30', arriveBy: false }, '앞 일정이 끝나면 떠남');
    eq(m.railQueryTime({ ...A, date: d, time: '10:00' }, { ...B, date: d, time: '15:00' }), { date: d, time: '15:00', arriveBy: true }, '끝 시각이 없으면 다음 일정에 맞춰 닿음');
    eq(m.railQueryTime({ ...A }, { ...B, date: d, time: '9:30' }), { date: d, time: '09:30', arriveBy: true }, '숙소에서 떠남');
    eq(m.railQueryTime({ ...A, date: d, time: '18:00' }, { ...B }), { date: d, time: '18:00', arriveBy: false }, '숙소로 돌아감');
    eq(m.railQueryTime({ ...A, date: d }, { ...B, date: d }), { date: d, time: '09:00', arriveBy: false }, '시각이 없으면 09:00');
    eq(m.railQueryTime({ ...A, date: d, time: '22:00', end: '00:30' }, { ...B }), { date: '2027-01-14', time: '00:30', arriveBy: false }, '자정을 넘겨 끝남');

    // 2) 같은 요일
    eq(m.sameWeekdayWithin('2027-06-16', '2026-12-30', '2027-03-18'), '2027-03-17', '먼 날은 끝날 앞의 같은 요일');
    eq(m.sameWeekdayWithin('2026-12-01', '2026-12-30', '2027-03-18'), '2027-01-05', '지난 날은 오늘 뒤의 같은 요일');
    eq(m.windowEnd('query time x is outside of loaded timetable window [2026-11-29 00:00, 2027-03-20 00:00['), '2027-03-18', '서버가 알려 준 끝날');

    // 3) 이름
    eq(m.trainNameKo('のぞみ253号'), '노조미 253호', '신칸센 이름');
    eq(m.trainNameKo('Ｄみやこ路快速615号'), '미야코지 쾌속 615호', '노선 기호를 뺌');
    eq(m.trainNameKo('JR中央線快速'), 'JR中央線快速', '모르는 이름은 그대로');

    // 4) 선로 줄이기
    const wave = Array.from({ length: 2000 }, (_, i) => ({ lat: 35 + Math.sin(i / 60) / 10, lng: 135 + i / 1000 }));
    const thin = m.thinTrack(wave);
    eq([thin.length <= 80, thin[0], thin.at(-1).lng], [true, { lat: 35, lng: 135 }, 136.999], '양 끝을 두고 80개 아래로');
    eq(m.thinTrack([{ lat: 1, lng: 1 }, { lat: 2, lng: 2 }]).length, 2, '점 둘은 그대로');

    // 5) 후보 · 저장할 모양
    const soon = plus(today, 10);
    const T1 = ['10:00', '10:03', '10:17', '10:21', '12:32', '12:40'];
    const T2 = ['10:00', '10:03', '10:17', '10:51', '13:02', '13:10'];
    answer = () => ({ itineraries: [trip(soon, T2, 'ひかり5号'), trip(soon, T1), trip(plus(soon, 1), T1)] });
    const from = { ...A, date: soon, end: '10:00' };
    const to = { ...B, date: soon };
    const list = await m.recommendTransitRoutes({ mode: 'train', from, to });
    eq(list.map((r) => r.title), ['10:00 → 12:40 · 환승 1회'], '더 늦게 닿는 편 · 다음 날 편은 뺌');
    const r = list[0];
    eq([r.min, r.summary, r.detail], [160, '노조미 253호 외 1 · 10:00→12:40', 'JR 乙행 → 노조미 253호'], '후보 글(내부 번호 대신 운영사 · 행선지)');
    eq(asked[0].transitModes, 'RAIL,TRAM,FUNICULAR', '버스는 찾지 않음');
    eq(asked[0].minTransferTime, '7', '갈아타는 최소 시간');
    eq([asked[0].fromPlace, asked[0].time, asked[0].arriveBy], ['35.6896,139.7006', iso(soon, '10:00'), 'false'], '좌표와 시각만 보냄');
    eq(JSON.stringify(JSON.parse(JSON.stringify(r.info))).length < 4000, true, '저장 크기');

    const n = asked.length;
    await m.recommendTransitRoutes({ mode: 'train', from, to });
    eq(asked.length, n, '같은 검색은 다시 부르지 않음');

    const move = m.moveFromRecommendation(r);
    const steps = m.buildMoveSteps(from, to, move);
    eq(steps.map((s) => [s.kind, s.destName, s.timeText]), [
      ['walk', '甲', '00:03(200m)'], ['train', '乙', '10:03→10:17'], ['transfer', '乙', '00:04'], ['train', '丙', '10:21→12:32'], ['walk', '나', '00:08(420m)'],
    ], '이동 단계');
    eq(steps.reduce((s, x) => s + x.min, 0), move.min, '단계의 합 = 전체 시간');
    const segs = m.buildLegSegments(A, B, undefined, 0, move);
    eq(segs.filter((s) => s.isMain).map((s) => [s.label, s.pts.length]), [['JR', 2], ['노조미 253호', 3]], '지도 선은 열차마다 선로 좌표로');
    eq(m.buildFocusedStepParts({ from: A, to: B, move })[3].pts.length, 3, '집중 지도도 선로 좌표로');

    // 6) 시각에 맞춰 닿기: 늦게 떠나는 편부터
    answer = () => ({ itineraries: [trip(soon, T1), trip(soon, T2, 'ひかり5号'), { ...trip(soon, T2), startTime: iso(soon, '10:20') }] });
    const by = await m.recommendTransitRoutes({ mode: 'train', from: { ...A }, to: { ...B, date: soon, time: '13:30' } });
    eq([asked.at(-1).arriveBy, by.map((x) => x.info.selectedDeparture && x.title.slice(0, 13))], ['true', ['10:20 → 13:10', '10:00 → 12:40']], '늦게 떠나는 편부터');

    // 7) 시간표가 없는 먼 날
    const end = plus(today, 80);
    answer = (q) => (Date.parse(q.time) >= Date.parse(`${end}T00:00:00Z`)
      ? { error: `query time is outside of loaded timetable window [${plus(today, -30)} 00:00, ${end} 00:00[` }
      : { itineraries: [trip(new Date(Date.parse(q.time) + 9 * 3600_000).toISOString().slice(0, 10), T1)] });
    const far = plus(today, 200);
    const farList = await m.recommendTransitRoutes({ mode: 'train', from: { ...A, date: far, end: '10:00' }, to: { ...B, date: far } });
    const used = farList[0].info.guidance?.match(/요일인 (\S+) 시간표/)?.[1];
    eq([!!used && used < end, used && weekday(used)], [true, weekday(far)], '먼 날은 같은 요일 시간표로 찾고 알림');

    // 8) 못 찾음 · 끊김
    const other = (k) => ({ from: { ...A, lat: A.lat + k, date: soon, end: '10:00' }, to: { ...B, date: soon } });
    answer = () => ({ itineraries: [] });
    const none = await m.searchJapanRail(other(0.01).from, other(0.01).to);
    eq(none, { ok: false, reason: 'none' }, '편이 없음');
    answer = () => new Response('<html>429</html>', { status: 429 });
    const o = other(0.02);
    eq(await m.searchJapanRail(o.from, o.to), { ok: false, reason: 'unreachable' }, '너무 잦아 거절됨');
    eq((await m.recommendTransitRoutes({ mode: 'train', ...o })).length > 0, true, '거절돼도 어림 후보는 남음');
    answer = () => ({ itineraries: [trip(soon, T1)] });
    eq((await m.searchJapanRail(o.from, o.to)).ok, true, '실패는 기억하지 않고 다시 찾음');

    // 9) 「대중교통」도 같은 열차 편, 규슈에서도 찾음
    answer = () => ({ itineraries: [trip(soon, T1)] });
    const bus = await m.recommendTransitRoutes({ mode: 'bus', from, to });
    eq(bus.map((x) => [x.id, x.mode]), [['jp-rail-0', 'train']], '일본 「대중교통」은 열차 편');
    const before = asked.length;
    const kyushu = await m.recommendTransitRoutes({ mode: 'bus', from: { name: '하카타', lat: 33.5902, lng: 130.4207, date: soon, end: '10:00' }, to: { name: '벳푸', lat: 33.2795, lng: 131.5005, date: soon } });
    eq([asked.length - before, kyushu[0].id], [2, 'jp-rail-0'], '하카타 → 벳푸(신칸센이 섞여 신칸센을 뺀 편도 찾음)');
    eq([asked.at(-1).transitModes.includes('REGIONAL_RAIL'), /(^|,)(RAIL|HIGHSPEED_RAIL|BUS)(,|$)/.test(asked.at(-1).transitModes)], [true, false], '두 번째는 신칸센 · 버스 없이');
    eq([kyushu.length, kyushu[0].info.fare.unknown.includes('신칸센')], [1, true], '같은 편은 한 번만, 신칸센 요금은 모름');
    answer = () => ({ itineraries: [] });
    const miss = await m.recommendTransitRoutes({ mode: 'bus', ...other(0.03) });
    eq([miss.map((x) => x.id), miss[0].info.headwayText.includes('찾지 못함')], [['bus-metro'], true], '못 찾으면 까닭을 적은 어림 후보 하나');

    // 10) 일본 밖은 부르지 않음
    const k = asked.length;
    await m.recommendTransitRoutes({ mode: 'train', from: { name: '서울역', lat: 37.5547, lng: 126.9707 }, to: { name: '부산역', lat: 35.1151, lng: 129.0414 } });
    eq(asked.length, k, '한국 구간은 Transitous를 부르지 않음');
  }
} finally {
  globalThis.fetch = origFetch;
  rmSync(tmp, { recursive: true, force: true });
}
if (!live) {
  console.log(`일본 철도 편 찾기: 통과 ${pass} · 실패 ${fails.length}`);
  if (fails.length) {
    console.log(fails.map((f) => `  실패: ${f}`).join('\n'));
    process.exit(1);
  }
}
