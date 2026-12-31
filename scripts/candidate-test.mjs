/**
 * 일정의 후보(Plan B ~) 시험(services/planCandidates.ts): 순서 바꾸기 · 다음 일정으로 넣기 · 짧은 설명 · 주차 한 줄. 네트워크 안 씀.
 *   node scripts/candidate-test.mjs
 */
import { build } from 'esbuild';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = await build({
  stdin: { contents: "export * from './src/services/planCandidates.ts'; export { compareEntries } from './src/types/plan.ts';", resolveDir: root, loader: 'ts' },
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
const A = (id, x = {}) => ({ id, name: `후보${id}`, ...x });
const ids = (l) => l.map((x) => x.id).join('');

const abc = [A('b'), A('c'), A('d')];
eq(ids(m.moveAlternative(abc, 0, 2)), 'cdb', '아래로');
eq(ids(m.moveAlternative(abc, 2, 0)), 'dbc', '위로');
eq([m.moveAlternative(abc, 1, 1) === abc, m.moveAlternative(abc, 0, 9) === abc, m.moveAlternative(abc, 7, 0) === abc], [true, true, true], '바뀔 것이 없으면 그대로');
eq(ids(abc), 'bcd', '받은 목록은 고치지 않음');
eq(m.moveAlternative([A('b', { label: 'Plan B' }), A('c', { label: '비 올 때' })], 0, 1).map((a) => a.label ?? null), ['비 올 때', null], '차례 이름표만 뺌');

const D = '2025-03-01';
const E = (id, time, x = {}) => ({ id, name: id, date: D, ...(time ? { time } : {}), ...x });
const sorted = (l) => l.slice().sort(m.compareEntries);
const plan = [
  E('1', '09:00'),
  E('2', '12:00', { category: 'meal', meal: 'lunch', memo: '점심', move: { min: 5 }, src: { id: 'x', r: 'r', h: 'h' }, alternatives: [A('b'), A('c', { lat: 35, lng: 129, label: 'Plan C', memo: '국밥', details: { rating: '구글 4.1' } }), A('d')] }),
  E('3', '12:00'),
  E('4', '15:00'),
];
const got = sorted(m.addFollowUp(plan, '2', 'c', 'new'));
eq(got.map((e) => e.id), ['1', '2', 'new', '3', '4'], '바로 뒤에(같은 시각이 있어도)');
eq(got[2], { name: '후보c', lat: 35, lng: 129, memo: '국밥', details: { rating: '구글 4.1' }, id: 'new', date: D, time: '12:00', category: 'meal', meal: 'lunch', alternatives: [A('b'), A('d')] }, '새 일정: 후보의 값 + 날짜 · 분류, 남은 후보를 옮김');
eq(['alternatives' in got[1], got[1].move, got[1].memo], [false, { min: 5 }, '점심'], '앞 일정은 후보만 빠짐');
eq(plan[1].alternatives.length, 3, '받은 일정은 고치지 않음');
const car = (move, by = 'car') => m.comesByCar(move, by);
eq([car({ by: '자차 (5.3km)' }), car({ by: '자차 · 고속도로', mode: 'car' }), car({ by: '렌트' }), car(undefined), car({ min: 5 })], [true, true, true, true, true], '차로 닿음(안 적었으면 헤더 기준)');
eq([car({ by: '셔틀버스' }), car({ by: '도보 (50m)' }), car({ by: '지하철', mode: 'train' }), car({ by: '택시', mode: 'car' }), car({ by: '자차' }, 'transit'), car(undefined, 'transit')], [false, false, false, false, false, false], '차로 닿지 않음');
const only = m.addFollowUp([E('2', '12:00', { alternatives: [A('b')] })], '2', 'b', 'new');
eq('alternatives' in only[1], false, '남은 후보가 없으면 칸도 없음');
const at = (end, next) => m.addFollowUp([E('2', '12:00', { end, alternatives: [A('b')] }), ...(next ? [E('3', next)] : [])], '2', 'b', 'new')[1].time;
eq([at('13:30'), at('13:30', '13:00'), at('13:30', '14:00'), at('01:00')], ['13:30', '13:00', '13:30', '12:00'], '시각: 끝 시각 · 다음 일정을 넘지 않음 · 자정을 넘기면 시작 시각');
eq(sorted(m.addFollowUp([E('0'), E('2', undefined, { alternatives: [A('b')] }), E('3', '08:00')], '2', 'b', 'new')).map((e) => e.id), ['0', '2', 'new', '3'], '시각이 없는 일정');
let threw = false;
try { m.addFollowUp(plan, '2', '없음', 'new'); } catch { threw = true; }
eq(threw, true, '없는 후보');

const B = (details, memo) => m.blurbOf({ name: 'x', memo, details });
eq([B({ summary: '바다 전망', menuName: '물회' }, '메모'), B({ menuName: '물회' }), B(undefined, '첫 문장. 둘째 문장'), B(undefined, '첫 줄\n둘째'), B(undefined), B({ summary: '가'.repeat(30) }).length], ['바다 전망', '물회', '첫 문장', '첫 줄', '', 22], '짧은 설명');

const P = (parking) => m.parkingLine({ name: 'x', details: { parking } });
eq([P({ onsite: true, note: '블로그 2곳: 무료' }), P({ lots: [{ name: 'A' }, { name: 'B' }] }), P({ note: '골목 주차 어려움' }), P(undefined), P({})],
  [{ ok: true, text: '주차 가능 · 블로그 2곳: 무료' }, { ok: false, text: '주변 주차장 2곳' }, { ok: false, text: '골목 주차 어려움' }, null, null], '주차 한 줄');

console.log(`통과 ${pass}, 실패 ${fails.length}`);
if (fails.length) {
  console.log(fails.map((f) => `- ${f}`).join('\n'));
  process.exit(1);
}
