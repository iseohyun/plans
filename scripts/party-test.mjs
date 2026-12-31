/**
 * 갈라져 다니는 일행(party.ts): 사람마다 앞뒤 일정 · 이동 · 숙소, 합류/분리, 공유 사본의 이름 가리기. 네트워크 안 씀.
 *   node scripts/party-test.mjs
 */
import { build } from 'esbuild';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = await build({
  stdin: { contents: ['services/party', 'services/stayOrder', 'services/entryCancel', 'services/entryDrag', 'services/feasibility', 'components/planFocus'].map((f) => `export * from './src/${f}.ts';`).join('\n'), resolveDir: root, loader: 'ts' },
  bundle: true, write: false, format: 'esm', platform: 'node', logLevel: 'error', define: { 'import.meta.env': '{}' },
});
const tmp = mkdtempSync(join(tmpdir(), 'plans-party-test-'));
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

// 지어낸 자료: 가(나)와 나는 따로 와서 만나고, 함께 다니다 헤어진다
const travelers = [{ id: 'b', name: '나나' }, { id: 'a', name: '가가', me: true }];
let k = 0;
const e = (id, date, time, who, more = {}) => ({ id, date, time, name: id, lat: 33 + ++k / 100, lng: 130 + k / 100, ...(who ? { who } : {}), ...more });
const entries = [
  e('b항구', '2020-01-01', '13:00', ['b']),
  e('a공항', '2020-01-01', '16:00', ['a']),
  e('만남', '2020-01-01', '17:30', undefined, { move: { min: 5, by: '도보' }, partyMoves: [{ who: ['b'], min: 40, by: '버스' }] }),
  e('시장', '2020-01-02', '10:00'),
  e('역', '2020-01-02', '20:30'),
  e('b성', '2020-01-03', '10:00', ['b']),
  e('a절', '2020-01-03', '11:00', ['a']),
];
const stays = [
  { id: 's1', name: '함께 숙소', checkIn: '2020-01-01', checkOut: '2020-01-02' },
  { id: 'sa', name: '가 숙소', checkIn: '2020-01-02', checkOut: '2020-01-03', who: ['a'] },
  { id: 'sb', name: '나 숙소', checkIn: '2020-01-02', checkOut: '2020-01-03', who: ['b'] },
];
const points = new Map([['s1', { lat: 34, lng: 131 }], ['sa', { lat: 34.1, lng: 131.1 }], ['sb', { lat: 34.2, lng: 131.2 }]]);
const party = m.partyOf(entries, travelers, stays);
const from = (list) => m.arrivals(list, party).map((x) => x.map((a) => `${a.from < 0 ? '-' : list[a.from].id}:${a.people.join('')}${a.lead ? '*' : ''}`).join(' '));

eq(party.ids, ['a', 'b'], '나를 맨 앞에');
eq(from(entries), ['-:b*', '-:a*', 'a공항:a* b항구:b', '만남:ab*', '시장:ab*', '역:b*', '역:a*'], '사람마다 앞 일정');
eq(m.turnsOf(entries, party), [[], [], ['join'], [], ['split'], [], []], '합류 · 분리를 스스로 찾는다');
const meet = entries.map((x) => (x.id === '시장' ? { ...x, who: ['a'] } : x));
eq(m.turnsOf(m.withStays(meet, stays, points, meet, m.partyOf(meet, travelers, stays)), m.partyOf(meet, travelers, stays)).slice(2, 4), [['join'], ['split']], '함께 묵으면 숙소를 나설 때 분리');
eq(m.turnsOf(entries.map((x) => (x.id === '만남' ? { ...x, turn: 'none' } : x.id === '시장' ? { ...x, turn: 'split' } : x)), party).slice(2, 4), [[], ['split']], '직접 고른 성격이 먼저');

// 이동 자리
const near = (id, p) => { const n = m.neighborsOf(entries, stays, points, id, party, p); return [n.prev?.id ?? '-', n.next?.id ?? '-']; };
eq(near('a공항'), ['-', '만남'], '겹치는 사람 없는 앞 일정과는 잇지 않는다');
eq(near('b항구'), ['-', '만남'], '첫 일정 다음은 합류');
eq(near('만남', 'b')[0], 'b항구', '상대의 앞은 상대의 일정');
eq(near('만남')[0], 'a공항', '내 앞은 내 일정');
eq(near('역')[1], 'stay:sa', '헤어진 뒤 내 숙소로');
eq(near('a절')[0], 'stay:sa', '다음 날은 내 숙소에서');
eq(near('b성')[0], 'stay:sb', '다음 날 상대는 상대 숙소에서');
eq(m.moveSlots(entries, stays, 'a공항', party).up, undefined, '첫 일정 앞에는 이동 자리가 없다');
eq(m.savedMove(entries[2], 'move')?.min, 5, '내 이동');
eq(m.savedMove(entries[2], 'move', 'b')?.min, 40, '상대 이동');
eq(m.moveSlots(entries, stays, 'b항구', party).down?.move?.min, 40, '상대의 첫 일정에서 가는 이동은 상대 것');

// 지도: 갈라진 두 줄에 서로를 잇는 선이 없다
const stops = m.stopsOf(entries, party);
const legs = m.stopLegs(stops, party).map((l) => `${stops[l.from].root.id}>${stops[l.to].root.id}:${l.move?.min ?? ''}`);
eq(legs, ['a공항>만남:5', 'b항구>만남:40', '만남>시장:', '시장>역:', '역>b성:', '역>a절:'], '지도 선');
const withStay = m.withStayStops(entries, stays, points, entries, party);
const s2 = m.stopsOf(withStay, party);
const pairs = m.stopLegs(s2, party).map((l) => [s2[l.from].root.id, s2[l.to].root.id]);
eq(pairs.some(([a, b]) => (/b성|sb/.test(a) && /a절|sa/.test(b)) || (/a절|sa/.test(a) && /b성|sb/.test(b))), false, '남의 숙소 · 일정으로 가는 선이 없다');

