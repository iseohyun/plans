import { safeCacheStorage } from './geo';
import type { PrefetchMode } from './geo-store';
import { createTransitStore, type TransitStore, type TransitStoreOptions } from './transit-store';
import { distanceKm } from './nearStation';

/**
 * 정적 교통 자료 저장소(GitHub 공개 저장소 iseohyun/transit)의 GitHub Pages.
 * 전 세계 공항 · 국내/해외 철도역 · 열차 시간표 · 버스터미널 · 항공 정기편 · 시도별 주차장을
 * Cache Storage(transit-v1)에 해시 검증 후 저장해 오프라인에서도 쓴다.
 */
export const TRANSIT_BASE = 'https://iseohyun.github.io/transit/';

export interface GlobalAirport {
  iata: string;
  icao?: string;
  name: string;
  nameKo?: string;
  country: string;
  city?: string;
  type: 'large' | 'medium' | 'small';
  lat: number;
  lng: number;
}

export interface TransitRailStation {
  id: string;
  name: string;
  nameKo?: string;
  altName?: string;
  nameEn?: string;
  regionCode?: string;
  lat: number;
  lng: number;
  types: string[];
  lines?: string[];
  grades?: string[];
  operator?: string;
  nodeId?: string;
}

export interface TransitBusTerminal {
  id: string;
  name: string;
  nameKo?: string;
  nameEn?: string;
  type?: string;
  region?: string;
  regionCode?: string;
  cityName?: string;
  expressId?: string;
  intercityId?: string;
  lat: number | null;
  lng: number | null;
}

export interface RailCorridor {
  fromId: string;
  toId: string;
  from: string;
  to: string;
  grades: string[];
  wdCount: number;
  weCount: number;
  minMin: number;
  maxMin: number;
  minFare: number | null;
  maxFare: number | null;
  first: string;
  last: string;
}

/** [fromId, toId, no, grade, dep, arr, min, fare, day] */
export type RailTrainRow = [string, string, string, string, string, string, number, number | null, string];

export interface RailTimetablesDoc {
  corridors: RailCorridor[];
  trains: RailTrainRow[];
}

/** [no, airline, from, to, dep, arr, days, validFrom, validTo, terminal, scope, master?] */
export type AirFlightRow = [string, string, string, string, string, string, string, string, string, string, string, string?];

export interface AirSchedulesDoc {
  routes: Array<{ from: string; to: string; scope: string; airlines: string[]; weeklyCount: number; minFare?: number }>;
  flights: AirFlightRow[];
}

export interface NearPlace {
  /** 입력 칸에 채울 이름 */
  value: string;
  /** 화면 표시 이름 */
  label: string;
  /** 보조 설명(IATA 코드 · 국가 · 터미널 구분 등) */
  sub?: string;
  km: number;
}

const transitPrefetchHooks: {
  getMode: () => PrefetchMode;
  onChange: NonNullable<TransitStoreOptions['onChange']>;
} = {
  getMode: () => 'never',
  onChange: () => {},
};
export const connectTransitPrefetch = (hooks: Partial<typeof transitPrefetchHooks>) =>
  void Object.assign(transitPrefetchHooks, hooks);

let store: TransitStore | null = null;

export const makeTransitStore = (options: Partial<TransitStoreOptions> = {}): TransitStore =>
  createTransitStore({
    base: TRANSIT_BASE,
    getMode: () => transitPrefetchHooks.getMode(),
    onChange: (e) => transitPrefetchHooks.onChange(e),
    cachesImpl: safeCacheStorage(typeof caches === 'undefined' ? undefined : caches),
    ...options,
  });

/** 앱이 함께 쓰는 교통 자료 받는 곳(처음 쓸 때 만든다) */
export const transitStore = () => (store ??= makeTransitStore());

/** 전 세계 공항 목록(실패하면 빈 배열) */
export async function loadGlobalAirports(): Promise<GlobalAirport[]> {
  try {
    const doc = (await transitStore().airports()) as { airports?: GlobalAirport[] } | null;
    return doc?.airports ?? [];
  } catch {
    return [];
  }
}

/** 나라별 철도역 목록(준비 안 된 나라나 오프라인이면 빈 배열) */
export async function loadRailStations(cc = 'kr'): Promise<TransitRailStation[]> {
  try {
    const doc = (await transitStore().rail(cc, 'stations')) as { stations?: TransitRailStation[] } | null;
    return doc?.stations ?? [];
  } catch {
    return [];
  }
}

