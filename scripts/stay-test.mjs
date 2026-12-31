/**
 * 숙소를 일정 줄로 놓기 · 이동 자리(stayOrder.ts), 주차(parking.ts), 기본정보 · 가이드 문서 저장 형식 시험. 네트워크 안 씀.
 *   node scripts/stay-test.mjs
 */
import { build } from 'esbuild';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = await build({
  stdin: { contents: ['services/stayOrder', 'services/entryRules', 'services/entryTitle', 'services/parking', 'services/byosPlan', 'services/share', 'services/guides', 'services/planBasics', 'types/plan'].map((f) => `export * from './src/${f}.ts';`).join('\n'), resolveDir: root, loader: 'ts' },
  bundle: true, write: false, format: 'esm', platform: 'node', logLevel: 'error', define: { 'import.meta.env': '{}' },
  // 저장소 · 로그인은 시험하지 않는다
  plugins: [{
    name: 'stub',
    setup(b) {
      b.onResolve({ filter: /\/(byosStorage|firebase)$/ }, (a) => ({ path: a.path, namespace: 'stub' }));
      b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ loader: 'js', contents: `
        const f = globalThis.__drive;
        export const listDriveGuides = (...a) => f.list(...a), readDriveGuide = (...a) => f.read(...a), putDriveGuide = (...a) => f.put(...a), trashDriveGuide = (...a) => f.trash(...a);
        export const localGetKv = async (k) => f.kv[k] ?? null, localPutKv = async (k, v) => { f.kv[k] = v; };
        export const getDriveAccessToken = () => f.token, connectGoogleDrive = async () => f.connect();` }));
    },
  }],
});
globalThis.__drive = { kv: {}, token: null, connect: () => null };
const tmp = mkdtempSync(join(tmpdir(), 'plans-stay-test-'));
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

const E = (id, date, time, x = {}) => ({ id, date, ...(time ? { time } : {}), name: id, lat: 35, lng: 129, scope: 'domestic', ...x });
const S = (id, checkIn, checkOut, checkInFrom, x = {}) => ({ id, name: `숙소${id}`, checkIn, checkOut, ...(checkInFrom ? { checkInFrom } : {}), lat: 35.1, lng: 129.1, ...x });
const none = new Map();
const ids = (l) => l.map((x) => x.id).join(' ');
const D1 = '2025-03-01', D2 = '2025-03-02', D3 = '2025-03-03', D4 = '2025-03-04';
const plan = [E('a', D1, '10:00'), E('b', D1, '18:00'), E('c', D2, '09:00'), E('d', D3, '09:00')];

/* ---------- 보이는 이름 ---------- */
const title = (name, place, x = { category: 'meal' }) => m.entryTitle({ name, place, ...x });
eq([title('법기수원지', '법기수원지', {}), title('해운대 산책', '해운대해수욕장', {}), title('국제시장·부평깡통시장', '국제시장', {}), title('출발 배웅 (KTX 4012)', '울산역', {}), title('산책', undefined, {})],
  ['법기수원지', '해운대 산책(해운대해수욕장)', '국제시장·부평깡통시장', '출발 배웅 (KTX 4012) · 울산역', '산책'], '이름과 장소가 겹치면 하나만');
eq([title('양산 점심 (북정국밥)', '양산역'), title('이재모피자 본점 점심', '이재모피자 본점'), title('저녁 언양기와집불고기 (언양불고기)', '언양기와집불고기'), title('점심:북정국밥', '양산역'), title('남창 아침', '남창'), title('점심', '기장시장'), title('북정국밥', '양산역', { meal: 'lunch' }), title('북정국밥', '양산역')],
  ['점심:북정국밥(양산역)', '점심:이재모피자 본점', '저녁:언양기와집불고기 (언양불고기)', '점심:북정국밥(양산역)', '아침:남창', '점심:기장시장', '점심:북정국밥(양산역)', '북정국밥(양산역)'], '식사는 끼니:식당(장소)');
eq([m.memoLine('첫 줄\n둘째', 'a'), m.memoLine('해안 산책', '해안·산책'), m.memoLine(undefined, 'a')], ['첫 줄', '', ''], '둘째 줄 메모');

