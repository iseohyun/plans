/**
 * 일정 검증(services/feasibility.ts) 시험. 네트워크 안 씀.
 *   node scripts/feasibility-test.mjs
 */
import { build } from 'esbuild';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = await build({ entryPoints: [join(root, 'src/services/feasibility.ts')], bundle: true, write: false, format: 'esm', platform: 'node', logLevel: 'error', define: { 'import.meta.env': '{}' } });
const m = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString('base64')}`);

let pass = 0;
const fails = [];
const eq = (got, want, name) => (JSON.stringify(got) === JSON.stringify(want) ? pass++ : fails.push(`${name}\n    나온 값 ${JSON.stringify(got)}\n    바란 값 ${JSON.stringify(want)}`));
const e = (o) => ({ id: 'e', date: '2027-03-05', time: '18:00', name: '어떤 곳', ...o });
const level = (entry, key, ctx = {}) => m.checkEntry(e(entry), { car: false, ...ctx }).find((i) => i.key === key)?.level;

// 입장 마감: 자정 행사의 마감은 전날 밤
eq(level({ date: '2027-01-01', time: '00:00', name: '타종', details: { check: { entryBy: '22:00' } } }, 'entry'), 'bad', '자정 행사에 22시 마감은 늦음');
eq(level({ time: '21:10', details: { check: { entryBy: '20:30' } } }, 'entry'), 'bad', '마감 뒤 도착');
eq(level({ time: '20:10', details: { check: { entryBy: '20:30' } } }, 'entry'), 'warn', '30분 안쪽이면 주의');
eq(level({ time: '10:00', details: { check: { entryBy: '17:00' } } }, 'entry'), 'ok', '넉넉함');
eq(level({ name: '불꽃축제' }, 'entry'), 'unknown', '행사인데 모르면 확인 안 됨');
eq(level({ name: '불꽃축제', details: { check: { entryBy: '없음', firstCome: false, checkedAt: '2027-03-01' } } }, 'entry'), 'ok', '확인해서 없음');
eq(level({ name: '불꽃축제', details: { check: { firstCome: true } } }, 'first'), 'warn', '선착순은 주의');
eq(level({ name: '바닷가 산책' }, 'entry'), undefined, '행사가 아니면 묻지 않음');

// 도착 여유
const prev = (o) => ({ id: 'p', date: '2027-03-05', time: '16:00', name: '앞', ...o });
const by = { min: 50, by: '버스', mode: 'bus' };
eq(level({ time: '16:40', move: by }, 'reach', { prev: prev() }), 'bad', '떠나자마자 가도 늦음');
eq(level({ time: '17:00', move: by }, 'reach', { prev: prev() }), 'warn', '머물 시간이 10분뿐');
eq(level({ time: '18:00', move: by }, 'reach', { prev: prev({ end: '17:05' }) }), 'warn', '여유 5분');
eq(level({ time: '18:00', move: by }, 'reach', { prev: prev({ end: '16:30' }) }), 'ok', '여유 40분');
eq(level({ date: '2027-03-06', time: '00:00', move: by }, 'reach', { prev: prev({ time: '21:00', end: '23:30' }) }), 'bad', '자정을 넘는 이동');
eq(level({ time: '16:40', move: by, details: { check: { entryBy: '16:45' } } }, 'entry', { prev: prev() }), 'bad', '늦게 닿는 시각으로 마감을 봄');

// 운영시간 · 브레이크타임 · 라스트오더
const H = '11:00~21:00, 15:00~17:00 브레이크타임, 라스트오더 20:30';
eq([level({ time: '16:00', details: { hours: H } }, 'break'), level({ time: '18:00', details: { hours: H } }, 'break')], ['bad', 'ok'], '운영시간 글의 브레이크타임');
eq([level({ time: '20:40', details: { hours: H } }, 'order'), level({ time: '20:10', details: { hours: H } }, 'order')], ['bad', 'warn'], '운영시간 글의 라스트오더');
eq(level({ time: '15:30', details: { check: { breakTime: '15:00~17:00' } } }, 'break'), 'bad', '따로 적은 브레이크타임');
eq([level({ time: '10:00', details: { hours: '11:00~21:00' } }, 'hours'), level({ time: '01:00', details: { hours: '18:00~02:00' } }, 'hours')], ['bad', 'ok'], '여는 시간 밖 · 자정 넘는 영업');
eq(level({ time: '10:00', details: { hours: '평일 11:00~21:00, 주말 12:00~20:00' } }, 'hours'), 'warn', '여러 시간대면 단정하지 않음');
eq(level({ time: '19:00', end: '22:00', details: { hours: '11:00~21:00' } }, 'hours'), 'warn', '끝 시각 전에 닫음');
eq(['hours', 'break', 'order', 'closed'].map((k) => level({ meal: 'dinner' }, k)), ['unknown', 'unknown', 'unknown', 'unknown'], '식사인데 모르는 것');

// 휴무일 (2027-03-05 금요일, 첫째 금요일)
eq(['매주 금요일', '월·금', '금', '매월 첫째 금요일', '둘째, 넷째 금요일', '매주 월요일', '연중무휴', '3월 5일', '격주 금요일', '사장님 마음'].map((t) => m.closedOn(t, '2027-03-05')),
  [true, true, true, true, false, false, false, true, null, null], '휴무일 글');
eq(level({ date: '2027-03-01', details: { hours: '10:00~20:00' } }, 'closed'), 'warn', '공휴일은 주의가 먼저');

// 주차
const lot = (o) => ({ details: { parking: { lots: [{ name: 'A', ...o }] } } });
eq([level({}, 'parking', { car: true }), level({}, 'parking'), level({ move: { min: 5, by: '차', mode: 'car' } }, 'parking')], ['unknown', undefined, 'unknown'], '자동차일 때만');
eq([level(lot({ walkMin: 4 }), 'parking', { car: true }), level(lot({ walkMin: 25 }), 'parking', { car: true }), level({ details: { parking: { onsite: true } } }, 'parking', { car: true })], ['ok', 'warn', 'ok'], '주차장까지 거리');

// 웨이팅
const wait = { askMin: 30, dropMin: 60 };
eq([20, 40, 70].map((waitMin) => level({ details: { check: { waitMin } } }, 'wait', { wait })), ['ok', 'warn', 'bad'], '문진표의 시간과 견줌');
eq([level({ meal: 'dinner' }, 'wait', { wait }), level({ meal: 'dinner' }, 'wait')], ['unknown', undefined], '정해 두었을 때만 묻기');

// 공지 · 앞 일정
eq(level({ details: { check: { notices: [{ text: '우천 취소' }] } } }, 'notice'), 'warn', '특별 공지');
const es = [prev(), e({})];
eq([m.prevOf(es, [], es[1])?.id, m.prevOf(es, [{ id: 's', name: '숙소', checkIn: '2027-03-05', checkOut: '2027-03-06', checkInFrom: '17:00' }], es[1])?.id], ['p', undefined], '숙소에 들르면 앞 일정이 아님');
eq(m.checkPlan({ entries: [e({ meal: 'dinner' })] }, false, '2027-03-06').length, 0, '지난 일정은 보지 않음');
eq(m.checkEntry(e({ transport: {} }), { car: true }), [], '교통편은 보지 않음');

console.log(`통과 ${pass} · 실패 ${fails.length}`);
if (fails.length) { console.log(fails.join('\n')); process.exit(1); }
