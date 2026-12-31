/**
 * 국내 시내 대중교통(지하철 · 시내버스) 길 찾기: 최소시간 · 최소환승 · 최소비용 세 가지를 추천한다(시험: scripts/city-transit-test.mjs).
 * 버스는 transit 저장소에 실린 노선만 견준다. 한 번 갈아타는 버스, 버스와 지하철을 잇는 길까지 찾는다.
 */
import type { TransitAccessLeg } from '../types/plan';
import { distanceKm } from './nearStation';
import { moveScore } from './moveOptions';
import { transitCountryAt } from './transit';
import {
  BUS_WAIT_MIN,
  attachAccessToRec,
  busAccessOption,
  busMatch,
  busRideMin,
  cleanStopName,
  extractRefTime,
  findSubwayConnection,
  getSubwayGraph,
  hasCoords,
  kakaoRouteUrl,
  loadKrBusRoutes,
  moveFromRecommendation,
  recommendTransitRoutes,
  subwayRec,
  walkTaxiOptions,
  type BusRouteEntry,
  type RealLocalBusMatch,
  type RouteEndpoint,
  type SubwayConn,
  type SubwayEnd,
  type TransitRecommendation,
} from './transitRecommend';

/** 쓸 수단: 지하철만 · 둘 다(섞어 타기 포함) · 버스만 */
export type TransitMeans = 'subway' | 'both' | 'bus';
export const TRANSIT_MEANS: Array<{ id: TransitMeans; label: string; hint: string }> = [
  { id: 'subway', label: '지하철', hint: '지하철만 타는 길' },
  { id: 'both', label: '지하철+버스', hint: '지하철 · 버스 · 섞어 타는 길을 모두 견줌' },
  { id: 'bus', label: '버스', hint: '버스만 타는 길' },
];

export interface PublicTransitResult {
  list: TransitRecommendation[];
  /** 무엇을 견주었는지(빠진 자료를 알림) */
  note: string;
}

type Pt = { lat: number; lng: number };
type Dir = NonNullable<BusRouteEntry['dirs']>[number];
/** 한 정류장까지(또는 정류장부터) 버스 한 번으로 가는 가장 빠른 길. at은 갈아탈 쪽 정류장 */
interface Reach extends Pt {
  r: BusRouteEntry;
  dir: Dir;
  iA: number;
  iB: number;
  walk: number;
  cost: number;
}

const MAX_BUS_WALK = 0.6;
const MAX_XFER_WALK = 0.3;
const WALK_MIN_PER_KM = 14;
/** 큰길을 따라 도는 만큼(정류장 사이 곧은 거리 → 실제 거리) */
const ROAD = 1.15;
const PENALTY = 100;
/** 요금이 시내버스와 같은 노선(좌석 · 급행은 요금을 몰라 뺌) */
const ORDINARY = /^(일반|시내|마을|간선|지선)/;

const km = (a: Pt, b: Pt) => distanceKm([a.lat, a.lng], [b.lat, b.lng]);

/** 노선 하나에서 pt와 닿는 모든 정류장. back이면 그 정류장에서 타서 pt로 가는 쪽 */
function reachOnRoute(r: BusRouteEntry, dir: Dir, pt: Pt, back: boolean): Reach[] {
  const n = dir.stops.length;
  const at = dir.stops.map((s) => ({ lat: s[1], lng: s[2] }));
  const walks = at.map((p) => (Math.abs(p.lat - pt.lat) > 0.007 || Math.abs(p.lng - pt.lng) > 0.009 ? Infinity : km(p, pt)));
  if (!walks.some((w) => w <= MAX_BUS_WALK)) return [];
  const out: Reach[] = [];
  let best: { i: number; v: number } | null = null;
  let t = 0;
  for (let k = 0; k < n; k++) {
    const i = back ? n - 1 - k : k;
    if (k) t += (km(at[i], at[back ? i + 1 : i - 1]) * ROAD * 60) / 21 + 0.25;
    if (best) out.push({ ...at[i], r, dir, iA: back ? i : best.i, iB: back ? best.i : i, walk: walks[best.i], cost: best.v + t });
    if (walks[i] <= MAX_BUS_WALK) {
      const v = walks[i] * WALK_MIN_PER_KM + BUS_WAIT_MIN - t;
      if (!best || v < best.v) best = { i, v };
    }
  }
  return out;
}

