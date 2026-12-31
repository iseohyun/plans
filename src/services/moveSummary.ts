/**
 * 이동 하나의 요약: 걸리는 시간 · 정거장 수(갈아탄 것까지 더한 합계) · 비용(순수 함수, 시험: scripts/move-test.mjs).
 * 직접 적은 값(move.stops · move.cost)이 있으면 셈한 값보다 먼저다. 모르는 값은 짐작하지 않고 비운다.
 */
import type { Move, TransitAccessLeg, TransitAccessOption } from '../types/plan';
import { fareYen } from './japanFare';

/** 카카오 길찾기가 붙은 국내 시내버스에 요금이 없을 때 쓰는 어른 교통카드 어림값(transitRecommend.ts의 연계 버스와 같음) */
const KR_CITY_BUS = 1550;
/** 이 어림값을 써도 되는 노선(좌석 · 급행 · 공항버스는 요금이 달라 뺌) */
const CITY_BUS = /^(일반|시내|마을|간선|지선)/;

export interface StopLeg {
  label: string;
  stops: number;
}

const picked = (leg?: TransitAccessLeg): TransitAccessOption | undefined => leg?.options.find((o) => o.mode === leg.selectedMode);

function accessStops(leg?: TransitAccessLeg): StopLeg[] {
  const o = picked(leg);
  if (!o || o.mode === 'walk' || o.mode === 'taxi') return [];
  if (o.subwayLegs?.length) return o.subwayLegs.map((l) => ({ label: l.lineName, stops: l.stopsCount }));
  return o.stopsCount ? [{ label: o.vehicleLabel || o.label, stops: o.stopsCount }] : [];
}

/** 타는 것마다의 정거장 수. 하나라도 본선을 모르면 합계를 말할 수 없어 빈 목록 */
export function stopLegs(m: Move): StopLeg[] {
  const i = m.info;
  if (!i) return [];
  const main: StopLeg[] = i.railLegs?.length
    ? i.railLegs.map((l) => ({ label: l.name, stops: l.stopsCount }))
    : i.subwayLegs?.length
      ? i.subwayLegs.map((l) => ({ label: l.lineName, stops: l.stopsCount }))
      : i.stopsCount
        ? [{ label: i.vehicleLabel || i.lineName, stops: i.stopsCount }]
        : [];
  return main.length ? [...accessStops(i.accessFrom), ...main, ...accessStops(i.accessTo)] : [];
}

export function totalStops(m: Move): number | undefined {
  if (m.stops !== undefined) return m.stops;
  const legs = stopLegs(m);
  return legs.length ? legs.reduce((s, l) => s + l.stops, 0) : undefined;
}

export interface MoveCost {
  amount: number;
  currency: 'KRW' | 'JPY';
  /** 직접 적은 값이 아니라 셈한 값 */
  estimated: boolean;
}

/** 글에 적힌 원 단위 금액 가운데 가장 싼 것 */
function wonIn(text?: string): number | undefined {
  const all = [...(text ?? '').matchAll(/([\d,]+)\s*원/g)].map((x) => Number(x[1].replace(/,/g, ''))).filter((n) => n > 0);
  return all.length ? Math.min(...all) : undefined;
}

/** 어른 한 명의 비용. 시내버스 · 지하철끼리는 통합환승이라 더하지 않고 가장 비싼 것 하나, 시외버스 · 기차는 연계 요금을 더한다 */
export function moveCost(m: Move): MoveCost | null {
  if (m.cost !== undefined) return { amount: m.cost, currency: m.currency ?? 'KRW', estimated: false };
  const i = m.info;
  if (!i || m.mode === 'walk' || m.mode === 'car') return null;
  if (i.railLegs?.length || i.fare) {
    const yen = fareYen(i.fare);
    return yen === null ? null : { amount: yen, currency: 'JPY', estimated: i.fare?.manual === undefined };
  }
  const city = !!i.subwayLegs?.length || /도시철도|지하철|시내버스/.test(i.serviceKind) || (!!i.routeNo && CITY_BUS.test(i.serviceKind));
  const main = i.selectedDeparture?.fare ?? wonIn(i.fareText) ?? (city && !i.subwayLegs?.length && /kakao/.test(i.lookupUrl ?? '') ? KR_CITY_BUS : undefined);
  if (main === undefined) return null;
  const access = [picked(i.accessFrom), picked(i.accessTo)].filter((o): o is TransitAccessOption => !!o && o.mode !== 'walk');
  const fares = (taxi: boolean) => access.filter((o) => (o.mode === 'taxi') === taxi).map((o) => o.fare ?? 0);
  const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0);
  const ride = city ? Math.max(main, ...fares(false)) : main + sum(fares(false));
  return { amount: ride + sum(fares(true)), currency: 'KRW', estimated: true };
}

export function costText(m: Move): string {
  const c = moveCost(m);
  return c ? `${c.estimated ? '약 ' : ''}${c.amount.toLocaleString('en-US')}${c.currency === 'JPY' ? '엔' : '원'}` : '';
}

export const stopsText = (m: Move) => {
  const n = totalStops(m);
  return n === undefined ? '' : `${n}정거장`;
};

/** 정거장과 비용(걸리는 시간은 보이는 자리마다 모양이 달라 따로) */
export const rideFacts = (m: Move) => [stopsText(m), costText(m)].filter(Boolean).join(' · ');

/** 정거장 · 비용을 알려 줘야 하는 이동(대중교통). 모르면 모른다고 보인다 */
export const isPublicRide = (m: Move) => m.mode === 'bus' || m.mode === 'train';

/** 한 구간에 저장한 이동의 이름: 채택한 것이 Plan A, 나머지는 담은 차례로 B … Z */
export const movePlanLabel = (index: number) => `Plan ${String.fromCharCode(65 + index)}`;
