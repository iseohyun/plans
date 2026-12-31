import { MAX_PARKING_LOTS, type ParkingLot } from '../types/plan';
import { distanceKm } from './nearStation';
import type { KrParkingLot } from './transit';

/** 걸어갈 만한 거리 안에서 찾고, 없으면 조금 넓힌다 */
const NEAR_KM = [0.6, 1.5];
const SUGGEST_MAX = 8;
/** 직선거리에 길 돌아가는 몫(1.3배)과 시속 4.5km */
export const walkMinOf = (km: number) => Math.max(1, Math.round((km * 1.3 * 60) / 4.5));

const won = (n: number) => `${n.toLocaleString()}원`;

/** 요금 글. 요금표가 없으면 유료 · 무료만 */
export function feeText(l: Pick<KrParkingLot, 'fee' | 'rate'>): string {
  if (l.fee === 'free') return '무료';
  const r = l.rate;
  const parts = [
    r?.baseMin && r.baseWon !== undefined ? `처음 ${r.baseMin}분 ${r.baseWon ? won(r.baseWon) : '무료'}` : '',
    r?.addMin && r.addWon ? `${r.addMin}분마다 ${won(r.addWon)}` : '',
  ].filter(Boolean);
  const kind = l.fee === 'mixed' ? '일부 무료' : '유료';
  return parts.length ? `${kind} · ${parts.join(' · ')}` : kind;
}

function hoursText(h: KrParkingLot['hours']): string | undefined {
  const wd = h?.wd;
  if (!wd) return undefined;
  return wd[0] === '00:00' && (wd[1] === '23:59' || wd[1] === '24:00') ? '24시간' : `평일 ${wd[0]}~${wd[1]}`;
}

/** 행선지에서 가까운 주차장(가까운 차례). 좌표가 없는 곳은 뺀다 */
export function nearParking(at: { lat: number; lng: number }, lots: KrParkingLot[]): ParkingLot[] {
  const ranked = lots
    .flatMap((l) => (typeof l.lat === 'number' && typeof l.lng === 'number' ? [{ l, km: distanceKm([at.lat, at.lng], [l.lat, l.lng]) }] : []))
    .sort((a, b) => a.km - b.km);
  const within = NEAR_KM.map((km) => ranked.filter((x) => x.km <= km)).find((x) => x.length) ?? [];
  // 같은 곳이 두 번 실린 자료가 있다
  const seen = new Set<string>();
  const picked = within.filter(({ l }) => {
    const key = `${l.name}|${l.lat!.toFixed(4)}|${l.lng!.toFixed(4)}`;
    return !seen.has(key) && !!seen.add(key);
  });
  return picked.slice(0, SUGGEST_MAX).map(({ l, km }) => ({
    name: l.name,
    lat: l.lat!,
    lng: l.lng!,
    ...(l.addr ? { address: l.addr } : {}),
    fee: feeText(l),
    ...(l.spots ? { spots: l.spots } : {}),
    ...(hoursText(l.hours) ? { hours: hoursText(l.hours) } : {}),
    walkMin: walkMinOf(km),
  }));
}

/** 0 → A … 25 → Z */
export const lotLetter = (i: number) => String.fromCharCode(65 + Math.min(i, MAX_PARKING_LOTS - 1));
