import { hasPoint, nightsOf, type PlanEntry, type Stay, type StayVisit, type Traveler } from '../types/plan';
import { changePartyMove, partyOf, pathOf, type Party } from './party';

/**
 * 숙소를 다른 일정과 같은 줄로 늘어놓기(순수 함수, 시험: scripts/stay-test.mjs).
 *
 * 예약(checkIn ~ checkOut)과 실제로 들르는 때(visits)는 따로다(사용자 결정, 2027-01-01).
 * 예약한 밤이라고 그날의 마지막에 숙소로 돌아간다고 보지 않는다: 대실만 하고 다른 곳에서 잘 수도, 하루에 여러 번 들를 수도 있다.
 * 줄 · 이동 · 지도 · 재생 · 「지금」은 모두 들르는 때만 본다. 들르는 때 하나가 일정 한 줄이고, 일정처럼 끌어 옮긴다.
 *  - visits가 없으면 체크인할 때(집은 귀가할 때) 한 번. 예전에 저장한 플랜은 숙소를 오간 이동이 적혀 있는 밤에도 들른 것으로 본다.
 *  - 일행이 갈라져 있으면 앞뒤는 같은 사람의 줄에서만 찾는다(party, services/party.ts).
 *  - 시각을 정하지 않은 줄은 우선 그날의 끝에 놓는다. 자리가 정해지지 않았다는 뜻일 뿐이고, 그 뒤에 일정을 놓으면 시각이 정해진다.
 */

type Point = { lat: number; lng: number };
export type StayPoints = ReadonlyMap<string, Point>;

export const isStayId = (id: string) => id.startsWith('stay:');
export const stayEntryId = (s: Pick<Stay, 'id'>) => `stay:${s.id}`;

