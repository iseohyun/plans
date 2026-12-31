/**
 * 일본 예상 요금(japanFare.ts)과 한 구간에 이동 여러 개 저장(moveOptions.ts) 시험. 네트워크 안 씀.
 * 요금 값은 회사 요금표와 맞춰 본 것이다. 요금표가 바뀌면 함께 고친다.
 *   node scripts/move-test.mjs
 */
import { build } from 'esbuild';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = await build({
  stdin: {
    contents: ['japanFare', 'moveOptions', 'moveSummary', 'subwayNames', 'byosPlan', 'share', 'planMerge'].map((f) => `export * from './src/services/${f}.ts';`).join('\n'),
    resolveDir: root, loader: 'ts',
  },
  bundle: true, write: false, format: 'esm', platform: 'node', logLevel: 'error', define: { 'import.meta.env': '{}' },
});
const tmp = mkdtempSync(join(tmpdir(), 'plans-move-test-'));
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

/* ---------- 지하철 · only ---------- */
eq(['福岡市地下鉄空港線', '大阪市高速電気軌道御堂筋線', '東京メトロ 丸ノ内線', '東京メトロ千代田線 (代々木上原 ↔ 北綾瀬)', 'Tokyo Metro Fukutoshin Line', '부산 도시철도 1호선', 'ゆりかもめ (新橋 ↔ 豊洲)'].map(m.subwayLineLabel),
  ['구코선', '미도스지선', '마루노우치선', '지요다선', '후쿠토신선', '1호선', 'ゆりかもめ'], '노선 이름');
{
  const L = new Map([['a', { id: 'a', name: '福岡市地下鉄空港線', type: 'subway' }], ['m', { id: 'm', name: '大阪モノレール本線', type: 'monorail' }], ['t', { id: 't', name: '東京地下鉄の直通運転 - 東横線', type: 'subway' }]]);
  eq([m.sharedSubwayLine(['t', 'm', 'a'], ['a', 'm', 't'], L)?.id, m.sharedSubwayLine(['m', 't'], ['m', 't'], L), m.sharedSubwayLine(['a'], ['m'], L), m.sharedSubwayLine(undefined, ['a'], L)], ['a', undefined, undefined, undefined], '함께 있는 지하철 노선만');
  const mv = (...legs) => ({ info: { railLegs: legs.map(([name, fromName, toName, dep]) => ({ name, fromName, toName, dep })) } });
  const x = mv(['지하철 구코선', '히가시히에', '하카타', '18:47']);
  eq([m.isOnlyRoute([x]), m.isOnlyRoute([x, mv(['지하철 구코선', '히가시히에', '하카타', '18:55'])]), m.isOnlyRoute([x, mv(['지하철 구코선', '히가시히에', '기온', '18:47'])]), m.isOnlyRoute([]), m.isOnlyRoute([{ mode: 'car' }])],
    [true, true, false, false, false], '시각만 다르면 only');
}

/* ---------- 요금 ---------- */
const KM = 1 / 111.195;
/** 역을 남북 직선 위에 km 간격으로 놓은 열차 하나 */
const ride = (stops, { agency = 'JR', train = '', highspeed = false, lat = 31.2, lng = 130.6 } = {}) => {
  const at = stops.map(([name, k]) => ({ name, lat: lat + k * KM, lng }));
  const end = stops.at(-1)[1];
  const track = Array.from({ length: 401 }, (_, i) => ({ lat: lat + ((end * i) / 400) * KM, lng }));
  return { agency, train, highspeed, stops: at, track };
};
const fare = (...legs) => m.fareText(m.estimateJapanFare(legs));
const osaka = { agency: 'Osaka Metro', lat: 34.6, lng: 135.5 };