// 상대 이동만 바꾸기
eq(m.changePartyMove(entries[2].partyMoves, ['b'], (c) => ({ ...c, min: 30 })), [{ min: 30, by: '버스', who: ['b'] }], '상대 이동 고치기');
eq(m.changePartyMove(entries[2].partyMoves, ['b'], () => undefined), undefined, '상대 이동 지우기');

// 공유 사본
const copy = m.shareParty({ travelers, entries, stays }, { entries: entries.map(({ id, name }) => ({ id, name })), stays: stays.map(({ id }) => ({ id })) }, false);
eq(copy.travelers, [{ id: 'A', name: 'A', me: true }, { id: 'B', name: 'B' }], '이름 대신 A · B');
eq([copy.entries[0].who, copy.entries[2].who, copy.stays[2].who], [['B'], undefined, ['B']], '사본의 누구');
eq(copy.entries[2].partyMoves, undefined, '메모를 안 보이면 상대 이동도 뺀다');
eq(/나나|가가/.test(JSON.stringify(copy)), false, '사본에 이름이 없다');

// 일행 바꾸기
const plan = { entries, stays, travelers };
let msg = '';
try { m.withoutPerson(plan, 'b', '나나'); } catch (err) { msg = err.message; }
eq(/뺄 수 없습니다/.test(msg), true, '혼자 하는 일정이 있는 사람은 못 뺀다');
const three = { entries: [{ ...entries[2], who: ['a', 'c'], partyMoves: [{ who: ['c'], min: 9 }] }], stays: [{ ...stays[0], who: ['b', 'c'] }] };
const two = m.withoutPerson(three, 'c', '다다');
eq([two.entries[0].who, 'partyMoves' in two.entries[0], two.stays[0].who], [['a'], false, ['b']], '뺀 사람은 누구 · 이동에서도 빠진다');
eq(m.peopleOf({ basics: { companions: [{ id: 'c1', name: '다다', ask: {} }] } }), [{ id: 'me', name: '나', me: true }, { id: 'c1', name: '다다' }], '문진의 일행이 곧 사람 목록');
eq([m.peopleOf({}), m.peopleOf({ travelers })?.length], [undefined, 2], '일행이 없으면 없음, 공유 사본은 A · B 그대로');
eq(m.partyOf(entries.map(({ who, ...x }) => x), travelers, []), null, '일행만 적고 아무도 갈라지지 않으면 예전 그대로');
eq(m.partyOf(entries.map(({ who, ...x }) => x), travelers, stays)?.ids, ['a', 'b'], '숙소만 따로여도 갈라진 것');

// 참여 취소: 사람마다 자기 앞뒤의 이동만 거두고, 되돌리면 돌아온다
const off = m.cancelEntry(entries, stays, 'b항구', travelers);
eq([off[2].move?.min, off[2].partyMoves], [5, undefined], '상대 일정을 취소하면 상대 이동만 거둔다');
eq(m.neighborsOf(off, stays, points, '만남', m.partyOf(off, travelers, stays), 'b').prev, undefined, '취소한 일정은 상대의 앞이 아니다');
eq(m.restoreEntry(off, stays, 'b항구', travelers)[2].partyMoves, entries[2].partyMoves, '다시 참여하면 상대 이동도 돌아온다');
eq(m.cancelEntry(entries, stays, 'a공항', travelers)[2].partyMoves, entries[2].partyMoves, '내 일정을 취소해도 상대 이동은 그대로');

// 끌어 옮기기: 앞이 바뀐 사람의 이동만 지운다
const drop = m.dragRow(entries, stays, 'b항구', { date: '2020-01-02', after: '시장' }, travelers);
eq([drop.to?.date, drop.entries.find((x) => x.id === '만남').move?.min, drop.entries.find((x) => x.id === '만남').partyMoves], ['2020-01-02', 5, undefined], '상대 일정을 옮기면 상대 이동만 지운다');
const swap = m.dragRow(entries, stays, 'a공항', { date: '2020-01-01', after: null }, travelers);
eq([swap.to?.time, swap.entries.find((x) => x.id === '만남').move?.min, swap.entries.find((x) => x.id === '만남').partyMoves?.[0].min], ['12:00', 5, 40], '남의 일정과 차례만 바뀌면 이동은 그대로');

// 일정 검증: 앞 일정은 같은 사람의 것
eq([m.prevOf(entries, stays, entries[2], party)?.id, m.prevOf(entries, stays, entries[1], party)], ['a공항', undefined], '검증도 같은 사람의 앞 일정에서');

// 옛 플랜과 혼자 가는 플랜
eq(m.partyOf(entries.map(({ who, ...x }) => x)), null, '갈라진 적이 없으면 예전 그대로');
const old = [e('[일정 분리] 역', '2020-02-01', '09:00'), e('l', '2020-02-01', '10:00', undefined, { branch: 'L' }), e('r', '2020-02-01', '11:00', undefined, { branch: 'R' }), e('[일정 합체] 밤', '2020-02-01', '18:00')];
const op = m.partyOf(old);
eq(m.arrivals(old, op).map((x) => x.map((a) => a.from)), [[-1], [0], [0], [2, 1]], '옛 갈래도 사람별로');

console.log(`통과 ${pass} · 실패 ${fails.length}`);
fails.forEach((f) => console.log(`  ✗ ${f}`));
process.exit(fails.length ? 1 : 0);
