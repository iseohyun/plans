import { hasPoint, type PlanEntry, type Stay } from '../types/plan';

/**
 * 숙소를 다른 일정과 같은 줄로 늘어놓기(순수 함수, 시험: scripts/stay-test.mjs).
 * 숙소는 체크인 날짜의 체크인 시각 자리에 한 번 놓는다. 시각이 없으면 그날의 마지막(사용자 결정, 2026-12-31).
 * 집은 체크인이 아니라 귀가다. checkInFrom은 귀가 시각이고, 비워 두면 그날의 마지막.
 */

type Point = { lat: number; lng: number };
export type StayPoints = ReadonlyMap<string, Point>;

export const isStayId = (id: string) => id.startsWith('stay:');
export const stayEntryId = (s: Pick<Stay, 'id'>) => `stay:${s.id}`;

/** 이름이 집을 가리키는가: 「우리집」 · 「집 도착」 · 「우리집 휴식」. 「맛집 골목」 같은 이름은 아니다 */
export const isHomeName = (name: string) => !/맛집/.test(name) && /집(?=$|[\s·,(])/.test(name);

/** 줄을 놓을 시각: 체크인 시각, 집이면 귀가 시각. 집에 저절로 채워졌던 15:00 ~ 11:00은 적은 것이 아니므로 없는 것으로 본다 */
export const checkInAt = (s: Pick<Stay, 'name' | 'checkInFrom' | 'checkOutBy'>) =>
  isHomeName(s.name) && s.checkInFrom === '15:00' && s.checkOutBy === '11:00' ? undefined : s.checkInFrom || undefined;

/** 줄 · 지도 거점의 id(「stay:숙소」, 다른 날 밤은 「stay:숙소:날짜」)에서 숙소 찾기 */
export const stayOfId = (stays: Stay[], id: string) =>
  stays.find((s) => id === stayEntryId(s)) ?? stays.find((s) => id.replace(/:\d{4}-\d{2}-\d{2}$/, '') === stayEntryId(s));

/** 숙소를 일정 모양으로. near는 지역을 빌려 올 옆 일정 */
export function stayEntry(s: Stay, points: StayPoints, near?: PlanEntry): PlanEntry {
  const pt = typeof s.lat === 'number' && typeof s.lng === 'number' ? { lat: s.lat, lng: s.lng } : points.get(s.id);
  return {
    id: stayEntryId(s),
    date: s.checkIn,
    ...(checkInAt(s) ? { time: checkInAt(s) } : {}),
    name: s.name,
    place: s.name,
    ...(s.address ? { address: s.address } : {}),
    ...(pt ? { lat: pt.lat, lng: pt.lng } : {}),
    ...(near?.scope ? { scope: near.scope } : {}),
    ...(near?.regionCode ? { regionCode: near.regionCode } : {}),
    ...(near?.sigunguCode ? { sigunguCode: near.sigunguCode } : {}),
    ...(near?.country ? { country: near.country } : {}),
    ...(s.src ? { src: s.src } : {}),
  };
}

/** 날짜 차례의 일정 사이에 숙소를 끼운다. 같은 시각이면 일정이 먼저 */
export function withStays(entries: PlanEntry[], stays: Stay[], points: StayPoints): PlanEntry[] {
  const out = entries.slice();
  for (const s of stays) {
    const at0 = checkInAt(s);
    const later = (e: PlanEntry) => e.date > s.checkIn || (e.date === s.checkIn && !!at0 && (e.time ?? '') > at0);
    const at = out.findIndex(later);
    const i = at < 0 ? out.length : at;
    const near = out[i - 1]?.date === s.checkIn ? out[i - 1] : out[i]?.date === s.checkIn ? out[i] : out[i - 1] ?? out[i];
    out.splice(i, 0, stayEntry(s, points, near));
  }
  return out;
}

export interface Neighbors {
  prev?: PlanEntry;
  next?: PlanEntry;
  /** 다음이 같은 날의 일정이라 그 일정의 move에 저장하는가. 아니면 이 일정의 moveAfter */
  nextIsEntry: boolean;
}

/**
 * 이동의 출발 · 도착이 되는 앞뒤 자리. 같은 날 바로 옆의 일정 · 숙소이고,
 * 그날의 처음이면 어젯밤 숙소에서, 마지막이면 오늘 밤 숙소로. 숙소도 없으면 날짜가 다른 옆 일정.
 * 참여를 취소한 일정은 건너뛴다.
 */
export function neighborsOf(entries: PlanEntry[], stays: Stay[], points: StayPoints, id: string): Neighbors {
  const list = withStays(entries.filter((x) => !x.cancelled || x.id === id), stays, points);
  const i = list.findIndex((x) => x.id === id);
  const e = list[i];
  if (!e) return { nextIsEntry: false };
  // 체크인한 때가 아니라 밤을 묵는 숙소이므로 시각을 붙이지 않는다
  const night = (s: Stay | undefined) => {
    if (!s) return undefined;
    const { time: _time, ...rest } = stayEntry(s, points, e);
    return { ...rest, date: e.date } as PlanEntry;
  };
  const real = (x: PlanEntry) => !isStayId(x.id);
  const [p, n] = [list[i - 1], list[i + 1]];
  const prev = p?.date === e.date ? p : night(stays.find((s) => s.checkIn < e.date && e.date <= s.checkOut)) ?? list.slice(0, i).reverse().find(real);
  const next = n?.date === e.date ? n : night(stays.find((s) => stayEntryId(s) !== id && s.checkIn <= e.date && e.date < s.checkOut)) ?? list.slice(i + 1).find(real);
  return { prev, next, nextIsEntry: !!n && n.date === e.date && real(n) };
}

/** 위 · 아래 교통편을 넣을 자리: 어느 일정의 어느 쪽으로 여는가와 이미 저장한 이동 */
export interface MoveSlot {
  entryId: string;
  dir: 'to' | 'from';
  move?: PlanEntry['move'];
}

const saved = (m: PlanEntry['move']) => (m && (m.min != null || m.by) ? m : undefined);

/** 이 줄(일정 · 숙소)의 위 · 아래 이동 자리. 옆이 비행기 · 열차 같은 교통편 일정이면 그것이 이동이라 자리가 없다 */
export function moveSlots(entries: PlanEntry[], stays: Stay[], id: string): { up?: MoveSlot; down?: MoveSlot } {
  const none: StayPoints = new Map();
  if (!isStayId(id)) {
    const e = entries.find((x) => x.id === id);
    if (!e || e.cancelled) return {};
    const { prev, next, nextIsEntry } = neighborsOf(entries, stays, none, id);
    return {
      up: prev && !prev.transport ? { entryId: id, dir: 'to', move: saved(e.move) } : undefined,
      down: next && !next.transport ? { entryId: id, dir: 'from', move: saved(nextIsEntry ? next.move : e.moveAfter) } : undefined,
    };
  }
  const list = withStays(entries.filter((x) => !x.cancelled), stays, none);
  const i = list.findIndex((x) => x.id === id);
  if (i < 0) return {};
  const st = stayOfId(stays, id)!;
  const [p, n] = [list[i - 1], list[i + 1]];
  const up = p?.date === st.checkIn && !isStayId(p.id) && !p.transport ? p : undefined;
  // 아래: 같은 날 다음 일정, 없으면 이 숙소에서 자고 난 다음 첫 일정
  const down = n && !isStayId(n.id) && !n.transport && n.date <= st.checkOut ? n : undefined;
  return {
    up: up && { entryId: up.id, dir: 'from', move: saved(up.moveAfter) },
    down: down && { entryId: down.id, dir: 'to', move: saved(down.move) },
  };
}

/** 지도 · 재생에 쓸 거점: 숙소(위치를 아는 것)를 체크인 자리에 두고, 그 밖의 밤에는 하루 끝에 돌아가는 곳으로 둔다 */
export function withStayStops(entries: PlanEntry[], stays: Stay[], points: StayPoints): PlanEntry[] {
  const placed = stays.filter((s) => hasPoint(stayEntry(s, points)));
  const list = withStays(entries, placed, points);
  const out: PlanEntry[] = [];
  list.forEach((cur, i) => {
    const next = list[i + 1];
    const lastOfDay = next?.date !== cur.date;
    const night = lastOfDay && !isStayId(cur.id) ? placed.find((s) => s.checkIn <= cur.date && cur.date < s.checkOut) : undefined;
    const before = out[out.length - 1];
    // 앞 일정의 moveAfter는 숙소로 가는 이동이라 숙소 거점의 move로 옮긴다
    if (isStayId(cur.id) && before && before.date === cur.date && before.moveAfter) {
      out[out.length - 1] = { ...before, moveAfter: undefined };
      cur = { ...cur, move: before.moveAfter };
    }
    if (!night) {
      out.push(cur);
      return;
    }
    out.push(cur.moveAfter ? { ...cur, moveAfter: undefined } : cur);
    const { time: _time, src: _src, ...stop } = stayEntry(night, points, cur.scope ? cur : next);
    out.push({ ...stop, id: `${stop.id}:${cur.date}`, date: cur.date, scope: stop.scope ?? 'domestic', ...(cur.moveAfter ? { move: cur.moveAfter } : {}) });
  });
  return out;
}