eq(fare(ride([['博多', 0], ['小倉(福岡県)', 67]])), '예상 1,510엔', '간선 보통열차');
eq(fare(ride([['博多', 0], ['小倉(福岡県)', 67]], { train: 'ソニック13号' })), '예상 2,110엔', '정해진 구간 특급(자유석 600)');
eq(fare(ride([['大分', 0], ['佐伯', 65]], { train: 'にちりん5号' })), '예상 2,510엔', '보통 특급(자유석)');
eq(fare(ride([['大分', 0], ['佐伯', 65]], { train: '快速5号' })), '예상 1,510엔', '쾌속은 특급이 아님');
eq(fare(ride([['宮崎', 0], ['都城', 50.1]])), '예상 1,090~1,300엔', '경계 가까이는 범위');
eq(m.fareYen(m.estimateJapanFare([ride([['宮崎', 0], ['都城', 50.1]])])), 1300, '범위의 견주기 값은 잰 거리의 요금');
eq(fare(ride([['長崎', 0], ['諫早', 24.4], ['大村', 40], ['早岐', 73], ['佐世保', 81.8]])), '예상 1,930엔', '지방교통선이 섞이면 그 구간만 1.1배');
eq(m.fareYen(m.estimateJapanFare([ride([['大分', 0], ['由布院', 40.95]])])), 1070, '지방교통선만 탈 때의 특정운임(환산 46 · 실제 41km)');
eq(m.fareYen(m.estimateJapanFare([ride([['鹿児島中央', 0], ['指宿', 45.8]], { train: '指宿のたまて箱3号' })])), 2950, '관광열차는 지정석 + 500');
eq(fare(ride([['延岡', 0], ['南宮崎', 84], ['田吉', 86], ['宮崎空港', 87.5]])), '예상 2,060엔', '미야자키공항선 더하는 요금');
eq(fare(ride([['A', 0], ['B', 12]]), ride([['B', 0], ['C', 12]])), '예상 560엔', '같은 회사로 갈아타면 거리를 더함');
eq(fare(ride([['梅田(大阪メトロ)', 0], ['なんば', 4.4]], osaka)), '예상 240엔', '오사카 메트로');
eq(fare(ride([['江坂', 0], ['千里中央', 5.9]], osaka)), '요금 모름', '메트로 열차가 다른 회사 선로까지 가면 모름');
eq(m.estimateJapanFare([ride([['A', 0], ['B', 12]]), ride([['B', 0], ['C', 5]], { agency: '西日本鉄道' })]).unknown, ['西日本鉄道'], '한 회사라도 모르면 합계 없음');
eq(m.estimateJapanFare([ride([['博多', 0], ['熊本', 100]], { highspeed: true })]), { currency: 'JPY', unknown: ['신칸센'] }, '신칸센은 모름');
eq(fare(ride([['新宿', 0], ['中野', 4.4]], { lat: 35.69, lng: 139.7 })), '요금 모름', '규슈 밖 JR');
eq(fare(ride([['下関', 0], ['小倉', 11.8]], { lat: 33.8, lng: 130.9 })), '요금 모름', '간몬 터널 건너는 JR서일본');
eq(fare(ride([['天神', 0], ['姪浜', 6], ['筑前前原', 19]])), '요금 모름', '후쿠오카 지하철로 들어가는 열차');
eq(fare({ ...ride([['A', 0], ['B', 12]]), track: [] }), '요금 모름', '선로 좌표가 없으면 모름');
const slow = (l) => m.fareText(m.withoutExpress(m.estimateJapanFare([l])) ?? undefined);
eq([slow(ride([['博多', 0], ['小倉', 67]], { train: 'ソニック13号' })), slow(ride([['博多', 0], ['小倉', 67]]))], ['예상 1,510엔', '요금 모름'], '특급을 뺀 요금은 특급일 때만');
eq(m.fareText({ currency: 'JPY', unknown: ['x'], manual: 1500 }), '1,500엔', '직접 적은 요금이 먼저');

const yl = [{ name: 'x', operator: 'Osaka Metro', fromName: '난바', fromLocal: 'なんば', toName: '우메다', toLocal: '梅田(大阪メトロ)', dep: '10:03', arr: '10:12' }];
const yq = Object.fromEntries(new URL(m.yahooTransitUrl(yl, '2027-01-13')).searchParams);
eq([yq.from, yq.to, yq.y, yq.m, yq.d, yq.hh, yq.m1, yq.m2, yq.ex], ['なんば(大阪メトロ)', '梅田(大阪メトロ)', '2027', '01', '13', '10', '0', '3', undefined], 'Yahoo 확인 주소');

const slowQ = new URL(m.yahooTransitUrl([{ ...yl[0], express: true }], '2027-01-13', true)).searchParams;
eq([slowQ.get('ex'), slowQ.get('shin'), slowQ.get('s')], [null, null, '1'], '보통열차만 찾는 주소');

/* ---------- 이동 여러 개 ---------- */
const mv = (by, min, yen, legs = 1, walk = 0) => ({
  by, min, mode: 'train', detail: by,
  info: {
    serviceKind: '철도', lineName: by, hasTimetable: true, railLegs: Array.from({ length: legs }, () => ({ name: by })),
    ...(yen ? { fare: { currency: 'JPY', yen } } : { fare: { currency: 'JPY', unknown: ['x'] } }),
    ...(walk ? { accessFrom: { role: 'access', selectedMode: 'walk', options: [{ mode: 'walk', min: walk }] } } : {}),
  },
});
const [A, B, C, D] = [mv('A', 60, 2000, 2), mv('B', 90, 1000, 3), mv('C', 80, 1500, 1, 9), mv('D', 70, 0, 2)];
const names = (x) => m.savedMoves(x).map((s) => `${s.move.by}${s.adopted ? '*' : ''}${s.shown && !s.adopted ? '!' : ''}`).join(' ');