/** 이름이 집을 가리키는가: 「우리집」 · 「집 도착」 · 「우리집 휴식」. 「맛집 골목」 같은 이름은 아니다 */
export const isHomeName = (name: string) => !/맛집/.test(name) && /집(?=$|[\s·,(])/.test(name ?? '');

/** 줄을 놓을 시각: 체크인 시각, 집이면 귀가 시각. 집에 저절로 채워졌던 15:00 ~ 11:00은 적은 것이 아니므로 없는 것으로 본다 */
export const checkInAt = (s: Pick<Stay, 'name' | 'checkInFrom' | 'checkOutBy'>) =>
  isHomeName(s.name) && s.checkInFrom === '15:00' && s.checkOutBy === '11:00' ? undefined : s.checkInFrom || undefined;

/** 줄 · 지도 거점의 id(「stay:숙소」, 두 번째부터는 「stay:숙소#1」)에서 숙소 찾기 */
export const stayOfId = (stays: Stay[], id: string) => stays.find((s) => stayRoot(id) === stayEntryId(s));
const stayRoot = (id: string) => id.replace(/#\d+$/, '');
/** 몇 번째 들르는 때의 줄인가 */
export const visitIndex = (id: string) => Number(/#(\d+)$/.exec(id)?.[1] ?? 0);

const saved = (m: PlanEntry['move']) => (m && (m.min != null || m.by) ? m : undefined);
const shift = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 864e5).toISOString().slice(0, 10);
const firstVisit = (s: Stay): StayVisit => ({ date: s.checkIn, ...(checkInAt(s) ? { time: checkInAt(s) } : {}) });

/** 숙소마다 들르는 때 */
export function visitsOf(entries: PlanEntry[], stays: Stay[], party: Party | null = null): StayVisit[][] {
  const out = stays.map((s) => s.visits ?? [firstVisit(s)]);
  // 들르는 때를 따로 적지 않던 때의 플랜: 그날의 마지막 일정에서, 또는 다음 날 첫 일정으로 숙소를 오간 이동이 있으면 그 밤에 들른 것
  stays.forEach((s, k) => {
    if (s.visits) return;
    // 갈라진 일행이면 묵는 사람의 일정 · 숙소만
    const p = party?.lead({ id: stayEntryId(s), who: s.who });
    const mine = pathOf(entries, party, p).filter((e) => !e.cancelled);
    const his = (x: Stay) => !party || party.who({ id: stayEntryId(x), who: x.who }).includes(p!);
    const own = (e?: PlanEntry) => (e && (!party || party.lead(e) === p) ? e : undefined);
    for (let d = s.checkIn; d < s.checkOut; d = shift(d, 1)) {
      if (stays.findIndex((x) => his(x) && x.checkIn <= d && d < x.checkOut) !== k) continue;
      const day = mine.filter((e) => e.date === d);
      const last = day[day.length - 1];
      if (out.some((vs, i) => his(stays[i]) && vs.some((v) => v.date === d && (!v.time || !last || v.time >= (last.time ?? ''))))) continue;
      const morning = mine.find((e) => e.date === shift(d, 1));
      if (saved(own(last)?.moveAfter) || saved(own(morning)?.move)) out[k] = [...out[k], { date: d }];
    }
  });
  return out;
}

/** 들르는 때를 바꾼 숙소. 집은 예약이 아니라서 한 번이면 귀가 날짜 · 시각에 적는다 */
export function withVisits<T extends Omit<Stay, 'id'>>(s: T, visits: StayVisit[]): T {
  const { visits: _old, ...rest } = s;
  const base = rest as unknown as T;
  const [v] = visits;
  if (visits.length === 1 && isHomeName(s.name)) {
    const { checkInTo: _to, checkOutBy: _by, checkInFrom: _from, ...home } = base;
    return { ...home, checkIn: v.date, checkOut: shift(v.date, nightsOf(s)), ...(v.time ? { checkInFrom: v.time } : {}) } as unknown as T;
  }
  const first = firstVisit(s as unknown as Stay);
  return visits.length === 1 && v.date === first.date && (v.time || undefined) === first.time ? base : { ...base, visits };
}

/** 예약에서 아직 없는 것(확인 목록). 비어 있어도 저장을 막지 않는다 */
export function stayTodo(s: { name: string; checkIn: string; checkOut?: string; checkInFrom?: string; checkOutBy?: string; address?: string; lat?: number; point?: unknown; site?: string; bookingNo?: string; phone?: string; visits?: StayVisit[] }): string[] {
  const out: string[] = [];
  if (!s.address?.trim() && s.lat === undefined && !s.point) out.push('주소');
  if (!isHomeName(s.name)) {
    if (!s.checkInFrom) out.push('체크인 시각');
    if (!s.checkOutBy) out.push('체크아웃 시각');
    if (!s.site?.trim()) out.push('예약한 곳');
    if (!s.bookingNo?.trim()) out.push('예약번호');
    if (!s.phone?.trim()) out.push('전화번호');
  }
  if (s.visits?.some((v) => v.date < s.checkIn || (!!s.checkOut && v.date > s.checkOut))) out.push('예약 날짜 밖에 들름');
  return out;
}

/** 숙소를 일정 모양으로. near는 지역을 빌려 올 옆 일정 */
export function stayEntry(s: Stay, points: StayPoints, near?: PlanEntry, visit: StayVisit = firstVisit(s), index = 0): PlanEntry {
  const pt = typeof s.lat === 'number' && typeof s.lng === 'number' ? { lat: s.lat, lng: s.lng } : points.get(s.id);
  return {
    id: index ? `${stayEntryId(s)}#${index}` : stayEntryId(s),
    date: visit.date,
    ...(visit.time ? { time: visit.time } : {}),
    name: s.name,
    place: s.name,
    ...(s.address ? { address: s.address } : {}),
    ...(pt ? { lat: pt.lat, lng: pt.lng } : {}),
    ...(near?.scope ? { scope: near.scope } : {}),
    ...(near?.regionCode ? { regionCode: near.regionCode } : {}),
    ...(near?.sigunguCode ? { sigunguCode: near.sigunguCode } : {}),
    ...(near?.country ? { country: near.country } : {}),
    ...(s.src ? { src: s.src } : {}),
    ...(s.who ? { who: s.who } : {}),
  };
}

/**
 * 일정 사이에 숙소를 끼운 한 줄. 같은 시각이면 일정이 먼저.
 * 예약만 하고 들르지 않는 숙소는 체크인 자리에 참여 취소와 같은 줄로 둔다(이동 · 지도에서는 빠진다).
 * @param all 들르는 때를 찾을 일정들(entries가 골라낸 일부일 때)
 */
export function withStays(entries: PlanEntry[], stays: Stay[], points: StayPoints, all: PlanEntry[] = entries, party: Party | null = null): PlanEntry[] {
  const out = entries.slice();
  const visits = visitsOf(all, stays, party);
  const put = (s: Stay, v: StayVisit, k: number, off = false) => {
    const later = (e: PlanEntry) => e.date > v.date || (e.date === v.date && !!v.time && (e.time ?? (isStayId(e.id) ? '99' : '')) > v.time);
    const at = out.findIndex(later);
    const i = at < 0 ? out.length : at;
    const near = out[i - 1]?.date === v.date ? out[i - 1] : out[i]?.date === v.date ? out[i] : out[i - 1] ?? out[i];
    out.splice(i, 0, { ...stayEntry(s, points, near, v, k), ...(off ? { cancelled: true } : {}) });
  };
  stays.forEach((s, i) => (visits[i].length ? visits[i].forEach((v, k) => put(s, v, k)) : put(s, firstVisit(s), 0, true)));
  return out;
}

export interface Neighbors {
  prev?: PlanEntry;
  next?: PlanEntry;
  /** 다음이 같은 날의 일정이라 그 일정의 move에 저장하는가. 아니면 이 일정의 moveAfter */
  nextIsEntry: boolean;
  /** 다음 일정의 대표가 따로 있어 그 일정의 partyMoves에 저장할 사람(services/party.ts) */
  nextPerson?: string;
}

/**
 * 이동의 출발 · 도착이 되는 앞뒤 자리: 줄에서 바로 앞 · 바로 뒤의 일정이나 숙소.
 * 숙소를 예약한 밤이어도 들르는 줄이 없으면 숙소를 거치지 않는다. 참여를 취소한 일정은 건너뛴다.
 * 일행이 갈라져 있으면 person(없으면 그 줄의 대표)의 줄에서만 찾는다.
 */
export function neighborsOf(entries: PlanEntry[], stays: Stay[], points: StayPoints, id: string, party: Party | null = null, person?: string): Neighbors {
  const rows = withStays(entries, stays, points, entries, party).filter((x) => !x.cancelled || x.id === id);
  const self = party && rows.find((x) => x.id === id);
  const who = self ? person ?? party.lead(self) : undefined;
  const list = pathOf(rows, party, who);
  const i = list.findIndex((x) => x.id === id);
  const e = list[i];
  if (!e) return { nextIsEntry: false };
  const [prev, next] = [list[i - 1], list[i + 1]];
  const nextIsEntry = !!next && next.date === e.date && !isStayId(next.id);
  return { prev, next, nextIsEntry, ...(who && nextIsEntry && party!.lead(next) !== who ? { nextPerson: who } : {}) };
}

/** 줄의 차례가 바뀐 뒤: 앞이나 뒤가 다른 곳이 되어 맞지 않는 이동만 지운다 */
export function refitMoves(before: PlanEntry[], staysBefore: Stay[], after: PlanEntry[], staysAfter: Stay[], people?: Traveler[]): PlanEntry[] {
  const none: StayPoints = new Map();
  const root = (e?: PlanEntry) => e && stayRoot(e.id);
  const [was, now] = [partyOf(before, people, staysBefore), partyOf(after, people, staysAfter)];
  return after.map((e) => {
    if (e.cancelled || (!e.move && !e.moveAfter && !e.partyMoves)) return e;
    const a = neighborsOf(before, staysBefore, none, e.id, was);
    const b = neighborsOf(after, staysAfter, none, e.id, now);
    const out = { ...e };
    // 다른 데서 오는 사람의 이동도 그 사람의 앞이 그대로일 때만
    for (const m of e.partyMoves ?? []) {
      const same = m.who.every((p) => root(neighborsOf(before, staysBefore, none, e.id, was, p).prev) === root(neighborsOf(after, staysAfter, none, e.id, now, p).prev));
      if (!same) out.partyMoves = changePartyMove(out.partyMoves, m.who, () => undefined);
    }
    if (!out.partyMoves) delete out.partyMoves;
    if (root(a.prev) !== root(b.prev)) delete out.move;
    // 다음이 같은 날 일정이 되면 그 이동은 다음 일정의 move가 맡는다
    if (root(a.next) !== root(b.next) || a.nextIsEntry !== b.nextIsEntry) delete out.moveAfter;
    return !!out.move === !!e.move && !!out.moveAfter === !!e.moveAfter && out.partyMoves === e.partyMoves ? e : out;
  });
}

/**
 * 일정을 고치면서 들르는 때를 짐작한 것이 달라지면, 고치기 전 것을 적어 둔다.
 * (숙소를 거치지 않는 밤에 다음 날로 가는 이동을 넣었다고 숙소에 들른 것이 되지 않게)
 */
export function keepVisits(before: PlanEntry[], after: PlanEntry[], stays: Stay[], people?: Traveler[]): Stay[] {
  const [a, b] = [visitsOf(before, stays, partyOf(before, people, stays)), visitsOf(after, stays, partyOf(after, people, stays))];
  return stays.map((s, i) => (JSON.stringify(a[i]) === JSON.stringify(b[i]) ? s : { ...s, visits: a[i] }));
}

/** 위 · 아래 교통편을 넣을 자리: 어느 일정의 어느 쪽으로 여는가와 이미 저장한 이동 */
export interface MoveSlot {
  entryId: string;
  dir: 'to' | 'from';
  move?: PlanEntry['move'];
  /** 대표가 아닌 이 사람의 이동(partyMoves) */
  person?: string;
}

/** 일정에 저장한 이 사람의 이동. person이 없으면 대표의 것 */
export const savedMove = (e: PlanEntry | undefined, field: 'move' | 'moveAfter', person?: string) =>
  saved(person ? e?.partyMoves?.find((m) => m.who.includes(person)) : e?.[field]);

/** 이 줄(일정 · 숙소)의 위 · 아래 이동 자리. 옆이 비행기 · 열차 같은 교통편 일정이면 그것이 이동이라 자리가 없다 */
export function moveSlots(entries: PlanEntry[], stays: Stay[], id: string, party: Party | null = null): { up?: MoveSlot; down?: MoveSlot } {
  const none: StayPoints = new Map();
  if (!isStayId(id)) {
    const e = entries.find((x) => x.id === id);
    if (!e || e.cancelled) return {};
    const { prev, next, nextIsEntry, nextPerson } = neighborsOf(entries, stays, none, id, party);
    return {
      up: prev && !prev.transport ? { entryId: id, dir: 'to', move: saved(e.move) } : undefined,
      down: next && !next.transport ? { entryId: id, dir: 'from', move: nextIsEntry ? savedMove(next, 'move', nextPerson) : saved(e.moveAfter) } : undefined,
    };
  }
  const rows = withStays(entries, stays, none, entries, party).filter((x) => !x.cancelled);
  const self = party && rows.find((x) => x.id === id);
  const who = self ? party.lead(self) : undefined;
  const list = pathOf(rows, party, who);
  /** 그 일정의 이동이 다른 사람 것이면 이 사람의 이동으로 */
  const other = (x: PlanEntry) => (who && party!.lead(x) !== who ? who : undefined);
  const i = list.findIndex((x) => x.id === id);
  if (i < 0) return {};
  const [p, n] = [list[i - 1], list[i + 1]];
  const up = p && !isStayId(p.id) && !p.transport && !other(p) ? p : undefined;
  const down = n && !isStayId(n.id) && !n.transport ? n : undefined;
  return {
    up: up && { entryId: up.id, dir: 'from', move: saved(up.moveAfter) },
    down: down && { entryId: down.id, dir: 'to', move: savedMove(down, 'move', other(down)), ...(other(down) ? { person: other(down) } : {}) },
  };
}

/** 지도 · 재생에 쓸 거점: 일정과 들르는 숙소(위치를 아는 것). 숙소로 가는 이동은 숙소 거점의 move로 옮긴다 */
export function withStayStops(entries: PlanEntry[], stays: Stay[], points: StayPoints, all: PlanEntry[] = entries, party: Party | null = null): PlanEntry[] {
  const out: PlanEntry[] = [];
  for (const cur of withStays(entries, stays, points, all, party)) {
    if (isStayId(cur.id) && (cur.cancelled || !hasPoint(cur))) continue;
    // 숙소로 가는 이동은 그 숙소에 묵는 대표의 앞 일정에 적혀 있다
    const who = party?.lead(cur);
    const at = out.reduce((hit, e, i) => (e.cancelled || (who && !party!.who(e).includes(who)) ? hit : i), -1);
    const before = !who || (at >= 0 && party!.lead(out[at]) === who) ? out[at] : undefined;
    if (isStayId(cur.id) && before?.moveAfter) {
      out[at] = { ...before, moveAfter: undefined };
      out.push({ ...cur, move: before.moveAfter });
    } else out.push(isStayId(cur.id) ? { ...cur, scope: cur.scope ?? 'domestic' } : cur);
  }
  return out;
}
