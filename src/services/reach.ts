import { useEffect, useRef, useState } from 'react';
import { type ParkingInfo } from '../types/plan';
import { distanceText, type Here } from './here';
import { distanceKm } from './nearStation';
import { nearParking, walkMinOf } from './parking';
import { loadKrParking, transitCountryAt } from './transit';
import { recommendTransitRoutes } from './transitRecommend';

export type TravelBy = 'car' | 'transit';

export interface ReachTarget {
  lat: number;
  lng: number;
  name: string;
  parking?: ParkingInfo;
}

/** 현재 위치에서 후보까지: short는 타임라인의 한 칸, long은 대안 검토 · 후보 상세 */
export interface Reach {
  short: string;
  long: string;
}

/** 공공데이터에서 찾은 주차장은 내려서 이만큼(분) 안에 걸어갈 수 있을 때만 추천한다 */
const LOT_WALK_MAX = 10;
const minText = (n: number) => (n < 60 ? `${n}분` : `${Math.floor(n / 60)}시간${n % 60 ? ` ${n % 60}분` : ''}`);
/** 이보다 가까우면 대중교통 대신 걷는 시간 */
const WALK_KM = 1.2;
export const reachKey = (p: { lat: number; lng: number }) => `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`;

/** 자가용: 추천 주차장(적어 둔 첫 곳 → 국내 공공데이터에서 가장 가까운 곳)까지의 직선 거리 */
export async function reachByCar(here: Here, to: ReachTarget): Promise<Reach> {
  const direct = distanceText(here, to)!;
  if (to.parking?.onsite) return { short: direct, long: `주차공간 있음 · 직선 ${direct}` };
  let lot = to.parking?.lots?.find((l) => typeof l.lat === 'number' && typeof l.lng === 'number');
  let miss = '가까운 주차장 모름';
  if (!lot && transitCountryAt([to.lat, to.lng]) === 'kr') {
    try {
      lot = nearParking(to, await loadKrParking([to.lat, to.lng])).find((l) => (l.walkMin ?? 99) <= LOT_WALK_MAX);
    } catch {
      miss = '주차장 자료를 받지 못함';
    }
  }
  if (!lot) return { short: direct, long: `목적지까지 직선 ${direct} · ${miss}` };
  const km = distanceText(here, lot)!;
  const walk = lot.walkMin ?? walkMinOf(distanceKm([lot.lat!, lot.lng!], [to.lat, to.lng]));
  return { short: `주차 ${km}`, long: `주차장까지 직선 ${km} · ${lot.name}(내려서 걷기 ${walk}분)` };
}

const transitMemo = new Map<string, Promise<Reach>>();

/**
 * 대중교통: 앱이 가진 노선 · 정류장 자료로 어림한 시간(기다리는 시간은 모름).
 * 국내만 노선을 찾는다. 일본의 길찾기는 바깥 서버로 좌표를 보내므로 현재 위치로는 부르지 않는다.
 */
export function reachByTransit(here: Here, to: ReachTarget): Promise<Reach> {
  // 조금 움직인 것으로 다시 찾지 않게 약 500m 칸으로 묶는다
  const cell = (n: number) => Math.round(n * 200) / 200;
  const key = `${cell(here.lat)},${cell(here.lng)}>${reachKey(to)}`;
  let p = transitMemo.get(key);
  if (!p) {
    p = findTransit(here, to);
    p.catch(() => transitMemo.delete(key));
    transitMemo.set(key, p);
  }
  return p;
}

async function findTransit(here: Here, to: ReachTarget): Promise<Reach> {
  const km = distanceKm([here.lat, here.lng], [to.lat, to.lng]);
  const text = (min: number, how: string): Reach => ({ short: `약 ${minText(min)}`, long: `대중교통 약 ${minText(min)} · ${how}` });
  if (transitCountryAt([here.lat, here.lng]) === 'kr' && transitCountryAt([to.lat, to.lng]) === 'kr') {
    const list = await recommendTransitRoutes({ mode: 'bus', from: { name: '현재 위치', lat: here.lat, lng: here.lng }, to });
    // 탈 노선을 실제로 찾은 것만 이름을 적는다. 나머지는 거리로 셈한 시간이다
    const best = list.filter((r) => r.id === 'bus-subway' || r.id.startsWith('bus-ic-') || r.info.routeNo).sort((a, b) => a.min - b.min)[0];
    if (best) return text(best.min, best.summary);
  }
  return text(Math.max(12, Math.round(((km * 1.32) / (km > 30 ? 38 : 24)) * 60 + 10)), '노선을 찾지 못해 거리로 어림');
}

export async function reachOf(here: Here, by: TravelBy, to: ReachTarget): Promise<Reach> {
  const km = distanceKm([here.lat, here.lng], [to.lat, to.lng]);
  if (by === 'transit' && km <= WALK_KM) {
    const min = walkMinOf(km);
    return { short: `도보 ${min}분`, long: `걸어서 약 ${min}분` };
  }
  return by === 'car' ? reachByCar(here, to) : reachByTransit(here, to);
}

/** 보이는 후보들의 안내. targets의 차례대로 하나씩 찾아 되는 대로 채운다(열쇠: reachKey) */
export function useReach(here: Here | null, by: TravelBy, targets: ReachTarget[]): Map<string, Reach> {
  const [found, setFound] = useState<{ by: TravelBy; map: Map<string, Reach> }>(() => ({ by, map: new Map() }));
  const targetsRef = useRef(targets);
  targetsRef.current = targets;
  const key = targets.map((t) => `${reachKey(t)}${JSON.stringify(t.parking ?? 0)}`).join('|');
  useEffect(() => {
    if (!here) {
      setFound({ by, map: new Map() });
      return;
    }
    let live = true;
    void (async () => {
      for (const t of targetsRef.current) {
        if (!live) return;
        const r = await reachOf(here, by, t).catch((err): Reach => {
          console.warn('[plans] 후보까지의 길을 찾지 못함', err);
          const d = distanceText(here, t)!;
          return { short: d, long: `직선 ${d}` };
        });
        if (!live) return;
        setFound((f) => ({ by, map: new Map(f.by === by ? f.map : []).set(reachKey(t), r) }));
      }
    })();
    return () => {
      live = false;
    };
  }, [here, by, key]);
  return found.by === by ? found.map : NONE;
}
const NONE: Map<string, Reach> = new Map();