let s = m.adoptNew(undefined, A, [B, C]);
eq(names(s), 'A* B C', '채택 하나와 후보 둘');
eq(names(m.adoptNew(undefined, A)), 'A*', '하나만 저장하면 예전과 같은 꼴');
eq('others' in m.adoptNew(undefined, A), false, '후보가 없으면 목록 칸도 없음');
eq(names(m.addMoves(s, [B, D])), 'A* B C D', '같은 편은 두 번 담지 않음');
eq(names(m.adoptNew(s, D)), 'D* B C A', '새로 채택하면 먼저 것은 후보로');
eq(names(m.adoptNew(s, C)), 'C* B A', '이미 담은 편을 채택');
const paid = { ...B, info: { ...B.info, fare: { ...B.info.fare, manual: 777 } } };
eq([m.adoptNew(paid, B).info.fare.manual, m.adoptNew(m.adoptNew(undefined, A, [paid]), B).info.fare.manual], [777, 777], '같은 편을 다시 채택해도 적은 요금은 남음');
const [b, c] = s.others.map((o) => o.id);
s = m.setShown(s, b, true);
eq(names(s), 'A* B! C', '노출 켜기');
eq(names(m.adoptSaved(s, b)), 'B* A! C', '채택을 바꾸면 자리와 노출은 그대로');
eq(names(m.setShown(s, b, false)), 'A* B C', '노출 끄기');
eq(names(m.removeSaved(s, c)), 'A* B!', '후보 지우기');
eq(names(m.removeSaved(s, m.ADOPTED)), 'B* C', '채택을 지우면 첫 후보가 채택');
eq(m.removeSaved(A, m.ADOPTED), undefined, '하나뿐이면 다 지워짐');
eq(names(m.updateSaved(s, b, { ...B, by: 'B2' })), 'A* B2! C', '후보 고치기');
eq(names(m.updateSaved(s, m.ADOPTED, { ...A, by: 'A2' })), 'A2* B! C', '채택한 것을 고쳐도 후보는 그대로');
let limit = '';
try { m.addMoves(A, Array.from({ length: 26 }, (_, i) => mv(`x${i}`, i))); } catch (e) { limit = e.constructor.name; }
eq(limit, 'MoveLimitError', 'Plan Z를 넘으면 알림');
eq(m.savedMoves(m.addMoves(A, Array.from({ length: 25 }, (_, i) => mv(`x${i}`, i)))).length, 26, 'Plan A ~ Z까지는 담김');