/* ---------- 줄 순서 ---------- */
eq(ids(m.withStays(plan, [S('x', D1, D3, '15:00')], none)), 'a stay:x b c d', '체크인 시각 자리, 다음 밤에는 되풀이하지 않음');
eq(ids(m.withStays(plan, [S('x', D1, D3)], none)), 'a b stay:x c d', '시각이 없으면 그날 마지막');
eq(ids(m.withStays(plan, [{ ...S('x', D1, D3, '15:00'), name: '우리집', checkOutBy: '11:00' }], none)), 'a b stay:x c d', '집에 저절로 채워진 15:00 ~ 11:00은 그날 마지막');
eq(ids(m.withStays(plan, [{ ...S('x', D1, D3, '15:00'), name: '우리집' }], none)), 'a stay:x b c d', '집에 적은 귀가 시각은 그 자리에');
eq(ids(m.withStays(plan, [{ ...S('x', D1, D3, '15:00'), checkOutBy: '11:00' }], none)), 'a stay:x b c d', '숙소의 15:00은 그대로');
eq(['광안리에서 용두산으로 이동', '남포역에서 노포역으로 이동', '우리집 출발 노포역행', '집 출발 (자차, 간절곶행)', '귀가 출발 (언양에서 집으로)'].map((n) => m.entryMisuse(n) ?? null), Array(5).fill('move'), '이동을 일정으로 넣으려는 이름');
eq(['집 도착·귀가', '집에서 저녁·낮잠 휴식', '집 도착·잠시 휴식'].map((n) => m.entryMisuse(n) ?? null), Array(3).fill('home'), '귀가를 일정으로 넣으려는 이름');
eq(['해운대 산책', '양산 점심 (북정국밥)', '맛집 도착', '이동진 작가 강연', '간절곶 해돋이'].map((n) => m.entryMisuse(n) ?? null), Array(5).fill(null), '보통 일정은 알리지 않음');
eq(m.entryMisuse('주차', '이동') ?? null, 'move', '분류가 이동');
eq(m.byosToPlan(m.planToByos({ id: 'p', title: 't', entries: [], stays: [{ ...S('x', D1, D2), memo: '핫팩' }] }).doc).stays[0].memo, '핫팩', '숙박 메모가 저장을 오감');
eq(['우리집', '집 도착·잠시 휴식', '우리집', '맛집 골목', '집중 호텔', '모아 호텔'].map(m.isHomeName), [true, true, true, false, false, false], '집 이름 알아보기');
eq(ids(m.withStays(plan, [S('x', D1, D3, '18:00')], none)), 'a b stay:x c d', '같은 시각이면 일정이 먼저');
eq(ids(m.withStays([E('n', D1), ...plan], [S('x', D1, D3, '09:00')], none)), 'n stay:x a b c d', '종일 일정 뒤');
eq(ids(m.withStays(plan, [S('x', D4, '2025-03-05', '15:00')], none)), 'a b c d stay:x', '일정이 없는 날');
eq(ids(m.withStays([], [S('y', D2, D3), S('x', D1, D2)], none)), 'stay:x stay:y', '일정 없이 숙소만');
eq(m.stayOfId([S('1', D1, D2), S('11', D1, D2)], 'stay:11#2')?.id, '11', '두 번째 들르는 줄에서 숙소 찾기');
eq(m.withStays(plan, [{ ...S('x', D1, D2), lat: undefined, lng: undefined }], new Map([['x', { lat: 1, lng: 2 }]])).find((e) => e.id === 'stay:x').lat, 1, '찾은 좌표를 씀');