/** 가까운 것을 빨리 찾는 격자 */
function grid<T extends Pt>(list: T[]) {
  const cells = new Map<string, T[]>();
  const cell = (p: Pt) => [Math.floor(p.lat / 0.003), Math.floor(p.lng / 0.004)];
  for (const x of list) {
    const k = cell(x).join();
    const c = cells.get(k);
    if (c) c.push(x);
    else cells.set(k, [x]);
  }
  return (p: Pt): Array<{ x: T; d: number }> => {
    const [a, b] = cell(p);
    return [-1, 0, 1]
      .flatMap((i) => [-1, 0, 1].flatMap((j) => cells.get(`${a + i},${b + j}`) ?? []))
      .map((x) => ({ x, d: km(p, x) }))
      .filter((h) => h.d <= MAX_XFER_WALK);
  };
}

const toMatch = (x: Reach, dA: number, dB: number): RealLocalBusMatch => busMatch({ r: x.r, dir: x.dir, iA: x.iA, iB: x.iB, dA, dB });
const isOrdinary = (r: BusRouteEntry) => ORDINARY.test(r.type || '일반버스');

function leg(role: 'access' | 'egress', from: RouteEndpoint & Pt, to: { name: string } & Pt, bus?: RealLocalBusMatch): TransitAccessLeg | null {
  const dist = km(from, to);
  const options = walkTaxiOptions(from.name, to.name, dist, 'kr');
  if (bus) options.unshift(busAccessOption(bus, dist));
  else if (dist < 0.12) return null;
  const selectedMode = bus ? 'bus' : dist <= 2.2 ? 'walk' : 'taxi';
  options.forEach((o) => { o.recommended = o.mode === selectedMode; });
  return { role, fromName: from.name, toName: to.name, fromLat: from.lat, fromLng: from.lng, toLat: to.lat, toLng: to.lng, distanceKm: Number(dist.toFixed(2)), selectedMode, options };
}

const won = (n: number) => `교통카드 약 ${n.toLocaleString()}원`;

function busRec(m: RealLocalBusMatch, ordinary: boolean, url: string, refTime: string): TransitRecommendation {
  const min = BUS_WAIT_MIN + busRideMin(m);
  return {
    id: '',
    mode: 'bus',
    title: '',
    summary: '',
    detail: '',
    min,
    info: {
      serviceKind: `${m.routeType} ${m.routeNo}`,
      lineName: `${m.startName} ↔ ${m.endName}`,
      vehicleLabel: `버스 ${m.routeNo}`,
      routeNo: m.routeNo,
      routeStart: m.startName,
      routeEnd: m.endName,
      mainMin: min,
      board: m.fromStop,
      alight: m.toStop,
      ridePts: m.ridePts,
      rideStops: m.rideStops,
      fullRoutePts: m.fullRoutePts,
      fullRouteStops: m.fullRouteStops,
      stopsCount: m.stopsCount,
      headwayText: '배차 간격은 지도 앱에서 확인',
      fareText: ordinary ? won(1550) : undefined,
      durationText: '',
      refTime,
      hasTimetable: false,
      lookupUrl: url || undefined,
      lookupLabel: '카카오맵 대중교통 노선·실시간 도착 보기',
    },
  };
}

/** 이름 · 요약을 붙인다. names는 타는 차례 */
function finish(rec: TransitRecommendation, a: TransitAccessLeg | null, b: TransitAccessLeg | null, names: string[], stops: [string, string]): TransitRecommendation {
  const out = attachAccessToRec(rec, a, b);
  const s = moveScore(moveFromRecommendation(out));
  const title = names.join(' → ');
  return {
    ...out,
    id: `city-${title}-${stops.join('>')}`,
    title,
    summary: title,
    detail: [s.transfers ? `환승 ${s.transfers}회` : '환승 없음', s.walk ? `걷기 ${s.walk}분` : '', `${cleanStopName(stops[0])} 승차 → ${cleanStopName(stops[1])} 하차`].filter(Boolean).join(' · '),
  };
}

