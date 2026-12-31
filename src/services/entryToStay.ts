import type { PlanEntry, Stay, StayVisit, Traveler } from '../types/plan';
import { partyOf } from './party';
import { distanceKm } from './nearStation';
import { isHomeName, keepVisits, neighborsOf, stayEntryId, stayOfId, visitsOf, withVisits, type StayPoints } from './stayOrder';

/**
 * 일정 상자의 분류에서 「숙박」을 고르면 숙박으로 바꾸기(순수 함수, 시험: scripts/entry-to-stay-test.mjs).
 */

const NO_POINTS: StayPoints = new Map();
/** 이만큼 안이면 같은 곳으로 보아 이동을 이어 쓴다 */
const SAME_KM = 0.5;

/** 이름이 숙소를 특정하지 않는가: 비었거나 「숙소」 · 「호텔 체크인」 같은 말뿐 */
const vague = (name: string) => !name.replace(/새 일정|숙박|숙소|호텔|펜션|체크 ?인|도착|휴식|에서|으로|로|[\s·,]/g, '');

/**
 * 채워 넣을 전에 쓴 숙소: 이름이 맞는 것 → 이름도 위치도 없으면 이 플랜에서 그 날짜에 가장 가까운 숙소 → 전에 쓴 숙소의 첫째.
 * 이미 위치를 적었는데 이름이 맞는 숙소가 없으면 적은 것을 쓰도록 undefined.
 * @param before 다른 플랜까지 모은 전에 쓴 숙소(즐겨찾기 · 최근 차례)
 */
export function pickKnownStay(input: { name: string; date: string; located: boolean }, stays: Stay[], before: Stay[]): Stay | undefined {
  const day = (d: string) => Date.parse(`${d}T00:00:00Z`) || 0;
  const near = [...stays].sort((a, b) => Math.abs(day(a.checkIn) - day(input.date)) - Math.abs(day(b.checkIn) - day(input.date)));
  const known = [...near, ...before];
  const name = input.name.trim();
  if (!vague(name)) {
    const hit = known.find((s) => s.name.trim() === name)
      ?? known.find((s) => s.name.trim().length > 1 && (name.includes(s.name.trim()) || (name.length > 1 && s.name.includes(name))))
      ?? (isHomeName(name) ? known.find((s) => isHomeName(s.name)) : undefined);
    if (hit) return hit;
    return undefined;
  }
  return input.located ? undefined : known[0];
}

/** 그 밤(date → 다음 날)에 이미 있는 숙박 */
export const stayOnNight = (stays: Stay[], date: string) => (date ? stays.find((s) => s.checkIn <= date && date < s.checkOut) : undefined);

/** 숙소에 한 번 더 들르기. 예약은 그대로 두고 들르는 때만 더한다 */
export const addVisit = (entries: PlanEntry[], stays: Stay[], stayId: string, visit: StayVisit, people?: Traveler[]): Stay[] =>
  stays.map((s, i) => (s.id === stayId ? withVisits(s, [...visitsOf(entries, stays, partyOf(entries, people, stays))[i], visit]) : s));

/** 일정을 빼고 숙박을 넣는다(이미 있는 숙박이면 그 일정의 때에 들르는 것으로). 오가던 이동은 같은 곳이면 숙박의 앞뒤로 옮기고, 아니면 지운다 */
export function entryToStay(entries: PlanEntry[], stays: Stay[], id: string, stay: Stay, people?: Traveler[]): { entries: PlanEntry[]; stays: Stay[] } {
  const self = entries.find((e) => e.id === id);
  if (!self) throw new Error('고칠 일정을 찾지 못했습니다. 다른 곳에서 지웠을 수 있습니다.');
  const rest = entries.filter((e) => e.id !== id);
  const kept = keepVisits(entries, rest, stays, people);
  const outStays = stays.some((s) => s.id === stay.id)
    ? addVisit(entries, kept, stay.id, { date: self.date, ...(self.time ? { time: self.time } : {}) }, people)
    : [...kept, stay];
  const has = (p: { lat?: number; lng?: number }): p is { lat: number; lng: number } => typeof p.lat === 'number' && typeof p.lng === 'number';
  const same = has(self) && has(stay) ? distanceKm([self.lat, self.lng], [stay.lat, stay.lng]) <= SAME_KM : !!self.address && self.address === stay.address;
  const here = stayEntryId(stay);
  const root = (x?: PlanEntry) => (x && stayOfId(outStays, x.id) ? stayEntryId(stayOfId(outStays, x.id)!) : x?.id);
  const was = (x?: PlanEntry) => (x?.id === id && same ? here : root(x));
  const [before, after] = [partyOf(entries, people, stays), partyOf(rest, people, outStays)];
  const came = same && !self.cancelled ? { by: self.move, from: neighborsOf(entries, stays, NO_POINTS, id, before).prev?.id } : undefined;
  return {
    stays: outStays,
    entries: rest.map((e) => {
      if (e.cancelled) return e;
      const a = neighborsOf(entries, stays, NO_POINTS, e.id, before);
      const b = neighborsOf(rest, outStays, NO_POINTS, e.id, after);
      const out = { ...e };
      if (out.move && was(a.prev) !== root(b.prev)) delete out.move;
      if (out.moveAfter && (was(a.next) !== root(b.next) || b.nextIsEntry)) delete out.moveAfter;
      for (const m of e.partyMoves ?? []) {
        const same = m.who.every((p) => was(neighborsOf(entries, stays, NO_POINTS, e.id, before, p).prev) === root(neighborsOf(rest, outStays, NO_POINTS, e.id, after, p).prev));
        if (!same) out.partyMoves = out.partyMoves?.filter((x) => x !== m);
      }
      if (!out.partyMoves?.length) delete out.partyMoves;
      // 이 일정으로 오던 이동은 앞 일정에서 숙소로 가는 이동이 된다
      if (came?.by && came.from === e.id && root(b.next) === here && !out.moveAfter) out.moveAfter = came.by;
      return out;
    }),
  };
}