/** 한국 열차 시간표(주요 152개 구간 · 5,614편) */
export async function loadKrRailTimetables(): Promise<RailTimetablesDoc | null> {
  try {
    return ((await transitStore().rail('kr', 'timetables')) as RailTimetablesDoc | null) ?? null;
  } catch {
    return null;
  }
}

/** 나라별 버스터미널 목록 */
export async function loadBusTerminals(cc = 'kr'): Promise<TransitBusTerminal[]> {
  try {
    const doc = (await transitStore().bus(cc, 'terminals')) as { terminals?: TransitBusTerminal[] } | null;
    return doc?.terminals ?? [];
  } catch {
    return [];
  }
}

/** 전국 주차장 표준데이터의 한 곳 */
export interface KrParkingLot {
  id: string;
  name: string;
  div: 'public' | 'private';
  type: 'offstreet' | 'onstreet' | 'attached';
  fee: 'free' | 'paid' | 'mixed';
  lat: number | null;
  lng: number | null;
  addr?: string;
  spots?: number;
  hours?: { wd?: [string, string]; sat?: [string, string]; hol?: [string, string] };
  rate?: { baseMin?: number; baseWon?: number; addMin?: number; addWon?: number; dayWon?: number };
  phone?: string;
}

/** 그 자리가 들어가는 시도의 주차장. 받지 못하면 오류를 던진다(「없음」과 구별하려고) */
export async function loadKrParking([lat, lng]: [number, number]): Promise<KrParkingLot[]> {
  const idx = (await transitStore().parking('kr')) as { provinces?: { code: string; bbox: [number, number, number, number] }[] } | null;
  if (!idx?.provinces) throw new Error('주차장 목록을 받지 못했습니다');
  const pad = 0.03;
  const codes = idx.provinces.filter(({ bbox: [w, s, e, n] }) => lng >= w - pad && lng <= e + pad && lat >= s - pad && lat <= n + pad).map((p) => p.code);
  const docs = (await Promise.all(codes.map((c) => transitStore().parking('kr', c)))) as ({ lots?: KrParkingLot[] } | null)[];
  if (docs.some((d) => !d?.lots)) throw new Error('주차장 자료를 받지 못했습니다');
  return docs.flatMap((d) => d!.lots!);
}

/** 한국 국내 · 국제 정기 항공편 */
export async function loadKrAirSchedules(): Promise<AirSchedulesDoc | null> {
  try {
    return ((await transitStore().air('kr', 'schedules')) as AirSchedulesDoc | null) ?? null;
  } catch {
    return null;
  }
}

export interface TransitSubwayStation {
  /** 노선 id → 역 번호 */
  codes?: Record<string, string>;
  id: string;
  name: string;
  nameKo?: string;
  region?: string;
  regionCode?: string;
  lines: string[];
  transfer?: boolean;
  lat: number | null;
  lng: number | null;
}

export interface TransitSubwayLine {
  id: string;
  name: string;
  type?: string;
  shortName?: string;
  color?: string;
  stationOrder?: string[];
  segments?: Array<{ stationOrder?: string[] }>;
}

export interface TransitSubwayNetworkDoc {
  networks?: Array<{ id: string; name: string; lines: TransitSubwayLine[] }>;
  lines?: TransitSubwayLine[];
}

export interface TransitSubwaySchedulesDoc {
  lines?: Record<
    string,
    {
      edges?: Record<string, number>;
      stations?: Record<string, { wd?: Array<[string, string, string, number, number?]> }>;
    }
  >;
}

/** 나라별 도시철도 · 지하철 역 목록 */
export async function loadSubwayStations(cc = 'kr'): Promise<TransitSubwayStation[]> {
  try {
    const doc = (await transitStore().subway(cc, 'stations')) as { stations?: TransitSubwayStation[] } | null;
    return doc?.stations ?? [];
  } catch {
    return [];
  }
}

/** 나라별 도시철도 · 지하철 노선망 */
export async function loadSubwayNetworks(cc = 'kr'): Promise<TransitSubwayNetworkDoc | null> {
  try {
    return ((await transitStore().subway(cc, 'networks')) as TransitSubwayNetworkDoc | null) ?? null;
  } catch {
    return null;
  }
}

export interface TransitSubwayTrack {
  region?: string;
  lines?: string[];
  line?: string;
  type?: string;
  km?: number;
  coords: Array<[number, number]>;
}