/** 세 기준의 첫째를 고른다. 겹치면 이름표를 함께 붙이고, 빈자리는 그다음 빠른 길로 채운다 */
export function pickThree(all: TransitRecommendation[]): TransitRecommendation[] {
  const seen = new Set<string>();
  const list = all.map((rec) => ({ rec, s: moveScore(moveFromRecommendation(rec)) })).sort((a, b) => a.s.min - b.s.min || a.s.transfers - b.s.transfers)
    .filter((x) => !seen.has(x.rec.title) && seen.add(x.rec.title));
  if (!list.length) return [];
  // 너무 돌아가는 길은 환승이 없거나 싸도 권하지 않는다
  const fair = list.filter((x) => x.s.min <= list[0].s.min * 2 + 15);
  const first = (key: (s: (typeof list)[number]['s']) => number) => fair.reduce((a, b) => (key(b.s) < key(a.s) ? b : a));
  const badges = new Map<(typeof list)[number], string[]>();
  const add = (x: (typeof list)[number], label: string) => badges.set(x, [...(badges.get(x) ?? []), label]);
  add(first((s) => s.min), '최소시간');
  add(first((s) => s.transfers), '최소환승');
  const cheap = first((s) => s.yen);
  if (Number.isFinite(cheap.s.yen)) add(cheap, '최소비용');
  const rest = fair.filter((x) => !badges.has(x) && x.s.min <= list[0].s.min * 1.5 + 10).slice(0, 3 - badges.size);
  return [...[...badges].map(([x, b]) => ({ ...x.rec, badges: b })), ...rest.map((x) => x.rec)];
}

async function cityRoutes(from: RouteEndpoint & Pt, to: RouteEndpoint & Pt, means: TransitMeans, routes: BusRouteEntry[]): Promise<TransitRecommendation[]> {
  const url = kakaoRouteUrl(from, to);
  const refTime = extractRefTime(from);
  const out: TransitRecommendation[] = [];
  const reach = (pt: Pt, back: boolean) => routes.flatMap((r) => (r.dirs ?? []).flatMap((d) => (d.stops?.length >= 2 ? reachOnRoute(r, d, pt, back) : [])));
  const away = means === 'subway' ? [] : reach(from, false);
  const home = means === 'subway' ? [] : reach(to, true);

  if (means !== 'subway') {
    // 한 번에 가는 버스: 노선마다 가장 빠른 자리
    const direct = new Map<string, { x: Reach; d: number; cost: number }>();
    for (const x of away) {
      const d = km(x, to);
      const cost = x.cost + d * WALK_MIN_PER_KM;
      if (d <= MAX_BUS_WALK && cost < (direct.get(x.r.id)?.cost ?? Infinity)) direct.set(x.r.id, { x, d, cost });
    }
    for (const { x, d } of [...direct.values()].sort((a, b) => a.cost - b.cost).slice(0, 4)) {
      const m = toMatch(x, x.walk, d);
      out.push(finish(busRec(m, isOrdinary(x.r), url, refTime), leg('access', from, m.fromStop as { name: string } & Pt), leg('egress', { ...(m.toStop as { name: string } & Pt) }, to), [`버스 ${m.routeNo}`], [m.fromStop.name, m.toStop.name]));
    }
    // 버스 두 번: 내린 곳에서 300m 안의 정류장으로 갈아탄다
    const near = grid(home.filter((x) => isOrdinary(x.r)));
    const pairs = new Map<string, { a: Reach; b: Reach; d: number; cost: number }>();
    for (const a of away) {
      if (direct.has(a.r.id) || !isOrdinary(a.r)) continue;
      for (const { x: b, d } of near(a)) {
        if (b.r.id === a.r.id || direct.has(b.r.id)) continue;
        const cost = a.cost + d * WALK_MIN_PER_KM + b.cost;
        const key = `${a.r.id}|${b.r.id}`;
        if (cost < (pairs.get(key)?.cost ?? Infinity)) pairs.set(key, { a, b, d, cost });
      }
    }
    for (const { a, b, d } of [...pairs.values()].sort((x, y) => x.cost - y.cost).slice(0, 4)) {
      // 오래 타는 쪽을 본선으로, 다른 쪽을 연계 버스로. 갈아타며 걷는 길은 연계 쪽에 둔다
      const firstMain = busRideMin(toMatch(a, 0, 0)) >= busRideMin(toMatch(b, 0, 0));
      const [m1, m2] = [toMatch(a, a.walk, firstMain ? 0 : d), toMatch(b, firstMain ? d : 0, b.walk)];
      const names = [`버스 ${m1.routeNo}`, `버스 ${m2.routeNo}`];
      const stops: [string, string] = [m1.fromStop.name, m2.toStop.name];
      const [p1, p2] = [m1.toStop as { name: string } & Pt, m2.fromStop as { name: string } & Pt];
      out.push(firstMain
        ? finish(busRec(m1, true, url, refTime), leg('access', from, m1.fromStop as { name: string } & Pt), leg('egress', p1, to, m2), names, stops)
        : finish(busRec(m2, true, url, refTime), leg('access', from, p2, m1), leg('egress', m2.toStop as { name: string } & Pt, to), names, stops));
    }
  }

  if (means !== 'bus') {
    const addSubway = (conn: SubwayConn, busA?: Map<string, { x: Reach; d: number }>, busB?: Map<string, { x: Reach; d: number }>) => {
      const key = (p: Pt) => `${p.lat},${p.lng}`;
      const [a, b] = [busA?.get(key(conn.fromStation)), busB?.get(key(conn.toStation))];
      const [m1, m2] = [a && toMatch(a.x, a.x.walk, a.d), b && toMatch(b.x, b.d, b.x.walk)];
      const names = [...(m1 ? [`버스 ${m1.routeNo}`] : []), ...conn.subwayLegs.map((l) => l.lineName), ...(m2 ? [`버스 ${m2.routeNo}`] : [])];
      out.push(finish(subwayRec(conn, 'kr', url, refTime), leg('access', from, conn.fromStation, m1), leg('egress', conn.toStation, to, m2), names,
        [m1?.fromStop.name ?? conn.fromStation.name, m2?.toStop.name ?? conn.toStation.name]));
    };
    const search = async (starts?: SubwayEnd[], ends?: SubwayEnd[], busA?: Map<string, { x: Reach; d: number }>, busB?: Map<string, { x: Reach; d: number }>) => {
      if ((starts && !starts.length) || (ends && !ends.length)) return;
      for (const xferPenalty of [0, PENALTY]) {
        const conn = await findSubwayConnection(from, to, 'kr', { starts, ends, xferPenalty });
        if (conn) addSubway(conn, busA, busB);
      }
    };
    await search();
    const g = means === 'both' && away.length + home.length ? await getSubwayGraph('kr') : null;
    if (g) {
      // 버스로 닿는 역(내린 곳에서 300m 안)마다 가장 빠른 버스
      const near = grid(g.stations.filter((s): s is typeof s & Pt => typeof s.lat === 'number' && typeof s.lng === 'number'));
      const byBus = (list: Reach[]) => {
        const buses = new Map<string, { x: Reach; d: number; end: SubwayEnd & { cost: number } }>();
        for (const x of list) {
          if (!isOrdinary(x.r)) continue;
          for (const { x: item, d } of near(x)) {
            const cost = x.cost + d * WALK_MIN_PER_KM;
            const key = `${item.lat},${item.lng}`;
            if (cost < (buses.get(key)?.end.cost ?? Infinity)) buses.set(key, { x, d, end: { item, km: 0, cost } });
          }
        }
        return buses;
      };
      const [A, B] = [byBus(away), byBus(home)];
      const ends = (m: typeof A) => [...m.values()].map((v) => v.end);
      await search(ends(A), undefined, A, undefined);
      await search(undefined, ends(B), undefined, B);
      await search(ends(A), ends(B), A, B);
    }
  }
  return out;
}

