/** 일정 상자의 분류에서 숙박으로 바꾸기(services/entryToStay.ts). node scripts/entry-to-stay-test.mjs */
import { build } from 'esbuild';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = await build({ stdin: { contents: ["export * from './src/services/entryToStay.ts';", "export { DEFAULT_CATEGORIES, isStayCategory, categoryIcon } from './src/services/categories.ts';"].join('\n'), resolveDir: root, loader: 'ts' }, bundle: true, write: false, format: 'esm', logLevel: 'error', define: { 'import.meta.env': '{}' } });
const m = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString('base64')}`);
let pass = 0;
const fails = [];
const eq = (got, want, name) => (JSON.stringify(got) === JSON.stringify(want) ? pass++ : fails.push(`${name}\n    나온 값 ${JSON.stringify(got)}\n    바란 값 ${JSON.stringify(want)}`));
const [D, N, N2] = ['2027-01-01', '2027-01-02', '2027-01-03'];
const S = (id, name, checkIn, checkOut, more = {}) => ({ id, name, checkIn, checkOut, ...more });
const mv = (by) => ({ min: 10, by });
const E = (id, date, time, more = {}) => ({ id, name: id, date, time, lat: 35.1, lng: 129.1, ...more });

eq(m.DEFAULT_CATEGORIES.filter(m.isStayCategory).map((c) => c.name), ['숙박'], '기본 분류에 숙박');
eq([m.isStayCategory({ id: 'cat-x', name: '숙박' }), m.isStayCategory({ id: 'meal', name: '식사' }), m.categoryIcon({ id: 'cat-x', name: '숙소' })], [true, false, 'bed'], '사람이 만든 숙박 분류도 알아봄');

const mine = [S('h', '우리집', D, N), S('t', '바다호텔', N2, '2027-01-04')];
const before = [S('o', '산장', '2026-05-01', '2026-05-02')];
const pick = (name, date = D, located = false) => m.pickKnownStay({ name, date, located }, mine, before)?.id;
eq([pick(''), pick('', N2), pick('숙소 도착', N2), pick('', D, true)], ['h', 't', 't', undefined], '이름이 없으면 날짜가 가까운 숙소, 위치를 적었으면 그대로');
eq([pick('산장'), pick('바다호텔 체크인', D, true), pick('집 도착·잠시 휴식', D, true), pick('새 펜션 이름')], ['o', 't', 'h', undefined], '이름이 맞는 숙소');
eq(m.pickKnownStay({ name: '', date: D, located: false }, [], before)?.id, 'o', '이 플랜에 숙소가 없으면 전에 쓴 숙소');
eq(m.pickKnownStay({ name: '', date: D, located: false }, [], []), undefined, '전에 쓴 숙소가 없음');
eq([m.stayOnNight(mine, D)?.id, m.stayOnNight(mine, N)?.id, m.stayOnNight(mine, '')], ['h', undefined, undefined], '그 밤의 숙박');

const day = [E('a', D, '18:00'), E('x', D, '21:00', { move: mv('a>x') }), E('n', N, '09:00', { move: mv('x>n') })];
{
  const r = m.entryToStay(day, [], 'x', S('s', '숙소', D, N, { lat: 35.1, lng: 129.1 }));
  eq([r.entries.map((e) => e.id), r.stays.map((s) => s.id)], [['a', 'n'], ['s']], '일정 대신 숙박');
  eq([r.entries[0].moveAfter?.by, r.entries[1].move?.by], ['a>x', 'x>n'], '같은 곳이면 오가던 이동을 이어 씀');
}
{
  const r = m.entryToStay(day, [], 'x', S('s', '숙소', D, N, { lat: 35.3, lng: 129.1 }));
  eq([r.entries[0].moveAfter, r.entries[1].move], [undefined, undefined], '다른 곳이면 지움');
}
{
  const mid = [...day.slice(0, 2), E('c', D, '23:00', { move: mv('x>c') }), E('n', N, '09:00')];
  const r = m.entryToStay(mid, [], 'x', S('s', '숙소', D, N, { lat: 35.1, lng: 129.1, checkInFrom: '21:00' }));
  eq([r.entries[0].moveAfter?.by, r.entries[1].move?.by], ['a>x', 'x>c'], '체크인 시각이 있으면 그 자리');
}
eq((() => { try { m.entryToStay(day, [], 'zz', S('s', 's', D, N)); } catch (e) { return e.message.slice(0, 6); } })(), '고칠 일정을', '없는 일정');
for (const f of fails) console.log(`실패: ${f}`);
console.log(`일정 → 숙박: 통과 ${pass}, 실패 ${fails.length}`);
process.exit(fails.length ? 1 : 0);