/* ---------- 이동의 앞뒤 ---------- */
const st = [S('x', D1, D3, '15:00')];
const nb = (id, stays = st) => { const n = m.neighborsOf(plan, stays, none, id); return [n.prev?.id ?? null, n.next?.id ?? null, n.nextIsEntry]; };
eq(nb('a'), [null, 'stay:x', false], '첫 일정 → 숙소');
eq(nb('b'), ['stay:x', 'c', false], '예약한 밤이어도 숙소로 돌아간다고 보지 않음');
eq(nb('c'), ['b', 'd', false], '연박해도 들르지 않으면 숙소를 거치지 않음');
eq(nb('d'), ['c', null, false], '체크아웃 날 아침도');
{
  const twice = [S('x', D1, D3, '15:00', { visits: [{ date: D1, time: '15:00' }, { date: D1 }, { date: D2, time: '13:00' }] })];
  eq(ids(m.withStays(plan, twice, none)), 'a stay:x b stay:x#1 c stay:x#2 d', '하루에 여러 번, 날마다 들르는 때');
  eq([nb('b', twice), nb('c', twice)], [['stay:x', 'stay:x#1', false], ['stay:x#1', 'stay:x#2', false]], '들르는 줄이 앞뒤가 됨');
  const mid = [S('x', D1, D2, '15:00', { visits: [{ date: D1, time: '12:00' }] }), S('y', D1, D2, '15:00', { visits: [{ date: D1, time: '23:00' }] })];
  eq(ids(m.withStays(plan, mid, none)), 'a stay:x b stay:y c d', '대실한 곳과 자는 곳이 다른 날');
  const off = [S('x', D1, D3, '15:00', { visits: [] })];
  eq([m.withStays(plan, off, none).find((e) => e.id === 'stay:x').cancelled, nb('a', off), ids(m.withStayStops(plan, off, none)), m.moveSlots(plan, off, 'stay:x')], [true, [null, 'b', true], 'a b c d', {}], '예약만 하고 들르지 않음');
  const old = plan.map((e) => (e.id === 'c' ? { ...e, moveAfter: { min: 5, by: '택시' } } : e));
  eq(ids(m.withStays(old, st, none)), 'a stay:x b c stay:x#1 d', '예전 플랜: 숙소로 가는 이동을 적어 둔 밤은 들른 것');
  eq(m.keepVisits(plan, old, st)[0].visits, [{ date: D1, time: '15:00' }], '새로 적은 이동으로는 들른 것이 되지 않음');
  const h = { ...S('h', D1, D2), name: '우리집' };
  eq([m.withVisits(h, [{ date: D2, time: '01:30' }]), m.withVisits(h, [{ date: D1 }, { date: D1, time: '09:00' }]).visits.length].map((v) => (v.checkIn ? [v.checkIn, v.checkOut, v.checkInFrom] : v)), [[D2, D3, '01:30'], 2], '집은 한 번이면 귀가 날짜 · 시각에');
  eq(['visits' in m.withVisits(twice[0], [{ date: D1, time: '15:00' }]), m.withVisits(st[0], []).visits], [false, []], '체크인할 때 한 번이면 따로 적지 않음');
  const back = (v) => m.byosToPlan(m.planToByos({ id: 'p', title: 't', entries: [], stays: v }).doc).stays[0].visits;
  eq([back(twice), back(off), back(st) ?? null], [twice[0].visits, [], null], '들르는 때가 저장을 오감');
  eq([m.stayTodo({ name: '호텔', checkIn: D1, checkOut: D2, checkInFrom: '15:00' }), m.stayTodo({ name: '우리집', checkIn: D1, checkOut: D2, address: 'x' }), m.stayTodo({ name: '우리집', checkIn: D1, checkOut: D1, address: 'x', visits: [{ date: D2 }] })],
    [['주소', '체크아웃 시각', '예약한 곳', '예약번호', '전화번호'], [], ['예약 날짜 밖에 들름']], '빠진 것 확인 목록');
}
eq(nb('a', []), [null, 'b', true], '숙소가 없으면 다음 일정');
eq(nb('b', []), ['a', 'c', false], '날이 바뀌면 moveAfter');
eq(nb('b', [S('x', D1, D3)]), ['a', 'stay:x', false], '마지막에 놓인 숙소');

const mv = { min: 10, by: '도보' };
const slot = (s) => (s ? [s.entryId, s.dir, !!s.move] : null);
const sl = (es, stays, id) => { const r = m.moveSlots(es, stays, id); return [slot(r.up), slot(r.down)]; };
eq(sl(plan, st, 'stay:x'), [['a', 'from', false], ['b', 'to', false]], '숙소 줄의 위 · 아래 이동은 옆 일정에 저장');
eq(sl([{ ...plan[0], moveAfter: mv }, ...plan.slice(1)], st, 'stay:x')[0], ['a', 'from', true], '이미 넣은 이동을 알아봄');
eq(sl(plan, [], 'a'), [null, ['a', 'from', false]], '맨 앞 일정은 위가 없음');
eq(sl([E('t', D1, '08:00', { transport: { kind: 'train' } }), ...plan], [], 'a')[0], null, '교통편 일정 옆은 그것이 이동');
eq(sl(plan, [S('x', D3, D4)], 'stay:x'), [['d', 'from', false], null], '마지막 숙소는 아래가 없음');

/* ---------- 지도 거점 ---------- */
eq(ids(m.withStayStops(plan, st, none)), 'a stay:x b c d', '들르는 때만 거점');
eq(ids(m.withStayStops(plan, [{ ...st[0], lat: undefined }], none)), 'a b c d', '위치를 모르는 숙소는 지도에 없음');
{
  const es = [{ ...plan[0], moveAfter: mv }, { ...plan[1], moveAfter: { min: 5, by: '택시' } }, ...plan.slice(2)];
  const r = m.withStayStops(es, st, none);
  eq([ids(r), r.slice(0, 4).map((e) => [e.move?.by ?? null, e.moveAfter?.by ?? null])], ['a stay:x b stay:x#1 c d', [[null, null], ['도보', null], [null, null], ['택시', null]]], '숙소로 가는 이동은 숙소 거점의 move로');
}