/** 대중교통 추천. 국내 시내가 아니면(일본 · 먼 곳) null이라 예전 방식으로 찾는다 */
export async function recommendPublicTransit(from: RouteEndpoint, to: RouteEndpoint, means: TransitMeans): Promise<PublicTransitResult | null> {
  if (!hasCoords(from) || !hasCoords(to) || transitCountryAt([from.lat, from.lng]) !== 'kr') return null;
  const direct = km(from, to);
  const routes = means === 'subway' ? [] : await loadKrBusRoutes([from, to]).catch(() => []);
  const picked = direct >= 0.4 && direct <= 60 ? pickThree(await cityRoutes(from, to, means, routes)) : [];
  const busNote = routes.length ? `버스는 자료가 있는 ${routes.length}개 노선만 견주었습니다.` : '이 지역은 시내버스 노선 자료가 없습니다.';
  const note = means === 'subway' ? '' : busNote;
  if (means === 'subway') return { list: picked, note: picked.length ? '' : '지하철만 타고 가는 길을 찾지 못했습니다.' };
  if (picked.length && direct < 25) return { list: picked, note };
  // 시외 · 고속버스, 찾지 못했을 때의 어림 경로
  const old = (await recommendTransitRoutes({ mode: 'bus', from, to })).filter((r) => r.id !== 'bus-subway' && (!picked.length || r.id !== 'bus-metro'));
  return { list: [...picked, ...old], note };
}