/** 나라별 도시철도 · 지하철 실제 선로(tracks.json) */
export async function loadSubwayTracks(cc = 'kr'): Promise<TransitSubwayTrack[]> {
  try {
    const doc = (await transitStore().subway(cc, 'tracks')) as { tracks?: TransitSubwayTrack[] } | null;
    return doc?.tracks ?? [];
  } catch {
    return [];
  }
}

/** 한국 도시철도 역간 소요 시간 · 배차 간격 */
export async function loadKrSubwaySchedules(): Promise<TransitSubwaySchedulesDoc | null> {
  try {
    return ((await transitStore().subway('kr', 'schedules')) as TransitSubwaySchedulesDoc | null) ?? null;
  } catch {
    return null;
  }
}

/** 좌표가 어느 나라(준비된 국가)에 가까운지 대략 판정 */
export function transitCountryAt([lat, lng]: [number, number]): 'kr' | 'jp' | 'tw' | 'th' | null {
  // 네모난 한국 범위에는 규슈 · 쓰시마 · 야마구치 · 시마네가 함께 들어 있어, 대한해협을 따라 계단으로 자른다
  const southOfStrait =
    (lat < 34 && lng >= 128) || (lat < 34.85 && lng >= 129.1) || (lat < 35.7 && lng >= 130.5);
  if (!southOfStrait && lat >= 32.8 && lat <= 38.9 && lng >= 124.2 && lng <= 132.1) return 'kr';
  if (lat >= 24.0 && lat <= 46.0 && lng >= 122.5 && lng <= 146.5) return 'jp';
  if (lat >= 21.8 && lat <= 25.5 && lng >= 119.3 && lng <= 122.1) return 'tw';
  if (lat >= 5.5 && lat <= 20.6 && lng >= 97.3 && lng <= 105.7) return 'th';
  return null;
}

/** 기준 위치에서 가까운 공항 찾기(전 세계 5,275곳 대상) */
export async function nearestAirports(at: [number, number], limit = 6): Promise<NearPlace[]> {
  const list = await loadGlobalAirports();
  return list
    .map((a) => ({
      value: a.nameKo ? `${a.nameKo}(${a.iata})` : `${a.iata} ${a.name}`,
      label: a.nameKo ? `${a.nameKo} (${a.iata})` : `${a.name} (${a.iata})`,
      sub: [a.city, a.country.toUpperCase()].filter(Boolean).join(' · '),
      km: distanceKm(at, [a.lat, a.lng]),
    }))
    .sort((a, b) => a.km - b.km)
    .slice(0, limit);
}

const BUS_TYPE_LABEL: Record<string, string> = {
  combined: '종합',
  express: '고속',
  intercity: '시외',
  airport: '도심공항',
  local: '일반',
};

/** 기준 위치에서 가까운 고속 · 시외 버스터미널 찾기 */
export async function nearestBusTerminals(at: [number, number], limit = 6): Promise<NearPlace[]> {
  const cc = transitCountryAt(at) ?? 'kr';
  const list = await loadBusTerminals(cc);
  const scored = list
    .filter((t) => typeof t.lat === 'number' && typeof t.lng === 'number')
    // 한국은 고속 · 시외 · 종합 · 도심공항 우선, 반경 80km 내 일반 터미널도 포함
    .map((t) => {
      const km = distanceKm(at, [t.lat!, t.lng!]);
      const major = cc !== 'kr' || t.type !== 'local' || Boolean(t.expressId || t.intercityId);
      return { t, km, major };
    })
    .filter((x) => x.major || x.km <= 25)
    .sort((a, b) => (a.major === b.major ? a.km - b.km : a.km - b.km + (a.major ? -3 : 3)))
    .slice(0, limit);

  return scored.map(({ t, km }) => ({
    value: t.nameKo || t.name,
    label: t.nameKo && t.nameKo !== t.name ? `${t.nameKo} (${t.name})` : t.name,
    sub: [t.type ? BUS_TYPE_LABEL[t.type] : undefined, t.cityName || t.region].filter(Boolean).join(' · ') || undefined,
    km,
  }));
}

