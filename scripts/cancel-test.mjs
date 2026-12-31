/**
 * 일정 참여 취소 · 다시 참여(entryCancel.ts)와 저장 · 공유 · 검증에서의 처리 시험. 네트워크 안 씀.
 *   node scripts/cancel-test.mjs
 */
import { build } from 'esbuild';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = await build({
  stdin: { contents: ['services/entryCancel', 'services/stayOrder', 'services/feasibility', 'services/byosPlan', 'services/share', 'types/plan'].map((f) => `export * from './src/${f}.ts';`).join('\n'), resolveDir: root, loader: 'ts' },
  bundle: true, write: false, format: 'esm', platform: 'node', logLevel: 'error', define: { 'import.meta.env': '{}' },
});
const tmp = mkdtempSync(join(tmpdir(), 'plans-cancel-test-'));
writeFileSync(join(tmp, 'mod.mjs'), out.outputFiles[0].text);
let m;
try { m = await import(pathToFileURL(join(tmp, 'mod.mjs')).href); } finally { rmSync(tmp, { recursive: true, force: true }); }

let pass = 0;
const fails = [];
const eq = (got, want, name) => {
  const [a, b] = [JSON.stringify(got), JSON.stringify(want)];
  if (a === b) pass++;
  else fails.push(`${name}\n    나온 값 ${a}\n    바란 값 ${b}`);
};
const mv = (by) => ({ min: 10, by });
const E = (id, date, time, extra = {}) => ({ id, name: id, date, time, lat: 35, lng: 129, ...extra });
const D = '2027-01-01';
const get = (list, id) => list.find((e) => e.id === id);
const NONE = new Map();

const day = [E('a', D, '08:00'), E('b', D, '10:00', { move: mv('a>b') }), E('c', D, '12:00', { move: mv('b>c') }), E('d', D, '14:00', { move: mv('c>d'), moveAfter: mv('d>집') })];
const stays = [{ id: 's', name: '숙소', checkIn: D, checkOut: '2027-01-02' }];
{
  const x = m.cancelEntry(day, stays, 'b');
  eq([get(x, 'b').cancelled, get(x, 'b').move, get(x, 'c').move, get(x, 'd').move?.by], [true, undefined, undefined, 'c>d'], '취소: 오는 이동과 다음으로 가던 이동만 지움');
  eq(m.neighborsOf(x, stays, NONE, 'c').prev.id, 'a', '다음 일정의 출발은 취소 전 일정');
  eq(m.neighborsOf(x, stays, NONE, 'a').next.id, 'c', '앞 일정의 다음은 그다음 일정');
  eq(m.moveSlots(x, stays, 'b'), {}, '취소한 일정에는 이동 자리가 없음');
  eq(m.mapEntriesOf(x).map((e) => e.id), ['a', 'c', 'd'], '지도에서 빠짐');
  eq(m.prevOf(x, [], get(x, 'c')).id, 'a', '일정 검증도 앞 일정에서');
  eq(m.checkPlan({ entries: x.map((e) => ({ ...e, meal: 'lunch' })) }, false, D).some((r) => r.entry.id === 'b'), false, '취소한 일정은 검증하지 않음');
  eq(m.restoreEntry(x, stays, 'b'), day.map((e) => ({ ...e })), '바로 되돌리면 처음과 같음');
  const picked = x.map((e) => (e.id === 'c' ? { ...e, move: mv('a>c') } : e));
  eq(get(m.restoreEntry(picked, stays, 'b'), 'c').move.by, 'b>c', '되돌리면 취소한 동안 고른 이동 대신 원래 이동');
  // 이어서 둘을 취소하고 어느 차례로 되돌려도 맞지 않는 이동이 남지 않는다
  const two = m.cancelEntry(picked, stays, 'c');
  eq([get(two, 'd').move, m.neighborsOf(two, stays, NONE, 'd').prev.id], [undefined, 'a'], '이어서 취소');
  const bFirst = m.restoreEntry(m.restoreEntry(two, stays, 'b'), stays, 'c');
  eq([get(bFirst, 'b').move.by, get(bFirst, 'c').move, get(bFirst, 'd').move.by], ['a>b', undefined, 'c>d'], '먼저 취소한 것부터 되돌리기: 앞이 달라진 이동은 비움');
  const cFirst = m.restoreEntry(m.restoreEntry(two, stays, 'c'), stays, 'b');
  eq(cFirst.map((e) => e.move?.by), [undefined, 'a>b', 'b>c', 'c>d'], '나중 것부터 되돌리기');
}
{
  const x = m.cancelEntry(day, stays, 'd');
  eq([get(x, 'd').moveAfter, get(x, 'c').move.by, m.neighborsOf(x, stays, NONE, 'c').next.id], [undefined, 'b>c', 'stay:s'], '마지막 일정 취소: 앞 일정에서 숙소로');
  const home = x.map((e) => (e.id === 'c' ? { ...e, moveAfter: mv('c>집') } : e));
  const y = m.restoreEntry(home, stays, 'd');
  eq([get(y, 'c').moveAfter, get(y, 'd').move.by, get(y, 'd').moveAfter.by], [undefined, 'c>d', 'd>집'], '되돌리면 숙소로 가던 이동도 제자리');
}
{
  const next = [...day, E('n', '2027-01-02', '09:00', { move: mv('집>n') })];
  eq(get(m.cancelEntry(next, stays, 'd'), 'n').move.by, '집>n', '숙소에서 출발하는 다음 날 이동은 그대로');
  eq(get(m.cancelEntry(next, [], 'd'), 'n').move, undefined, '숙소 없이 이어지는 다음 날 이동은 지움');
  eq(get(m.cancelEntry(day, stays, 'a'), 'b').move, undefined, '첫 일정 취소');
}
{
  const plan = { id: 'p', title: 't', entries: m.cancelEntry(day, stays, 'b'), stays, rev: 1 };
  const { doc } = m.planToByos(plan);
  eq(m.byosToPlan(doc).entries.map((e) => [e.id, e.cancelled, e.cancelledMoves]), plan.entries.map((e) => [e.id, e.cancelled, e.cancelledMoves]), '저장 형식 왕복');
  const shared = m.buildShareCopy(plan, m.DEFAULT_SCOPE).entries.find((e) => e.id === 'b');
  eq([shared.cancelled, 'cancelledMoves' in shared], [true, false], '공유 사본: 표시만 있고 지운 이동은 없음');
}
for (const f of fails) console.log(`실패: ${f}`);
console.log(`참여 취소: 통과 ${pass}, 실패 ${fails.length}`);
process.exit(fails.length ? 1 : 0);
