import { loadGeo, polygonsOf, PROVINCES_GEO, SEOUL_GU_GEO, type GeoFeature } from './geo';
import { SEOUL_GU } from '../constants/regions';
import type { Scope } from '../types/plan';

/**
 * 좌표로 국내 / 국외와 시도 · 서울 자치구를 정한다. 차례는 이렇다.
 * 1. 검색 결과가 알려 준 나라 코드가 kr이 아니면 국외.
 * 2. 검색 결과의 행정구역 이름(「제주특별자치도」, 「용산구」 …)이 있으면 그것으로 정한다.
 * 3. 경계 자료에 없는 먼 섬(ISLANDS)이면 그 섬의 시도.
 * 4. 경계 자료 안에서 점이 든 구역(점-다각형 판정).
 * 5. 해안선을 단순화한 자료라 바닷가 점이 구역 밖에 떨어지면 가장 가까운 구역. 단 나라 코드 없이(지도에서 직접 찍음)
 *    가장 가까운 경계에서 NEAR_DEG보다 멀면 국외로 본다.
 * 지도에서 찍은 좌표로 주소를 되묻지는 않는다(개인정보를 바깥 서버로 보내지 않기 위해).
 */
export interface RegionInfo {
  scope: Scope;
  regionCode?: string;
  sigunguCode?: string;
}

export interface LookupHints {
  /** 검색 결과의 나라 코드(ISO 두 글자, 소문자) */
  countryCode?: string;
  /** 검색 결과 주소를 이루는 이름들 */
  adminNames?: string[];
}

/** 약 25km. 이보다 멀리 바다에 찍힌 점은(나라 코드가 없으면) 국외로 본다. */
const NEAR_DEG = 0.25;

/**
 * 시도 전체 이름(옛 이름 포함) → 행정 코드.
 * 두 시도를 합친 이름(예: 2026년 7월 출범한 전남광주통합특별시)은 넣지 않는다. 이 앱의 지역(옛 17개 시도
 * 경계)으로는 하나를 고를 수 없으므로 경계 자료로 정한다.
 */
const PROVINCE_BY_NAME = new Map<string, string>([
  ['서울특별시', '11'], ['부산광역시', '21'], ['대구광역시', '22'], ['인천광역시', '23'], ['광주광역시', '24'],
  ['대전광역시', '25'], ['울산광역시', '26'], ['세종특별자치시', '29'], ['경기도', '31'], ['강원특별자치도', '32'],
  ['강원도', '32'], ['충청북도', '33'], ['충청남도', '34'], ['전북특별자치도', '35'], ['전라북도', '35'],
  ['전라남도', '36'], ['경상북도', '37'], ['경상남도', '38'], ['제주특별자치도', '39'], ['제주도', '39'],
]);
const GU_BY_NAME = new Map(SEOUL_GU.map(([code, name]) => [name, code]));

/** 경계 자료(단순화)에 없는 먼 섬. [서, 남, 동, 북] 경위도 범위 */
const ISLANDS: { name: string; code: string; bbox: [number, number, number, number] }[] = [
  { name: '독도', code: '37', bbox: [131.84, 37.22, 131.89, 37.26] },
  { name: '가거도', code: '36', bbox: [125.08, 34.03, 125.16, 34.10] },
  { name: '거문도', code: '36', bbox: [127.27, 33.99, 127.35, 34.06] },
  { name: '추자도', code: '39', bbox: [126.22, 33.90, 126.38, 34.00] },
];

function inRing(x: number, y: number, ring: number[][]) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function contains(f: GeoFeature, x: number, y: number) {
  const [x0, y0, x1, y1] = f.properties.bbox;
  if (x < x0 || x > x1 || y < y0 || y > y1) return false;
  return polygonsOf(f).some((poly) => inRing(x, y, poly[0]) && !poly.slice(1).some((hole) => inRing(x, y, hole)));
}

/** 점에서 구역 경계의 가장 가까운 꼭짓점까지 거리(도 단위, 경도는 위도에 맞춰 줄임) */
function distanceTo(f: GeoFeature, x: number, y: number) {
  const k = Math.cos((y * Math.PI) / 180);
  let best = Infinity;
  for (const poly of polygonsOf(f)) {
    for (const [px, py] of poly[0]) {
      const d = ((px - x) * k) ** 2 + (py - y) ** 2;
      if (d < best) best = d;
    }
  }
  return Math.sqrt(best);
}

function pick(features: GeoFeature[], x: number, y: number): { code: string; distance: number } | null {
  const hit = features.find((f) => contains(f, x, y));
  if (hit) return { code: hit.properties.kostatCode, distance: 0 };
  let best: { code: string; distance: number } | null = null;
  for (const f of features) {
    const d = distanceTo(f, x, y);
    if (!best || d < best.distance) best = { code: f.properties.kostatCode, distance: d };
  }
  return best;
}

async function withSeoulGu(regionCode: string, lat: number, lng: number, names: string[]): Promise<RegionInfo> {
  const info: RegionInfo = { scope: 'domestic', regionCode };
  if (regionCode !== '11') return info;
  const byName = names.map((n) => GU_BY_NAME.get(n)).find(Boolean);
  const gu = byName ? { code: byName } : pick(await loadGeo(SEOUL_GU_GEO), lng, lat);
  if (gu) info.sigunguCode = gu.code;
  return info;
}

export async function lookupRegion(lat: number, lng: number, hints: LookupHints = {}): Promise<RegionInfo> {
  const { countryCode } = hints;
  const names = hints.adminNames ?? [];
  if (countryCode && countryCode !== 'kr') return { scope: 'overseas' };

  const byName = names.map((n) => PROVINCE_BY_NAME.get(n)).find(Boolean);
  if (byName) return withSeoulGu(byName, lat, lng, names);

  const island = ISLANDS.find(({ bbox: [x0, y0, x1, y1] }) => lng >= x0 && lng <= x1 && lat >= y0 && lat <= y1);
  if (island) return { scope: 'domestic', regionCode: island.code };

  const province = pick(await loadGeo(PROVINCES_GEO), lng, lat);
  if (!province || (!countryCode && province.distance > NEAR_DEG)) return { scope: 'overseas' };
  return withSeoulGu(province.code, lat, lng, names);
}