/* ---------- 정거장 합계 · 비용 ---------- */
{
  const leg = (lineName, stopsCount) => ({ lineName, stopsCount });
  const acc = (o) => ({ selectedMode: o.mode, options: [{ mode: 'walk', label: '도보', min: 9 }, o] });
  const sub = { mode: 'bus', min: 53, info: { serviceKind: '도시철도 · 지하철', fareText: '교통카드 약 1,600원', subwayLegs: [leg('부산1호선', 10), leg('부산3호선', 2), leg('부산2호선', 5)] } };
  eq([m.rideFacts(sub), m.stopLegs(sub).map((l) => l.stops)], ['17정거장 · 약 1,600원', [10, 2, 5]], '갈아탄 노선까지 더한 정거장');
  const withBus = { ...sub, info: { ...sub.info, accessTo: acc({ mode: 'bus', label: '버스', vehicleLabel: '버스 59', stopsCount: 4, fare: 1550 }) } };
  eq(m.rideFacts(withBus), '21정거장 · 약 1,600원', '시내버스 환승은 정거장은 더하고 요금은 한 번');
  eq(m.costText({ ...sub, info: { ...sub.info, accessFrom: acc({ mode: 'taxi', label: '택시', fare: 4800 }) } }), '약 6,400원', '택시는 더함');
  eq(m.costText({ mode: 'bus', info: { serviceKind: '시외 · 고속버스', fareText: '우등 12,000원 · 일반 9,000원', accessFrom: acc({ mode: 'bus', label: '버스', fare: 1550 }) } }), '약 10,550원', '시외버스는 싼 등급에 연계 요금을 더함');
  eq([m.rideFacts({ mode: 'bus', info: { serviceKind: '시외 · 고속버스' } }), m.rideFacts({ mode: 'car', info: { serviceKind: '자차', fareText: '통행료 1,000원' } }), m.rideFacts({ by: '지하철', mode: 'bus' })], ['', '', ''], '모르면 비움');
  eq(m.rideFacts({ ...sub, stops: 18, cost: 0 }), '18정거장 · 0원', '직접 적은 값이 먼저');
  eq(m.costText({ mode: 'train', cost: 680, currency: 'JPY' }), '680엔', '엔으로 적은 비용');
  eq(m.moveCost({ mode: 'train', info: { serviceKind: '', railLegs: [{ name: 'JR', stopsCount: 3 }] } }), null, '일본 철도 요금을 모르면 비움');
  eq([m.costText({ mode: 'bus', info: { serviceKind: '일반버스 49', routeNo: '49', lookupUrl: 'https://map.kakao.com/x' } }), m.costText({ mode: 'bus', info: { serviceKind: '급행버스 1003', routeNo: '1003', lookupUrl: 'https://map.kakao.com/x' } })], ['약 1,550원', ''], '국내 시내버스만 어림값');
  eq(m.bestLabels([sub, { by: '직접', mode: 'bus', min: 65 }]), [['가장 빠름'], []], '환승을 모르면 「가장 편함」을 붙이지 않음');
  const typed = { ...A, stops: 7, cost: 900 };
  eq([m.adoptNew(typed, A).stops, m.adoptNew(typed, A).cost], [7, 900], '같은 편을 다시 찾아도 적은 값은 남음');
  const back = m.byosToPlan(m.planToByos({ id: 'p', title: 't', stays: [], entries: [{ id: 'e', date: '2027-01-01', name: '가', move: m.addMoves({ min: 5, by: '가', stops: 3, cost: 1600, currency: 'KRW' }, [{ by: '나', stops: 4, cost: 10 }]) }] }).doc).entries[0].move;
  eq([back.stops, back.cost, back.currency, back.others[0].stops, back.others[0].cost], [3, 1600, 'KRW', 4, 10], '저장을 오감');
  eq([m.movePlanLabel(0), m.movePlanLabel(25)], ['Plan A', 'Plan Z'], '이름');
}

const order = (by) => [A, B, C, D].slice().sort((x, y) => m.compareMoves(by, x, y)).map((x) => x.by).join('');
eq([order('time'), order('comfort'), order('price')], ['ADCB', 'CADB', 'BCAD'], '세 기준의 순서');
eq(m.bestLabels([A, B, C, D]), [['가장 빠름'], ['아는 요금 중 가장 쌈'], ['가장 편함'], []], '기준마다 가장 나은 것');
eq(m.bestLabels([A, B, C])[1], ['가장 쌈'], '모두 알면 「가장 쌈」');
eq(m.bestLabels([A, A]), [[], []], '모두 같으면 표시 없음');
eq(m.bestLabels([A]), [[]], '하나뿐이면 표시 없음');

/* ---------- 저장 · 합치기 · 공유 ---------- */
const plan = { id: 'p1', title: '시험', entries: [{ id: 'e1', date: '2027-01-13', name: '가', move: s, moveAfter: m.adoptNew(undefined, C, [D]) }], stays: [], createdAt: 1, updatedAt: 1 };
const doc = m.planToByos(plan).doc;
eq([names(doc.data.entries[0].move), names(doc.data.entries[0].moveAfter)], ['A* B! C', 'C* D'], 'Drive에 올릴 문서에 후보가 들어감');
const clone = (x) => JSON.parse(JSON.stringify(x));
const remote = clone(doc);
remote.data.entries[0].memo = '다른 기기의 메모';
const local = clone(doc);
local.data.entries[0].move = m.adoptSaved(local.data.entries[0].move, b);
const merged = m.mergePlanDocs(doc, local, remote);
eq([names(merged.doc.data.entries[0].move), merged.doc.data.entries[0].memo, merged.clashes], ['B* A! C', '다른 기기의 메모', []], '다른 기기의 고침과 합쳐도 그대로');
const scope = { from: '2027-01-01', to: '2027-12-31', memo: false, seats: false, booking: false, actual: false };
eq(JSON.stringify(m.buildShareCopy(plan, scope)).includes('others'), false, '메모를 뺀 공유에는 이동 후보도 없음');
eq(names(m.buildShareCopy(plan, { ...scope, memo: true }).entries[0].move), 'A* B! C', '메모를 넣은 공유에는 함께');

console.log(`예상 요금 · 이동 여러 개: 통과 ${pass} · 실패 ${fails.length}`);
if (fails.length) { console.log(fails.map((f) => `  실패: ${f}`).join('\n')); process.exit(1); }
