/**
 * 일정 타임라인 교통편 선택 말풍선 · 상세 서랍의 경로 추천 서비스.
 * iseohyun/transit(공항 · 철도역 · 열차 시간표 · 버스터미널 · 시외/고속버스 출발 시각표 ·
 * 도시철도 노선망/역/배차 · 시내버스 정류장 · 항공편)과 iseohyun/geo(큰길 A* 도로 거리)를 조합해
 * 정류장 위치 · First/Last-Mile 연계 이동(지하철·시내버스·택시·도보) · 타야 할 편 ·
 * 배차 간격 · 출발 시각표 · 지도 경로 위 수단/차편 라벨을 생성한다.
 */
import type {
  Move,
  TransitAccessLeg,
  TransitAccessMode,
  TransitAccessOption,
  TransitDeparture,
  TransitInfo,
  TransitRailLeg,
  TransitStep,
  TransitStopInfo,
  TransitSubwayLeg,
} from '../types/plan';
import { distanceKm } from './nearStation';
import { roadPath } from './roads';
import { TRANSITOUS_SOURCES_URL, searchJapanRail, type RailItinerary, type RailSearchResult } from './transitous';
import { fetchOsrmDrivingRoutes, fetchOsrmWalkingRoutes } from './osrmRoute';
import {
  loadBusTerminals,
  loadGlobalAirports,
  loadKrAirSchedules,
  loadKrRailTimetables,
  loadKrSubwaySchedules,
  loadRailStations,
  loadSubwayNetworks,
  loadSubwayStations,
  loadSubwayTracks,
  transitCountryAt,
  transitStore,
  type TransitSubwayLine,
  type TransitSubwayStation,
} from './transit';
import { sharedSubwayLine, subwayLineLabel } from './subwayNames';

export type TransitMode = 'walk' | 'car' | 'bus' | 'train' | 'plane' | 'ship';

export interface TransitModeMeta {
  id: TransitMode;
  label: string;
  icon: 'steps' | 'car' | 'bus' | 'train' | 'plane' | 'ship';
}

export const TRANSIT_MODES: readonly TransitModeMeta[] = [
  { id: 'walk', label: '도보', icon: 'steps' },
  { id: 'car', label: '자차', icon: 'car' },
  { id: 'bus', label: '대중교통', icon: 'bus' },
  { id: 'train', label: 'KTX · 기차', icon: 'train' },
  { id: 'plane', label: '비행기', icon: 'plane' },
  { id: 'ship', label: '선박', icon: 'ship' },
];

export const ACCESS_MODE_LABELS: Record<TransitAccessMode, string> = {
  subway: '지하철',
  bus: '시내버스',
  taxi: '택시',
  walk: '도보',
};

export interface RouteEndpoint {
  name: string;
  address?: string;
  lat?: number;
  lng?: number;
  time?: string;
  /** 끝 시각(교통편이면 도착 시각)과 날짜 — 일본 철도 편을 찾을 때 쓴다 */
  end?: string;
  date?: string;
}

export interface TransitRecommendation {
  id: string;
  mode: TransitMode;
  title: string;
  summary: string;
  detail: string;
  min: number;
  fare?: number;
  info: TransitInfo;
  /** 「최소시간」 … (cityTransit.ts) */
  badges?: string[];
}

interface KrIntercityRoute {
  kind?: string;
  fromId: string;
  toId: string;
  from: string;
  to: string;
  count?: number;
  minMin?: number;
  maxMin?: number;
  first?: string;
  last?: string;
  fares?: Record<string, number>;
  departures?: Array<[string, string, string, number]>;
}

interface BusStopIndexCity {
  code: string;
  name: string;
  bbox: [number, number, number, number];
  count?: number;
}

export interface SubwayGraph {
  stations: TransitSubwayStation[];
  /** 노드(지역|노선|역) → 역 */
  stationOf: (node: string) => TransitSubwayStation | undefined;
  extraWaitOf: (lineId: string) => number;
  lineById: Map<string, { id: string; name: string; shortName: string; color: string; region: string }>;
  rawLines: Array<TransitSubwayLine & { region?: string }>;
  adj: Map<string, Array<{ to: string; w: number; kind: 'ride' | 'xfer' }>>;
  hasOrderedGraph: boolean;
  headwayOf: (lineId: string, rawName: string) => string;
  headwayMinOf: (lineId: string, rawName: string) => number | undefined;
}

export interface SubwayRegionLine {
  id: string;
  name: string;
  shortName: string;
  badgeLabel: string;
  color: string;
  region: string;
  trackPolylines: Array<Array<{ lat: number; lng: number }>>;
  polylines: Array<Array<{ name: string; lat: number; lng: number; transfer?: boolean }>>;
  stations: Array<{ name: string; lat: number; lng: number; transfer?: boolean }>;
}

export interface SubwayRegionMap {
  cc: 'kr' | 'jp' | 'tw' | 'th';
  region: string;
  lines: SubwayRegionLine[];
}

export interface SubwayConn {
  fromStation: { name: string; lat: number; lng: number; line: string; color: string; walkKm: number; walkMin: number };
  toStation: { name: string; lat: number; lng: number; line: string; color: string; walkKm: number; walkMin: number };
  lines: Array<{ id: string; shortName: string; color: string }>;
  subwayLegs: TransitSubwayLeg[];
  transferStations: string[];
  stopsCount: number;
  rideMin: number;
  /** 첫 열차를 기다리는 분(없으면 3) */
  waitMin?: number;
  totalMin: number;
  fare?: number;
  headwayText: string;
  lineColor: string;
  linePathStr: string;
  vehicleLabel: string;
  note: string;
}

const subwayGraphCache = new Map<string, Promise<SubwayGraph | null>>();

/** 한국어 받침 규칙에 맞춰 「<이름>으로...」 / 「<이름>로...」 생성 */
export function withRo(name: string): string {
  const s = name.trim();
  if (!s) return '으로...';
  const code = s.charCodeAt(s.length - 1);
  if (code >= 0xac00 && code <= 0xd7a3) {
    const jong = (code - 0xac00) % 28;
    return jong === 0 || jong === 8 ? `${s}로...` : `${s}으로...`;
  }
  return `${s}으로...`;
}

/** 표준: 이동 소요 시간은 항상 HH:MM 형식(예: 01:26 · 00:45 · 00:07)으로 표시한다 */
export function formatMinutes(min: number): string {
  const total = Math.max(1, Math.round(min || 0));
  const h = Math.floor(total / 60);
  const m = total % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function formatAccessNote(km?: number): string {
  if (typeof km !== 'number' || !Number.isFinite(km)) return '';
  if (km < 0.08) return '바로 앞 (도보 1분)';
  if (km <= 1.0) {
    const walkMin = Math.max(2, Math.round(km * 14));
    const distStr = km < 1 ? `${Math.round(km * 1000)}m` : `${km.toFixed(1)}km`;
    return `도보 약 ${walkMin}분 (${distStr})`;
  }
  const rideMin = Math.max(5, Math.round(((km * 1.28) / 28) * 60 + 3));
  return `이동 약 ${rideMin}분 (${km.toFixed(1)}km)`;
}

export function cleanStopName(name: string): string {
  return name.replace(/\s*\([^)]*\)$/, '').trim();
}

function shortFlightLabel(dep?: TransitDeparture): string {
  if (!dep?.label) return '';
  const m = dep.label.match(/\b([A-Z0-9]{2}\s?\d{2,4})\b/);
  return m ? m[1].replace(/\s+/g, '') : dep.label.trim().slice(0, 14);
}

function deriveVehicleLabelFromDep(mode: TransitMode | undefined, serviceKind: string, dep?: TransitDeparture): string {
  if (!dep) return serviceKind || '';
  const lbl = (dep.label || '').trim();
  if (mode === 'plane') return shortFlightLabel(dep) || lbl || '항공편';
  if (mode === 'train') return lbl || (dep.dep ? `열차 ${dep.dep}` : '열차');
  if (mode === 'bus') {
    const kind = /고속/.test(serviceKind) ? '고속버스' : '시외버스';
    return dep.dep ? `${kind} ${dep.dep}` : kind;
  }
  return lbl || serviceKind || '';
}

