/** 일정을 끌어서 옮기기(services/entryDrag.ts). node scripts/entry-drag-test.mjs */
import { build } from 'esbuild';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = await build({ entryPoints: [join(root, 'src/services/entryDrag.ts')], bundle: true, write: false, format: 'esm', logLevel: 'error' });
const { dragRow, dropTime, canDrag } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString('base64')}`);
let pass = 0;
const fails = [];
const eq = (got, want, name) => (JSON.stringify(got) === JSON.stringify(want) ? pass++ : fails.push(`${name}\n    나온 값 ${JSON.stringify(got)}\n    바란 값 ${JSON.stringify(want)}`));
const [D, N] = ['2027-01-01', '2027-01-02'];
const mv = (by) => ({ min: 10, by });
const E = (id, date, time, more = {}) => ({ id, name: id, date, ...(time ? { time } : {}), ...more });
const day = [E('a', D, '08:00'), E('b', D, '10:00', { move: mv('a>b') }), E('c', D, '12:00', { move: mv('b>c') }), E('d', D, '14:00', { move: mv('c>d'), moveAfter: mv('d>집') }), E('n', N, '09:00', { move: mv('집>n') })];
const stays = [{ id: 's', name: '숙소', checkIn: D, checkOut: N }];
const get = (l, id) => l.find((e) => e.id === id);
const at = (l, id) => [get(l, id).date, get(l, id).time];
const by = (l) => l.map((e) => `${e.id}:${e.move?.by ?? '-'}`).join(' ');
const drop = (id, date, after, list = day, st = stays) => dragRow(list, st, id, { date, after }).entries;

eq(drop('b', D, 'a') === day, true, '제자리면 그대로(편집)');
{
  const x = dragRow(day, stays, 'd', { date: D, after: 'stay:s' });
  eq([x.stays[0].visits, at(x.entries, 'd')], [[{ date: D, time: '13:00' }], [D, '14:00']], '시각 없는 숙소 뒤에 놓으면 숙소가 먼저(대실 · 잠깐 들르기)');
  eq([get(x.entries, 'd').move, get(x.entries, 'd').moveAfter], [undefined, undefined], '앞뒤가 바뀐 이동은 지움');
  const y = dragRow(day, stays, 'stay:s', { date: D, after: 'b' });
  eq([y.stays[0].visits, y.to, y.entries.map((e) => e.time)], [[{ date: D, time: '11:00' }], { date: D, time: '11:00' }, day.map((e) => e.time)], '숙소도 끌어서 옮김');
  eq(by(y.entries), 'a:- b:a>b c:- d:c>d n:-', '숙소가 끼거나 빠진 자리의 이동만 지움');
  eq(dragRow(day, stays, 'stay:s', { date: D, after: 'd' }).stays === stays, true, '숙소도 제자리면 그대로');
  eq(dragRow(day, stays, 'stay:s', { date: N, after: 'n' }).stays[0].visits, [{ date: N }], '다른 날의 끝');
  const two = [{ ...stays[0], visits: [{ date: D, time: '11:00' }, { date: D }] }];
  eq(dragRow(day, two, 'stay:s#1', { date: D, after: 'a' }).stays[0].visits, [{ date: D, time: '11:00' }, { date: D, time: '09:00' }], '여러 번 들르는 줄 가운데 하나만');
  const home = [{ id: 'h', name: '우리집', checkIn: D, checkOut: N }];
  eq(dragRow(day, home, 'stay:h', { date: D, after: 'c' }).stays[0], { id: 'h', name: '우리집', checkIn: D, checkOut: N, checkInFrom: '13:00' }, '집은 귀가 시각으로');
}
eq(drop('a', D, null) === day, true, '맨 앞의 일정을 맨 앞에');
{
  const x = drop('b', D, 'c');
  eq(at(x, 'b'), [D, '13:00'], '한 시간 뒤');
  eq(x.map((e) => e.id), ['a', 'c', 'b', 'd', 'n'], '차례');
  eq(by(x), 'a:- c:- b:- d:- n:집>n', '앞이 바뀐 이동만 지움');
  eq(get(x, 'd').moveAfter.by, 'd>집', '다음이 그대로인 이동은 남김');
}
eq(at(drop('d', D, null), 'd'), [D, '07:00'], '맨 앞: 첫 일정 한 시간 전');
eq(get(drop('d', D, null), 'd').moveAfter, undefined, '숙소로 가던 이동은 지움');
eq(at(drop('a', D, 'stay:s'), 'a'), [D, '16:00'], '숙소 다음, 그날의 끝');
eq(at(drop('d', D, 'a', [E('a', D, '08:00'), E('b', D, '08:40'), E('d', D, '14:00')]), 'd'), [D, '08:20'], '틈이 좁으면 가운데');
eq(at(drop('d', D, 'a', [E('a', D, '08:00', { end: '09:30' }), E('b', D, '11:00'), E('d', D, '14:00')]), 'd'), [D, '09:30'], '앞 일정의 끝 시각');
eq(at(drop('c', N, 'n'), 'c'), [N, '12:00'], '다른 날로 옮겨도 맞으면 적은 시각 그대로');
eq(at(drop('c', N, null), 'c'), [N, '08:00'], '다른 날의 맨 앞');
eq(at(drop('n', D, 'd'), 'n'), [D, '15:00'], '앞날의 끝으로');
{
  const same = [E('a', D, '10:00'), E('b', D, '10:00'), E('c', D, '12:00')];
  const x = drop('c', D, 'a', same, []);
  eq([x.map((e) => e.id), at(x, 'c')], [['a', 'c', 'b'], [D, '10:00']], '같은 시각 사이에도 놓은 차례');
}
{
  const free = [E('u', D), E('v', D), E('c', D, '12:00', { end: '13:00' })];
  const x = drop('c', D, 'u', free, []);
  eq([x.map((e) => e.id), get(x, 'c').time, get(x, 'c').end], [['u', 'c', 'v'], undefined, undefined], '시각 없는 일정 사이');
  eq(at(drop('u', D, 'c', free, []), 'u'), [D, '13:00'], '시각 없는 일정을 시각 있는 일정 뒤로');
}
eq([get(drop('d', D, 'a', [E('a', D, '08:00'), E('b', D, '12:00'), E('d', D, '14:00', { end: '15:30' })]), 'd').end], ['10:30'], '끝 시각은 길이를 지킴');
eq(at(drop('b', D, 't', [E('b', D, '07:00'), E('t', D, '09:00', { transport: { kind: 'train', arriveTime: '11:20' } })], []), 'b'), [D, '11:20'], '교통편 뒤는 도착한 때');
eq(at(drop('b', D, 't', [E('b', D, '07:00'), E('t', D, '23:30')], []), 'b'), [D, '23:59'], '자정을 넘기지 않음');
eq(get(drop('c', N, 'n', day.map((e) => (e.id === 'c' ? { ...e, details: { visitDate: D } } : e))), 'c').details.visitDate, N, '방문일도 함께');
eq(!canDrag(E('stay:s', D)) || canDrag(E('t', D, '09:00', { transport: { kind: 'train' } })) || canDrag({ ...E('x', D), name: '[일정 분리] x' }), false, '교통편 · 분리 표시는 옮기지 않음(숙소는 옮김)');
{
  const c = day.map((e) => (e.id === 'b' ? { id: 'b', name: 'b', date: D, time: '10:00', cancelled: true, cancelledMoves: { move: mv('a>b'), from: 'a' } } : e));
  const x = drop('b', D, 'c', c);
  eq([get(x, 'b').cancelledMoves.from, by(x)], ['a', 'a:- c:b>c b:- d:c>d n:집>n'], '취소한 일정을 옮기면 다른 이동은 그대로');
}
eq(day.map((e) => dropTime(day, stays, e.id, { date: e.date, after: { a: null, b: 'a', c: 'b', d: 'c', n: null }[e.id] })), [null, null, null, null, null], '모두 제자리');
for (const f of fails) console.log(`실패: ${f}`);
console.log(`끌어서 옮기기: 통과 ${pass}, 실패 ${fails.length}`);
process.exit(fails.length ? 1 : 0);
