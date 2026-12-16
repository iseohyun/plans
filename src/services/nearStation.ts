/**
 * 가장 가까운 KTX · SRT 역 찾기(교통편 상자의 출발역 · 도착역 옆 버튼).
 * 기준 위치(현재 위치 · 일정 장소)에서 직선거리로 가까운 역을 고르고,
 * 맞은편 역(출발역을 찾으면 도착역, 도착역을 찾으면 출발역)까지 같은 노선으로 이어지는지 함께 알려 준다.
 * 같은 노선이어도 모든 열차가 서지는 않는다(편수는 시간표에서 확인). 실제 시간표는 보지 않는다.
 */
import { TRAIN_STATIONS, type StationLines } from '../constants/stations';
import { STATION_COORDS } from '../constants/stationCoords';

export interface NearStation {
  name: string;
  /** 직선거리(km) */
  km: number;
  /** 맞은편 역과 함께 있는 노선(예: 「KTX 경부선」). 맞은편 역이 없으면 빈 목록 */
  reach: string[];
}

/** 운영사별로 찾을 노선 묶음. KTX · SRT가 아닌 열차를 골랐거나 비어 있으면 둘 다 */
function groupsFor(carrier: string): { name: string; lines: StationLines }[] {
  const c = carrier.trim();
  if (c === 'SRT') return [{ name: 'SRT', lines: TRAIN_STATIONS.SRT }];
  if (c === 'KTX' || c === 'KTX-이음') return [{ name: 'KTX', lines: TRAIN_STATIONS.KTX }];
  return [{ name: 'KTX', lines: TRAIN_STATIONS.KTX }, { name: 'SRT', lines: TRAIN_STATIONS.SRT }];
}

/** 두 점 사이 직선거리(km) */
export function distanceKm(a: [number, number], b: [number, number]) {
  const R = 6371;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b[0] - a[0]);
  const dLng = rad(b[1] - a[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** 그 역과 맞은편 역이 함께 있는 노선 이름들 */
export function reachLines(station: string, other: string, carrier: string): string[] {
  if (!other || other === station) return [];
  const out: string[] = [];
  for (const g of groupsFor(carrier)) {
    for (const l of g.lines) {
      if (l.stations.includes(station) && l.stations.includes(other)) {
        const label = l.line.includes('KTX') ? l.line : `${g.name} ${l.line}`;
        if (!out.includes(label)) out.push(label);
      }
    }
  }
  return out;
}

/** 기준 위치에서 가까운 역 limit곳. other는 맞은편 역 이름(없으면 '') */
export function nearestStations(at: [number, number], carrier: string, other: string, limit = 5): NearStation[] {
  const names = new Set<string>();
  for (const g of groupsFor(carrier)) for (const l of g.lines) for (const s of l.stations) names.add(s);
  return [...names]
    .filter((n) => STATION_COORDS[n])
    .map((n) => ({ name: n, km: distanceKm(at, STATION_COORDS[n]), reach: reachLines(n, other, carrier) }))
    .sort((a, b) => a.km - b.km)
    .slice(0, limit);
}