function parseTimeMin(hhmm?: string): number | null {
  const m = String(hhmm ?? '').match(/(\d{1,2}):(\d{2})/);
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

export function extractRefTime(ep: RouteEndpoint): string {
  const m = String(ep.time ?? '').match(/(\d{1,2}:\d{2})/);
  if (m) return m[1].padStart(5, '0');
  const now = new Date();
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
}

function computeHeadway(departures: TransitDeparture[], count?: number, first?: string, last?: string): string {
  const times = departures
    .map((d) => parseTimeMin(d.dep))
    .filter((v): v is number => v !== null)
    .sort((a, b) => a - b);
  const uniq: number[] = [];
  for (const t of times) {
    if (!uniq.length || uniq[uniq.length - 1] !== t) uniq.push(t);
  }
  const totalCount = count || uniq.length;
  if (uniq.length >= 2) {
    const diffs: number[] = [];
    for (let i = 1; i < uniq.length; i++) {
      const diff = uniq[i] - uniq[i - 1];
      if (diff > 0 && diff <= 240) diffs.push(diff);
    }
    if (diffs.length) {
      diffs.sort((a, b) => a - b);
      const avg = Math.round(diffs.reduce((s, x) => s + x, 0) / diffs.length);
      const p20 = diffs[Math.floor(diffs.length * 0.2)];
      const p80 = diffs[Math.min(diffs.length - 1, Math.floor(diffs.length * 0.8))];
      const range = p80 - p20 >= 10 ? `${p20}~${p80}분 간격 (평균 ${avg}분)` : `약 ${avg}분 간격`;
      return `${range} · 일 ${totalCount}회`;
    }
  }
  const fMin = parseTimeMin(first);
  const lMin = parseTimeMin(last);
  if (totalCount >= 2 && fMin !== null && lMin !== null && lMin > fMin) {
    const avg = Math.max(5, Math.round((lMin - fMin) / (totalCount - 1)));
    return `평균 ${avg}분 간격 · 일 ${totalCount}회`;
  }
  if (totalCount === 1) return `일 1회 운행${first ? ` (${first})` : ''}`;
  return totalCount ? `일 ${totalCount}회 운행` : '';
}

function pickNextDepartures(departures: TransitDeparture[], refTime: string, limit = 4) {
  if (!departures.length) return { list: [] as TransitDeparture[], nextDay: false };
  const sorted = [...departures].sort((a, b) => (parseTimeMin(a.dep) ?? 0) - (parseTimeMin(b.dep) ?? 0));
  const refMin = parseTimeMin(refTime);
  if (refMin === null) return { list: sorted.slice(0, limit), nextDay: false };
  const upcoming = sorted.filter((d) => {
    const m = parseTimeMin(d.dep);
    return m !== null && m >= refMin;
  });
  if (upcoming.length) return { list: upcoming.slice(0, limit), nextDay: false };
  return { list: sorted.slice(0, limit), nextDay: true };
}

export function hasCoords(p: { lat?: number; lng?: number } | undefined): p is { lat: number; lng: number } {
  return !!p && typeof p.lat === 'number' && typeof p.lng === 'number';
}

export function kakaoRouteUrl(from: RouteEndpoint, to: RouteEndpoint): string {
  if (!hasCoords(from) || !hasCoords(to)) return '';
  return `https://map.kakao.com/link/from/${encodeURIComponent(from.name || '출발지')},${from.lat},${from.lng}/to/${encodeURIComponent(to.name || '도착지')},${to.lat},${to.lng}`;
}

function googleTransitUrl(from: RouteEndpoint, to: RouteEndpoint): string {
  if (!hasCoords(from) || !hasCoords(to)) return '';
  return `https://www.google.com/maps/dir/?api=1&origin=${from.lat},${from.lng}&destination=${to.lat},${to.lng}&travelmode=transit`;
}

function formatFares(faresObj?: Record<string, number>) {
  if (!faresObj) return { minFare: undefined as number | undefined, grades: [] as string[], text: '' };
  const entries = Object.entries(faresObj).filter(([, v]) => typeof v === 'number');
  if (!entries.length) return { minFare: undefined as number | undefined, grades: [] as string[], text: '' };
  entries.sort((a, b) => a[1] - b[1]);
  return {
    minFare: entries[0][1],
    grades: entries.map(([k]) => k),
    text: entries.map(([k, v]) => `${k} ${v.toLocaleString()}원`).join(' · '),
  };
}

function toStopInfo(
  item: { name: string; nameKo?: string; cityName?: string; region?: string; lat: number | null; lng: number | null },
  km: number,
  extra?: Partial<TransitStopInfo>,
): TransitStopInfo {
  return {
    name: item.nameKo || item.name,
    region: item.cityName || item.region || undefined,
    lat: typeof item.lat === 'number' ? item.lat : undefined,
    lng: typeof item.lng === 'number' ? item.lng : undefined,
    distanceKm: Number(km.toFixed(2)),
    accessNote: formatAccessNote(km),
    ...extra,
  };
}

export function nearestItems<T extends { lat: number | null; lng: number | null }>(
  list: T[],
  at: [number, number],
  limit: number,
  filterFn?: (item: T) => boolean,
): Array<{ item: T & { lat: number; lng: number }; km: number }> {
  const out: Array<{ item: T & { lat: number; lng: number }; km: number }> = [];
  for (const item of list) {
    if (typeof item.lat !== 'number' || typeof item.lng !== 'number') continue;
    if (filterFn && !filterFn(item)) continue;
    out.push({ item: item as T & { lat: number; lng: number }, km: distanceKm(at, [item.lat, item.lng]) });
  }
  return out.sort((a, b) => a.km - b.km).slice(0, limit);
}

/* ---------- 도시철도 · 지하철 그래프 탐색 ---------- */

function normSubwayName(name: string): string {
  return name.replace(/\s+/g, '').replace(/역$/, '');
}

function stripCodePrefix(token: string): string {
  const idx = token.indexOf(':');
  return (idx >= 0 ? token.slice(idx + 1) : token).replace(/"/g, '').trim();
}

export function getSubwayGraph(cc: 'kr' | 'jp' | 'tw' | 'th'): Promise<SubwayGraph | null> {
  const cached = subwayGraphCache.get(cc);
  if (cached) return cached;
  const p = (async (): Promise<SubwayGraph | null> => {
    const [stations, netDoc, schedDoc] = await Promise.all([
      loadSubwayStations(cc),
      loadSubwayNetworks(cc),
      cc === 'kr' ? loadKrSubwaySchedules() : Promise.resolve(null),
    ]);
    if (!stations.length) return null;

    const lineById = new Map<string, { id: string; name: string; shortName: string; color: string; region: string }>();
    const rawLines: Array<TransitSubwayLine & { region?: string }> = [];
    if (netDoc?.networks?.length) {
      for (const net of netDoc.networks) {
        for (const ln of net.lines ?? []) rawLines.push({ ...ln, region: net.id });
      }
    } else if (netDoc?.lines?.length) {
      for (const ln of netDoc.lines) rawLines.push(ln);
    }
    for (const ln of rawLines) {
      lineById.set(ln.id, {
        id: ln.id,
        name: ln.name || ln.shortName || ln.id,
        shortName: ln.shortName || ln.name || ln.id,
        color: ln.color || '#0052A4',
        region: ln.region || '',
      });
    }

    const adj = new Map<string, Array<{ to: string; w: number; kind: 'ride' | 'xfer' }>>();
    const addEdge = (u: string, v: string, w: number, kind: 'ride' | 'xfer') => {
      if (u === v) return;
      let list = adj.get(u);
      if (!list) {
        list = [];
        adj.set(u, list);
      }
      const exist = list.find((e) => e.to === v);
      if (!exist) list.push({ to: v, w, kind });
      else if (w < exist.w) {
        exist.w = w;
        exist.kind = kind;
      }
    };

    const stationByNode = new Map<string, TransitSubwayStation>();
    for (const st of stations) {
      const norm = normSubwayName(st.name);
      if (!stationByNode.has(`${st.region || ''}|${norm}`)) stationByNode.set(`${st.region || ''}|${norm}`, st);
      for (const lid of st.lines ?? []) stationByNode.set(`${st.region || ''}|${lid}|${norm}`, st);
    }
    const stationOf = (node: string) => {
      const [region, , norm] = node.split('|');
      return stationByNode.get(node) ?? stationByNode.get(`${region}|${norm}`);
    };
    /** 이름만 같고 멀리 떨어진 역은 갈아탈 수 없다 */
    const isNear = (u: string, v: string) => {
      const [a, b] = [stationOf(u), stationOf(v)];
      if (!hasCoords(a as never) || !hasCoords(b as never)) return true;
      return distanceKm([a!.lat!, a!.lng!], [b!.lat!, b!.lng!]) <= 0.5;
    };

    const hasOrderedGraph = cc === 'kr' && rawLines.some((l) => Array.isArray(l.stationOrder) || Array.isArray(l.segments));
    const nodesByRegionNorm = new Map<string, Set<string>>();
    const registerNode = (region: string, lineId: string, rawName: string) => {
      const norm = normSubwayName(rawName);
      const key = `${region}|${lineId}|${norm}`;
      const rk = `${region}|${norm}`;
      let set = nodesByRegionNorm.get(rk);
      if (!set) {
        set = new Set();
        nodesByRegionNorm.set(rk, set);
      }
      set.add(key);
      return key;
    };

    const schedLines = schedDoc?.lines ?? {};
    // 노선표와 역 자료의 이름이 다르거나(교대앞 · 교대) 같은 이름의 다른 역(부산 1호선 좌천 · 동해선 좌천)이 있어 노선 + 번호로 맞춘다
    const byCode = new Map<string, TransitSubwayStation>();
    for (const st of stations) for (const [lid, code] of Object.entries(st.codes ?? {})) byCode.set(`${lid}|${code}`, st);
    const nodeName = (lineId: string, token: string) =>
      byCode.get(`${lineId}|${token.split(':')[0].replace(/"/g, '').trim()}`)?.name ?? stripCodePrefix(token);
    const headwayMinOf = (lineId: string, rawName: string): number | undefined => {
      const stMap = schedLines[lineId]?.stations;
      if (!stMap) return undefined;
      const norm = normSubwayName(rawName);
      const rec = stMap[rawName] || stMap[norm] || stMap[`${norm}역`];
      const wd = rec?.wd ?? [];
      const hws = wd.map((row) => row?.[4]).filter((v): v is number => typeof v === 'number' && v > 0);
      if (!hws.length) return undefined;
      return Math.max(1, Math.round(hws.reduce((a, b) => a + b, 0) / hws.length));
    };
    /** 드물게 오는 노선은 더 기다린다(동해선처럼 20분 넘게 뜸하면 5분쯤) */
    const waits = new Map<string, number>();
    const extraWaitOf = (lineId: string) => {
      let w = waits.get(lineId);
      if (w === undefined) {
        const hws = Object.keys(schedLines[lineId]?.stations ?? {}).flatMap((n) => headwayMinOf(lineId, n) ?? []);
        w = hws.length ? Math.max(0, Math.round(hws.reduce((a, b) => a + b, 0) / hws.length / 2 - 5)) : 0;
        waits.set(lineId, w);
      }
      return w;
    };
    const xferMin = (toNode: string) => 5 + extraWaitOf(toNode.split('|')[1]);
    const edgeMinOf = (lineId: string, aRaw: string, bRaw: string) => {
      const edges = schedLines[lineId]?.edges;
      if (!edges) return 2.1;
      const aN = normSubwayName(aRaw);
      const bN = normSubwayName(bRaw);
      for (const k of [
        `${aRaw}>${bRaw}`, `${aN}>${bN}`, `${aN}역>${bN}역`,
        `${aN}역>${bN}`, `${aN}>${bN}역`,
        `${bRaw}>${aRaw}`, `${bN}>${aN}`, `${bN}역>${aN}역`,
      ]) {
        const val = edges[k];
        if (typeof val === 'number' && val > 0) return val;
      }
      return 2.1;
    };

    if (hasOrderedGraph) {
      for (const ln of rawLines) {
        const reg = ln.region || '';
        const orders: string[][] = [];
        if (Array.isArray(ln.stationOrder) && ln.stationOrder.length >= 2) orders.push(ln.stationOrder);
        if (Array.isArray(ln.segments)) {
          for (const seg of ln.segments) {
            if (Array.isArray(seg.stationOrder) && seg.stationOrder.length >= 2) orders.push(seg.stationOrder);
          }
        }
        for (const ord of orders) {
          for (let i = 0; i < ord.length; i++) {
            const nameA = stripCodePrefix(ord[i]);
            const u = registerNode(reg, ln.id, nodeName(ln.id, ord[i]));
            if (i > 0) {
              const namePrev = stripCodePrefix(ord[i - 1]);
              const pKey = registerNode(reg, ln.id, nodeName(ln.id, ord[i - 1]));
              addEdge(pKey, u, edgeMinOf(ln.id, namePrev, nameA), 'ride');
              addEdge(u, pKey, edgeMinOf(ln.id, nameA, namePrev), 'ride');
            }
          }
        }
      }
      for (const st of stations) {
        if (!Array.isArray(st.lines) || st.lines.length < 2) continue;
        const reg = st.region || '';
        const keys = st.lines.map((lid) => registerNode(reg, lid, st.name));
        for (let i = 0; i < keys.length; i++) {
          for (let j = i + 1; j < keys.length; j++) {
            addEdge(keys[i], keys[j], xferMin(keys[j]), 'xfer');
            addEdge(keys[j], keys[i], xferMin(keys[i]), 'xfer');
          }
        }
      }
      for (const set of nodesByRegionNorm.values()) {
        if (set.size < 2) continue;
        const arr = [...set];
        for (let i = 0; i < arr.length; i++) {
          for (let j = i + 1; j < arr.length; j++) {
            if (!isNear(arr[i], arr[j])) continue;
            addEdge(arr[i], arr[j], xferMin(arr[j]), 'xfer');
            addEdge(arr[j], arr[i], xferMin(arr[i]), 'xfer');
          }
        }
      }
    }

    const headwayOf = (lineId: string, rawName: string) => {
      const avg = headwayMinOf(lineId, rawName);
      return avg ? `약 ${avg}분 간격` : '';
    };

    return { stations, stationOf, extraWaitOf, lineById, rawLines, adj, hasOrderedGraph, headwayOf, headwayMinOf };
  })();
  subwayGraphCache.set(cc, p);
  return p;
}

const subwayRegionMapCache = new Map<string, Promise<SubwayRegionMap | null>>();

function shortSubwayBadge(ln?: { id?: string; name?: string; shortName?: string } | null): string {
  const raw = String(ln?.shortName || ln?.name || '').trim();
  const mNum = raw.match(/(\d+)호선/);
  if (mNum) return mNum[1];
  if (/김해/.test(raw)) return '김해';
  if (/동해/.test(raw)) return '동해';
  if (/수인분당/.test(raw)) return '분당';
  if (/신분당/.test(raw)) return '신분';
  if (/경의중앙/.test(raw)) return '경의';
  if (/공항철도/.test(raw)) return '공항';
  const gtx = raw.match(/GTX-?([A-Z])/i);
  if (gtx) return `G${gtx[1].toUpperCase()}`;
  return raw.replace(/선$/, '').slice(0, 4) || String(ln?.id || '').slice(0, 4);
}

/**
 * 권역(예: 'busan', 'seoul', 'daegu' … 또는 일본/대만/태국)의 전체 지하철 노선도를 반환한다.
 * iseohyun/transit의 실제 OSM 곡선 선로(subway/tracks.json)와 역사 좌표(stations.json)를 결합해 사용한다.
 */
export function loadSubwayRegionMap(cc: 'kr' | 'jp' | 'tw' | 'th', region: string): Promise<SubwayRegionMap | null> {
  const reg = region.trim();
  const key = `${cc}:${reg}`;
  const cached = subwayRegionMapCache.get(key);
  if (cached) return cached;
  const p = (async (): Promise<SubwayRegionMap | null> => {
    const [g, rawTracks] = await Promise.all([
      getSubwayGraph(cc),
      loadSubwayTracks(cc).catch(() => []),
    ]);
    if (!g) return null;
    const displayName = (st: TransitSubwayStation) => {
      const n = st.nameKo || st.name;
      return cc === 'kr' && !n.endsWith('역') ? `${n}역` : n;
    };

    const tracksByLine = new Map<string, Array<Array<{ lat: number; lng: number }>>>();
    for (const tr of rawTracks) {
      if (!Array.isArray(tr.coords) || tr.coords.length < 2) continue;
      if (cc === 'kr' && reg && tr.region && tr.region !== reg) continue;
      const pts = tr.coords
        .filter((xy) => Array.isArray(xy) && typeof xy[0] === 'number' && typeof xy[1] === 'number')
        .map((xy) => ({ lng: xy[0], lat: xy[1] }));
      if (pts.length < 2) continue;
      const lids = Array.isArray(tr.lines) && tr.lines.length ? tr.lines : tr.line ? [tr.line] : [];
      for (const lid of lids) {
        if (!lid) continue;
        const arr = tracksByLine.get(lid) ?? [];
        arr.push(pts);
        tracksByLine.set(lid, arr);
      }
    }

    const stationsByLine = new Map<string, Array<{ name: string; lat: number; lng: number; transfer?: boolean }>>();
    for (const st of g.stations) {
      if (typeof st.lat !== 'number' || typeof st.lng !== 'number') continue;
      if (cc === 'kr' && reg && st.region && st.region !== reg) continue;
      const item = { name: displayName(st), lat: st.lat, lng: st.lng, transfer: Boolean(st.transfer) };
      for (const lid of st.lines ?? []) {
        const arr = stationsByLine.get(lid) ?? [];
        arr.push(item);
        stationsByLine.set(lid, arr);
      }
    }

    const lines: SubwayRegionLine[] = [];
    const seen = new Set<string>();
    for (const ln of g.rawLines) {
      if (cc === 'kr' && reg && ln.region && ln.region !== reg) continue;
      const orders: string[][] = [];
      if (Array.isArray(ln.stationOrder) && ln.stationOrder.length >= 2) orders.push(ln.stationOrder);
      if (Array.isArray(ln.segments)) {
        for (const seg of ln.segments) {
          if (Array.isArray(seg.stationOrder) && seg.stationOrder.length >= 2) orders.push(seg.stationOrder);
        }
      }
      const stationPolylines: Array<Array<{ name: string; lat: number; lng: number; transfer?: boolean }>> = [];
      for (const ord of orders) {
        const pts: Array<{ name: string; lat: number; lng: number; transfer?: boolean }> = [];
        for (const tok of ord) {
          const rawName = stripCodePrefix(tok);
          const norm = normSubwayName(rawName);
          const st = g.stationOf(`${ln.region || reg}|${ln.id}|${norm}`) ?? g.stationOf(`|${ln.id}|${norm}`);
          if (st && typeof st.lat === 'number' && typeof st.lng === 'number') {
            pts.push({ name: displayName(st), lat: st.lat, lng: st.lng, transfer: Boolean(st.transfer) });
          }
        }
        if (pts.length >= 2) stationPolylines.push(pts);
      }
      const trackPolylines = tracksByLine.get(ln.id) ?? [];
      const fallbackTracks = stationPolylines.map((poly) => poly.map((pt) => ({ lat: pt.lat, lng: pt.lng })));
      const finalTracks = trackPolylines.length ? trackPolylines : fallbackTracks;
      if (!finalTracks.length) continue;
      seen.add(ln.id);
      lines.push({
        id: ln.id,
        name: ln.name || ln.shortName || ln.id,
        shortName: ln.shortName || ln.name || ln.id,
        badgeLabel: shortSubwayBadge(ln),
        color: ln.color || '#0052A4',
        region: ln.region || reg,
        trackPolylines: finalTracks,
        polylines: stationPolylines.length
          ? stationPolylines
          : finalTracks.map((tp) => tp.map((pt) => ({ name: '', lat: pt.lat, lng: pt.lng }))),
        stations: stationsByLine.get(ln.id) ?? (stationPolylines[0] ?? []),
      });
    }

    for (const [lid, tPolys] of tracksByLine.entries()) {
      if (seen.has(lid) || !tPolys.length) continue;
      const meta = g.lineById.get(lid);
      lines.push({
        id: lid,
        name: meta?.name || lid,
        shortName: meta?.shortName || lid,
        badgeLabel: shortSubwayBadge(meta ?? { id: lid }),
        color: meta?.color || '#0052A4',
        region: meta?.region || reg,
        trackPolylines: tPolys,
        polylines: tPolys.map((tp) => tp.map((pt) => ({ name: '', lat: pt.lat, lng: pt.lng }))),
        stations: stationsByLine.get(lid) ?? [],
      });
    }
    return { cc, region: reg, lines };
  })();
  subwayRegionMapCache.set(key, p);
  return p;
}

/** 타거나 내릴 역. cost는 거기까지(거기서부터) 걸리는 분(없으면 걸어서) */
export interface SubwayEnd {
  item: TransitSubwayStation & { lat: number; lng: number };
  km: number;
  cost?: number;
}

/** 부산은 10km를 넘으면 2구간(2024-05-03 시행). 다른 곳은 기본요금 어림값 */
function subwayFare(region: string, legs: TransitSubwayLeg[]): number {
  if (region !== 'busan') return 1600;
  const km = legs.reduce((sum, l) => sum + (l.stations ?? []).reduce((k, p, i, a) => (i ? k + distanceKm([a[i - 1].lat, a[i - 1].lng], [p.lat, p.lng]) : 0), 0), 0);
  return km > 10 ? 1800 : 1600;
}

/** opts: 버스로 닿는 역에서 찾기(starts · ends), 갈아타기를 꺼리는 정도(xferPenalty, 분) */
export async function findSubwayConnection(
  fromPt: { lat?: number; lng?: number },
  toPt: { lat?: number; lng?: number },
  cc: 'kr' | 'jp' | 'tw' | 'th' | null,
  opts: { starts?: SubwayEnd[]; ends?: SubwayEnd[]; xferPenalty?: number } = {},
): Promise<SubwayConn | null> {
  // 일본 자료에는 노선마다 역 순서가 없어 엉뚱한 노선을 잇는다(우메다 → 난바를 주오선으로). 실제 편은 recommendJapanRail이 찾는다
  if (!cc || cc === 'jp' || !hasCoords(fromPt) || !hasCoords(toPt)) return null;
  const directKm = distanceKm([fromPt.lat, fromPt.lng], [toPt.lat, toPt.lng]);
  if (directKm < 0.7) return null;

  const g = await getSubwayGraph(cc);
  if (!g || !g.stations.length) return null;

  const maxWalkKm = Math.min(2.2, Math.max(0.9, directKm * 0.45));
  const nearA: SubwayEnd[] = opts.starts ?? nearestItems(g.stations, [fromPt.lat, fromPt.lng], 5).filter((x) => x.km <= maxWalkKm);
  const nearB: SubwayEnd[] = opts.ends ?? nearestItems(g.stations, [toPt.lat, toPt.lng], 5).filter((x) => x.km <= maxWalkKm);
  if (!nearA.length || !nearB.length) return null;

  const walkMinOf = (km: number) => Math.max(1, Math.round(km * 14));
  const displayName = (st: TransitSubwayStation) => {
    const n = st.nameKo || st.name;
    return cc === 'kr' && !n.endsWith('역') ? `${n}역` : n;
  };

  if (g.hasOrderedGraph) {
    const dist = new Map<string, number>();
    const prev = new Map<string, { from: string; kind: 'ride' | 'xfer'; w: number }>();
    const startMeta = new Map<string, (typeof nearA)[number]>();
    const targetSet = new Map<string, (typeof nearB)[number]>();
    const pq: Array<{ cost: number; node: string }> = [];
    const push = (cost: number, node: string) => {
      pq.push({ cost, node });
      let i = pq.length - 1;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (pq[p].cost <= pq[i].cost) break;
        [pq[p], pq[i]] = [pq[i], pq[p]];
        i = p;
      }
    };
    const pop = () => {
      const top = pq[0];
      const last = pq.pop()!;
      if (pq.length) {
        pq[0] = last;
        let i = 0;
        for (;;) {
          const l = i * 2 + 1;
          const r = l + 1;
          let m = i;
          if (l < pq.length && pq[l].cost < pq[m].cost) m = l;
          if (r < pq.length && pq[r].cost < pq[m].cost) m = r;
          if (m === i) break;
          [pq[m], pq[i]] = [pq[i], pq[m]];
          i = m;
        }
      }
      return top;
    };

    for (const a of nearA) {
      const reg = a.item.region || '';
      const norm = normSubwayName(a.item.name);
      for (const lid of a.item.lines ?? []) {
        const k = `${reg}|${lid}|${norm}`;
        if (!g.adj.has(k)) continue;
        const initCost = (a.cost ?? walkMinOf(a.km)) + 3 + g.extraWaitOf(lid);
        if (!dist.has(k) || initCost < dist.get(k)!) {
          dist.set(k, initCost);
          startMeta.set(k, a);
          push(initCost, k);
        }
      }
    }
    for (const b of nearB) {
      const reg = b.item.region || '';
      const norm = normSubwayName(b.item.name);
      for (const lid of b.item.lines ?? []) {
        const k = `${reg}|${lid}|${norm}`;
        if (!g.adj.has(k)) continue;
        const prevB = targetSet.get(k);
        if (!prevB || (b.cost ?? walkMinOf(b.km)) < (prevB.cost ?? walkMinOf(prevB.km))) targetSet.set(k, b);
      }
    }
    if (!pq.length || !targetSet.size) return null;

    let bestEnd: { node: string; b: (typeof nearB)[number] } | null = null;
    let bestTotal = Infinity;
    const visited = new Set<string>();

    while (pq.length) {
      const cur = pop();
      if (cur.cost >= bestTotal) break;
      if (visited.has(cur.node)) continue;
      visited.add(cur.node);

      const bHit = targetSet.get(cur.node);
      if (bHit) {
        const total = cur.cost + (bHit.cost ?? walkMinOf(bHit.km));
        if (total < bestTotal) {
          bestTotal = total;
          bestEnd = { node: cur.node, b: bHit };
        }
      }
      for (const e of g.adj.get(cur.node) ?? []) {
        if (visited.has(e.to)) continue;
        const nc = cur.cost + e.w + (e.kind === 'xfer' ? opts.xferPenalty ?? 0 : 0);
        if (nc < (dist.get(e.to) ?? Infinity) && nc < bestTotal) {
          dist.set(e.to, nc);
          prev.set(e.to, { from: cur.node, kind: e.kind, w: e.w });
          push(nc, e.to);
        }
      }
    }
    if (!bestEnd) return null;

    const chain: string[] = [];
    let curNode: string | undefined = bestEnd.node;
    let rideMin = 0;
    let stopsCount = 0;
    const transfers: string[] = [];
    while (curNode) {
      chain.push(curNode);
      const p = prev.get(curNode);
      if (!p) break;
      if (p.kind === 'ride') {
        rideMin += p.w;
        stopsCount++;
      } else {
        rideMin += p.w;
        const xName = curNode.split('|')[2];
        if (xName && !transfers.includes(xName)) transfers.push(xName);
      }
      curNode = p.from;
    }
    chain.reverse();
    if (stopsCount < 1) return null;

    const aHit = startMeta.get(chain[0]);
    const bHit = bestEnd.b;
    if (!aHit || !bHit || aHit.item.id === bHit.item.id) return null;
    if (aHit.km + bHit.km >= directKm * 0.85) return null;

    const lineIds: string[] = [];
    for (const node of chain) {
      const lid = node.split('|')[1];
      if (lid && lineIds[lineIds.length - 1] !== lid) lineIds.push(lid);
    }
    const lines = lineIds.map((lid) => g.lineById.get(lid) ?? { id: lid, shortName: lid, name: lid, color: '#0052A4', region: '' });

    const subwayLegs: TransitSubwayLeg[] = [];
    let segLineId = chain[0].split('|')[1];
    let segNodes: string[] = [chain[0]];
    let segStops = 0;
    let segMin = 0;
    const pushSubwaySeg = (lineId: string, nodes: string[], stops: number, mins: number, isFirst: boolean, isLast: boolean) => {
      if (stops <= 0 || !nodes.length) return;
      const startNode = nodes[0];
      const endNode = nodes[nodes.length - 1];
      const ln = g.lineById.get(lineId) ?? { id: lineId, shortName: lineId, name: lineId, color: '#0052A4', region: '' };
      const [regS, , normS] = startNode.split('|');
      const [, , normE] = endNode.split('|');
      const stS = (isFirst ? aHit.item : undefined) ?? g.stationOf(startNode);
      const stE = (isLast ? bHit.item : undefined) ?? g.stationOf(endNode);
      const fromName = stS ? displayName(stS) : (cc === 'kr' && !normS.endsWith('역') ? `${normS}역` : normS);
      const toName = stE ? displayName(stE) : (cc === 'kr' && !normE.endsWith('역') ? `${normE}역` : normE);
      const hwMin = g.headwayMinOf(lineId, stS ? stS.name : normS);
      const legStations: Array<{ name: string; lat: number; lng: number }> = [];
      nodes.forEach((nd, idx) => {
        const st =
          (idx === 0 && isFirst ? aHit.item : undefined) ??
          (idx === nodes.length - 1 && isLast ? bHit.item : undefined) ??
          g.stationOf(nd);
        if (st && typeof st.lat === 'number' && typeof st.lng === 'number') {
          legStations.push({ name: displayName(st), lat: st.lat, lng: st.lng });
        }
      });
      subwayLegs.push({
        lineId,
        region: ln.region || regS || '',
        lineName: ln.shortName,
        color: ln.color,
        fromName,
        fromLat: typeof stS?.lat === 'number' ? stS.lat : undefined,
        fromLng: typeof stS?.lng === 'number' ? stS.lng : undefined,
        toName,
        toLat: typeof stE?.lat === 'number' ? stE.lat : undefined,
        toLng: typeof stE?.lng === 'number' ? stE.lng : undefined,
        stations: legStations,
        stopsCount: stops,
        rideMin: Math.max(1, Math.round(mins)),
        headwayMin: hwMin,
      });
    };
    for (let i = 1; i < chain.length; i++) {
      const v = chain[i];
      const p = prev.get(v);
      if (p?.kind === 'xfer') {
        pushSubwaySeg(segLineId, segNodes, segStops, segMin, subwayLegs.length === 0, false);
        segLineId = v.split('|')[1];
        segNodes = [v];
        segStops = 0;
        segMin = 0;
      } else {
        segNodes.push(v);
        segStops++;
        segMin += p ? p.w : 2.1;
      }
    }
    pushSubwaySeg(segLineId, segNodes, segStops, segMin, subwayLegs.length === 0, true);

    const firstLine = lines[0];
    const lastLine = lines[lines.length - 1];
    const walkA = walkMinOf(aHit.km);
    const walkB = walkMinOf(bHit.km);
    const totalMin = Math.max(5, Math.round(bestTotal));
    const headwayText = g.headwayOf(firstLine.id, aHit.item.name) || '약 6~10분 간격';
    const linePathStr = lines.map((l) => l.shortName).join(' → ');
    const vehicleLabel =
      lines.length === 1 ? firstLine.shortName : `${firstLine.shortName}→${lastLine.shortName.replace(/^부산|^대구|^광주|^대전/, '')}`;
    const xferStr = transfers.length ? ` (${transfers.join('·')} 환승)` : '';

    return {
      fromStation: {
        name: displayName(aHit.item),
        lat: aHit.item.lat,
        lng: aHit.item.lng,
        line: firstLine.shortName,
        color: firstLine.color,
        walkKm: Number(aHit.km.toFixed(2)),
        walkMin: walkA,
      },
      toStation: {
        name: displayName(bHit.item),
        lat: bHit.item.lat,
        lng: bHit.item.lng,
        line: lastLine.shortName,
        color: lastLine.color,
        walkKm: Number(bHit.km.toFixed(2)),
        walkMin: walkB,
      },
      lines,
      subwayLegs,
      transferStations: transfers,
      stopsCount,
      rideMin: Math.max(3, Math.round(rideMin)),
      waitMin: 3 + g.extraWaitOf(firstLine.id),
      totalMin,
      fare: subwayFare(aHit.item.region || '', subwayLegs),
      headwayText,
      lineColor: firstLine.color,
      linePathStr,
      vehicleLabel,
      note: `${displayName(aHit.item)}(도보 ${walkA}분) → ${linePathStr}${xferStr} · ${stopsCount}정거장 → ${displayName(bHit.item)}(도보 ${walkB}분)`,
    };
  }

  let best: SubwayConn | null = null;
  for (const a of nearA) {
    for (const b of nearB) {
      if (a.item.id === b.item.id || a.km + b.km >= directKm * 0.85) continue;
      const shared = (a.item.lines ?? []).find((l) => (b.item.lines ?? []).includes(l));
      if (!shared) continue;
      const ln = g.lineById.get(shared) ?? { id: shared, shortName: shared, color: '#0052A4' };
      const railKm = distanceKm([a.item.lat, a.item.lng], [b.item.lat, b.item.lng]);
      const rideMin = Math.max(4, Math.round((railKm / 34) * 60 + 2));
      const walkA = walkMinOf(a.km);
      const walkB = walkMinOf(b.km);
      const totalMin = walkA + 3 + rideMin + walkB;
      if (!best || totalMin < best.totalMin) {
        const estStops = Math.max(1, Math.round(railKm / 1.1));
        best = {
          fromStation: { name: displayName(a.item), lat: a.item.lat, lng: a.item.lng, line: ln.shortName, color: ln.color, walkKm: Number(a.km.toFixed(2)), walkMin: walkA },
          toStation: { name: displayName(b.item), lat: b.item.lat, lng: b.item.lng, line: ln.shortName, color: ln.color, walkKm: Number(b.km.toFixed(2)), walkMin: walkB },
          lines: [ln],
          subwayLegs: [{
            lineId: ln.id,
            lineName: ln.shortName,
            color: ln.color,
            fromName: displayName(a.item),
            toName: displayName(b.item),
            toLat: b.item.lat,
            toLng: b.item.lng,
            stopsCount: estStops,
            rideMin,
            headwayMin: 7,
          }],
          transferStations: [],
          stopsCount: estStops,
          rideMin,
          totalMin,
          headwayText: '약 5~10분 간격',
          lineColor: ln.color,
          linePathStr: ln.shortName,
          vehicleLabel: ln.shortName.slice(0, 14),
          note: `${displayName(a.item)}(도보 ${walkA}분) → ${ln.shortName} → ${displayName(b.item)}(도보 ${walkB}분)`,
        };
      }
    }
  }
  return best;
}

async function computeRoadKm(from: RouteEndpoint, to: RouteEndpoint): Promise<number | null> {
  if (!hasCoords(from) || !hasCoords(to)) return null;
  try {
    const pts = await Promise.race([
      roadPath({ lat: from.lat, lng: from.lng }, { lat: to.lat, lng: to.lng }),
      new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 1800)),
    ]);
    if (!pts || pts.length < 2) return null;
    let total = 0;
    for (let i = 1; i < pts.length; i++) {
      total += distanceKm([pts[i - 1].lat, pts[i - 1].lng], [pts[i].lat, pts[i].lng]);
    }
    return total > 0 ? total : null;
  } catch {
    return null;
  }
}

