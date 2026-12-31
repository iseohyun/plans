import type { PlanEntry, Stay } from '../types/plan';
import { inSplitAt, isMergeMark, isSplitMark } from '../components/branches';
import { neighborsOf, withStays, isStayId, type StayPoints } from './stayOrder';

/**
 * 길게 눌러 잡은 일정을 끌어서 다른 자리로(순수 함수, 시험: scripts/entry-drag-test.mjs).
 * 일정의 차례는 날짜 · 시각으로 정해지므로, 놓은 자리에 맞는 날짜 · 시각을 넣는다.
 */

/** 놓은 자리: 그날의 after 줄(일정 · 숙소) 바로 다음. null이면 그날의 맨 앞 */
export interface DropSlot {
  date: string;
  after: string | null;
}

const NO_POINTS: StayPoints = new Map();
const LAST = 23 * 60 + 59;
const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

/** 끌어서 옮길 수 있는가. 교통편은 예약한 시각이 있고, 분리 · 합체 표시는 옮기면 다른 일정의 갈래까지 바뀐다 */
export const canDrag = (e: PlanEntry) => !isStayId(e.id) && !e.transport && !isSplitMark(e) && !isMergeMark(e);

/** 놓은 자리의 날짜 · 시각. 제자리면 null */
export function dropTime(entries: PlanEntry[], stays: Stay[], id: string, slot: DropSlot): { date: string; time: string } | null {
  const self = entries.find((e) => e.id === id);
  if (!self) return null;
  const list = withStays(entries, stays, NO_POINTS);
  const day = list.filter((e) => e.date === slot.date && e.id !== id);
  const at = slot.after ? day.findIndex((e) => e.id === slot.after) + 1 : 0;
  // 시각 없는 숙소는 늘 그날의 끝에 있으므로 그 뒤에 놓아도 숙소 앞이다
  const floating = (e?: PlanEntry) => !!e && isStayId(e.id) && !e.time;
  let i = at;
  while (i > 0 && floating(day[i - 1])) i--;
  if (self.date === slot.date) {
    let was = list.filter((e) => e.date === slot.date).findIndex((e) => e.id === id);
    while (was > 0 && floating(day[was - 1])) was--;
    if (was === i) return null;
  }
  const prev = day[i - 1];
  const next = day.slice(i).find((e) => !floating(e));
  // 시각 없는 일정은 그날의 맨 앞에 모인다. 그 사이에 놓으면 시각을 비운다
  if (next && !next.time) return { date: slot.date, time: '' };
  const hi = next?.time ? toMin(next.time) : undefined;
  if (!prev?.time) {
    const own = self.time ? toMin(self.time) : undefined;
    if (hi === undefined) return { date: slot.date, time: self.time ?? '' };
    if (own !== undefined && own < hi) return { date: slot.date, time: self.time! };
    return { date: slot.date, time: hhmm(hi >= 60 ? hi - 60 : Math.floor(hi / 2)) };
  }
  const from = toMin(prev.time);
  const arrive = prev.transport?.arriveTime && (prev.transport.arriveDate ?? prev.date) === prev.date ? prev.transport.arriveTime : undefined;
  const end = Math.max(from, toMin(arrive ?? prev.end ?? prev.time));
  // 날짜만 옮긴 것이면 적어 둔 시각을 지킨다
  if (self.time && toMin(self.time) >= end && toMin(self.time) > from && (hi === undefined || toMin(self.time) < hi)) return { date: slot.date, time: self.time };
  const want = Math.min(end > from ? end : from + 60, LAST);
  if (hi === undefined || want < hi) return { date: slot.date, time: hhmm(want) };
  const mid = Math.floor((from + hi) / 2);
  const round = mid - (mid % 5);
  return { date: slot.date, time: hhmm(round > from ? round : mid) };
}

/**
 * 옮긴 일정들. 제자리거나 옮길 수 없으면 받은 것을 그대로 돌려준다.
 * 끝 시각은 길이를 지켜 함께 옮기고, 앞뒤가 바뀌어 맞지 않게 된 이동만 지운다.
 */
export function dragEntry(entries: PlanEntry[], stays: Stay[], id: string, slot: DropSlot): PlanEntry[] {
  const self = entries.find((e) => e.id === id);
  const to = self && canDrag(self) ? dropTime(entries, stays, id, slot) : null;
  if (!self || !to) return entries;
  const moved: PlanEntry = { ...self, date: to.date };
  if (to.time) moved.time = to.time;
  else delete moved.time;
  if (self.end) {
    if (self.time && to.time) moved.end = hhmm((((toMin(self.end) - toMin(self.time) + toMin(to.time)) % 1440) + 1440) % 1440);
    else delete moved.end;
  }
  if (self.details?.visitDate === self.date) moved.details = { ...self.details, visitDate: to.date };
  if (moved.branch && !inSplitAt(entries, to.date, to.time, id)) delete moved.branch;

  // 시각이 같으면 넣은 차례를 따르므로 놓은 자리에 끼운다
  const rest = entries.filter((e) => e.id !== id);
  const day = withStays(entries, stays, NO_POINTS).filter((e) => e.date === slot.date && e.id !== id);
  const at = slot.after ? day.findIndex((e) => e.id === slot.after) + 1 : 0;
  const before = day.slice(at).find((e) => !isStayId(e.id));
  const k = before ? rest.findIndex((e) => e.id === before.id) : rest.findIndex((e) => e.date > slot.date);
  rest.splice(k < 0 ? rest.length : k, 0, moved);

  return rest.map((e) => {
    if (e.cancelled || (!e.move && !e.moveAfter)) return e;
    const a = neighborsOf(entries, stays, NO_POINTS, e.id);
    const b = neighborsOf(rest, stays, NO_POINTS, e.id);
    const out = { ...e };
    if (a.prev?.id !== b.prev?.id) delete out.move;
    // 다음이 같은 날 일정이 되면 그 이동은 다음 일정의 move가 맡는다
    if (a.next?.id !== b.next?.id || a.nextIsEntry !== b.nextIsEntry) delete out.moveAfter;
    return !!out.move === !!e.move && !!out.moveAfter === !!e.moveAfter ? e : out;
  });
}
