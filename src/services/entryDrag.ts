import type { PlanEntry, Stay, Traveler } from '../types/plan';
import { partyOf, type Party } from './party';
import { inSplitAt, isMergeMark, isSplitMark } from '../components/branches';
import { isStayId, keepVisits, refitMoves, stayOfId, visitIndex, visitsOf, withStays, withVisits, type StayPoints } from './stayOrder';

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

/** 끌어서 옮길 수 있는가. 숙소도 일정과 같다. 교통편은 예약한 시각이 있고, 분리 · 합체 표시는 옮기면 다른 일정의 갈래까지 바뀐다 */
export const canDrag = (e: PlanEntry) => !e.transport && !isSplitMark(e) && !isMergeMark(e);

/** 시각을 정하지 않아 그날의 끝에 둔 숙소 */
const floating = (e?: PlanEntry) => !!e && isStayId(e.id) && !e.time;
const endOf = (e: PlanEntry) => {
  const arrive = e.transport?.arriveTime && (e.transport.arriveDate ?? e.date) === e.date ? e.transport.arriveTime : undefined;
  return Math.max(toMin(e.time!), toMin(arrive ?? e.end ?? e.time!));
};
/** 앞 줄이 끝나는 때. 끝을 모르면 한 시간 뒤 */
const afterOf = (e: PlanEntry, max = LAST) => Math.min(endOf(e) > toMin(e.time!) ? endOf(e) : toMin(e.time!) + 60, max);

/** 이 줄까지의 시각 없는 숙소에 시각을 정한다(그 뒤에 무엇을 놓으려고) */
export function pinStays(rows: PlanEntry[]): { id: string; time: string }[] {
  const out: { id: string; time: string }[] = [];
  let prev: PlanEntry | undefined;
  for (const r of rows) {
    if (floating(r)) {
      const time = prev?.time ? hhmm(afterOf(prev, LAST - 1)) : '18:00';
      out.push({ id: r.id, time });
      prev = { ...r, time };
    } else prev = r;
  }
  return out;
}

/** 놓은 자리의 날짜 · 시각. 제자리면 null. pins: 그 앞에 있던 시각 없는 숙소에 정한 시각 */
export function dropTime(entries: PlanEntry[], stays: Stay[], id: string, slot: DropSlot, party: Party | null = null): { date: string; time: string; pins?: { id: string; time: string }[] } | null {
  const list = withStays(entries, stays, NO_POINTS, entries, party);
  const self = list.find((e) => e.id === id);
  if (!self) return null;
  const stay = isStayId(id);
  const day = list.filter((e) => e.date === slot.date && e.id !== id);
  let i = slot.after ? day.findIndex((e) => e.id === slot.after) + 1 : 0;
  // 시각 없는 일정은 그날의 맨 앞에 모이므로 숙소는 그 뒤로
  while (stay && day[i] && !day[i].time && !floating(day[i])) i++;
  if (self.date === slot.date && list.filter((e) => e.date === slot.date).findIndex((e) => e.id === id) === i) return null;
  const pins = pinStays(day.slice(0, i));
  const done = (time: string) => ({ date: slot.date, time, ...(pins.length ? { pins } : {}) });
  const before = day[i - 1];
  const prev = before && floating(before) ? { ...before, time: pins[pins.length - 1].time } : before;
  const next = day.slice(i).find((e) => !floating(e));
  // 시각 없는 숙소를 다른 날의 끝에 놓으면 시각을 정하지 않은 채로 둔다
  if (stay && !self.time && !next && !pins.length) return done('');
  // 시각 없는 일정은 그날의 맨 앞에 모인다. 그 사이에 놓으면 시각을 비운다
  if (next && !next.time) return done('');
  const hi = next?.time ? toMin(next.time) : undefined;
  if (!prev?.time) {
    const own = self.time ? toMin(self.time) : undefined;
    if (hi === undefined) return done(self.time ?? '');
    if (own !== undefined && own < hi) return done(self.time!);
    return done(hhmm(hi >= 60 ? hi - 60 : Math.floor(hi / 2)));
  }
  const from = toMin(prev.time);
  // 날짜만 옮긴 것이면 적어 둔 시각을 지킨다
  if (self.time && toMin(self.time) >= endOf(prev) && toMin(self.time) > from && (hi === undefined || toMin(self.time) < hi)) return done(self.time);
  const want = afterOf(prev);
  if (hi === undefined || want < hi) return done(hhmm(want));
  const mid = Math.floor((from + hi) / 2);
  const round = mid - (mid % 5);
  return done(hhmm(round > from ? round : mid));
}

/** 줄(id)의 들르는 때를 바꾼 숙소들 */
export function moveVisits(entries: PlanEntry[], stays: Stay[], to: { id: string; date?: string; time: string }[], people?: Traveler[]): Stay[] {
  const visits = visitsOf(entries, stays, partyOf(entries, people, stays));
  return stays.map((s, i) => {
    const mine = to.filter((t) => stayOfId(stays, t.id) === s);
    if (!mine.length) return s;
    // 예약만 하고 들르지 않던 숙소를 옮기면 그때 들르는 것이 된다
    const next = visits[i].length ? visits[i].slice() : [{ date: s.checkIn }];
    for (const t of mine) next[visitIndex(t.id)] = { date: t.date ?? next[visitIndex(t.id)].date, ...(t.time ? { time: t.time } : {}) };
    return withVisits(s, next);
  });
}

/**
 * 옮긴 일정 · 숙소들. 제자리거나 옮길 수 없으면 받은 것을 그대로 돌려준다.
 * 끝 시각은 길이를 지켜 함께 옮기고, 앞뒤가 바뀌어 맞지 않게 된 이동만 지운다.
 */
export function dragRow(entries: PlanEntry[], stays: Stay[], id: string, slot: DropSlot, people?: Traveler[]): { entries: PlanEntry[]; stays: Stay[]; to?: { date: string; time: string } } {
  const party = partyOf(entries, people, stays);
  const list = withStays(entries, stays, NO_POINTS, entries, party);
  const row = list.find((e) => e.id === id);
  const to = row && canDrag(row) ? dropTime(entries, stays, id, slot, party) : null;
  if (!row || !to) return { entries, stays };
  if (isStayId(id)) {
    const next = moveVisits(entries, stays, [...(to.pins ?? []), { id, date: to.date, time: to.time }], people);
    return { entries: refitMoves(entries, stays, entries, next, people), stays: next, to };
  }
  const self = row;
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
  const day = list.filter((e) => e.date === slot.date && e.id !== id);
  const at = slot.after ? day.findIndex((e) => e.id === slot.after) + 1 : 0;
  const before = day.slice(at).find((e) => !isStayId(e.id));
  const k = before ? rest.findIndex((e) => e.id === before.id) : rest.findIndex((e) => e.date > slot.date);
  rest.splice(k < 0 ? rest.length : k, 0, moved);
  // 짐작한 들르는 때가 달라지지 않게 적어 두고, 앞에 있던 숙소는 시각을 정한다
  const kept = keepVisits(entries, rest, stays, people);
  const next = to.pins ? moveVisits(entries, kept, to.pins, people) : kept;
  return { entries: refitMoves(entries, stays, rest, next, people), stays: next, to };
}