async function loadKrIntercityBus(): Promise<KrIntercityRoute[]> {
  try {
    const doc = (await transitStore().bus('kr', 'intercity')) as { routes?: KrIntercityRoute[] } | null;
    return doc?.routes ?? [];
  } catch {
    return [];
  }
}

const busCityStopsCache = new Map<string, Array<{ name: string; ars: string; lat: number; lng: number; region: string }>>();

async function loadKrBusStopsCovering(points: Array<{ lat?: number; lng?: number }>): Promise<Array<{ name: string; ars: string; lat: number; lng: number; region: string }>> {
  try {
    const idx = (await transitStore().busStops('kr')) as { cities?: BusStopIndexCity[] } | null;
    if (!idx?.cities?.length) return [];
    const cityMap = new Map<string, BusStopIndexCity>();
    for (const pt of points) {
      if (typeof pt.lat !== 'number' || typeof pt.lng !== 'number') continue;
      const hits = idx.cities
        .filter(
          (c) =>
            Array.isArray(c.bbox) &&
            c.bbox.length === 4 &&
            pt.lng! >= c.bbox[0] - 0.03 &&
            pt.lng! <= c.bbox[2] + 0.03 &&
            pt.lat! >= c.bbox[1] - 0.03 &&
            pt.lat! <= c.bbox[3] + 0.03,
        )
        .sort((a, b) => (b.count ?? 0) - (a.count ?? 0))
        .slice(0, 2);
      for (const c of hits) cityMap.set(String(c.code), c);
    }
    const cities = [...cityMap.values()];
    if (!cities.length) return [];
    const docs = await Promise.all(
      cities.map(async (c) => {
        const code = String(c.code);
        if (!busCityStopsCache.has(code)) {
          const doc = (await transitStore().busStops('kr', code)) as { stops?: Array<[string, string, number, number, string?]> } | null;
          const parsed: Array<{ name: string; ars: string; lat: number; lng: number; region: string }> = [];
          for (const row of doc?.stops ?? []) {
            const name = String(row[1] ?? '');
            if (!name || /^\(가상\)|미정차/.test(name)) continue;
            const lat = row[2];
            const lng = row[3];
            if (typeof lat !== 'number' || typeof lng !== 'number') continue;
            parsed.push({ name, ars: row[4] ?? '', lat, lng, region: c.name });
          }
          busCityStopsCache.set(code, parsed);
        }
        return busCityStopsCache.get(code) ?? [];
      }),
    );
    return docs.flat();
  } catch {
    return [];
  }
}

export async function buildKrLocalBusCorridor(
  fromStop: { name: string; lat?: number; lng?: number; ars?: string },
  toStop: { name: string; lat?: number; lng?: number; ars?: string },
): Promise<{ ridePts: Array<{ name?: string; lat: number; lng: number }>; fullRoutePts: Array<{ name?: string; lat: number; lng: number }>; stopsCount: number } | null> {
  if (typeof fromStop.lat !== 'number' || typeof fromStop.lng !== 'number' || typeof toStop.lat !== 'number' || typeof toStop.lng !== 'number') {
    return null;
  }
  const allStops = await loadKrBusStopsCovering([fromStop, toStop]);
  if (!allStops.length) return null;
  const cosLat = Math.cos(((fromStop.lat + toStop.lat) / 2) * (Math.PI / 180));
  const dx = (toStop.lng - fromStop.lng) * 111.32 * cosLat;
  const dy = (toStop.lat - fromStop.lat) * 110.57;
  const segKm = Math.hypot(dx, dy);
  if (segKm < 0.15) return null;
  const ux = dx / segKm;
  const uy = dy / segKm;

  const maxPerp = Math.min(0.45, Math.max(0.18, segKm * 0.22));
  const midCands: Array<{ s: (typeof allStops)[number]; along: number; perp: number }> = [];
  for (const s of allStops) {
    if (Math.abs(s.lat - fromStop.lat) > 0.18 && Math.abs(s.lat - toStop.lat) > 0.18) continue;
    const sx = (s.lng - fromStop.lng) * 111.32 * cosLat;
    const sy = (s.lat - fromStop.lat) * 110.57;
    const along = sx * ux + sy * uy;
    if (along <= 0.22 || along >= segKm - 0.22) continue;
    const perp = Math.abs(sx * -uy + sy * ux);
    if (perp > maxPerp) continue;
    midCands.push({ s, along, perp });
  }
  midCands.sort((a, b) => a.along - b.along || a.perp - b.perp);

  const seen = new Set([cleanStopName(fromStop.name), cleanStopName(toStop.name)]);
  const midStops: Array<{ name?: string; lat: number; lng: number }> = [];
  let prevAlong = 0;
  for (const c of midCands) {
    const cn = cleanStopName(c.s.name);
    if (seen.has(cn) || c.along - prevAlong < 0.28) continue;
    seen.add(cn);
    prevAlong = c.along;
    midStops.push({ name: c.s.ars ? `${c.s.name}(${c.s.ars})` : c.s.name, lat: c.s.lat, lng: c.s.lng });
    if (midStops.length >= 12) break;
  }

  const extendChain = (anchor: { lat: number; lng: number }, dirX: number, dirY: number, maxSteps: number) => {
    const out: Array<{ name?: string; lat: number; lng: number }> = [];
    let cur = { lat: anchor.lat, lng: anchor.lng };
    let vx = dirX;
    let vy = dirY;
    for (let step = 0; step < maxSteps; step++) {
      let best: { s: (typeof allStops)[number]; px: number; py: number; d: number; score: number } | null = null;
      for (const s of allStops) {
        const cn = cleanStopName(s.name);
        if (seen.has(cn)) continue;
        if (Math.abs(s.lat - cur.lat) > 0.025 || Math.abs(s.lng - cur.lng) > 0.028) continue;
        const px = (s.lng - cur.lng) * 111.32 * cosLat;
        const py = (s.lat - cur.lat) * 110.57;
        const d = Math.hypot(px, py);
        if (d < 0.28 || d > 1.55) continue;
        const dot = (px * vx + py * vy) / d;
        if (dot < 0.45) continue;
        const score = d * (1.45 - dot);
        if (!best || score < best.score) best = { s, px, py, d, score };
      }
      if (!best) break;
      seen.add(cleanStopName(best.s.name));
      const pt = { name: best.s.ars ? `${best.s.name}(${best.s.ars})` : best.s.name, lat: best.s.lat, lng: best.s.lng };
      out.push(pt);
      cur = pt;
      vx = vx * 0.45 + (best.px / best.d) * 0.55;
      vy = vy * 0.45 + (best.py / best.d) * 0.55;
      const vl = Math.hypot(vx, vy) || 1;
      vx /= vl;
      vy /= vl;
    }
    return out;
  };

  const preStops = extendChain({ lat: fromStop.lat, lng: fromStop.lng }, -ux, -uy, 14).reverse();
  const postStops = extendChain({ lat: toStop.lat, lng: toStop.lng }, ux, uy, 14);
  const startPt = { name: fromStop.name, lat: fromStop.lat, lng: fromStop.lng };
  const endPt = { name: toStop.name, lat: toStop.lat, lng: toStop.lng };
  const ridePts = [startPt, ...midStops, endPt];
  const fullRoutePts = [...preStops, ...ridePts, ...postStops];
  return { ridePts, fullRoutePts, stopsCount: Math.max(1, midStops.length + 1) };
}

export interface BusRouteEntry {
  id: string;
  no: string;
  type?: string;
  start?: string;
  end?: string;
  dirs?: Array<{
    stops: Array<[string, number, number, string?]>;
    geom?: Array<[number, number]>;
  }>;
}

export interface RealLocalBusMatch {
  routeId: string;
  routeNo: string;
  routeType: string;
  startName: string;
  endName: string;
  fromStop: TransitStopInfo;
  toStop: TransitStopInfo;
  walkFromKm: number;
  walkToKm: number;
  rideKm: number;
  stopsCount: number;
  ridePts: Array<{ name?: string; lat: number; lng: number }>;
  rideStops: Array<{ name?: string; lat: number; lng: number }>;
  fullRoutePts: Array<{ name?: string; lat: number; lng: number }>;
  fullRouteStops: Array<{ name?: string; lat: number; lng: number }>;
}

const busRouteJsonCache = new Map<string, unknown>();
const busCityRoutesCache = new Map<string, BusRouteEntry[]>();
let busRoutesIdxPromise: Promise<{ cities?: Array<{ code: string; name: string; file?: string; bbox?: number[] }> } | null> | null = null;

async function fetchBusRoutesJson(relPath: string): Promise<unknown> {
  if (busRouteJsonCache.has(relPath)) return busRouteJsonCache.get(relPath);
  const isLocal = typeof location !== 'undefined' && (location.hostname === 'localhost' || location.hostname === '127.0.0.1');
  if (isLocal) {
    try {
      const res = await fetch(`/transit/${relPath}`, { cache: 'no-cache' });
      if (res.ok) {
        const data = await res.json();
        busRouteJsonCache.set(relPath, data);
        return data;
      }
    } catch {
      /* fall through */
    }
  }
  try {
    const res = await fetch(`https://iseohyun.github.io/transit/${relPath}`, { cache: 'no-cache' });
    if (res.ok) {
      const data = await res.json();
      busRouteJsonCache.set(relPath, data);
      return data;
    }
  } catch {
    /* ignore */
  }
  return null;
}

function sliceBusGeom(
  geom: Array<{ lat: number; lng: number }>,
  rideStops: Array<{ name?: string; lat: number; lng: number }>,
  fracA?: number,
  fracB?: number,
) {
  const startStop = rideStops[0];
  const endStop = rideStops[rideStops.length - 1];
  if (geom.length < 2) return rideStops.map((s) => ({ name: s.name, lat: s.lat, lng: s.lng }));
  const n = geom.length;
  const findAnchored = (pt: { lat: number; lng: number }, targetFrac: number | undefined, minIdx: number) => {
    let bestI = minIdx;
    let bestScore = Infinity;
    for (let i = minIdx; i < n; i++) {
      const d = distanceKm([pt.lat, pt.lng], [geom[i].lat, geom[i].lng]);
      const fPen = typeof targetFrac === 'number' ? Math.abs(i / (n - 1) - targetFrac) * 0.45 : 0;
      const sc = d + fPen;
      if (sc < bestScore) { bestScore = sc; bestI = i; }
    }
    return bestI;
  };
  const iA = findAnchored(startStop, fracA, 0);
  let iB = findAnchored(endStop, fracB, iA);
  if (iB <= iA) {
    iB = findAnchored(endStop, fracB, 0);
  }
  const lo = Math.min(iA, iB);
  const hi = Math.max(iA, iB);
  const seg = iA <= iB ? geom.slice(lo, hi + 1) : geom.slice(lo, hi + 1).reverse();
  const out: Array<{ name?: string; lat: number; lng: number }> = [{ name: startStop.name, lat: startStop.lat, lng: startStop.lng }];
  for (const pt of seg) {
    const prev = out[out.length - 1];
    if (distanceKm([prev.lat, prev.lng], [pt.lat, pt.lng]) > 0.015) out.push({ lat: pt.lat, lng: pt.lng });
  }
  const last = out[out.length - 1];
  if (distanceKm([last.lat, last.lng], [endStop.lat, endStop.lng]) > 0.015) {
    out.push({ name: endStop.name, lat: endStop.lat, lng: endStop.lng });
  }
  let stopSumKm = 0;
  for (let k = 1; k < rideStops.length; k++) {
    stopSumKm += distanceKm([rideStops[k - 1].lat, rideStops[k - 1].lng], [rideStops[k].lat, rideStops[k].lng]);
  }
  let outKm = 0;
  for (let k = 1; k < out.length; k++) {
    outKm += distanceKm([out[k - 1].lat, out[k - 1].lng], [out[k].lat, out[k].lng]);
  }
  if (stopSumKm > 0 && outKm > stopSumKm * 2.1 + 1.5) {
    return rideStops.map((s) => ({ name: s.name, lat: s.lat, lng: s.lng }));
  }
  return out;
}

/** 노선의 iA번째 정류장에서 타서 iB번째에서 내리는 편. dA · dB는 걷는 거리(km) */
export function busMatch(best: { r: BusRouteEntry; dir: NonNullable<BusRouteEntry['dirs']>[number]; iA: number; iB: number; dA: number; dB: number }): RealLocalBusMatch {
  const fullStops = best.dir.stops.map((s) => ({
    name: s[3] ? `${s[0]}(${s[3]})` : s[0],
    lat: s[1],
    lng: s[2],
    ars: s[3] || undefined,
  }));
  const rideStops = fullStops.slice(best.iA, best.iB + 1);
  const fromStop = fullStops[best.iA];
  const toStop = fullStops[best.iB];
  const fullGeom =
    best.dir.geom && best.dir.geom.length >= 2
      ? best.dir.geom.map(([lng, lat]) => ({ lat, lng }))
      : fullStops.map((s) => ({ lat: s.lat, lng: s.lng }));
  const denom = Math.max(1, fullStops.length - 1);
  const rideGeom = sliceBusGeom(fullGeom, rideStops, best.iA / denom, best.iB / denom);
  let rideKm = 0;
  for (let i = 1; i < rideGeom.length; i++) {
    rideKm += distanceKm([rideGeom[i - 1].lat, rideGeom[i - 1].lng], [rideGeom[i].lat, rideGeom[i].lng]);
  }
  const routeNo = /번$/.test(String(best.r.no)) ? String(best.r.no) : `${best.r.no}번`;
  return {
    routeId: best.r.id,
    routeNo,
    routeType: best.r.type || '일반버스',
    startName: best.r.start || fullStops[0].name,
    endName: best.r.end || fullStops[fullStops.length - 1].name,
    fromStop: { ...fromStop, distanceKm: Number(best.dA.toFixed(2)), accessNote: formatAccessNote(best.dA) },
    toStop: { ...toStop, distanceKm: Number(best.dB.toFixed(2)), accessNote: formatAccessNote(best.dB) },
    walkFromKm: Number(best.dA.toFixed(2)),
    walkToKm: Number(best.dB.toFixed(2)),
    rideKm: Number(Math.max(0.2, rideKm).toFixed(2)),
    stopsCount: Math.max(1, best.iB - best.iA),
    ridePts: rideGeom,
    rideStops,
    fullRoutePts: fullGeom,
    fullRouteStops: fullStops,
  };
}

type KrBusRouteCity = { code: string; name: string; file?: string; bbox?: number[] };

/** 두 곳 가운데 하나라도 들어 있는 도시의 시내버스 노선(수록된 것만) */
export async function loadKrBusRoutes(points: Array<{ lat: number; lng: number }>): Promise<BusRouteEntry[]> {
  busRoutesIdxPromise ??= fetchBusRoutesJson('countries/kr/bus/routes/index.json') as Promise<{ cities?: KrBusRouteCity[] } | null>;
  const idx = await busRoutesIdxPromise;
  // 받지 못했으면 다음에 다시 받는다
  if (!idx) busRoutesIdxPromise = null;
  const inside = (b: number[] | undefined, p: { lat: number; lng: number }) =>
    Array.isArray(b) && b.length === 4 && p.lng >= b[0] - 0.03 && p.lng <= b[2] + 0.03 && p.lat >= b[1] - 0.03 && p.lat <= b[3] + 0.03;
  const docs = await Promise.all(
    (idx?.cities ?? []).filter((c) => points.some((p) => inside(c.bbox, p))).map(async (c) => {
      const code = String(c.code);
      if (!busCityRoutesCache.has(code)) {
        const doc = (await fetchBusRoutesJson(`countries/kr/${c.file || `bus/routes/${code}.json`}`)) as { routes?: BusRouteEntry[] } | null;
        if (!doc) return [];
        busCityRoutesCache.set(code, doc.routes ?? []);
      }
      return busCityRoutesCache.get(code) ?? [];
    }),
  );
  return docs.flat();
}

export async function findKrLocalBusRoute(
  fromPt: { lat?: number; lng?: number },
  toPt: { lat?: number; lng?: number },
): Promise<RealLocalBusMatch | null> {
  if (typeof fromPt.lat !== 'number' || typeof fromPt.lng !== 'number' || typeof toPt.lat !== 'number' || typeof toPt.lng !== 'number') {
    return null;
  }
  const directKm = distanceKm([fromPt.lat, fromPt.lng], [toPt.lat, toPt.lng]);
  if (directKm < 0.25) return null;
  try {
    const routes = await loadKrBusRoutes([{ lat: fromPt.lat, lng: fromPt.lng }, { lat: toPt.lat, lng: toPt.lng }]);
    if (!routes.length) return null;

    const maxWalkKm = Math.min(0.85, Math.max(0.45, directKm * 0.42));
    let best: { r: BusRouteEntry; dir: NonNullable<BusRouteEntry['dirs']>[number]; iA: number; iB: number; dA: number; dB: number; score: number } | null = null;
    for (const r of routes) {
      for (const dir of r.dirs ?? []) {
        const stops = dir.stops ?? [];
        if (stops.length < 4) continue;
        let bA: { idx: number; d: number } | null = null;
        for (let i = 0; i < stops.length - 1; i++) {
          const dA = distanceKm([fromPt.lat, fromPt.lng], [stops[i][1], stops[i][2]]);
          if (dA <= maxWalkKm && (!bA || dA < bA.d)) bA = { idx: i, d: dA };
        }
        if (!bA) continue;
        let bB: { idx: number; d: number } | null = null;
        for (let j = bA.idx + 1; j < stops.length; j++) {
          const dB = distanceKm([toPt.lat, toPt.lng], [stops[j][1], stops[j][2]]);
          if (dB <= maxWalkKm && (!bB || dB < bB.d)) bB = { idx: j, d: dB };
        }
        if (!bB || bB.idx <= bA.idx || bA.d + bB.d >= directKm * 0.88) continue;
        let stopPathKm = 0;
        for (let k = bA.idx + 1; k <= bB.idx; k++) {
          stopPathKm += distanceKm([stops[k - 1][1], stops[k - 1][2]], [stops[k][1], stops[k][2]]);
        }
        if (stopPathKm > Math.max(directKm * 2.4 + 1.5, 4.0)) continue;
        const hops = bB.idx - bA.idx;
        const score = bA.d * 2.2 + bB.d * 2.2 + stopPathKm * 0.45 + hops * 0.04;
        if (!best || score < best.score) best = { r, dir, iA: bA.idx, iB: bB.idx, dA: bA.d, dB: bB.d, score };
      }
    }
    if (!best) return null;

    return busMatch(best);
  } catch {
    return null;
  }
}

async function findNearestKrLocalBusStop(lat: number, lng: number): Promise<TransitStopInfo | null> {
  try {
    const idx = (await transitStore().busStops('kr')) as { cities?: BusStopIndexCity[] } | null;
    if (!idx?.cities?.length) return null;
    const candidates = idx.cities
      .filter(
        (c) =>
          Array.isArray(c.bbox) &&
          c.bbox.length === 4 &&
          lng >= c.bbox[0] - 0.02 &&
          lng <= c.bbox[2] + 0.02 &&
          lat >= c.bbox[1] - 0.02 &&
          lat <= c.bbox[3] + 0.02,
      )
      .sort((a, b) => (b.count ?? 0) - (a.count ?? 0))
      .slice(0, 3);
    if (!candidates.length) return null;
    const docs = await Promise.all(
      candidates.map(async (city) => ({
        city,
        doc: (await transitStore().busStops('kr', city.code)) as {
          stops?: Array<[string, string, number, number, string?]>;
        } | null,
      })),
    );
    let best: { name: string; ars: string; lat: number; lng: number; km: number; region: string; cityCount: number } | null = null;
    for (const { city, doc } of docs) {
      if (!doc?.stops?.length) continue;
      const cCount = city.count ?? 0;
      for (const row of doc.stops) {
        const sName = String(row[1] ?? '');
        if (/^\(가상\)|미정차/.test(sName)) continue;
        const sLat = row[2];
        const sLng = row[3];
        if (Math.abs(sLat - lat) > 0.025 || Math.abs(sLng - lng) > 0.025) continue;
        const km = distanceKm([lat, lng], [sLat, sLng]);
        if (!best || km < best.km - 0.02 || (Math.abs(km - best.km) <= 0.02 && cCount > best.cityCount)) {
          best = { name: sName, ars: row[4] || '', lat: sLat, lng: sLng, km, region: city.name, cityCount: cCount };
        }
      }
    }
    if (!best || best.km > 2.5) return null;
    return {
      name: best.ars ? `${best.name}(${best.ars})` : best.name,
      region: best.region,
      lat: best.lat,
      lng: best.lng,
      ars: best.ars || undefined,
      distanceKm: Number(best.km.toFixed(2)),
      accessNote: formatAccessNote(best.km),
    };
  } catch {
    return null;
  }
}