/* ---------- 주차 ---------- */
eq(m.parkingOf({ onsite: false, lots: [{ name: ' A ', lat: 35, lng: 999, fee: 1000 }, { lat: 1 }, null] }), { lots: [{ name: 'A', fee: '1000' }] }, 'AI가 적은 값 다듬기');
eq([m.parkingOf(true), m.parkingOf({}), m.parkingOf('있음'), m.parkingOf(null)], [{ onsite: true }, undefined, undefined, undefined], '주차 값의 꼴');
eq(m.parkingOf({ lots: Array.from({ length: 30 }, (_, i) => ({ name: `${i}` })) }).lots.length, 26, 'Z까지');
eq([0, 25].map(m.lotLetter), ['A', 'Z'], '글자');
{
  const L = (name, lat, x = {}) => ({ id: name, name, div: 'public', type: 'offstreet', fee: 'free', lat, lng: 129, ...x });
  const at = { lat: 35, lng: 129 };
  eq(m.nearParking(at, [L('먼', 35.01), L('둘', 35.003), L('하나', 35.001), L('하나', 35.001), L('없음', null)]).map((l) => l.name), ['하나', '둘'], '가까운 차례 · 겹친 줄 하나로');
  eq(m.nearParking(at, [L('먼', 35.01)]).map((l) => l.name), ['먼'], '가까이 없으면 1.5km까지');
  eq(m.nearParking(at, [L('아주 먼', 35.1)]), [], '너무 멀면 없음');
  eq(m.feeText({ fee: 'paid', rate: { baseMin: 30, baseWon: 1000, addMin: 10, addWon: 500 } }), '유료 · 처음 30분 1,000원 · 10분마다 500원', '요금 글');
}

/* ---------- 저장 형식 ---------- */
const basics = { text: '대중교통(렌트 가능성 있음), 40대 둘\n숙소는 친구가 선정' };
const full = { id: 'p', title: 't', basics, entries: [E('a', D1, '10:00', { details: { parking: { onsite: true }, rating: '구글 4.3 (10)' } })], stays: [S('x', D1, D2, '15:00', { parking: { onsite: true, note: '무료' }, rating: '구글 4.1 (9)' })] };
const { doc } = m.planToByos(full);
eq(m.byosToPlan(doc).basics, basics, '기본정보 왕복');
eq((({ lat, lng, parking, rating }) => ({ lat, lng, parking, rating }))(m.byosToPlan(doc).stays[0]), { lat: 35.1, lng: 129.1, parking: { onsite: true, note: '무료' }, rating: '구글 4.1 (9)' }, '숙소 좌표 · 주차 · 평점 왕복');
const surveyed = { text: '', survey: { who: ['어린이'], meal: ['맵지 않은 메뉴'] } };
eq(m.byosToPlan(m.planToByos({ ...full, basics: surveyed }).doc).basics, surveyed, '문진표 왕복(글이 비어도)');
eq('basics' in m.planToByos({ ...full, basics: undefined }).doc.data, false, '빈 기본정보는 파일에 없음');
eq([m.basicsText({ text: 3 }), m.basicsText('글'), m.basicsText({ travel: 'bike' })], ['', '', ''], '모르는 꼴의 기본정보');
eq(m.basicsText({ travel: 'rent', rent: { company: '○○렌트', pickupDate: D1, private: { bookingNo: 'R1', price: 90000, currency: 'KRW' } } }), `렌트\n렌트 회사 · 차 ○○렌트\n받기 ${D1}\n예약번호 R1\n가격 90,000 KRW`, '단추로 고르던 때의 값을 글로');
for (const [t, want] of [
  ['자차(때때로 대중교통), 40대 남자 둘, 숙소는 고정', 'car'], ['대중교통(렌트 가능성 있음), 저렴한 교통수단 선호', 'transit'], ['40대 남자1, 대중교통, 오전 오후 스케줄 1개씩만 배치', 'transit'],
  ['렌트 없이 버스로', 'transit'], ['자차는 안 씀, 도보', 'transit'], ['ktx로 이동', 'transit'], ['40대 둘, 숙소 고정', undefined], ['', undefined], [undefined, undefined],
]) eq(m.travelOf(t), want, `먼저 찾을 교통편: ${t}`);
{
  eq(JSON.stringify(m.ShByos.buildShareCopy(doc, { memo: true, seats: true, booking: true })).includes('렌트'), false, '공유 사본에 기본정보가 없음');
}

