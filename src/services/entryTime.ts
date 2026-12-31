import type { PlanEntry } from '../types/plan';

const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

/**
 * 「이 일정 다음에 추가」의 처음 날짜 · 시각. 교통편은 도착한 때, 끝 시각이 있으면 그때, 없으면 한 시간 뒤.
 * 같은 날 다음 일정보다 늦어지면 두 일정의 가운데로 당겨, 넣은 것이 그 사이에 오게 한다. 시각이 없는 일정이면 시각을 비운다
 */
export function timeAfter(e: PlanEntry, next?: PlanEntry): { date: string; time: string } {
  if (e.transport?.arriveTime) return { date: e.transport.arriveDate || e.date, time: e.transport.arriveTime };
  if (!e.time) return { date: e.date, time: '' };
  const from = toMin(e.time);
  const end = e.end ? toMin(e.end) : 0;
  const want = Math.min(end > from ? end : from + 60, 23 * 60 + 59);
  const limit = next?.date === e.date && next.time ? toMin(next.time) : Infinity;
  return { date: e.date, time: hhmm(limit >= from && want >= limit ? Math.floor((from + limit) / 2) : want) };
}