/* ---------- First/Last-Mile 연계 이동(지하철 · 시내버스 · 택시 · 도보) ---------- */

/** 시내버스를 타는 분(기다림 · 걷기 빼고)과 기다리는 분 */
export const busRideMin = (m: RealLocalBusMatch) => Math.max(3, Math.round((m.rideKm / 21) * 60 + Math.min(6, m.stopsCount * 0.25)));
export const BUS_WAIT_MIN = 4;

export function busAccessOption(realBus: RealLocalBusMatch, distKm: number): TransitAccessOption {
  const wA = Math.max(1, Math.round(realBus.walkFromKm * 14));
  const wB = Math.max(1, Math.round(realBus.walkToKm * 14));
  const rideMin = busRideMin(realBus);
  return {
    mode: 'bus',
    label: `버스 ${realBus.routeNo} (${cleanStopName(realBus.fromStop.name)} → ${cleanStopName(realBus.toStop.name)})`,
    vehicleLabel: `버스 ${realBus.routeNo}`,
    routeNo: realBus.routeNo,
    routeStart: realBus.startName,
    routeEnd: realBus.endName,
    min: wA + BUS_WAIT_MIN + rideMin + wB,
    rideMin,
    stopsCount: realBus.stopsCount,
    walkFromMin: wA,
    walkFromKm: realBus.walkFromKm,
    walkToMin: wB,
    walkToKm: realBus.walkToKm,
    fare: 1550,
    distanceKm: Number(distKm.toFixed(2)),
    lineColor: '#0284c7',
    fromStop: { name: realBus.fromStop.name, lat: realBus.fromStop.lat, lng: realBus.fromStop.lng, ars: realBus.fromStop.ars },
    toStop: { name: realBus.toStop.name, lat: realBus.toStop.lat, lng: realBus.toStop.lng, ars: realBus.toStop.ars },
    ridePts: realBus.ridePts,
    rideStops: realBus.rideStops,
    fullRoutePts: realBus.fullRoutePts,
    fullRouteStops: realBus.fullRouteStops,
    headwayText: `${realBus.startName} ↔ ${realBus.endName} (전체 ${realBus.fullRouteStops.length}정거장)`,
    note: `${realBus.fromStop.name}(도보 ${wA}분) ${realBus.routeNo} 승차 → ${realBus.toStop.name}(도보 ${wB}분) 하차`,
  };
}

export function walkTaxiOptions(fromName: string, toName: string, distKm: number, cc: 'kr' | 'jp' | 'tw' | 'th' | null): TransitAccessOption[] {
  const out: TransitAccessOption[] = [];
  if (distKm >= 0.45) {
    const driveKm = Math.max(0.5, distKm * 1.28);
    const min = Math.max(4, Math.round((driveKm / (driveKm > 10 ? 36 : 26)) * 60 + 3));
    const fare = cc === 'kr' ? Math.round((4800 + Math.max(0, driveKm - 1.6) * 1150) / 100) * 100 : undefined;
    out.push({
      mode: 'taxi',
      label: '택시',
      vehicleLabel: '택시',
      min,
      fare,
      distanceKm: Number(driveKm.toFixed(2)),
      lineColor: '#d97706',
      note: `${fromName} → ${toName} · 약 ${formatMinutes(min)}${fare ? ` · 예상 ${fare.toLocaleString()}원` : ''}`,
    });
  }
  if (distKm <= 2.2) {
    const min = Math.max(2, Math.round(distKm * 14));
    out.push({
      mode: 'walk',
      label: '도보',
      vehicleLabel: '도보',
      min,
      fare: 0,
      distanceKm: Number(distKm.toFixed(2)),
      lineColor: '#64748b',
      note: `도보 약 ${formatMinutes(min)} (${distKm < 1 ? `${Math.round(distKm * 1000)}m` : `${distKm.toFixed(1)}km`})`,
    });
  }
  return out;
}

async function buildAccessLeg(
  role: 'access' | 'egress',
  fromPt: { name: string; lat?: number; lng?: number },
  toPt: { name: string; lat?: number; lng?: number },
  cc: 'kr' | 'jp' | 'tw' | 'th' | null,
): Promise<TransitAccessLeg | null> {
  if (!hasCoords(fromPt) || !hasCoords(toPt)) return null;
  const distKm = distanceKm([fromPt.lat, fromPt.lng], [toPt.lat, toPt.lng]);
  if (distKm < 0.12) return null;

  const options: TransitAccessOption[] = [];
  const walkMin = Math.max(2, Math.round(distKm * 14));
  const driveKm = Math.max(0.5, distKm * 1.28);

  const [subConn, realBus, busA, busB] = await Promise.all([
    distKm >= 0.7 ? findSubwayConnection(fromPt, toPt, cc) : Promise.resolve(null),
    distKm >= 0.5 && cc === 'kr' ? findKrLocalBusRoute(fromPt, toPt) : Promise.resolve(null),
    distKm >= 0.6 && cc === 'kr' ? findNearestKrLocalBusStop(fromPt.lat, fromPt.lng) : Promise.resolve(null),
    distKm >= 0.6 && cc === 'kr' ? findNearestKrLocalBusStop(toPt.lat, toPt.lng) : Promise.resolve(null),
  ]);

  if (subConn && subConn.totalMin < walkMin) {
    options.push({
      mode: 'subway',
      label: `지하철 (${subConn.linePathStr})`,
      vehicleLabel: subConn.vehicleLabel,
      min: subConn.totalMin,
      rideMin: subConn.rideMin,
      stopsCount: subConn.stopsCount,
      walkFromMin: subConn.fromStation.walkMin,
      walkFromKm: subConn.fromStation.walkKm,
      walkToMin: subConn.toStation.walkMin,
      walkToKm: subConn.toStation.walkKm,
      fare: subConn.fare,
      distanceKm: Number(distKm.toFixed(2)),
      lineColor: subConn.lineColor,
      fromStop: { name: subConn.fromStation.name, lat: subConn.fromStation.lat, lng: subConn.fromStation.lng, line: subConn.fromStation.line },
      toStop: { name: subConn.toStation.name, lat: subConn.toStation.lat, lng: subConn.toStation.lng, line: subConn.toStation.line },
      subwayLegs: subConn.subwayLegs,
      transferStation: subConn.transferStations.length ? subConn.transferStations.join('·') : undefined,
      headwayText: subConn.headwayText,
      note: subConn.note,
    });
  }

  if (realBus) {
    const opt = busAccessOption(realBus, distKm);
    if (opt.min < walkMin + 10) options.push(opt);
  } else if (
    busA &&
    busB &&
    (busA.distanceKm ?? 9) <= 1.2 &&
    (busB.distanceKm ?? 9) <= 1.2 &&
    cleanStopName(busA.name) !== cleanStopName(busB.name) &&
    (busA.distanceKm ?? 0) + (busB.distanceKm ?? 0) < distKm * 0.8
  ) {
    const wA = Math.max(1, Math.round((busA.distanceKm ?? 0) * 14));
    const wB = Math.max(1, Math.round((busB.distanceKm ?? 0) * 14));
    const busRideKm = hasCoords(busA) && hasCoords(busB) ? distanceKm([busA.lat, busA.lng], [busB.lat, busB.lng]) : driveKm;
    const corridor = await buildKrLocalBusCorridor(busA, busB);
    const rideMin = Math.max(3, Math.round(((busRideKm * 1.25) / 21) * 60));
    const stopsCount = corridor?.stopsCount ?? Math.max(1, Math.round(busRideKm / 0.55));
    const busMin = wA + 5 + rideMin + wB;
    if (busMin < walkMin + 4) {
      options.push({
        mode: 'bus',
        label: `시내버스 (${cleanStopName(busA.name)} → ${cleanStopName(busB.name)})`,
        vehicleLabel: '시내버스',
        min: busMin,
        rideMin,
        stopsCount,
        walkFromMin: wA,
        walkFromKm: busA.distanceKm,
        walkToMin: wB,
        walkToKm: busB.distanceKm,
        fare: 1550,
        distanceKm: Number(distKm.toFixed(2)),
        lineColor: '#0284c7',
        fromStop: { name: busA.name, lat: busA.lat, lng: busA.lng, ars: busA.ars },
        toStop: { name: busB.name, lat: busB.lat, lng: busB.lng, ars: busB.ars },
        ridePts: corridor?.ridePts,
        fullRoutePts: corridor?.fullRoutePts,
        headwayText: '실시간 시내버스 도착 확인',
        note: `${busA.name}(도보 ${wA}분) 승차 → ${busB.name}(도보 ${wB}분) 하차`,
      });
    }
  }

  options.push(...walkTaxiOptions(fromPt.name, toPt.name, distKm, cc));

  if (!options.length) return null;

  const subOpt = options.find((o) => o.mode === 'subway');
  const busOpt = options.find((o) => o.mode === 'bus');
  const taxiOpt = options.find((o) => o.mode === 'taxi');
  const walkOpt = options.find((o) => o.mode === 'walk');

  let recMode: TransitAccessMode = options[0].mode;
  if (distKm <= 0.65 && walkOpt) recMode = 'walk';
  else if (subOpt && (!taxiOpt || subOpt.min <= taxiOpt.min * 2.5)) recMode = 'subway';
  else if (busOpt && distKm <= 16) {
    const hasDirectBus = Boolean(busOpt.routeNo && (busOpt.walkFromKm ?? 0) <= 0.5 && (busOpt.walkToKm ?? 0) <= 0.5);
    const preferTaxi =
      taxiOpt &&
      distKm >= 4 &&
      (hasDirectBus
        ? busOpt.min >= taxiOpt.min * 3.0 && busOpt.min - taxiOpt.min >= 25
        : busOpt.min >= taxiOpt.min * 2.4 && busOpt.min - taxiOpt.min >= 18);
    recMode = preferTaxi ? 'taxi' : 'bus';
  } else if (taxiOpt) recMode = 'taxi';

  options.forEach((o) => {
    o.recommended = o.mode === recMode;
  });
  const rank: Record<TransitAccessMode, number> = { subway: 1, bus: 2, taxi: 3, walk: 4 };
  options.sort((a, b) => Number(!!b.recommended) - Number(!!a.recommended) || rank[a.mode] - rank[b.mode]);

  return {
    role,
    fromName: fromPt.name,
    toName: toPt.name,
    fromLat: fromPt.lat,
    fromLng: fromPt.lng,
    toLat: toPt.lat,
    toLng: toPt.lng,
    distanceKm: Number(distKm.toFixed(2)),
    selectedMode: recMode,
    options,
  };
}

export function selectedAccessOption(leg?: TransitAccessLeg | null): TransitAccessOption | null {
  if (!leg?.options?.length) return null;
  return leg.options.find((o) => o.mode === leg.selectedMode) ?? leg.options[0];
}

export function recalcMoveWithAccess<T extends { min?: number; info?: TransitInfo }>(
  target: T,
  role: 'access' | 'egress' | null,
  nextMode: TransitAccessMode | null,
): T {
  if (!target.info) return target;
  const info: TransitInfo = {
    ...target.info,
    accessFrom: target.info.accessFrom ? { ...target.info.accessFrom } : undefined,
    accessTo: target.info.accessTo ? { ...target.info.accessTo } : undefined,
  };
  if (role === 'access' && info.accessFrom && nextMode && info.accessFrom.options.some((o) => o.mode === nextMode)) {
    info.accessFrom.selectedMode = nextMode;
  }
  if (role === 'egress' && info.accessTo && nextMode && info.accessTo.options.some((o) => o.mode === nextMode)) {
    info.accessTo.selectedMode = nextMode;
  }
  const fromOpt = selectedAccessOption(info.accessFrom);
  const toOpt = selectedAccessOption(info.accessTo);
  const accessMin = (fromOpt?.min ?? 0) + (toOpt?.min ?? 0);
  const mainMin = info.mainMin ?? target.min ?? 0;
  const totalMin = Math.max(1, mainMin + accessMin);
  const parts: string[] = [];
  if (fromOpt) parts.push(`승차지 ${ACCESS_MODE_LABELS[fromOpt.mode]} ${formatMinutes(fromOpt.min)}`);
  if (toOpt) parts.push(`도착지 ${ACCESS_MODE_LABELS[toOpt.mode]} ${formatMinutes(toOpt.min)}`);
  if (parts.length) {
    info.durationText = `총 ${formatMinutes(totalMin)} (본선 ${formatMinutes(mainMin)} + ${parts.join(' · ')})`;
  } else if (info.mainMin) {
    info.durationText = formatMinutes(mainMin);
  }
  return { ...target, min: totalMin, info };
}

export function applyDepartureToMove<T extends { mode?: TransitMode; info?: TransitInfo }>(target: T, dep: TransitDeparture): T {
  if (!target.info) return target;
  const vLabel = deriveVehicleLabelFromDep(target.mode, target.info.serviceKind, dep);
  return {
    ...target,
    info: {
      ...target.info,
      selectedDeparture: { ...dep },
      vehicleLabel: vLabel || target.info.vehicleLabel,
    },
  };
}

export function applyVehicleLabelToMove<T extends { info?: TransitInfo }>(target: T, rawText: string): T {
  if (!target.info) return target;
  const cleaned = rawText.trim();
  return {
    ...target,
    info: {
      ...target.info,
      vehicleLabel: cleaned || target.info.vehicleLabel,
    },
  };
}

export function attachAccessToRec(
  rec: TransitRecommendation,
  accessFrom: TransitAccessLeg | null,
  accessTo: TransitAccessLeg | null,
): TransitRecommendation {
  rec.info.mainMin = rec.min;
  if (accessFrom) rec.info.accessFrom = accessFrom;
  if (accessTo) rec.info.accessTo = accessTo;
  const updated = recalcMoveWithAccess(rec, null, null);
  const extra: string[] = [];
  const af = selectedAccessOption(accessFrom);
  const at = selectedAccessOption(accessTo);
  if (af) extra.push(`승차연계 ${af.vehicleLabel || ACCESS_MODE_LABELS[af.mode]}(${formatMinutes(af.min)})`);
  if (at) extra.push(`하차연계 ${at.vehicleLabel || ACCESS_MODE_LABELS[at.mode]}(${formatMinutes(at.min)})`);
  if (extra.length) {
    updated.detail = [updated.detail, extra.join(' · ')].filter(Boolean).join(' · ');
  }
  return updated;
}

export function moveFromRecommendation(rec: TransitRecommendation): Move {
  return {
    min: rec.min,
    by: rec.summary,
    mode: rec.mode,
    detail: rec.detail,
    info: rec.info,
  };
}

/* ---------- 수단별 추천 ---------- */

async function recommendCar(
  from: RouteEndpoint,
  to: RouteEndpoint,
  directKm: number,
  cc: 'kr' | 'jp' | 'tw' | 'th' | null,
): Promise<TransitRecommendation[]> {
  const osrmRoutes =
    hasCoords(from) && hasCoords(to)
      ? await fetchOsrmDrivingRoutes({ lat: from.lat, lng: from.lng }, { lat: to.lat, lng: to.lng })
      : null;
  const primary = osrmRoutes?.[0];
  const alt = osrmRoutes?.[1];
  const roadKm = primary ? primary.distanceKm : await computeRoadKm(from, to);
  const driveKm = roadKm && roadKm > 0 ? roadKm : Math.max(0.8, directKm * 1.28);
  const fastMin = primary
    ? Math.max(3, primary.durationMin)
    : Math.max(8, Math.round((driveKm / (driveKm > 35 ? 72 : 42)) * 60 + 6));
  const freeKm = alt ? alt.distanceKm : driveKm * 1.08;
  const freeMin = alt
    ? Math.max(4, alt.durationMin)
    : Math.max(10, Math.round((freeKm / (freeKm > 35 ? 52 : 34)) * 60 + 7));
  const routeUrl = cc === 'kr' ? kakaoRouteUrl(from, to) : googleTransitUrl(from, to);
  const board: TransitStopInfo = { name: from.name, lat: from.lat, lng: from.lng, accessNote: '출발지' };
  const alight: TransitStopInfo = { name: to.name, lat: to.lat, lng: to.lng, accessNote: '도착지' };
  const out: TransitRecommendation[] = [
    {
      id: 'car-fast',
      mode: 'car',
      title: driveKm >= 15 ? `고속도로 · 최단 추천 (${driveKm.toFixed(1)}km)` : `자차 빠른 길 (${driveKm.toFixed(1)}km)`,
      summary: driveKm >= 15 ? `자차 · 고속도로 (${driveKm.toFixed(1)}km)` : `자차 (${driveKm.toFixed(1)}km)`,
      detail: `${from.name} → ${to.name} · 예상 ${formatMinutes(fastMin)}${driveKm >= 15 ? ' · 유료도로 포함' : ''}`,
      min: fastMin,
      info: {
        serviceKind: '자차 (빠른 길)',
        lineName: `${from.name} → ${to.name}`,
        vehicleLabel: driveKm >= 15 ? '자차 · 고속도로' : '자차',
        mainMin: fastMin,
        board,
        alight,
        ...(primary?.pts ? { roadPts: primary.pts } : {}),
        durationText: `예상 ${formatMinutes(fastMin)} (${driveKm.toFixed(1)}km)`,
        fareText: driveKm >= 15 ? '유료도로 통행료 발생 가능' : '통행료 없음',
        hasTimetable: false,
        lookupUrl: routeUrl || undefined,
        lookupLabel: cc === 'kr' ? '카카오맵 길찾기 열기' : '구글 지도 길찾기 열기',
      },
    },
    {
      id: 'car-free',
      mode: 'car',
      title: alt ? `대안 도로 (${freeKm.toFixed(1)}km)` : `국도 · 무료도로 (${freeKm.toFixed(1)}km)`,
      summary: alt ? `자차 · 대안 (${freeKm.toFixed(1)}km)` : `자차 · 국도/무료 (${freeKm.toFixed(1)}km)`,
      detail: `${from.name} → ${to.name} · 예상 ${formatMinutes(freeMin)}${alt ? ' · 실제 도로 대안 경로' : ' · 통행료 무료'}`,
      min: freeMin,
      info: {
        serviceKind: alt ? '자차 (대안 경로)' : '자차 (무료도로)',
        lineName: `${from.name} → ${to.name}`,
        vehicleLabel: alt ? '자차 · 대안' : '자차 · 무료도로',
        mainMin: freeMin,
        board,
        alight,
        ...(alt?.pts || primary?.pts ? { roadPts: alt?.pts ?? primary?.pts } : {}),
        durationText: `예상 ${formatMinutes(freeMin)} (${freeKm.toFixed(1)}km)`,
        fareText: alt ? '대안 경로' : '통행료 무료',
        hasTimetable: false,
        lookupUrl: routeUrl || undefined,
        lookupLabel: cc === 'kr' ? '카카오맵 길찾기 열기' : '구글 지도 길찾기 열기',
      },
    },
  ];
  if (driveKm <= 45) {
    const taxiMin = Math.max(3, Math.round(fastMin * 0.95));
    const estFare = Math.round((4800 + Math.max(0, driveKm - 1.6) * 1150) / 100) * 100;
    out.push({
      id: 'car-taxi',
      mode: 'car',
      title: `택시 · 호출 이동 (${driveKm.toFixed(1)}km)`,
      summary: `택시 (${driveKm.toFixed(1)}km)`,
      detail: `${from.name} → ${to.name} · 예상 ${formatMinutes(taxiMin)} · 약 ${estFare.toLocaleString()}원`,
      min: taxiMin,
      info: {
        serviceKind: '택시',
        lineName: `${from.name} → ${to.name}`,
        vehicleLabel: '택시',
        lineColor: '#d97706',
        mainMin: taxiMin,
        board,
        alight,
        ...(primary?.pts ? { roadPts: primary.pts } : {}),
        durationText: `예상 ${formatMinutes(taxiMin)} (${driveKm.toFixed(1)}km)`,
        fareText: `예상 약 ${estFare.toLocaleString()}원`,
        hasTimetable: false,
        lookupUrl: routeUrl || undefined,
        lookupLabel: cc === 'kr' ? '카카오맵 경로 확인' : '구글 지도 경로 확인',
      },
    });
  }
  return out;
}