/* ---------- 가이드 ---------- */
const files = new Map();
let tick = 0;
Object.assign(globalThis.__drive, {
  list: async () => [...files].map(([id, f]) => ({ id, name: f.name, modifiedTime: f.at })),
  read: async (_t, id) => files.get(id).doc,
  put: async (_t, name, doc, id = `f${files.size}`) => { files.set(id, { name: files.get(id)?.name ?? name, doc, at: `t${++tick}` }); return { id, modifiedTime: `t${tick}` }; },
  trash: async (_t, id) => { files.delete(id); },
});
const base = { id: 'domestic', title: '국내편', body: '기본' };
const threw = async (fn) => { try { await fn(); return null; } catch (e) { return e; } };
eq((await threw(() => m.saveGuide(base)))?.message.includes('연결이 필요'), true, '연결하지 않으면 저장하지 않음');
eq(files.size, 0, '연결 전에는 파일이 없음');
globalThis.__drive.connect = () => (globalThis.__drive.token = 'T');
const s1 = await m.saveGuide({ ...base, body: '고침' });
eq([[...files.values()][0].name, s1.file.rev, (await m.pullGuides())[0].body], ['domestic.guide.json', 1, '고침'], '연결한 뒤 파일이 생김');
const s2 = await m.saveGuide({ ...s1, body: '또 고침' });
eq([files.size, s2.file.rev], [1, 2], '같은 파일에 이어 저장');
const err = await threw(() => m.saveGuide({ ...s1, body: '옛 화면에서' }));
eq([err instanceof m.GuideConflictError, err?.remote.body, [...files.values()][0].doc.data.body], [true, '또 고침', '또 고침'], '다른 곳에서 바뀌었으면 덮지 않음');
eq((await m.saveGuide({ ...s1, body: '덮기' }, true)).file.rev, 3, '덮기를 고르면 판을 올려 저장');
eq((await threw(() => m.saveGuide(base))) instanceof m.GuideConflictError, true, '다른 기기에서 이미 만든 파일도 덮지 않음');
eq(m.mergeGuides([base], [{ id: 'z', title: '제주', body: '' }, s2]).map((g) => g.title + g.body), ['국내편또 고침', '제주'], '내 파일이 기본 글을 대신함');
eq(m.guideForAi([{ id: 'common', title: '공통', body: 'C\n' }, base], 'domestic'), 'C\n\n---\n\n기본', '공통을 앞에');
await m.removeGuide((await m.pullGuides())[0]);
eq([files.size, (await m.cachedGuides()).length], [0, 0], '되돌리면 파일이 없음');

/* ---------- 기본 가이드의 예시가 앱이 읽는 꼴인지 ---------- */
const text = Object.fromEntries(m.DEFAULT_GUIDES.map(({ id }) => [id, readFileSync(join(root, `public/guides/${id}.md`), 'utf8')]));
const blocks = (id) => [...text[id].matchAll(/```json\r?\n([\s\S]*?)```/g)].map((x) => (x[1].trim().startsWith('{') ? JSON.parse(x[1]) : JSON.parse(`{${x[1]}}`)));
const asEntry = (x) => m.byosToPlan(m.planToByos({ id: 'p', title: 't', stays: [], entries: [E('a', D1, '10:00', x)] }).doc).entries[0];
eq(blocks('common').length, 4, '공통 예시 읽기');
const homeStay = m.byosToPlan({ ...m.planToByos({ id: 'p', title: 't', entries: [], stays: [] }).doc, data: { entries: [], stays: [blocks('common')[1]] } }).stays[0];
eq([homeStay.memo, m.checkInAt(homeStay), m.isHomeName(homeStay.name)], ['밤샘 일정 전 낮잠, 핫팩 챙기기', '17:00', true], '집 예시가 그대로 읽힘');
eq(['domestic', 'japan'].map((id) => blocks(id)[0].details.rating.split(' · ').map((x) => x.split(' ')[0])), [['카카오', '구글'], ['구글', '야후']], '나라마다 평점 사이트');
eq(m.parkingOf(asEntry(blocks('domestic')[1]).details.parking), blocks('domestic')[1].details.parking, '국내편 주차장 예시가 그대로 읽힘');
eq(asEntry(blocks('japan')[1]).move.others[0].info.fare.manual, 1310, '일본편 이동 후보 예시가 그대로 읽힘');
eq(['라쿠텐', '자란넷', '부킹닷컴'].every((s) => text.japan.includes(s)), true, '일본 숙소 사이트 셋');

console.log(`통과 ${pass} · 실패 ${fails.length}`);
fails.forEach((f) => console.log(`✗ ${f}`));
process.exit(fails.length ? 1 : 0);
