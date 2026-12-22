/**
 * 가장 가까운 KTX · SRT 역 찾기(교통편 상자의 출발역 · 도착역 옆 버튼).
 * 기준 위치(현재 위치 · 일정 장소)에서 직선거리로 가까운 역을 고르고,
 * 맞은편 역(출발역을 찾으면 도착역, 도착역을 찾으면 출발역)까지 같은 노선으로 이어지는지 함께 알려 준다.
 * 같은 노선이어도 모든 열차가 서지는 않는다(편수는 시간표에서 확인). 실제 시간표는 보지 않는다.
 */
import { TRAIN_STATIONS, type StationLines } from '../constants/stations';
import { STATION_COORDS } from '../constants/stationCoords';
import { loadRailStations, transitCountryAt } from './transit';

export interface NearStation {
  name: string;
  /** 화면 표시 이름(해외 역 등 한국어 · 현지어 병기가 필요할 때) */
  label?: string;
  /** 직선거리(km) */
  km: number;
  /** 맞은편 역과 함께 있는 노선(예: 「KTX 경부선」). 맞은편 역이 없으면 빈 목록 */
  reach: string[];
  /** 보조 설명(일반/ITX 등급 · 해외 고속철도 · 노선 등) */
  sub?: string;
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

/** 기준 위치에서 가까운 역 limit곳(내장 KTX · SRT 좌표 기반 동기 폴백). other는 맞은편 역 이름(없으면 '') */
export function nearestStations(at: [number, number], carrier: string, other: string, limit = 5): NearStation[] {
  const names = new Set<string>();
  for (const g of groupsFor(carrier)) for (const l of g.lines) for (const s of l.stations) names.add(s);
  return [...names]
    .filter((n) => STATION_COORDS[n])
    .map((n) => ({ name: n, km: distanceKm(at, STATION_COORDS[n]), reach: reachLines(n, other, carrier) }))
    .sort((a, b) => a.km - b.km)
    .slice(0, limit);
}

/**
 * transit 정적 DB를 결합한 가까운 철도역 찾기.
 * - 한국: OSM · TAGO 정밀 좌표로 내장 KTX · SRT 역 좌표를 보강하고, ITX · 무궁화호 선택 시 해당 등급 역까지 검색.
 * - 일본 · 대만 · 태국: 해외 철도역(신칸센 · THSR 등 고속철도 우선)을 거리순으로 반환.
 * - 오프라인/미캐시 시 한국은 내장 nearestStations로 자연스럽게 폴백.
 */
export async function nearestStationsWithTransit(
  at: [number, number],
  carrier: string,
  other: string,
  limit = 6,
): Promise<NearStation[]> {
  const cc = transitCountryAt(at);
  if (!cc) return nearestStations(at, carrier, other, limit);

  const list = await loadRailStations(cc);
  if (!list.length) return cc === 'kr' ? nearestStations(at, carrier, other, limit) : [];

  if (cc === 'kr') {
    const c = carrier.trim();
    const isHighSpeed = !c || c === 'KTX' || c === 'KTX-이음' || c === 'SRT';
    if (isHighSpeed) {
      const coordByName = new Map<string, [number, number]>();
      for (const s of list) {
        coordByName.set(s.name, [s.lat, s.lng]);
        if (s.altName) coordByName.set(s.altName, [s.lat, s.lng]);
      }
      const names = new Set<string>();
      for (const g of groupsFor(carrier)) for (const l of g.lines) for (const s of l.stations) names.add(s);
      return [...names]
        .map((n) => {
          const pt = coordByName.get(n) ?? STATION_COORDS[n];
          return pt ? { name: n, km: distanceKm(at, pt), reach: reachLines(n, other, carrier) } : null;
        })
        .filter((x): x is NearStation => x !== null)
        .sort((a, b) => a.km - b.km)
        .slice(0, limit);
    }
    const wantKey = c.startsWith('ITX') ? 'ITX' : c.startsWith('무궁화') ? 'general' : '';
    const filtered = wantKey ? list.filter((s) => s.types.some((t) => t.includes(wantKey) || t === c)) : list;
    const pool = filtered.length ? filtered : list;
    return pool
      .map((s) => ({
        name: s.name,
        km: distanceKm(at, [s.lat, s.lng]),
        reach: reachLines(s.name, other, carrier),
        sub: s.types.filter((t) => t !== 'general').join(' · ') || '일반열차',
      }))
      .sort((a, b) => a.km - b.km)
      .slice(0, limit);
  }

  // 일본(jp) · 대만(tw) · 태국(th): 고속철도역에 약간의 우선 가중치
  return list
    .map((s) => {
      const km = distanceKm(at, [s.lat, s.lng]);
      const hs = s.types.includes('highspeed');
      const value = s.nameKo || s.name;
      const label = s.nameKo && s.nameKo !== s.name ? `${s.nameKo} (${s.name})` : s.name;
      const subParts = [
        hs ? (cc === 'jp' ? '신칸센' : cc === 'tw' ? '고속철도' : '고속선') : '',
        ...(s.lines ?? []).slice(0, 2),
        !s.lines?.length && s.operator ? s.operator : '',
      ].filter(Boolean);
      return { item: { name: value, label, km, reach: [], sub: subParts.join(' · ') || undefined }, score: km - (hs ? 2.5 : 0) };
    })
    .sort((a, b) => a.score - b.score)
    .slice(0, limit)
    .map((x) => x.item);
}