export function subwayRec(directSubway: SubwayConn, cc: 'kr' | 'jp' | 'tw' | 'th' | null, dirUrl: string, refTime: string): TransitRecommendation {
  return {
    id: 'bus-subway',
    mode: 'bus',
    title: `도시철도 · ${directSubway.linePathStr} (${directSubway.fromStation.name} → ${directSubway.toStation.name})`,
    summary: `지하철 (${directSubway.vehicleLabel})`,
    detail: `${directSubway.stopsCount}정거장${directSubway.transferStations.length ? ` · ${directSubway.transferStations.join('·')} 환승` : ''} · ${directSubway.headwayText}${directSubway.fare ? ` · ${directSubway.fare.toLocaleString()}원` : ''}`,
    min: directSubway.rideMin + (directSubway.waitMin ?? 3),
    fare: directSubway.fare,
    info: {
      serviceKind: '도시철도 · 지하철',
      lineName: `${directSubway.linePathStr} (${directSubway.fromStation.name} → ${directSubway.toStation.name})`,
      vehicleLabel: directSubway.vehicleLabel,
      lineColor: directSubway.lineColor,
      subwayLegs: directSubway.subwayLegs,
      board: {
        name: directSubway.fromStation.name,
        lat: directSubway.fromStation.lat,
        lng: directSubway.fromStation.lng,
        distanceKm: directSubway.fromStation.walkKm,
        accessNote: formatAccessNote(directSubway.fromStation.walkKm),
      },
      alight: {
        name: directSubway.toStation.name,
        lat: directSubway.toStation.lat,
        lng: directSubway.toStation.lng,
        distanceKm: directSubway.toStation.walkKm,
        accessNote: formatAccessNote(directSubway.toStation.walkKm),
      },
      headwayText: directSubway.headwayText,
      fareText: directSubway.fare ? `교통카드 약 ${directSubway.fare.toLocaleString()}원` : undefined,
      durationText: `열차 약 ${formatMinutes(directSubway.rideMin)} (${directSubway.stopsCount}정거장)`,
      refTime,
      hasTimetable: false,
      lookupUrl: dirUrl || undefined,
      lookupLabel: cc === 'kr' ? '카카오맵 지하철 실시간 도착' : '구글 지도 대중교통 길찾기',
      guidance: directSubway.note,
    },
  };
}

async function recommendBus(
  from: RouteEndpoint,
  to: RouteEndpoint,
  directKm: number,
  cc: 'kr' | 'jp' | 'tw' | 'th' | null,
): Promise<TransitRecommendation[]> {
  const out: TransitRecommendation[] = [];
  const refTime = extractRefTime(from);
  const dirUrl = cc === 'kr' ? kakaoRouteUrl(from, to) : googleTransitUrl(from, to);

  // 일본은 「대중교통」도 실제 열차 · 지하철 편을 보인다(버스 자료는 없음)
  const japan = await recommendJapanRail(from, to, cc);
  if (japan?.list) return japan.list;

  // 0) 같은 도시철도권이면 도시철도 직통/환승 추천 포함
  const directSubway = await findSubwayConnection(from, to, cc);
  if (directSubway) {
    const [subFrom, subTo] = await Promise.all([
      buildAccessLeg('access', from, directSubway.fromStation, cc),
      buildAccessLeg('egress', directSubway.toStation, to, cc),
    ]);
    out.push(attachAccessToRec(subwayRec(directSubway, cc, dirUrl, refTime), subFrom, subTo));
  }

  if (cc && !japan && hasCoords(from) && hasCoords(to)) {
    const [terminals, intercity] = await Promise.all([
      loadBusTerminals(cc),
      cc === 'kr' ? loadKrIntercityBus() : Promise.resolve<KrIntercityRoute[]>([]),
    ]);
    const termFilter = (t: (typeof terminals)[number]) =>
      cc !== 'kr' || t.type !== 'local' || Boolean(t.expressId || t.intercityId);
    const maxTermRadius = Math.max(9, Math.min(15, directKm * 0.36));
    const nearFrom = nearestItems(terminals, [from.lat, from.lng], 8, termFilter).filter((x) => x.km <= maxTermRadius);
    const nearTo = nearestItems(terminals, [to.lat, to.lng], 8, termFilter).filter((x) => x.km <= maxTermRadius);
    const fMap = new Map(nearFrom.map((x) => [x.item.id, x]));
    const tMap = new Map(nearTo.map((x) => [x.item.id, x]));

    const buildIcOpt = async (
      r: KrIntercityRoute,
      idx: number,
      fe: (typeof nearFrom)[number],
      te: (typeof nearTo)[number],
      isReverse: boolean,
    ): Promise<TransitRecommendation> => {
      const kindLabel = r.kind === 'express' ? '고속버스' : '시외버스';
      const fareInfo = formatFares(r.fares);
      const mins = r.minMin || Math.max(25, Math.round(((directKm * 1.25) / 58) * 60));
      const durText = r.maxMin && r.maxMin !== r.minMin ? `${formatMinutes(r.minMin!)}~${formatMinutes(r.maxMin)}` : formatMinutes(mins);
      const deps: TransitDeparture[] = (r.departures ?? []).map((d) => ({
        dep: d[0],
        arr: d[1],
        label: d[2] || kindLabel,
        fare: d[3],
      }));
      const headwayText = computeHeadway(deps, r.count, r.first, r.last);
      const nextPack = pickNextDepartures(deps, refTime, 4);
      const firstDep = nextPack.list[0];
      const fromLabel = isReverse ? r.to : r.from;
      const toLabel = isReverse ? r.from : r.to;
      const nextPreview = nextPack.list.length
        ? `${nextPack.nextDay ? '익일 ' : ''}${nextPack.list.slice(0, 3).map((d) => d.dep).join(' · ')}`
        : '';
      const lookupUrl = r.kind === 'express' ? 'https://www.kobus.co.kr/' : 'https://www.bustago.or.kr/';
      const lookupLabel = r.kind === 'express' ? '고속버스 예매·실시간 시간표 (코버스)' : '시외버스 예매·실시간 시간표 (버스타고)';

      const boardStop = toStopInfo(fe.item, fe.km);
      const alightStop = toStopInfo(te.item, te.km);
      const [accessFrom, accessTo] = await Promise.all([
        buildAccessLeg('access', from, boardStop, cc),
        buildAccessLeg('egress', alightStop, to, cc),
      ]);

      const rec: TransitRecommendation = {
        id: `bus-ic-${isReverse ? 'rev-' : ''}${idx}`,
        mode: 'bus',
        title: `${kindLabel} · ${fromLabel} → ${toLabel}`,
        summary: `${kindLabel} (${fromLabel}→${toLabel})`,
        detail: [
          headwayText,
          r.first && r.last ? `${r.first}~${r.last}` : '',
          fareInfo.minFare ? `${fareInfo.minFare.toLocaleString()}원~` : '',
          nextPreview ? (isReverse ? `왕복참고 ${nextPreview}` : `다음 ${nextPreview}`) : '',
        ]
          .filter(Boolean)
          .join(' · '),
        min: mins,
        fare: fareInfo.minFare,
        info: {
          serviceKind: kindLabel,
          lineName: `${fromLabel} → ${toLabel}`,
          vehicleLabel: firstDep?.dep ? `${kindLabel} ${firstDep.dep}` : kindLabel,
          grades: fareInfo.grades,
          board: boardStop,
          alight: alightStop,
          headwayText,
          serviceHours: r.first && r.last ? `첫차 ${r.first} · 막차 ${r.last}` : undefined,
          fareText: fareInfo.text || undefined,
          durationText: durText,
          refTime,
          isReverseRef: isReverse,
          hasTimetable: deps.length > 0,
          departures: deps.slice(0, 60),
          nextDepartures: nextPack.list,
          nextDay: nextPack.nextDay,
          selectedDeparture: firstDep ? { ...firstDep } : undefined,
          lookupUrl,
          lookupLabel,
          routeUrl: dirUrl || undefined,
          guidance: isReverse
            ? '정방향 시간표가 미수록되어 동일 구간의 역방향 왕복 시간표·배차·요금을 참고 표시합니다. 정확한 출발 시각은 버스타고에서 확인하세요.'
            : undefined,
        },
      };
      return attachAccessToRec(rec, accessFrom, accessTo);
    };

    const icRecs: TransitRecommendation[] = [];
    if (cc === 'kr' && intercity.length) {
      const pool: Array<{
        r: KrIntercityRoute;
        fe: (typeof nearFrom)[number];
        te: (typeof nearTo)[number];
        isReverse: boolean;
        score: number;
      }> = [];
      const seenPairs = new Set<string>();
      for (const r of intercity) {
        const fe = fMap.get(r.fromId);
        const te = tMap.get(r.toId);
        if (fe && te && fe.item.id !== te.item.id && fe.km + te.km < directKm * 0.65) {
          seenPairs.add(`${fe.item.id}>${te.item.id}`);
          const score = (fe.km + te.km) * 4 + (r.minMin ?? 60) * 0.2 - Math.min(25, (r.count ?? 0) * 0.4);
          pool.push({ r, fe, te, isReverse: false, score });
        }
      }
      for (const r of intercity) {
        const fe = fMap.get(r.toId);
        const te = tMap.get(r.fromId);
        if (fe && te && fe.item.id !== te.item.id && fe.km + te.km < directKm * 0.65) {
          const key = `${fe.item.id}>${te.item.id}`;
          if (seenPairs.has(key)) continue;
          seenPairs.add(key);
          const score = (fe.km + te.km) * 4 + (r.minMin ?? 60) * 0.2 - Math.min(25, (r.count ?? 0) * 0.4) + 3;
          pool.push({ r, fe, te, isReverse: true, score });
        }
      }
      const built = await Promise.all(
        pool
          .sort((a, b) => a.score - b.score)
          .slice(0, 2)
          .map((m, idx) => buildIcOpt(m.r, idx, m.fe, m.te, m.isReverse)),
      );
      icRecs.push(...built);
    }

    if (icRecs.length) {
      out.unshift(...icRecs);
    } else {
      const fBest = nearFrom[0];
      const tBest = nearTo[0];
      if (!directSubway && fBest && tBest && fBest.item.id !== tBest.item.id && directKm >= 12 && fBest.km + tBest.km < directKm * 0.85) {
        const fName = fBest.item.nameKo || fBest.item.name;
        const tName = tBest.item.nameKo || tBest.item.name;
        const mins = Math.max(25, Math.round(((directKm * 1.28) / 54) * 60 + 10));
        const boardStop = toStopInfo(fBest.item, fBest.km);
        const alightStop = toStopInfo(tBest.item, tBest.km);
        const [accessFrom, accessTo] = await Promise.all([
          buildAccessLeg('access', from, boardStop, cc),
          buildAccessLeg('egress', alightStop, to, cc),
        ]);
        const rec: TransitRecommendation = {
          id: 'bus-term-link',
          mode: 'bus',
          title: `시외 · 고속버스 (${fName} → ${tName})`,
          summary: `시외버스 (${fName}→${tName})`,
          detail: `승차 ${fName}(${fBest.km.toFixed(1)}km) · 하차 ${tName}(${tBest.km.toFixed(1)}km) · 예상 ${formatMinutes(mins)}`,
          min: mins,
          info: {
            serviceKind: '시외 · 고속버스',
            lineName: `${fName} → ${tName}`,
            vehicleLabel: '시외버스',
            board: boardStop,
            alight: alightStop,
            headwayText: '시간표 미수록 구간 (예매/길찾기에서 배차 확인)',
            durationText: `예상 ${formatMinutes(mins)}`,
            refTime,
            hasTimetable: false,
            lookupUrl: cc === 'kr' ? 'https://www.bustago.or.kr/' : dirUrl || undefined,
            lookupLabel: cc === 'kr' ? '시외버스 시간표·예매 조회 (버스타고)' : '대중교통 길찾기',
            routeUrl: dirUrl || undefined,
            guidance: 'iseohyun/transit 정적 DB에 해당 구간 상세 시간표가 아직 수록되지 않았습니다. 승차·하차 터미널 위치를 지도에서 확인하고 버스타고·카카오맵에서 실시간 배차를 확인하세요.',
          },
        };
        out.push(attachAccessToRec(rec, accessFrom, accessTo));
      }
    }
  }

  let localBoard: TransitStopInfo | null = null;
  let localAlight: TransitStopInfo | null = null;
  let localCorridor: { ridePts: Array<{ name?: string; lat: number; lng: number }>; rideStops?: Array<{ name?: string; lat: number; lng: number }>; fullRoutePts: Array<{ name?: string; lat: number; lng: number }>; fullRouteStops?: Array<{ name?: string; lat: number; lng: number }>; stopsCount: number } | null = null;
  let realDirectBus: RealLocalBusMatch | null = null;
  if (cc === 'kr' && hasCoords(from) && hasCoords(to)) {
    realDirectBus = await findKrLocalBusRoute(from, to);
    if (realDirectBus) {
      localBoard = realDirectBus.fromStop;
      localAlight = realDirectBus.toStop;
      localCorridor = realDirectBus;
    } else {
      [localBoard, localAlight] = await Promise.all([
        findNearestKrLocalBusStop(from.lat, from.lng),
        findNearestKrLocalBusStop(to.lat, to.lng),
      ]);
      if (localBoard && localAlight && cleanStopName(localBoard.name) !== cleanStopName(localAlight.name)) {
        localCorridor = await buildKrLocalBusCorridor(localBoard, localAlight);
      }
    }
  }
  const transitMin = Math.max(12, Math.round(((directKm * 1.32) / (directKm > 30 ? 38 : 24)) * 60 + 10));
  const stopHint = localBoard && localAlight ? `승차 ${localBoard.name} → 하차 ${localAlight.name}` : `${from.name} → ${to.name}`;
  out.push({
    id: 'bus-metro',
    mode: 'bus',
    title: realDirectBus
      ? `시내버스 ${realDirectBus.routeNo} (${realDirectBus.startName} ↔ ${realDirectBus.endName})`
      : directKm <= 25 ? `시내버스 · 대중교통 (${from.name} → ${to.name})` : `광역 대중교통 · 환승 (${from.name} → ${to.name})`,
    summary: realDirectBus
      ? `버스 ${realDirectBus.routeNo} (${cleanStopName(realDirectBus.fromStop.name)})`
      : localBoard ? `시내버스 (${cleanStopName(localBoard.name)})` : directKm <= 25 ? '시내버스 · 대중교통' : '광역버스 · 환승',
    detail: `${stopHint} · 예상 ${formatMinutes(transitMin)}`,
    min: transitMin,
    info: {
      serviceKind: realDirectBus ? `${realDirectBus.routeType} ${realDirectBus.routeNo}` : directKm <= 25 ? '시내버스 · 대중교통' : '광역버스 · 환승',
      lineName: realDirectBus ? `${realDirectBus.startName} ↔ ${realDirectBus.endName}` : `${from.name} → ${to.name}`,
      vehicleLabel: realDirectBus ? `버스 ${realDirectBus.routeNo}` : directKm <= 25 ? '시내버스' : '광역버스',
      routeNo: realDirectBus?.routeNo,
      routeStart: realDirectBus?.startName,
      routeEnd: realDirectBus?.endName,
      mainMin: transitMin,
      board: localBoard ?? { name: `${from.name} 인근 정류장`, lat: from.lat, lng: from.lng, accessNote: '출발지 인근' },
      alight: localAlight ?? { name: `${to.name} 인근 정류장`, lat: to.lat, lng: to.lng, accessNote: '도착지 인근' },
      ridePts: localCorridor?.ridePts,
      rideStops: localCorridor?.rideStops,
      fullRoutePts: localCorridor?.fullRoutePts,
      fullRouteStops: localCorridor?.fullRouteStops,
      stopsCount: localCorridor?.stopsCount,
      headwayText: realDirectBus
        ? `${realDirectBus.startName} ↔ ${realDirectBus.endName} (전체 ${realDirectBus.fullRouteStops.length}정거장)`
        : japan?.missNote ?? '실시간 버스 번호·배차는 지도 길찾기에서 확인',
      durationText: `예상 ${formatMinutes(transitMin)} (도보·환승 포함)`,
      refTime,
      hasTimetable: false,
      lookupUrl: dirUrl || undefined,
      lookupLabel: cc === 'kr' ? '카카오맵 대중교통 노선·실시간 도착 보기' : '구글 지도 대중교통 길찾기',
      guidance: localBoard
        ? `출발지 최인근 정류장 「${localBoard.name}」(${localBoard.accessNote}) 기준입니다. 아래 「차편 · 버스 번호」 칸에 이용할 버스 번호(예: 1003번)를 적으면 지도 경로 위에도 표시됩니다.`
        : '아래 「차편 · 버스 번호」 칸에 이용할 버스 번호를 적으면 지도 경로 위에도 표시됩니다.',
    },
  });

  return out.slice(0, 4);
}

/** 지하철을 운영하는 곳(JR · 사철이 같은 역 사이를 달려도 지하철로 적지 않게) */
const SUBWAY_OPERATOR = /交通局|地下鉄|東京メトロ|大阪市高速電気軌道|metro/i;

/** 일본 역 이름 → 한국어. 같은 이름이 여러 곳이면 가까운 역(near)의 것 */
interface JapanStations {
  ko: (name: string, near: [number, number]) => string;
  /** 이 구간이 지하철이면 그 노선 */
  subwayOf: (leg: TransitRailLeg) => TransitSubwayLine | undefined;
}

async function japanStations(): Promise<JapanStations> {
  const [rail, subway, net] = await Promise.all([loadRailStations('jp'), loadSubwayStations('jp'), loadSubwayNetworks('jp')]);
  const lineById = new Map((net?.lines ?? []).map((l) => [l.id, l]));
  const linesAt = (name: string, lat: number, lng: number) =>
    subway
      .filter((s) => (s.name === name || s.name === cleanStopName(name)) && typeof s.lat === 'number' && typeof s.lng === 'number' && distanceKm([lat, lng], [s.lat, s.lng]) <= 1)
      .flatMap((s) => s.lines ?? []);
  const subwayOf = (l: TransitRailLeg) =>
    l.highspeed || l.express || !SUBWAY_OPERATOR.test(l.operator ?? '')
      ? undefined
      : sharedSubwayLine(linesAt(l.fromName, l.fromLat, l.fromLng), linesAt(l.toName, l.toLat, l.toLng), lineById);
  const byName = new Map<string, Array<{ ko: string; lat: number; lng: number }>>();
  for (const s of [...rail, ...subway]) {
    if (!s.nameKo || typeof s.lat !== 'number' || typeof s.lng !== 'number') continue;
    const list = byName.get(s.name);
    const row = { ko: s.nameKo, lat: s.lat, lng: s.lng };
    if (list) list.push(row);
    else byName.set(s.name, [row]);
  }
  const ko = (name: string, near: [number, number]) => {
    const list = byName.get(name) ?? byName.get(cleanStopName(name));
    if (!list) return name;
    return list.reduce((a, b) => (distanceKm(near, [b.lat, b.lng]) < distanceKm(near, [a.lat, a.lng]) ? b : a)).ko;
  };
  return { ko, subwayOf };
}

const railLegLabel = (l: TransitRailLeg): string => (!l.named && l.headsign ? `${l.name} ${l.headsign}행` : l.name);

