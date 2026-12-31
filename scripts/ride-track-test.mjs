/**
 * 이동 구간 위치 추적(components/rideTrack.ts) 시험: 길에 맞추기 · 알림 차례 · 위치가 끊길 때. 네트워크 안 씀.
 * 역과 자리는 모두 지어낸 것이다.
 *   node scripts/ride-track-test.mjs
 */
import { build } from 'esbuild';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = await build({
  stdin: { contents: "export * from './src/components/rideTrack.ts';", resolveDir: root, loader: 'ts' },
  bundle: true, write: false, format: 'esm', platform: 'node', logLevel: 'error', define: { 'import.meta.env': '{}' },
});
const m = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString('base64')}`);

let pass = 0;
const fails = [];
const eq = (got, want, name) => {
  const [a, b] = [JSON.stringify(got), JSON.stringify(want)];
  if (a === b) pass++;
  else fails.push(`${name}\n    나온 값 ${a}\n    바란 값 ${b}`);
};

// 북쪽으로 1km마다 역: 걷기 0.5km → 가선 5정거장 → 나역 환승 → 나선(동쪽) 2정거장 → 걷기 0.4km
const KM = 1 / 111.195;
const at = (n, e = 0) => ({ lat: 35 + n * KM, lng: 129 + (e * KM) / Math.cos((35 * Math.PI) / 180) });
const stops = (list) => list.map(([name, n, e]) => ({ name, ...at(n, e) }));
const A = stops([['가1', 0], ['가2', 1], ['가3', 2], ['가4', 3], ['가5', 4], ['나역', 5]]);
const B = stops([['나역', 5], ['나2', 5, 1], ['나3', 5, 2]]);
const mk = (kind, pts, min, step, more = {}) => ({ step: { kind, transport: kind, ...step }, pts, weightMin: min, label: kind === 'walk' ? `도보 ${min}분` : kind, ...more });
const parts = [
  mk('walk', [at(0, -0.5), at(0)], 7, { destName: '가1' }),
  mk('subway', A, 10, { destName: '나역', transport: '가선' }, { stopMarkers: A, stopProgressFracs: [0, 0.2, 0.4, 0.6, 0.8, 1] }),
  mk('transfer', [at(5), at(5)], 4, { destName: '나역', toLineName: '나선' }),
  mk('subway', B, 4, { destName: '나3', transport: '나선' }, { stopMarkers: B, stopProgressFracs: [0, 0.5, 1] }),
  mk('walk', [at(5, 2), at(5, 2.4)], 6, { destName: '숙소' }),
].map((p, idx) => ({ ...p, idx }));

const ride = (fixes, from = m.EMPTY_RIDE, step = 10_000) => {
  let st = from;
  const got = [];
  fixes.forEach(([n, e = 0, accuracy = 20], i) => {
    const r = m.onFix(parts, st, { ...at(n, e), accuracy }, i * step);
    st = r.st;
    got.push(...r.alerts.map((a) => a.key));
  });
  return { st, got };
};
const line = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => a.map((x, k) => x + ((b[k] - x) * i) / n));

const full = ride([...line([0, -0.5], [0, 0], 10), ...line([0, 0], [5, 0], 50), ...line([5, 0], [5, 2], 20), ...line([5, 2], [5, 2.4], 10)]);
eq(full.got, ['arrive:0', 'prep:1', 'arrive:1', 'prep:3', 'arrive:3', 'done'], '처음부터 끝까지 알림이 한 번씩 차례대로');
eq(full.st.done, true, '목적지에서 끝남');

eq(ride([[2.5]]).got, [], '타고 가는 중에 켜면 조용함');
eq(ride([[2.5]]).st.pos.idx, 1, '타고 가는 중에 켜도 그 구간');
const near = m.onFix(parts, m.EMPTY_RIDE, { ...at(4.2), accuracy: 30 }, 0);
eq([near.alerts[0].title, near.alerts[0].body], ['곧 내리세요 · 나역', '나선으로 갈아타기 → 나3'], '한 정거장 앞 글');
eq(ride([[3.7]]).got, [], '두 정거장 앞에서는 아직');
eq(ride([[2.5], [4.2], [4.1], [4.3]]).got, ['prep:1'], '위치가 흔들려도 한 번만');

eq(ride([[2.5, 0, 1500]]).st.pos, null, '너무 흐린 위치는 안 씀');
eq(ride([[4.4], [4.9, 0, 900]]).got, ['prep:1'], '흐린 위치로는 도착이라 하지 않음');
eq(ride([[2.5], [2.5, 9]]).st.off, true, '길에서 벗어남');
eq(ride([[2.5], [2.5, 9], [3]]).st.off, false, '길로 돌아옴');
eq(ride([[2.5], [2.5, 0.6]]).st.pos.idx, 1, '지하철은 오차가 커도 그 구간');
eq(ride([[4.4], [5, 1.2]]).st.pos.idx, 3, '환승역을 놓쳐도 다음 노선으로');

// 끊김: 2.5km(절반) 자리에서 위치가 멈춤. 10분 구간이라 1분에 0.1씩
const { st } = ride([[2.5]]);
eq(m.shownPos(parts, st, 20_000).est, false, '잠깐 끊긴 것은 그대로');
const p2 = m.shownPos(parts, st, 120_000);
eq([p2.est, Math.round(p2.frac * 100)], [true, 70], '끊기면 시간으로 짐작');
eq(m.shownPos(parts, st, 3_600_000).frac, 1, '구간 끝을 넘지 않음');
eq(m.onTick(parts, st, 120_000).alerts.length, 0, '아직 멀면 조용함');
const t = m.onTick(parts, st, 180_000);
eq([t.alerts[0].key, t.alerts[0].title], ['est:1', '곧 나역 (예상)'], '짐작 알림');
eq(m.onTick(parts, t.st, 185_000).alerts.length, 0, '짐작 알림도 한 번만');
eq(m.onFix(parts, t.st, { ...at(4.2), accuracy: 30 }, 200_000).alerts.map((a) => a.key), ['prep:1'], '위치가 돌아오면 진짜 알림');
const walking = ride([[0, -0.4]]).st;
eq(m.shownPos(parts, walking, 600_000).est, false, '걷기는 짐작하지 않음');

const car = [mk('car', [at(0), at(30)], 30, { destName: '집', transport: '자차' })].map((p) => ({ ...p, idx: 0 }));
eq(Math.round(m.prepFrac(car[0]) * 100), 90, '정거장이 없으면 3분 앞');
eq(m.prepFrac({ ...parts[1], step: { ...parts[1].step, stopsCount: 10 } }) > 0.88, true, '자료에 역이 빠졌으면 늦춤');
eq(m.prepFrac(mk('bus', [at(0), at(5)], 20, { destName: '앞', stopsCount: 10 })) > 0.87, true, '정거장 수만 알 때');

for (const f of fails) console.log(`✗ ${f}`);
console.log(`위치 추적: 통과 ${pass}, 실패 ${fails.length}`);
if (fails.length) process.exitCode = 1;