/** TAGO 열차 등급명 → plans 운영사 이름으로 정규화 */
export function normalizeTrainCarrier(grade: string): string {
  const g = grade.trim();
  if (/^KTX-이음/i.test(g)) return 'KTX-이음';
  if (/^KTX/i.test(g)) return 'KTX';
  if (/^SRT/i.test(g)) return 'SRT';
  if (/^ITX-새마을/i.test(g)) return 'ITX-새마을';
  if (/^ITX-청춘/i.test(g)) return 'ITX-청춘';
  if (/^ITX-마음/i.test(g)) return 'ITX-마음';
  if (/^무궁화/i.test(g)) return '무궁화호';
  return g;
}

export interface KrTrainMatch {
  no: string;
  grade: string;
  carrier: string;
  from: string;
  to: string;
  dep: string;
  arr: string;
  min: number;
  fare: number | null;
}

/** 열차 번호(예: "101", "KTX 101") 또는 출발 · 도착역으로 한국 정기 시간표에서 매칭 후보 찾기 */
export function matchKrTrain(
  doc: RailTimetablesDoc,
  stations: TransitRailStation[],
  { number, from, to }: { number?: string; from?: string; to?: string },
): KrTrainMatch[] {
  const cleanNo = String(number ?? '').replace(/[^0-9]/g, '').replace(/^0+/, '');
  const fq = (from ?? '').trim();
  const tq = (to ?? '').trim();
  if (!cleanNo && !fq && !tq) return [];

  const byId = new Map(stations.map((s) => [s.id, s]));
  const nameMatches = (st: TransitRailStation | undefined, q: string) => {
    if (!q) return true;
    if (!st) return false;
    return st.name === q || st.altName === q || st.name.startsWith(q);
  };
  const out: KrTrainMatch[] = [];
  const seen = new Set<string>();
  for (const row of doc.trains) {
    const [fromId, toId, rawNo, grade, dep, arr, min, fare] = row;
    const noNorm = rawNo.replace(/^0+/, '') || rawNo;
    if (cleanNo && noNorm !== cleanNo) continue;
    const fs = byId.get(fromId);
    const ts = byId.get(toId);
    if (!nameMatches(fs, fq) || !nameMatches(ts, tq)) continue;
    const key = `${noNorm}|${fromId}|${toId}|${dep}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      no: noNorm,
      grade,
      carrier: normalizeTrainCarrier(grade),
      from: fs?.name ?? fromId,
      to: ts?.name ?? toId,
      dep,
      arr,
      min,
      fare,
    });
    if (out.length >= 12) break;
  }
  return out;
}

/** 공항 입력 문자열(예: "인천국제공항(ICN)", "NRT")에서 3글자 IATA 코드 꺼내기 */
export function extractIata(text: string): string {
  const t = text.trim().toUpperCase();
  const paren = t.match(/\(([A-Z]{3})\)/);
  if (paren) return paren[1];
  const bare = t.match(/^(?:[A-Z]{3})(?=\s|$)/);
  return bare ? bare[0] : '';
}

export interface KrFlightMatch {
  no: string;
  airline: string;
  from: string;
  to: string;
  dep: string;
  arr: string;
  terminal: string;
  days: string;
}

/** 편명(예: "KE703", "OZ1035") 또는 출도착 공항 IATA로 한국 국내 · 국제 정기 항공편 찾기 */
export function matchKrFlight(
  doc: AirSchedulesDoc,
  { number, from, to }: { number?: string; from?: string; to?: string },
): KrFlightMatch[] {
  const q = String(number ?? '').replace(/\s+/g, '').toUpperCase();
  const fIata = extractIata(from ?? '');
  const tIata = extractIata(to ?? '');
  if (q.length < 3 && !fIata && !tIata) return [];

  const out: KrFlightMatch[] = [];
  const seen = new Set<string>();
  for (const row of doc.flights) {
    const [no, airline, rFrom, rTo, dep, arr, days, , , terminal] = row;
    if (q.length >= 3 && no.toUpperCase() !== q) continue;
    if (fIata && rFrom !== fIata) continue;
    if (tIata && rTo !== tIata) continue;
    const key = `${no}|${rFrom}|${rTo}|${dep}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ no, airline, from: rFrom, to: rTo, dep, arr, terminal, days });
    if (out.length >= 10) break;
  }
  return out;
}

/** IATA 코드를 입력 칸 표시 이름(예: 인천국제공항(ICN))으로 */
export function formatAirportByIata(iata: string, airports: GlobalAirport[]): string {
  const a = airports.find((x) => x.iata === iata);
  if (!a) return iata;
  return a.nameKo ? `${a.nameKo}(${a.iata})` : `${a.iata} ${a.name}`;
}