function japanRailRec(
  it: RailItinerary,
  idx: number,
  found: Extract<RailSearchResult, { ok: true }>,
  from: RouteEndpoint,
  to: RouteEndpoint,
  { ko, subwayOf }: JapanStations,
): TransitRecommendation {
  const legs = it.legs.map((l): TransitRailLeg => {
    const fromName = ko(l.fromName, [l.fromLat, l.fromLng]);
    const toName = ko(l.toName, [l.toLat, l.toLng]);
    const next: TransitRailLeg = { ...l, fromName, toName };
    if (fromName !== l.fromName) next.fromLocal = l.fromName;
    if (toName !== l.toName) next.toLocal = l.toName;
    if (l.headsign) next.headsign = ko(l.headsign, [l.toLat, l.toLng]);
    const line = subwayOf(l);
    if (line) {
      next.subway = true;
      next.name = `지하철 ${subwayLineLabel(line.name)}`;
      next.named = false;
      next.color = line.color ?? l.color;
    }
    return next;
  });
  const first = legs[0];
  const last = legs[legs.length - 1];
  // 역까지 걷는 것은 지하철 경로의 일부다(사용자 결정, 2026-12-31)
  const allSubway = legs.every((l) => l.subway);
  const main = legs.reduce((a, b) => (b.min > a.min ? b : a));
  const mainLabel = railLegLabel(main);
  const { query, usedDate } = found;
  const walk = (
    role: 'access' | 'egress',
    a: { name: string; lat?: number; lng?: number },
    b: { name: string; lat?: number; lng?: number },
    min: number,
    km: number,
  ): TransitAccessLeg | null =>
    min < 1
      ? null
      : {
          role,
          fromName: a.name,
          toName: b.name,
          fromLat: a.lat,
          fromLng: a.lng,
          toLat: b.lat,
          toLng: b.lng,
          distanceKm: km,
          selectedMode: 'walk',
          options: [{ mode: 'walk', label: '도보', min, distanceKm: km }],
        };
  const board = { name: first.fromName, lat: first.fromLat, lng: first.fromLng };
  const alight = { name: last.toName, lat: last.toLat, lng: last.toLng };
  const accessFrom = walk('access', from, board, it.walkFromMin, it.walkFromKm);
  const accessTo = walk('egress', alight, to, it.walkToMin, it.walkToKm);
  const rec: TransitRecommendation = {
    id: `jp-rail-${idx}`,
    mode: 'train',
    title: `${allSubway ? '지하철 · ' : ''}${it.dep} → ${it.arr} · ${it.transfers ? `환승 ${it.transfers}회` : '바로 감'}`,
    summary: `${mainLabel}${legs.length > 1 ? ` 외 ${legs.length - 1}` : ''} · ${it.dep}→${it.arr}`,
    detail: legs.map(railLegLabel).join(' → '),
    min: it.min,
    info: {
      serviceKind: main.highspeed ? '신칸센' : allSubway ? '지하철' : '철도',
      lineName: `${first.fromName} → ${last.toName}`,
      vehicleLabel: mainLabel,
      board,
      alight,
      mainMin: Math.max(1, it.min - it.walkFromMin - it.walkToMin),
      railLegs: legs,
      refTime: query.time,
      hasTimetable: true,
      selectedDeparture: { dep: first.dep, arr: last.arr, label: mainLabel },
      durationText: `총 ${formatMinutes(it.min)} (걷기 · 갈아타기 포함)`,
      fare: it.fare,
      sourceUrl: TRANSITOUS_SOURCES_URL,
      sourceLabel: '시간표 출처 Transitous · © OpenStreetMap',
    },
  };
  if (main.color) rec.info.lineColor = main.color;
  if (accessFrom) rec.info.accessFrom = accessFrom;
  if (accessTo) rec.info.accessTo = accessTo;
  const dirUrl = googleTransitUrl(from, to);
  if (dirUrl) rec.info.routeUrl = dirUrl;
  if (usedDate !== query.date) {
    rec.info.guidance = `${query.date}의 시간표가 없어 같은 요일인 ${usedDate} 시간표로 찾았습니다. 떠나기 전에 다시 확인하세요.`;
  }
  return rec;
}

/** 찾지 못했을 때 어림값 후보에 적을 까닭 */
const JP_RAIL_MISS: Record<'none' | 'unreachable', string> = {
  none: '걸어갈 만한 역을 잇는 열차 편을 찾지 못함 — 어림 시간',
  unreachable: '열차 시간표를 받지 못함(연결 확인 뒤 다시 고르기) — 어림 시간',
};

/** 신칸센을 뺀 편은 가장 빠른 편의 몇 배까지, 몇 개까지 보일지 */
const JP_SLOW_LIMIT = 3;
const JP_SLOW_MAX = 3;

/** 일본 안 이동이면 실제 열차 · 지하철 편. 일본이 아니면 null, 찾지 못하면 까닭만 */
async function recommendJapanRail(
  from: RouteEndpoint,
  to: RouteEndpoint,
  cc: 'kr' | 'jp' | 'tw' | 'th' | null,
): Promise<{ list?: TransitRecommendation[]; missNote?: string } | null> {
  if (cc !== 'jp' || !hasCoords(from) || !hasCoords(to) || transitCountryAt([to.lat, to.lng]) !== 'jp') return null;
  const [found, stations] = await Promise.all([searchJapanRail(from, to), japanStations()]);
  if (!found.ok) return { missNote: JP_RAIL_MISS[found.reason] };
  const items = found.items.slice();
  // 신칸센이 빠르다고 싼 편이 안 보이지 않게, 신칸센이 섞였으면 신칸센을 뺀 편도 몇 개 더 찾는다
  if (items.some((it) => it.legs.some((l) => l.highspeed))) {
    const slow = await searchJapanRail(from, to, { noShinkansen: true });
    if (slow.ok) {
      const key = (it: RailItinerary) => `${it.dep}|${it.arr}|${it.legs.map((l) => l.name).join('|')}`;
      const seen = new Set(items.map(key));
      const limit = Math.min(...items.map((it) => it.min)) * JP_SLOW_LIMIT;
      items.push(...slow.items.filter((it) => !seen.has(key(it)) && it.min <= limit).slice(0, JP_SLOW_MAX));
    }
  }
  return { list: items.map((it, idx) => japanRailRec(it, idx, found, from, to, stations)) };
}

async function recommendTrain(
  from: RouteEndpoint,
  to: RouteEndpoint,
  directKm: number,
  cc: 'kr' | 'jp' | 'tw' | 'th' | null,
): Promise<TransitRecommendation[]> {
  const out: TransitRecommendation[] = [];
  const refTime = extractRefTime(from);
  const dirUrl = cc === 'kr' ? kakaoRouteUrl(from, to) : googleTransitUrl(from, to);
  const japan = await recommendJapanRail(from, to, cc);
  if (japan?.list) return japan.list;
  const missNote = japan?.missNote;

  if (cc && hasCoords(from) && hasCoords(to)) {
    const [stations, ttDoc] = await Promise.all([
      loadRailStations(cc),
      cc === 'kr' ? loadKrRailTimetables() : Promise.resolve(null),
    ]);
    const maxStRadius = Math.max(12, Math.min(35, directKm * 0.5));
    const nearFrom = nearestItems(stations, [from.lat, from.lng], 6).filter((x) => x.km <= maxStRadius);
    const nearTo = nearestItems(stations, [to.lat, to.lng], 6).filter((x) => x.km <= maxStRadius);
    const fMap = new Map(nearFrom.map((x) => [x.item.id, x]));
    const tMap = new Map(nearTo.map((x) => [x.item.id, x]));

    if (cc === 'kr' && ttDoc?.corridors?.length) {
      const matched = ttDoc.corridors
        .filter((c) => {
          const fe = fMap.get(c.fromId);
          const te = tMap.get(c.toId);
          return !!fe && !!te && fe.item.id !== te.item.id && fe.km + te.km < directKm * 0.9;
        })
        .sort((a, b) => (a.minMin || 999) - (b.minMin || 999))
        .slice(0, 3);

      const built = await Promise.all(
        matched.map(async (c, idx) => {
          const fe = fMap.get(c.fromId)!;
          const te = tMap.get(c.toId)!;
          const gradeStr = (c.grades?.length ? c.grades : ['열차']).slice(0, 2).join('/');
          const mins = c.minMin || Math.max(20, Math.round((directKm / 140) * 60));
          const durText = c.maxMin && c.maxMin !== c.minMin ? `${formatMinutes(c.minMin)}~${formatMinutes(c.maxMin)}` : formatMinutes(mins);
          const trains: TransitDeparture[] = (ttDoc.trains ?? [])
            .filter((row) => row[0] === c.fromId && row[1] === c.toId)
            .map((row) => ({ dep: row[4], arr: row[5], label: `${row[3]} ${row[2]}`.trim(), fare: row[7] ?? undefined }));
          const headwayText = computeHeadway(trains, c.wdCount, c.first, c.last);
          const nextPack = pickNextDepartures(trains, refTime, 4);
          const firstDep = nextPack.list[0];
          const boardStop = toStopInfo(fe.item, fe.km);
          const alightStop = toStopInfo(te.item, te.km);
          const [accessFrom, accessTo] = await Promise.all([
            buildAccessLeg('access', from, boardStop, cc),
            buildAccessLeg('egress', alightStop, to, cc),
          ]);
          const rec: TransitRecommendation = {
            id: `rail-corr-${idx}`,
            mode: 'train',
            title: `${gradeStr} · ${c.from}역 → ${c.to}역`,
            summary: `${firstDep?.label || gradeStr} (${c.from}→${c.to})`,
            detail: [headwayText, c.first && c.last ? `${c.first}~${c.last}` : '', c.minFare ? `${c.minFare.toLocaleString()}원~` : '']
              .filter(Boolean)
              .join(' · '),
            min: mins,
            fare: c.minFare ?? undefined,
            info: {
              serviceKind: gradeStr,
              lineName: `${c.from}역 → ${c.to}역`,
              vehicleLabel: firstDep?.label || gradeStr,
              grades: c.grades,
              board: boardStop,
              alight: alightStop,
              headwayText,
              serviceHours: c.first && c.last ? `첫차 ${c.first} · 막차 ${c.last}` : undefined,
              fareText: c.minFare ? `${c.minFare.toLocaleString()}원${c.maxFare && c.maxFare !== c.minFare ? ` ~ ${c.maxFare.toLocaleString()}원` : ''}` : undefined,
              durationText: durText,
              refTime,
              hasTimetable: trains.length > 0,
              departures: trains.slice(0, 60),
              nextDepartures: nextPack.list,
              nextDay: nextPack.nextDay,
              selectedDeparture: firstDep ? { ...firstDep } : undefined,
              lookupUrl: 'https://www.letskorail.com/',
              lookupLabel: '코레일 열차 시간표·예매 (레츠코레일)',
              routeUrl: dirUrl || undefined,
            },
          };
          return attachAccessToRec(rec, accessFrom, accessTo);
        }),
      );
      out.push(...built);
    }

    const fBest = nearFrom[0];
    const tBest = nearTo[0];
    if (!out.length && fBest && tBest && fBest.item.id !== tBest.item.id && fBest.km + tBest.km < directKm * 0.9) {
      const fName = fBest.item.nameKo || fBest.item.name;
      const tName = tBest.item.nameKo || tBest.item.name;
      const railKm = distanceKm([fBest.item.lat, fBest.item.lng], [tBest.item.lat, tBest.item.lng]);
      const railMin = Math.max(18, Math.round(((railKm * 1.18) / 125) * 60 + 8));
      const label = cc === 'jp' ? '신칸센 · 철도' : cc === 'kr' ? 'KTX · 일반열차' : '고속 · 일반열차';
      const boardStop = toStopInfo(fBest.item, fBest.km);
      const alightStop = toStopInfo(tBest.item, tBest.km);
      const [accessFrom, accessTo] = await Promise.all([
        buildAccessLeg('access', from, boardStop, cc),
        buildAccessLeg('egress', alightStop, to, cc),
      ]);
      const rec: TransitRecommendation = {
        id: 'rail-station-link',
        mode: 'train',
        title: `${label} (${fName} → ${tName})`,
        summary: `${label} (${fName}→${tName})`,
        detail: `승차 ${fName}(${fBest.km.toFixed(1)}km) · 하차 ${tName}(${tBest.km.toFixed(1)}km) · 열차 약 ${formatMinutes(railMin)}`,
        min: railMin,
        info: {
          serviceKind: label,
          lineName: `${fName} → ${tName}`,
          vehicleLabel: cc === 'jp' ? '신칸센' : 'KTX',
          board: boardStop,
          alight: alightStop,
          headwayText: missNote ?? '시간표 미수록 구간 (코레일/지도에서 확인)',
          durationText: `열차 약 ${formatMinutes(railMin)}`,
          refTime,
          hasTimetable: false,
          lookupUrl: cc === 'kr' ? 'https://www.letskorail.com/' : dirUrl || undefined,
          lookupLabel: cc === 'kr' ? '코레일 시간표·예매 조회' : '철도 경로 보기',
          routeUrl: dirUrl || undefined,
        },
      };
      out.push(attachAccessToRec(rec, accessFrom, accessTo));
    }
  }

  if (!out.length) {
    const fastMin = Math.max(20, Math.round(((directKm * 1.15) / 160) * 60 + 12));
    const regMin = Math.max(28, Math.round(((directKm * 1.2) / 90) * 60 + 12));
    const baseBoard: TransitStopInfo = { name: `${from.name} 인근 역`, lat: from.lat, lng: from.lng, accessNote: '직결 철도역 없음' };
    const baseAlight: TransitStopInfo = { name: `${to.name} 인근 역`, lat: to.lat, lng: to.lng, accessNote: '직결 철도역 없음' };
    out.push(
      {
        id: 'rail-highspeed-est',
        mode: 'train',
        title: `${cc === 'jp' ? '신칸센 · 특급' : '고속열차 (KTX/고속철)'} · ${from.name} → ${to.name}`,
        summary: `${cc === 'jp' ? '신칸센 · 특급' : 'KTX/고속열차'} (${from.name}→${to.name})`,
        detail: `직선 ${directKm.toFixed(1)}km · 예상 ${formatMinutes(fastMin)} (인근 철도역 환승 필요)`,
        min: fastMin,
        info: {
          serviceKind: cc === 'jp' ? '신칸센 · 특급' : 'KTX · 고속열차',
          lineName: `${from.name} → ${to.name}`,
          vehicleLabel: cc === 'jp' ? '신칸센 · 특급' : 'KTX',
          mainMin: fastMin,
          board: baseBoard,
          alight: baseAlight,
          headwayText: missNote ?? '직결 철도역 없음 — 시외버스/자차 연계 권장',
          durationText: `예상 ${formatMinutes(fastMin)}`,
          refTime,
          hasTimetable: false,
          lookupUrl: cc === 'kr' ? 'https://www.letskorail.com/' : dirUrl || undefined,
          lookupLabel: cc === 'kr' ? '코레일 열차 조회' : '구글 지도 철도 길찾기',
          routeUrl: dirUrl || undefined,
          guidance: '출발지 또는 도착지 인근에 직결 철도역이 없습니다. 시외버스 또는 자차 이동을 함께 검토하세요.',
        },
      },
      {
        id: 'rail-regular-est',
        mode: 'train',
        title: `일반열차 · 급행 (${from.name} → ${to.name})`,
        summary: `일반열차 (${from.name}→${to.name})`,
        detail: `직선 ${directKm.toFixed(1)}km · 예상 ${formatMinutes(regMin)}`,
        min: regMin,
        info: {
          serviceKind: '일반열차 · 급행',
          lineName: `${from.name} → ${to.name}`,
          vehicleLabel: '일반열차',
          mainMin: regMin,
          board: baseBoard,
          alight: baseAlight,
          headwayText: missNote ?? '직결 철도역 없음',
          durationText: `예상 ${formatMinutes(regMin)}`,
          refTime,
          hasTimetable: false,
          lookupUrl: cc === 'kr' ? 'https://www.letskorail.com/' : dirUrl || undefined,
          lookupLabel: cc === 'kr' ? '코레일 열차 조회' : '구글 지도 길찾기',
          routeUrl: dirUrl || undefined,
        },
      },
    );
  }
  return out.slice(0, 4);
}

async function recommendPlane(
  from: RouteEndpoint,
  to: RouteEndpoint,
  directKm: number,
  cc: 'kr' | 'jp' | 'tw' | 'th' | null,
): Promise<TransitRecommendation[]> {
  const out: TransitRecommendation[] = [];
  const refTime = extractRefTime(from);
  const dirUrl = cc === 'kr' ? kakaoRouteUrl(from, to) : googleTransitUrl(from, to);

  if (hasCoords(from) && hasCoords(to)) {
    const [airports, schedDoc] = await Promise.all([
      loadGlobalAirports(),
      cc === 'kr' ? loadKrAirSchedules() : Promise.resolve(null),
    ]);
    const major = airports.filter((a) => a.type === 'large' || a.type === 'medium');
    const pool = major.length ? major : airports;
    const nearFrom = nearestItems(pool, [from.lat, from.lng], 3);
    const nearTo = nearestItems(pool, [to.lat, to.lng], 3);
    const aFrom = nearFrom[0];
    const aTo = nearTo[0];

    if (aFrom && aTo && aFrom.item.iata !== aTo.item.iata) {
      const fLabel = aFrom.item.nameKo ? `${aFrom.item.nameKo}(${aFrom.item.iata})` : `${aFrom.item.name}(${aFrom.item.iata})`;
      const tLabel = aTo.item.nameKo ? `${aTo.item.nameKo}(${aTo.item.iata})` : `${aTo.item.name}(${aTo.item.iata})`;
      const airKm = distanceKm([aFrom.item.lat, aFrom.item.lng], [aTo.item.lat, aTo.item.lng]);
      const flyMin = Math.max(45, Math.round((airKm / 720) * 60 + 25));
      const boardStop = toStopInfo(aFrom.item, aFrom.km, { code: aFrom.item.iata });
      const alightStop = toStopInfo(aTo.item, aTo.km, { code: aTo.item.iata });
      const toCC = transitCountryAt([to.lat, to.lng]) ?? cc;
      const [accessFrom, accessTo] = await Promise.all([
        buildAccessLeg('access', from, boardStop, cc),
        buildAccessLeg('egress', alightStop, to, toCC),
      ]);

      const hit = schedDoc?.routes?.find((r) => r.from === aFrom.item.iata && r.to === aTo.item.iata);
      if (hit) {
        const airlines = (hit.airlines ?? []).slice(0, 4).join(' · ');
        const flights: TransitDeparture[] = (schedDoc?.flights ?? [])
          .filter((fl) => fl[2] === aFrom.item.iata && fl[3] === aTo.item.iata)
          .map((fl) => ({ dep: fl[4], arr: fl[5], label: `${fl[1]} ${fl[0]}`.trim(), note: fl[9] || fl[6] || undefined }));
        const nextPack = pickNextDepartures(flights, refTime, 4);
        const firstDep = nextPack.list[0];
        const dailyAvg = hit.weeklyCount ? Math.max(1, Math.round(hit.weeklyCount / 7)) : flights.length;
        const vLabel = shortFlightLabel(firstDep) || `${aFrom.item.iata}→${aTo.item.iata}`;
        const rec: TransitRecommendation = {
          id: 'air-direct',
          mode: 'plane',
          title: `항공 직항 · ${fLabel} → ${tLabel}`,
          summary: `항공 ${vLabel} (${aFrom.item.iata}→${aTo.item.iata})`,
          detail: `${airlines || '정기편'} · 주 ${hit.weeklyCount || '?'}편 · 비행 약 ${formatMinutes(flyMin)}`,
          min: flyMin + 40,
          fare: hit.minFare,
          info: {
            serviceKind: '항공 정기 직항편',
            lineName: `${fLabel} → ${tLabel}`,
            vehicleLabel: vLabel,
            grades: hit.airlines,
            board: boardStop,
            alight: alightStop,
            headwayText: `주 ${hit.weeklyCount || '?'}편 (일 평균 ${dailyAvg}편)`,
            fareText: hit.minFare ? `최저 ${hit.minFare.toLocaleString()}원~` : undefined,
            durationText: `비행 약 ${formatMinutes(flyMin)} + 수속`,
            refTime,
            hasTimetable: flights.length > 0,
            departures: flights.slice(0, 60),
            nextDepartures: nextPack.list,
            nextDay: nextPack.nextDay,
            selectedDeparture: firstDep ? { ...firstDep } : undefined,
            lookupUrl: `https://www.google.com/travel/flights?q=Flights%20from%20${aFrom.item.iata}%20to%20${aTo.item.iata}`,
            lookupLabel: '구글 항공편 실시간 검색',
          },
        };
        out.push(attachAccessToRec(rec, accessFrom, accessTo));
      } else {
        const rec: TransitRecommendation = {
          id: 'air-nearest',
          mode: 'plane',
          title: `항공편 · ${fLabel} → ${tLabel}`,
          summary: `항공 (${aFrom.item.iata}→${aTo.item.iata})`,
          detail: `비행 약 ${formatMinutes(flyMin)} + 공항 이동(출발 ${aFrom.km.toFixed(0)}km · 도착 ${aTo.km.toFixed(0)}km)`,
          min: flyMin + 45,
          info: {
            serviceKind: '항공편',
            lineName: `${fLabel} → ${tLabel}`,
            vehicleLabel: `항공 ${aFrom.item.iata}→${aTo.item.iata}`,
            board: boardStop,
            alight: alightStop,
            headwayText: '정기편 시간표 미수록 (항공 검색에서 확인)',
            durationText: `비행 약 ${formatMinutes(flyMin)} + 수속`,
            refTime,
            hasTimetable: false,
            lookupUrl: `https://www.google.com/travel/flights?q=Flights%20from%20${aFrom.item.iata}%20to%20${aTo.item.iata}`,
            lookupLabel: '구글 항공편 검색',
          },
        };
        out.push(attachAccessToRec(rec, accessFrom, accessTo));
      }
    } else if (aFrom) {
      const label = aFrom.item.nameKo ? `${aFrom.item.nameKo}(${aFrom.item.iata})` : `${aFrom.item.name}(${aFrom.item.iata})`;
      const estMin = Math.max(30, Math.round(((directKm * 1.25) / 60) * 60));
      out.push({
        id: 'air-same-hub',
        mode: 'plane',
        title: `동일 공항 권역 · ${label}`,
        summary: `항공 미권장 (${aFrom.item.iata} 권역)`,
        detail: `직선 ${directKm.toFixed(1)}km 구간으로 같은 공항 권역입니다 (자차 · 버스 권장)`,
        min: estMin,
        info: {
          serviceKind: '동일 공항 권역',
          lineName: `${from.name} → ${to.name}`,
          vehicleLabel: `${aFrom.item.iata} 권역`,
          mainMin: estMin,
          board: toStopInfo(aFrom.item, aFrom.km, { code: aFrom.item.iata }),
          alight: toStopInfo(aFrom.item, aTo ? aTo.km : aFrom.km, { code: aFrom.item.iata }),
          headwayText: '동일 공항 권역 — 육상 이동(자차 · 시외버스) 권장',
          durationText: `직선 ${directKm.toFixed(1)}km`,
          refTime,
          hasTimetable: false,
          lookupUrl: dirUrl || undefined,
          lookupLabel: '육상 경로 길찾기',
        },
      });
    }
  }

  if (!out.length) {
    const flyMin = Math.max(50, Math.round((directKm / 720) * 60 + 35));
    out.push({
      id: 'air-est',
      mode: 'plane',
      title: `항공편 추천 (${from.name} → ${to.name})`,
      summary: `항공 (${from.name}→${to.name})`,
      detail: `직선 ${directKm.toFixed(1)}km · 비행/수속 예상 ${formatMinutes(flyMin)}`,
      min: flyMin,
      info: {
        serviceKind: '항공편',
        lineName: `${from.name} → ${to.name}`,
        vehicleLabel: '항공편',
        mainMin: flyMin,
        headwayText: '운항 일정은 항공 검색에서 확인',
        durationText: `예상 ${formatMinutes(flyMin)}`,
        refTime,
        hasTimetable: false,
        lookupUrl: 'https://www.google.com/travel/flights',
        lookupLabel: '구글 항공편 검색',
      },
    });
  }
  return out.slice(0, 4);
}

export function formatDurationHHMM(min?: number): string {
  if (typeof min !== 'number' || !Number.isFinite(min) || min <= 0) return '';
  const total = Math.max(1, Math.round(min));
  const h = Math.floor(total / 60);
  const m = total % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function formatDistCompact(km?: number): string {
  if (typeof km !== 'number' || !Number.isFinite(km) || km <= 0) return '';
  if (km < 1) return `${Math.max(20, Math.round((km * 1000) / 10) * 10)}m`;
  return `${km.toFixed(1)}km`;
}

function parseHeadwayMin(headwayText?: string): number | undefined {
  if (!headwayText) return undefined;
  const hm = headwayText.match(/(\d+)\s*시간\s*(\d+)\s*분/);
  if (hm) return Number(hm[1]) * 60 + Number(hm[2]);
  const ho = headwayText.match(/(\d+)\s*시간/);
  if (ho) return Number(ho[1]) * 60;
  const mn = headwayText.match(/(\d+)(?:\s*~\s*\d+)?\s*분/);
  if (mn) return Number(mn[1]);
  return undefined;
}

const STEP_FALLBACK_COLORS = [
  '#0284c7', '#2563eb', '#0f766e', '#d97706', '#9333ea', '#e11d48', '#475569', '#0891b2', '#16a34a', '#c2410c',
];

function assignDistinctStepColors(steps: TransitStep[]): TransitStep[] {
  const used = new Set<string>();
  for (const s of steps) {
    if (s.kind === 'subway' && s.color) used.add(s.color.toLowerCase());
  }
  const taken = new Set<string>();
  for (const s of steps) {
    const cur = (s.color ?? '').toLowerCase();
    if (s.kind === 'subway' && cur) {
      taken.add(cur);
      continue;
    }
    if (cur && !taken.has(cur) && !used.has(cur)) {
      taken.add(cur);
      continue;
    }
    const next =
      STEP_FALLBACK_COLORS.find((c) => !taken.has(c.toLowerCase()) && !used.has(c.toLowerCase())) ??
      STEP_FALLBACK_COLORS.find((c) => !taken.has(c.toLowerCase())) ??
      s.color ??
      '#2563eb';
    s.color = next;
    taken.add(next.toLowerCase());
  }
  return steps;
}

/** 한국 도시철도 대외 공식 노선색 (표준: 지하철 노선도는 대외 공식 색상을 그대로 사용) */
export const OFFICIAL_SUBWAY_LINE_COLORS: Record<string, string> = {
  'seoul-1': '#0052A4', 'seoul-2': '#00A84D', 'seoul-3': '#EF7C1C', 'seoul-4': '#00A5DE',
  'seoul-5': '#996CAC', 'seoul-6': '#CD7C2F', 'seoul-7': '#747F00', 'seoul-8': '#E6186C', 'seoul-9': '#BDB092',
  'incheon-1': '#7CA8D5', 'incheon-2': '#ED8B00',
  'seoul-suinbundang': '#F5A200', 'seoul-sinbundang': '#D4003B', 'seoul-gyeonguijungang': '#77C4A3',
  'seoul-arex': '#0090D2', 'seoul-gyeongchun': '#0C8E72', 'seoul-gyeonggang': '#003DA5',
  'seoul-seohae': '#81A914', 'seoul-ui': '#B0CE18', 'seoul-sillim': '#6789CA',
  'seoul-gimpo': '#AD8605', 'seoul-uijeongbu': '#FDA600', 'seoul-everline': '#509F22', 'seoul-gtx-a': '#9A6292',
  'busan-1': '#F06A00', 'busan-2': '#81BF48', 'busan-3': '#BB8C00', 'busan-4': '#217DCB',
  'busan-bgl': '#8652A1', 'busan-donghae': '#0054A6',
  'daegu-1': '#D93F5C', 'daegu-2': '#00AA80', 'daegu-3': '#FFB100', 'daegu-daegyeong': '#0054A6',
  'daejeon-1': '#007448',
  'gwangju-1': '#009088',
};

export function resolveOfficialSubwayColor(lineId?: string, lineName?: string, fallback?: string): string {
  const lid = (lineId || '').trim().toLowerCase();
  if (lid && OFFICIAL_SUBWAY_LINE_COLORS[lid]) return OFFICIAL_SUBWAY_LINE_COLORS[lid];
  const inf = inferSubwayMeta(lineName, lid);
  if (inf.lineId && OFFICIAL_SUBWAY_LINE_COLORS[inf.lineId]) return OFFICIAL_SUBWAY_LINE_COLORS[inf.lineId];
  return fallback || '#0052A4';
}

/** 정차역 시퀀스를 실제 OSM 곡선 선로(tracks.json)에 정합해 직선 이동을 방지한다 */
export function snapSubwayStationsToTrack(
  stations: Array<{ name?: string; lat: number; lng: number }>,
  trackPolylines: Array<Array<{ lat: number; lng: number }>>,
): Array<{ name?: string; lat: number; lng: number }> {
  if (stations.length < 2) return stations;
  const polys = trackPolylines.filter((p) => p.length >= 2);
  if (!polys.length) return stations;
  const prepared = polys.map((poly) => {
    const cum = [0];
    for (let i = 1; i < poly.length; i++) {
      cum.push(cum[i - 1] + distanceKm([poly[i - 1].lat, poly[i - 1].lng], [poly[i].lat, poly[i].lng]) * 1000);
    }
    return { poly, cum };
  });
  const projectOnPoly = (entry: { poly: Array<{ lat: number; lng: number }>; cum: number[] }, pt: { lat: number; lng: number }) => {
    const { poly, cum } = entry;
    const cosLat = Math.cos((pt.lat * Math.PI) / 180);
    let bestDist = Infinity;
    let bestSeg = 0;
    let bestLat = poly[0].lat;
    let bestLng = poly[0].lng;
    let bestAlong = 0;
    for (let i = 0; i < poly.length - 1; i++) {
      const a = poly[i];
      const b = poly[i + 1];
      const dx = (b.lng - a.lng) * cosLat;
      const dy = b.lat - a.lat;
      const len2 = dx * dx + dy * dy;
      const t = len2 > 1e-12 ? Math.max(0, Math.min(1, ((pt.lng - a.lng) * cosLat * dx + (pt.lat - a.lat) * dy) / len2)) : 0;
      const plat = a.lat + (b.lat - a.lat) * t;
      const plng = a.lng + (b.lng - a.lng) * t;
      const dM = distanceKm([pt.lat, pt.lng], [plat, plng]) * 1000;
      if (dM < bestDist) {
        bestDist = dM;
        bestSeg = i;
        bestLat = plat;
        bestLng = plng;
        bestAlong = cum[i] + (cum[i + 1] - cum[i]) * t;
      }
    }
    return { distM: bestDist, seg: bestSeg, lat: bestLat, lng: bestLng, along: bestAlong };
  };
  const out: Array<{ name?: string; lat: number; lng: number }> = [];
  for (let s = 0; s < stations.length - 1; s++) {
    const A = stations[s];
    const B = stations[s + 1];
    const directM = distanceKm([A.lat, A.lng], [B.lat, B.lng]) * 1000;
    let bestHop: Array<{ name?: string; lat: number; lng: number }> | null = null;
    let bestScore = Infinity;
    for (const entry of prepared) {
      const pA = projectOnPoly(entry, A);
      if (pA.distM > 950) continue;
      const pB = projectOnPoly(entry, B);
      if (pB.distM > 950) continue;
      const sliceLen = Math.abs(pB.along - pA.along);
      if (sliceLen > Math.max(directM * 2.6 + 450, 1200)) continue;
      const score = pA.distM + pB.distM + sliceLen * 0.08;
      if (score < bestScore) {
        bestScore = score;
        const hop: Array<{ name?: string; lat: number; lng: number }> = [{ name: A.name, lat: pA.lat, lng: pA.lng }];
        if (pA.along <= pB.along) {
          for (let i = pA.seg + 1; i <= pB.seg; i++) hop.push({ lat: entry.poly[i].lat, lng: entry.poly[i].lng });
        } else {
          for (let i = pA.seg; i >= pB.seg + 1; i--) hop.push({ lat: entry.poly[i].lat, lng: entry.poly[i].lng });
        }
        hop.push({ name: B.name, lat: pB.lat, lng: pB.lng });
        bestHop = hop;
      }
    }
    const seg = bestHop ?? [A, B];
    if (!out.length) out.push(...seg);
    else out.push(...seg.slice(1));
  }
  return out.length >= 2 ? out : stations;
}

/** 레거시·단일 지하철 저장본을 iseohyun/transit 그래프로 자동 복원(노선별 분할 · 환승역 · 공식 노선색) */
export async function hydrateMoveSubway(
  fromPt: { lat?: number; lng?: number },
  toPt: { lat?: number; lng?: number },
  move: Move | null | undefined,
  cc: 'kr' | 'jp' | 'tw' | 'th' = 'kr',
): Promise<boolean> {
  if (!move?.info) return false;
  const info = move.info;
  let changed = false;
  const isSubMain = /지하철|도시철도|호선/.test(`${info.serviceKind || ''} ${move.by || ''} ${info.lineName || ''}`);
  const legs = info.subwayLegs ?? [];
  const needsMain = isSubMain && (!legs.length || legs.some((sl) => !sl.stations || sl.stations.length < 2 || !sl.lineId));
  if (needsMain) {
    const src = typeof info.board?.lat === 'number' ? info.board : fromPt;
    const dst = typeof info.alight?.lat === 'number' ? info.alight : toPt;
    const conn = await findSubwayConnection(src, dst, cc).catch(() => null);
    if (conn?.subwayLegs?.length) {
      info.subwayLegs = conn.subwayLegs.map((sl) => ({
        ...sl,
        color: resolveOfficialSubwayColor(sl.lineId, sl.lineName, sl.color),
      }));
      info.lineColor = info.subwayLegs[0].color || info.lineColor;
      changed = true;
    }
  }
  return changed;
}

export function inferSubwayMeta(
  text?: string,
  lineId?: string,
  region?: string,
  lat?: number,
  lng?: number,
): { region: string; lineId: string } {
  let reg = (region || '').trim();
  let lid = (lineId || '').trim();
  const s = text || '';
  if (!reg && lid.includes('-')) reg = lid.split('-')[0];
  if (!reg) {
    if (/부산|김해|동해선/.test(s)) reg = 'busan';
    else if (/대구|대경/.test(s)) reg = 'daegu';
    else if (/대전/.test(s)) reg = 'daejeon';
    else if (/광주/.test(s)) reg = 'gwangju';
    else if (/서울|수도권|인천|분당|신분당|공항철도|경의|경춘|경강|서해|GTX/i.test(s)) reg = 'seoul';
    else if (typeof lat === 'number' && typeof lng === 'number') {
      if (lat >= 34.85 && lat <= 35.55 && lng >= 128.7 && lng <= 129.45) reg = 'busan';
      else if (lat >= 36.9 && lat <= 38.0 && lng >= 126.4 && lng <= 127.6) reg = 'seoul';
      else if (lat >= 35.7 && lat <= 36.05 && lng >= 128.35 && lng <= 128.85) reg = 'daegu';
      else if (lat >= 36.2 && lat <= 36.5 && lng >= 127.25 && lng <= 127.55) reg = 'daejeon';
      else if (lat >= 35.05 && lat <= 35.25 && lng >= 126.75 && lng <= 127.0) reg = 'gwangju';
    }
  }
  if (!lid && reg) {
    const mNum = s.match(/(\d+)\s*호선/);
    if (mNum) lid = `${reg}-${mNum[1]}`;
    else if (reg === 'busan' && /김해/.test(s)) lid = 'busan-bgl';
    else if (reg === 'busan' && /동해/.test(s)) lid = 'busan-donghae';
  }
  return { region: reg, lineId: lid };
}

/**
 * 이동 정보(Move)를 이동 서랍 · 집중 지도 표시용 표준 행 목록(교통수단 · 출발/도착지 · 시간 · 정거장 수 · 좌표 · 환승 스탑)으로 전개한다.
 */
export function buildMoveSteps(
  fromPt: { name?: string; lat?: number; lng?: number } | null | undefined,
  toPt: { name?: string; lat?: number; lng?: number } | null | undefined,
  move: Move | null | undefined,
): TransitStep[] {
  const steps: TransitStep[] = [];
  if (!move) return steps;
  const info = move.info;
  let cursor = {
    name: fromPt?.name || '출발',
    lat: fromPt?.lat,
    lng: fromPt?.lng,
  };

  const addStep = (s: TransitStep) => {
    const fromName = s.fromName || cursor.name;
    const fromLat = typeof s.fromLat === 'number' ? s.fromLat : cursor.lat;
    const fromLng = typeof s.fromLng === 'number' ? s.fromLng : cursor.lng;
    const step: TransitStep = { ...s, fromName, fromLat, fromLng };
    if (!step.pts && typeof fromLat === 'number' && typeof fromLng === 'number' && typeof step.destLat === 'number' && typeof step.destLng === 'number') {
      step.pts = [
        { name: fromName, lat: fromLat, lng: fromLng },
        { name: step.destName, lat: step.destLat, lng: step.destLng },
      ];
    }
    steps.push(step);
    if (typeof step.destLat === 'number' && typeof step.destLng === 'number') {
      cursor = { name: step.destName || cursor.name, lat: step.destLat, lng: step.destLng };
    } else if (step.destName) {
      cursor = { ...cursor, name: step.destName };
    }
  };

  const pushWalk = (destName: string, distKm?: number, explicitMin?: number, destLat?: number, destLng?: number, force = false) => {
    const km = typeof distKm === 'number' && Number.isFinite(distKm) ? distKm : 0;
    if (!force && km < 0.04 && !explicitMin) return;
    if (!force && km > 0 && km < 0.04) return;
    const wMin = explicitMin || Math.max(1, Math.round(km * 14));
    const dTxt = km > 0 ? `(${formatDistCompact(km)})` : '';
    addStep({
      kind: 'walk',
      transport: '도보',
      destName: destName || '이동',
      timeText: `${formatMinutes(wMin)}${dTxt}`,
      min: wMin,
      color: '#64748b',
      destLat,
      destLng,
    });
  };

  const pushAccessSteps = (leg: TransitAccessLeg, fallbackDestName?: string, fallbackLat?: number, fallbackLng?: number): boolean => {
    const opt = selectedAccessOption(leg);
    if (!opt) return false;
    const destName = leg.toName || fallbackDestName || '도착지';
    const destLat = typeof leg.toLat === 'number' ? leg.toLat : fallbackLat;
    const destLng = typeof leg.toLng === 'number' ? leg.toLng : fallbackLng;
    const distKm = typeof opt.distanceKm === 'number' ? opt.distanceKm : leg.distanceKm;

    if (opt.mode === 'walk') {
      pushWalk(destName, distKm, opt.min, destLat, destLng, true);
      return true;
    }
    if (opt.mode === 'taxi') {
      const dTxt = distKm > 0 ? `(${formatDistCompact(distKm)})` : '';
      addStep({
        kind: 'taxi',
        transport: '택시',
        destName,
        timeText: `${formatMinutes(opt.min)}${dTxt}`,
        min: opt.min,
        color: '#d97706',
        destLat,
        destLng,
      });
      return true;
    }
    if (opt.mode === 'bus') {
      const wFromKm =
        typeof opt.walkFromKm === 'number'
          ? opt.walkFromKm
          : typeof leg.fromLat === 'number' && typeof leg.fromLng === 'number' && typeof opt.fromStop?.lat === 'number' && typeof opt.fromStop?.lng === 'number'
            ? distanceKm([leg.fromLat, leg.fromLng], [opt.fromStop.lat, opt.fromStop.lng])
            : 0;
      if (opt.fromStop?.name) {
        pushWalk(opt.fromStop.name, wFromKm, opt.walkFromMin, opt.fromStop.lat, opt.fromStop.lng, false);
      }
      const hw = typeof opt.headwayMin === 'number' ? opt.headwayMin : parseHeadwayMin(opt.headwayText);
      const busLabel = opt.vehicleLabel || '시내버스';
      const rideM = opt.rideMin || opt.min;
      const stopTxt = opt.stopsCount ? `(${opt.stopsCount}정거장)` : '';
      addStep({
        kind: 'bus',
        transport: hw ? `${busLabel} / ${hw}분` : busLabel,
        routeNo: opt.routeNo,
        routeStart: opt.routeStart,
        routeEnd: opt.routeEnd,
        fromName: opt.fromStop?.name,
        fromLat: opt.fromStop?.lat,
        fromLng: opt.fromStop?.lng,
        destName: opt.toStop?.name || destName,
        timeText: `${formatMinutes(rideM)}${stopTxt}`,
        min: rideM,
        stopsCount: opt.stopsCount,
        color: opt.lineColor || '#0284c7',
        destLat: opt.toStop?.lat ?? destLat,
        destLng: opt.toStop?.lng ?? destLng,
        pts: opt.ridePts && opt.ridePts.length >= 2 ? opt.ridePts : undefined,
        rideStops: opt.rideStops && opt.rideStops.length >= 2 ? opt.rideStops : undefined,
        fullRoutePts: opt.fullRoutePts && opt.fullRoutePts.length >= 2 ? opt.fullRoutePts : undefined,
        fullRouteStops: opt.fullRouteStops && opt.fullRouteStops.length >= 2 ? opt.fullRouteStops : undefined,
      });
      const wToKm =
        typeof opt.walkToKm === 'number'
          ? opt.walkToKm
          : typeof destLat === 'number' && typeof destLng === 'number' && typeof opt.toStop?.lat === 'number' && typeof opt.toStop?.lng === 'number'
            ? distanceKm([opt.toStop.lat, opt.toStop.lng], [destLat, destLng])
            : 0;
      if (opt.toStop?.name && cleanStopName(opt.toStop.name) !== cleanStopName(destName)) {
        pushWalk(destName, wToKm, opt.walkToMin, destLat, destLng, false);
      }
      return true;
    }
    if (opt.mode === 'subway') {
      const wFromKm =
        typeof opt.walkFromKm === 'number'
          ? opt.walkFromKm
          : typeof leg.fromLat === 'number' && typeof leg.fromLng === 'number' && typeof opt.fromStop?.lat === 'number' && typeof opt.fromStop?.lng === 'number'
            ? distanceKm([leg.fromLat, leg.fromLng], [opt.fromStop.lat, opt.fromStop.lng])
            : 0;
      if (opt.fromStop?.name) {
        pushWalk(opt.fromStop.name, wFromKm, opt.walkFromMin, opt.fromStop.lat, opt.fromStop.lng, false);
      }
      if (opt.subwayLegs?.length) {
        for (let li = 0; li < opt.subwayLegs.length; li++) {
          const sl = opt.subwayLegs[li];
          const meta = inferSubwayMeta(sl.lineName, sl.lineId, sl.region, sl.fromLat ?? leg.fromLat, sl.fromLng ?? leg.fromLng);
          if (li > 0) {
            const prevSl = opt.subwayLegs[li - 1];
            const prevMeta = inferSubwayMeta(prevSl.lineName, prevSl.lineId, prevSl.region, prevSl.toLat ?? sl.fromLat, prevSl.toLng ?? sl.fromLng);
            const xLat = typeof sl.fromLat === 'number' ? sl.fromLat : prevSl.toLat;
            const xLng = typeof sl.fromLng === 'number' ? sl.fromLng : prevSl.toLng;
            const xName = sl.fromName || prevSl.toName || '환승역';
            addStep({
              kind: 'transfer',
              transport: `환승 (${prevSl.lineName} → ${sl.lineName})`,
              fromLineId: prevMeta.lineId || prevSl.lineId,
              toLineId: meta.lineId || sl.lineId,
              fromLineName: prevSl.lineName,
              toLineName: sl.lineName,
              region: meta.region || prevMeta.region,
              fromName: xName,
              fromLat: xLat,
              fromLng: xLng,
              destName: xName,
              destLat: xLat,
              destLng: xLng,
              timeText: '환승 약 4분',
              min: 4,
              color: sl.color || prevSl.color || '#6366f1',
              pts: typeof xLat === 'number' && typeof xLng === 'number' ? [{ name: xName, lat: xLat, lng: xLng }, { name: xName, lat: xLat, lng: xLng }] : undefined,
            });
          }
          addStep({
            kind: 'subway',
            lineId: meta.lineId || sl.lineId,
            region: meta.region,
            transport: sl.headwayMin ? `${sl.lineName} / ${sl.headwayMin}분` : sl.lineName,
            fromName: sl.fromName,
            fromLat: sl.fromLat,
            fromLng: sl.fromLng,
            destName: sl.toName,
            timeText: `${formatMinutes(sl.rideMin)}(${sl.stopsCount}정거장)`,
            min: sl.rideMin,
            stopsCount: sl.stopsCount,
            color: sl.color || '#0052A4',
            destLat: sl.toLat,
            destLng: sl.toLng,
            pts: sl.stations && sl.stations.length >= 2 ? sl.stations : undefined,
          });
        }
      } else {
        const hw = parseHeadwayMin(opt.headwayText);
        const base = opt.vehicleLabel || opt.label || '지하철';
        const stopTxt = opt.stopsCount ? `(${opt.stopsCount}정거장)` : '';
        const meta = inferSubwayMeta(base, undefined, undefined, opt.fromStop?.lat ?? leg.fromLat, opt.fromStop?.lng ?? leg.fromLng);
        addStep({
          kind: 'subway',
          lineId: meta.lineId || undefined,
          region: meta.region || undefined,
          transport: hw ? `${base} / ${hw}분` : base,
          fromName: opt.fromStop?.name,
          fromLat: opt.fromStop?.lat,
          fromLng: opt.fromStop?.lng,
          destName: opt.toStop?.name || destName,
          timeText: `${formatMinutes(opt.rideMin || opt.min)}${stopTxt}`,
          min: opt.rideMin || opt.min,
          stopsCount: opt.stopsCount,
          color: opt.lineColor || '#0052A4',
          destLat: opt.toStop?.lat ?? destLat,
          destLng: opt.toStop?.lng ?? destLng,
        });
      }
      const wToKm =
        typeof opt.walkToKm === 'number'
          ? opt.walkToKm
          : typeof destLat === 'number' && typeof destLng === 'number' && typeof opt.toStop?.lat === 'number' && typeof opt.toStop?.lng === 'number'
            ? distanceKm([opt.toStop.lat, opt.toStop.lng], [destLat, destLng])
            : 0;
      if (opt.toStop?.name && cleanStopName(opt.toStop.name) !== cleanStopName(destName)) {
        pushWalk(destName, wToKm, opt.walkToMin, destLat, destLng, false);
      }
      return true;
    }
    return false;
  };

  if (!info) {
    const modeName =
      move.mode === 'walk'
        ? '도보'
        : move.mode === 'car'
          ? '자차'
          : move.mode === 'train'
            ? 'KTX · 기차'
            : move.mode === 'plane'
              ? '비행기'
              : move.mode === 'ship'
                ? '선박'
                : '이동';
    addStep({
      kind: move.mode || 'bus',
      transport: move.by || modeName,
      destName: toPt?.name || '도착지',
      timeText: move.min ? formatMinutes(move.min) : '',
      min: move.min || 0,
      color: move.mode === 'ship' ? '#0284c7' : move.mode === 'walk' ? '#475569' : '#2563eb',
      destLat: toPt?.lat,
      destLng: toPt?.lng,
    });
    return assignDistinctStepColors(steps);
  }

  if (move.mode === 'walk') {
    addStep({
      kind: 'walk',
      transport: info.vehicleLabel || move.by || '도보',
      destName: toPt?.name || info.alight?.name || '도착지',
      timeText: move.min ? formatMinutes(move.min) : info.durationText || '',
      min: move.min || info.mainMin || 0,
      color: info.lineColor || '#475569',
      destLat: toPt?.lat ?? info.alight?.lat,
      destLng: toPt?.lng ?? info.alight?.lng,
    });
    return assignDistinctStepColors(steps);
  }

  if (move.mode === 'ship') {
    addStep({
      kind: 'ship',
      transport: info.vehicleLabel || info.serviceKind || move.by || '배편',
      destName: toPt?.name || info.alight?.name || '도착지',
      timeText: move.min ? formatMinutes(move.min) : info.durationText || '',
      min: move.min || info.mainMin || 0,
      color: info.lineColor || '#0284c7',
      destLat: toPt?.lat ?? info.alight?.lat,
      destLng: toPt?.lng ?? info.alight?.lng,
    });
    return assignDistinctStepColors(steps);
  }

  if (move.mode === 'car') {
    const distKm =
      typeof fromPt?.lat === 'number' && typeof fromPt?.lng === 'number' && typeof toPt?.lat === 'number' && typeof toPt?.lng === 'number'
        ? distanceKm([fromPt.lat, fromPt.lng], [toPt.lat, toPt.lng]) * 1.25
        : 0;
    addStep({
      kind: 'car',
      transport: info.vehicleLabel || info.serviceKind || '자차',
      destName: toPt?.name || info.alight?.name || '도착지',
      timeText: `${formatMinutes(move.min || info.mainMin || 0)}${distKm > 0 ? `(${formatDistCompact(distKm)})` : ''}`,
      min: move.min || info.mainMin || 0,
      color: '#475569',
      destLat: toPt?.lat ?? info.alight?.lat,
      destLng: toPt?.lng ?? info.alight?.lng,
    });
    return assignDistinctStepColors(steps);
  }

  if (info.accessFrom) {
    pushAccessSteps(info.accessFrom, info.board?.name, info.board?.lat, info.board?.lng);
  } else if (info.board && typeof info.board.distanceKm === 'number' && info.board.distanceKm >= 0.04) {
    pushWalk(info.board.name, info.board.distanceKm, undefined, info.board.lat, info.board.lng, false);
  }

  if (info.railLegs?.length) {
    info.railLegs.forEach((rl, li) => {
      const prev = info.railLegs![li - 1];
      if (prev) {
        // 갈아타는 시간 = 다음 열차가 떠날 때까지(자정을 넘기면 하루를 더한다)
        const wait = ((parseTimeMin(rl.dep) ?? 0) - (parseTimeMin(prev.arr) ?? 0) + 1440) % 1440;
        addStep({
          kind: 'transfer',
          transport: '환승',
          fromName: prev.toName,
          fromLat: prev.toLat,
          fromLng: prev.toLng,
          destName: rl.fromName,
          destLat: rl.fromLat,
          destLng: rl.fromLng,
          timeText: formatMinutes(wait),
          min: Math.max(1, wait),
          color: '#64748b',
        });
      }
      addStep({
        kind: 'train',
        transport: railLegLabel(rl),
        fromName: rl.fromName,
        fromLat: rl.fromLat,
        fromLng: rl.fromLng,
        destName: rl.toName,
        destLat: rl.toLat,
        destLng: rl.toLng,
        timeText: `${rl.dep}→${rl.arr}`,
        min: rl.min,
        stopsCount: rl.stopsCount,
        color: rl.color || info.lineColor || '#0f766e',
        pts: rl.pts && rl.pts.length >= 2 ? rl.pts : undefined,
      });
    });
  } else if (info.subwayLegs?.length) {
    for (let li = 0; li < info.subwayLegs.length; li++) {
      const sl = info.subwayLegs[li];
      const meta = inferSubwayMeta(sl.lineName, sl.lineId, sl.region, sl.fromLat ?? fromPt?.lat, sl.fromLng ?? fromPt?.lng);
      if (li > 0) {
        const prevSl = info.subwayLegs[li - 1];
        const prevMeta = inferSubwayMeta(prevSl.lineName, prevSl.lineId, prevSl.region, prevSl.toLat ?? sl.fromLat, prevSl.toLng ?? sl.fromLng);
        const xLat = typeof sl.fromLat === 'number' ? sl.fromLat : prevSl.toLat;
        const xLng = typeof sl.fromLng === 'number' ? sl.fromLng : prevSl.toLng;
        const xName = sl.fromName || prevSl.toName || '환승역';
        addStep({
          kind: 'transfer',
          transport: `환승 (${prevSl.lineName} → ${sl.lineName})`,
          fromLineId: prevMeta.lineId || prevSl.lineId,
          toLineId: meta.lineId || sl.lineId,
          fromLineName: prevSl.lineName,
          toLineName: sl.lineName,
          fromColor: resolveOfficialSubwayColor(prevMeta.lineId || prevSl.lineId, prevSl.lineName, prevSl.color),
          toColor: resolveOfficialSubwayColor(meta.lineId || sl.lineId, sl.lineName, sl.color),
          region: meta.region || prevMeta.region,
          fromName: xName,
          fromLat: xLat,
          fromLng: xLng,
          destName: xName,
          destLat: xLat,
          destLng: xLng,
          timeText: '환승 약 4분',
          min: 4,
          color: resolveOfficialSubwayColor(meta.lineId || sl.lineId, sl.lineName, sl.color),
          pts: typeof xLat === 'number' && typeof xLng === 'number' ? [{ name: xName, lat: xLat, lng: xLng }, { name: xName, lat: xLat, lng: xLng }] : undefined,
        });
      }
      addStep({
        kind: 'subway',
        lineId: meta.lineId || sl.lineId,
        region: meta.region,
        transport: sl.headwayMin ? `${sl.lineName} / ${sl.headwayMin}분` : sl.lineName,
        fromName: sl.fromName,
        fromLat: sl.fromLat,
        fromLng: sl.fromLng,
        destName: sl.toName,
        timeText: `${formatMinutes(sl.rideMin)}(${sl.stopsCount}정거장)`,
        min: sl.rideMin,
        stopsCount: sl.stopsCount,
        color: resolveOfficialSubwayColor(meta.lineId || sl.lineId, sl.lineName, sl.color || info.lineColor),
        destLat: sl.toLat,
        destLng: sl.toLng,
        pts: sl.stations && sl.stations.length >= 2 ? sl.stations : undefined,
      });
    }
  } else {
    const hw = parseHeadwayMin(info.headwayText);
    const baseLabel = (info.vehicleLabel || info.serviceKind || move.by || '대중교통').trim();
    const transport = hw ? `${baseLabel} / ${hw}분` : baseLabel;
    const mainMin = info.mainMin || move.min || 0;
    const isLegacySubway = /지하철|도시철도|호선/.test(`${info.serviceKind || ''} ${move.by || ''} ${info.lineName || ''}`);
    let estStops: number | undefined = typeof info.stopsCount === 'number' ? info.stopsCount : undefined;
    let extraSuffix = estStops ? `(${estStops}정거장)` : '';
    if (
      !estStops &&
      !isLegacySubway &&
      move.mode === 'bus' &&
      /시내버스|광역버스/.test(info.serviceKind || '') &&
      typeof info.board?.lat === 'number' &&
      typeof info.board?.lng === 'number' &&
      typeof info.alight?.lat === 'number' &&
      typeof info.alight?.lng === 'number'
    ) {
      const km = distanceKm([info.board.lat, info.board.lng], [info.alight.lat, info.alight.lng]);
      if (km >= 0.3) {
        estStops = Math.max(1, Math.round(km / 0.65));
        extraSuffix = `(${estStops}정거장)`;
      }
    }
    const subMeta = isLegacySubway
      ? inferSubwayMeta(`${baseLabel} ${info.lineName || ''} ${move.by || ''}`, undefined, undefined, info.board?.lat ?? fromPt?.lat, info.board?.lng ?? fromPt?.lng)
      : null;
    addStep({
      kind: isLegacySubway ? 'subway' : move.mode === 'train' ? 'train' : move.mode === 'plane' ? 'plane' : 'bus',
      lineId: subMeta?.lineId || undefined,
      region: subMeta?.region || undefined,
      routeNo: info.routeNo,
      routeStart: info.routeStart,
      routeEnd: info.routeEnd,
      transport,
      fromName: info.board?.name,
      fromLat: info.board?.lat,
      fromLng: info.board?.lng,
      destName: info.alight?.name || toPt?.name || '도착지',
      timeText: mainMin ? `${formatMinutes(mainMin)}${extraSuffix}` : info.durationText || '',
      min: mainMin,
      stopsCount: estStops,
      color: info.lineColor || (isLegacySubway ? '#0052A4' : move.mode === 'train' ? '#0f766e' : move.mode === 'plane' ? '#7c3aed' : '#2563eb'),
      destLat: info.alight?.lat ?? toPt?.lat,
      destLng: info.alight?.lng ?? toPt?.lng,
      pts: info.ridePts && info.ridePts.length >= 2 ? info.ridePts : undefined,
      rideStops: info.rideStops && info.rideStops.length >= 2 ? info.rideStops : undefined,
      fullRoutePts: info.fullRoutePts && info.fullRoutePts.length >= 2 ? info.fullRoutePts : undefined,
      fullRouteStops: info.fullRouteStops && info.fullRouteStops.length >= 2 ? info.fullRouteStops : undefined,
    });
  }

  if (info.accessTo) {
    pushAccessSteps(info.accessTo, toPt?.name, toPt?.lat, toPt?.lng);
  } else if (info.alight && typeof info.alight.distanceKm === 'number' && info.alight.distanceKm >= 0.04) {
    pushWalk(toPt?.name || '도착지', info.alight.distanceKm, undefined, toPt?.lat, toPt?.lng, false);
  }

  return assignDistinctStepColors(steps);
}

/**
 * 출발지(from) → 도착지(to) 구간의 교통수단별 추천 경로 목록(연계 이동 · 정류장 위치 · 배차 간격 · 출발 시각표 포함)을 반환한다.
 */
function recommendShip(from: RouteEndpoint, to: RouteEndpoint, directKm: number): TransitRecommendation[] {
  const shipKm = Math.max(0.5, directKm * 1.12);
  const ferryMin = Math.max(10, Math.round((shipKm / 26) * 60 + 5));
  const tourMin = Math.max(12, Math.round((shipKm / 18) * 60 + 5));
  const board: TransitStopInfo = { name: from.name, lat: from.lat, lng: from.lng, accessNote: '승선지' };
  const alight: TransitStopInfo = { name: to.name, lat: to.lat, lng: to.lng, accessNote: '하선지' };
  const out: TransitRecommendation[] = [
    {
      id: 'ship-tour',
      mode: 'ship',
      title: `유람선 · 도선 (${shipKm.toFixed(1)}km)`,
      summary: `유람선 (${shipKm.toFixed(1)}km)`,
      detail: `${from.name} → ${to.name} · 해상 이동 예상 ${formatMinutes(tourMin)}`,
      min: tourMin,
      info: {
        serviceKind: '유람선 · 도선',
        lineName: `${from.name} → ${to.name}`,
        vehicleLabel: '유람선',
        lineColor: '#0284c7',
        mainMin: tourMin,
        board,
        alight,
        durationText: `예상 ${formatMinutes(tourMin)} (해상 ${shipKm.toFixed(1)}km)`,
        hasTimetable: false,
      },
    },
    {
      id: 'ship-ferry',
      mode: 'ship',
      title: `여객선 · 페리 (${shipKm.toFixed(1)}km)`,
      summary: `여객선 (${shipKm.toFixed(1)}km)`,
      detail: `${from.name} → ${to.name} · 해상 이동 예상 ${formatMinutes(ferryMin)}`,
      min: ferryMin,
      info: {
        serviceKind: '여객선 · 페리',
        lineName: `${from.name} → ${to.name}`,
        vehicleLabel: '여객선',
        lineColor: '#0369a1',
        mainMin: ferryMin,
        board,
        alight,
        durationText: `예상 ${formatMinutes(ferryMin)} (해상 ${shipKm.toFixed(1)}km)`,
        hasTimetable: false,
      },
    },
  ];
  if (shipKm >= 10) {
    const fastMin = Math.max(15, Math.round((shipKm / 45) * 60 + 8));
    out.push({
      id: 'ship-fast',
      mode: 'ship',
      title: `쾌속선 · 고속페리 (${shipKm.toFixed(1)}km)`,
      summary: `쾌속선 (${shipKm.toFixed(1)}km)`,
      detail: `${from.name} → ${to.name} · 고속선 예상 ${formatMinutes(fastMin)}`,
      min: fastMin,
      info: {
        serviceKind: '쾌속선',
        lineName: `${from.name} → ${to.name}`,
        vehicleLabel: '쾌속선',
        lineColor: '#0ea5e9',
        mainMin: fastMin,
        board,
        alight,
        durationText: `예상 ${formatMinutes(fastMin)} (해상 ${shipKm.toFixed(1)}km)`,
        hasTimetable: false,
      },
    });
  }
  return out;
}

async function recommendWalk(
  from: RouteEndpoint,
  to: RouteEndpoint,
  directKm: number,
  cc: 'kr' | 'jp' | 'tw' | 'th' | null,
): Promise<TransitRecommendation[]> {
  const osrmRoutes =
    hasCoords(from) && hasCoords(to)
      ? await fetchOsrmWalkingRoutes({ lat: from.lat, lng: from.lng }, { lat: to.lat, lng: to.lng })
      : null;
  const primary = osrmRoutes?.[0];
  const alt = osrmRoutes?.[1];
  const walkKm = primary ? primary.distanceKm : Math.max(0.1, directKm * 1.2);
  const walkMin = primary ? Math.max(1, primary.durationMin) : Math.max(2, Math.round((walkKm / 4.3) * 60));
  const distTxt = walkKm < 1 ? `${Math.round(walkKm * 1000)}m` : `${walkKm.toFixed(1)}km`;
  const routeUrl = cc === 'kr' ? kakaoRouteUrl(from, to) : googleTransitUrl(from, to);
  const board: TransitStopInfo = { name: from.name, lat: from.lat, lng: from.lng, accessNote: '출발지' };
  const alight: TransitStopInfo = { name: to.name, lat: to.lat, lng: to.lng, accessNote: '도착지' };
  const out: TransitRecommendation[] = [
    {
      id: 'walk-fast',
      mode: 'walk',
      title: `도보 추천 경로 (${distTxt})`,
      summary: `도보 (${distTxt})`,
      detail: `${from.name} → ${to.name} · 예상 ${formatMinutes(walkMin)}`,
      min: walkMin,
      info: {
        serviceKind: '도보 (최단 경로)',
        lineName: `${from.name} → ${to.name}`,
        vehicleLabel: '도보',
        lineColor: '#475569',
        mainMin: walkMin,
        board,
        alight,
        ...(primary?.pts ? { roadPts: primary.pts } : {}),
        durationText: `예상 ${formatMinutes(walkMin)} (${distTxt})`,
        hasTimetable: false,
        lookupUrl: routeUrl || undefined,
        lookupLabel: cc === 'kr' ? '카카오맵 도보 길찾기' : '구글 지도 도보 길찾기',
      },
    },
  ];
  if (alt) {
    const altDistTxt = alt.distanceKm < 1 ? `${Math.round(alt.distanceKm * 1000)}m` : `${alt.distanceKm.toFixed(1)}km`;
    const altMin = Math.max(1, alt.durationMin);
    out.push({
      id: 'walk-alt',
      mode: 'walk',
      title: `도보 대안 경로 (${altDistTxt})`,
      summary: `도보 · 대안 (${altDistTxt})`,
      detail: `${from.name} → ${to.name} · 예상 ${formatMinutes(altMin)}`,
      min: altMin,
      info: {
        serviceKind: '도보 (대안 경로)',
        lineName: `${from.name} → ${to.name}`,
        vehicleLabel: '도보',
        lineColor: '#64748b',
        mainMin: altMin,
        board,
        alight,
        roadPts: alt.pts,
        durationText: `예상 ${formatMinutes(altMin)} (${altDistTxt})`,
        hasTimetable: false,
        lookupUrl: routeUrl || undefined,
        lookupLabel: cc === 'kr' ? '카카오맵 도보 길찾기' : '구글 지도 도보 길찾기',
      },
    });
  }
  return out;
}

export async function recommendTransitRoutes(opts: {
  mode: TransitMode;
  from: RouteEndpoint;
  to: RouteEndpoint;
}): Promise<TransitRecommendation[]> {
  const { mode, from, to } = opts;
  const directKm = hasCoords(from) && hasCoords(to) ? distanceKm([from.lat, from.lng], [to.lat, to.lng]) : 10;
  const cc = hasCoords(from) ? transitCountryAt([from.lat, from.lng]) : 'kr';

  if (mode === 'walk') return recommendWalk(from, to, directKm, cc);
  if (mode === 'car') return recommendCar(from, to, directKm, cc);
  if (mode === 'bus') return recommendBus(from, to, directKm, cc);
  if (mode === 'train') return recommendTrain(from, to, directKm, cc);
  if (mode === 'ship') return recommendShip(from, to, directKm);
  return recommendPlane(from, to, directKm, cc);
}
