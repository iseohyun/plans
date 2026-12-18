import type { Feed } from './feed';
import { ENTRY_KEYS, STAY_KEYS, TRANSPORT_KEYS, entryHash, pickTransport, stableJson, stayHash, type Mapped, type MappedFeed } from './feedMap';
import type { RegionInfo } from './regionLookup';
import type { EntryInput, ItemSrc, PlanEntry, PlanSource, Stay, StayInput, Transport } from '../types/plan';

/**
 * 원본의 새 판을 내 플랜에 합친다(설계안 16-4, 사용자 결정 2026-12-18). 화면 · 저장과 떨어진 순수 함수다.
 * myLore도 같은 규칙으로 맞춘다: 시험 자료는 scripts/feed-cases.json, 돌리기는 scripts/feed-test.mjs.
 *
 * | 원본 | 내 플랜 | 처리 |
 * | 새로 생김 | — | 더함(자동) |
 * | 바뀜 | 손대지 않음 | 반영(자동) |
 * | 바뀜 | 나도 고침 | 덮지 않음. 원본의 새 값을 src.pend에 두고 사람이 고른다 |
 * | 빠짐 | 손대지 않음 · 고침 | 지우지 않음. src.gone(「원본에서 빠짐」), 지울지는 사람이 정한다 |
 * | 바뀜 · 빠짐 | 내가 지움 | 되살리지 않음(source.seen에 있는 번호) |
 * | — | 내가 더한 일정 | 건드리지 않음(src가 없음) |
 *
 * 「내가 고침」은 지금 값의 지문(entryHash · stayHash)이 가져올 때의 지문(src.h)과 다른 것이다.
 * 원본이 채우는 칸(feedMap.ts의 *_KEYS)만 견주므로, 이동 메모 · 지역명 · 좌석 · 예약번호처럼 내가 더한 칸은 고친 것으로 보지 않고
 * 원본이 바뀌어도 그대로 남는다.
 */

export type RegionOf = (lat: number, lng: number) => RegionInfo | undefined;

export interface MergeCounts {
  added: number;
  changed: number;
  pending: number;
  gone: number;
  back: number;
}

export interface MergeResult {
  entries: PlanEntry[];
  stays: Stay[];
  source: PlanSource;
  /** 가져온 변경 기록에 남길 줄 */
  lines: string[];
  counts: MergeCounts;
}

/** 고르기: 원본 값으로(theirs) · 내 값 그대로(mine) · 빠진 것 지우기(remove) · 남겨 두기(keep, 출처 표시를 떼어 내 일정으로) */
export type Choice = 'theirs' | 'mine' | 'remove' | 'keep';

export const CHOICE_LABEL: Record<Choice, string> = {
  theirs: '원본 값으로',
  mine: '내 값 그대로',
  remove: '지움',
  keep: '내 일정으로 남김',
};

const md = (date?: string) => (date && date.length >= 10 ? `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}` : date ?? '');

/** 기록 · 고르기 화면에 쓰는 일정 이름: 「1/19 09:00 집합(공항)」 */
export function entryLabel(e: Partial<PlanEntry>) {
  return [md(e.date), e.time, e.place && e.name !== e.place ? `${e.name}(${e.place})` : e.name].filter(Boolean).join(' ');
}

export function stayLabel(s: Partial<Stay>) {
  return `숙박 ${md(s.checkIn)}~${md(s.checkOut)} ${s.name ?? ''}`.trim();
}

const del = (o: object, k: string) => delete (o as Record<string, unknown>)[k];
const put = (o: object, k: string, v: unknown) => ((o as Record<string, unknown>)[k] = v);

/** 출처 표시에서 몇 칸을 뺀 새 표시 */
function srcWithout(src: ItemSrc, ...keys: (keyof ItemSrc)[]): ItemSrc {
  const s = { ...src };
  for (const k of keys) delete s[k];
  return s;
}

/** 위치에 맞춰 지역 칸을 다시 정한다(위치가 없으면 지운다) */
function setRegion(e: PlanEntry, regionOf: RegionOf) {
  del(e, 'scope');
  del(e, 'regionCode');
  del(e, 'sigunguCode');
  del(e, 'country');
  if (typeof e.lat !== 'number' || typeof e.lng !== 'number') return;
  const r = regionOf(e.lat, e.lng);
  if (!r) return;
  e.scope = r.scope;
  if (r.regionCode) e.regionCode = r.regionCode;
  if (r.sigunguCode) e.sigunguCode = r.sigunguCode;
  if (r.country) e.country = r.country;
}

/** 원본 값(v)을 일정에 넣는다: 원본이 채우는 칸만 바꾸고 내가 더한 칸(이동 메모 · 지역명 · 좌석 …)은 둔다 */
export function applyEntryValues(cur: PlanEntry, v: Partial<EntryInput>, regionOf: RegionOf): PlanEntry {
  const next: PlanEntry = { ...cur };
  for (const k of ENTRY_KEYS) {
    if (k === 'transport') continue;
    const val = v[k];
    if (val === undefined) del(next, k);
    else put(next, k, val);
  }
  if (v.transport) {
    const keep: Record<string, unknown> = { ...(cur.transport ?? {}) };
    for (const k of TRANSPORT_KEYS) delete keep[k];
    next.transport = { ...keep, ...pickTransport(v.transport) } as Transport;
  } else del(next, 'transport');
  if (cur.lat !== next.lat || cur.lng !== next.lng || cur.scope === undefined) setRegion(next, regionOf);
  return next;
}

export function applyStayValues(cur: Stay, v: Partial<StayInput>): Stay {
  const next: Stay = { ...cur };
  for (const k of STAY_KEYS) {
    const val = v[k];
    if (val === undefined) del(next, k);
    else put(next, k, val);
  }
  return next;
}

/** 무엇이 바뀌었는지 짧게: 「09:00 → 09:30 · 메모」 */
export function entryDiff(a: Partial<PlanEntry>, b: Partial<PlanEntry>): string {
  const parts: string[] = [];
  if (a.date !== b.date) parts.push(`날짜 ${md(a.date)} → ${md(b.date)}`);
  if ((a.time ?? '') !== (b.time ?? '')) parts.push(`${a.time || '종일'} → ${b.time || '종일'}`);
  if ((a.end ?? '') !== (b.end ?? '')) parts.push(`끝 ${a.end || '없음'} → ${b.end || '없음'}`);
  if (a.name !== b.name) parts.push(`이름 「${a.name ?? ''}」 → 「${b.name ?? ''}」`);
  if ((a.place ?? '') !== (b.place ?? '')) parts.push(`장소 ${a.place || '없음'} → ${b.place || '없음'}`);
  if (a.lat !== b.lat || a.lng !== b.lng) parts.push('위치');
  if ((a.address ?? '') !== (b.address ?? '')) parts.push('주소');
  if ((a.memo ?? '') !== (b.memo ?? '')) parts.push('메모');
  if ((a.meal ?? '') !== (b.meal ?? '')) parts.push('끼니');
  const ta = pickTransport(a.transport) ?? {};
  const tb = pickTransport(b.transport) ?? {};
  if ((ta.arriveTime ?? '') !== (tb.arriveTime ?? '') || (ta.arriveDate ?? '') !== (tb.arriveDate ?? '')) {
    parts.push(`도착 ${ta.arriveTime || '없음'} → ${tb.arriveTime || '없음'}`);
  }
  if ((ta.carrier ?? '') !== (tb.carrier ?? '') || (ta.number ?? '') !== (tb.number ?? '')) parts.push('편 · 차량');
  if ((ta.memo ?? '') !== (tb.memo ?? '')) parts.push('교통편 메모');
  if (!parts.length && stableJson(ta) !== stableJson(tb)) parts.push('교통편');
  return parts.join(' · ');
}

export function stayDiff(a: Partial<Stay>, b: Partial<Stay>): string {
  const parts: string[] = [];
  if (a.checkIn !== b.checkIn || a.checkOut !== b.checkOut) parts.push(`${md(a.checkIn)}~${md(a.checkOut)} → ${md(b.checkIn)}~${md(b.checkOut)}`);
  if (a.name !== b.name) parts.push(`이름 「${a.name ?? ''}」 → 「${b.name ?? ''}」`);
  if ((a.address ?? '') !== (b.address ?? '')) parts.push('주소');
  if ((a.phone ?? '') !== (b.phone ?? '')) parts.push('전화');
  return parts.join(' · ');
}

interface Side<T extends { id: string; src?: ItemSrc }, V> {
  hash: (x: Partial<T> | V) => string;
  apply: (cur: T, v: V) => T;
  create: (v: V, src: ItemSrc) => T;
  label: (x: Partial<T> | V) => string;
  diff: (a: T, b: T) => string;
}

function mergeList<T extends { id: string; src?: ItemSrc }, V extends object>(
  list: T[],
  mapped: Mapped<V>[],
  seen: Set<string>,
  side: Side<T, V>,
  lines: string[],
  counts: MergeCounts,
): T[] {
  const out = list.slice();
  const index = new Map<string, number>();
  out.forEach((x, i) => x.src && index.set(x.src.id, i));
  const want = new Set(mapped.map((m) => m.id));
  for (const m of mapped) {
    const h = side.hash(m.v);
    const i = index.get(m.id);
    if (i === undefined) {
      // 가져온 적이 있는데 없으면 내가 지운 것: 되살리지 않는다
      if (seen.has(m.id)) continue;
      out.push(side.create(m.v, { id: m.id, r: m.r, h }));
      counts.added++;
      lines.push(`추가 · ${side.label(m.v)}`);
      continue;
    }
    const cur = out[i];
    const src = cur.src as ItemSrc;
    let next = cur;
    if (src.gone) {
      next = { ...next, src: srcWithout(src, 'gone') };
      counts.back++;
      lines.push(`원본에 다시 생김 · ${side.label(cur)}`);
    }
    if (m.r === src.r) {
      // 원본은 그대로. 고를 것이 남아 있으면(원본이 예전 값으로 돌아감) 치운다
      if (next.src?.pend) next = { ...next, src: srcWithout(next.src, 'pend') };
      out[i] = next;
      continue;
    }
    if (h === src.h) {
      // 원본은 바뀌었지만 plans 칸으로 옮긴 값은 그대로(가져오지 않는 칸 · 이동 도착지 좌표 등): 기준만 옮긴다
      out[i] = { ...next, src: { ...srcWithout(next.src as ItemSrc, 'pend'), r: m.r } };
      continue;
    }
    const mine = side.hash(cur);
    if (mine === src.h) {
      // 손대지 않은 일정: 반영(자동)
      const applied = { ...side.apply(next, m.v), src: { id: m.id, r: m.r, h } };
      out[i] = applied;
      counts.changed++;
      const d = side.diff(cur, applied);
      lines.push(`바뀜 · ${side.label(applied)}${d ? ` (${d})` : ''}`);
    } else if (mine === h) {
      // 내가 고친 값이 원본의 새 값과 같다: 기준만 옮긴다
      out[i] = { ...next, src: { id: m.id, r: m.r, h } };
    } else {
      // 원본도 바뀌고 나도 고쳤다: 덮지 않고 고르기로
      if (src.pend?.r !== m.r) {
        counts.pending++;
        lines.push(`고르기 · ${side.label(cur)}: 원본도 바뀌고 내가 고친 것`);
      }
      out[i] = { ...next, src: { ...(next.src as ItemSrc), pend: { r: m.r, h, v: m.v as Record<string, unknown> } } };
    }
  }
  // 원본에서 빠짐: 지우지 않고 표시만
  for (let i = 0; i < out.length; i++) {
    const x = out[i];
    if (!x.src || want.has(x.src.id) || x.src.gone) continue;
    out[i] = { ...x, src: { ...srcWithout(x.src, 'pend'), gone: true } };
    counts.gone++;
    lines.push(`빠짐 · ${side.label(x)}`);
  }
  return out;
}

function entrySide(regionOf: RegionOf, newId: () => string): Side<PlanEntry, EntryInput> {
  return {
    hash: (x) => entryHash(x as Partial<PlanEntry>),
    apply: (cur, v) => applyEntryValues(cur, v, regionOf),
    create: (v, src) => {
      const e = { ...v, id: newId(), src } as PlanEntry;
      setRegion(e, regionOf);
      return e;
    },
    label: (x) => entryLabel(x as Partial<PlanEntry>),
    diff: (a, b) => entryDiff(a, b),
  };
}

function staySide(newId: () => string): Side<Stay, StayInput> {
  return {
    hash: (x) => stayHash(x as Partial<Stay>),
    apply: (cur, v) => applyStayValues(cur, v),
    create: (v, src) => ({ ...v, id: newId(), src }) as Stay,
    label: (x) => stayLabel(x as Partial<Stay>),
    diff: (a, b) => stayDiff(a, b),
  };
}

/**
 * 원본의 일정(feed → mapped)을 내 플랜(entries · stays · source)에 합친다.
 * source가 없으면 처음 가져오기: 모두 더하고, 기록은 한 줄로 줄인다.
 */
export function mergeFeed(args: {
  entries: PlanEntry[];
  stays: Stay[];
  source?: PlanSource | null;
  feed: Feed;
  mapped: MappedFeed;
  regionOf: RegionOf;
  newId: () => string;
  /** 지금(ISO) */
  now: string;
}): MergeResult {
  const { feed, mapped, regionOf, newId, now } = args;
  const prev = args.source ?? null;
  const seen = new Set(prev?.seen ?? []);
  const counts: MergeCounts = { added: 0, changed: 0, pending: 0, gone: 0, back: 0 };
  const lines: string[] = [];
  const entries = mergeList(args.entries, mapped.entries, seen, entrySide(regionOf, newId), lines, counts);
  const stays = mergeList(args.stays, mapped.stays, seen, staySide(newId), lines, counts);
  for (const m of [...mapped.entries, ...mapped.stays]) seen.add(m.id);
  const source: PlanSource = {
    host: feed.source || prev?.host || '',
    planId: feed.id,
    version: feed.version,
    importedAt: now,
    seen: [...seen],
  };
  if (feed.code) source.code = feed.code;
  if (feed.title) source.title = feed.title;
  if (feed.status) source.status = feed.status;
  if (feed.changed_at) source.changedAt = feed.changed_at;
  const first = !prev;
  return {
    entries,
    stays,
    source,
    lines: first ? [`처음 가져옴 · 일정 ${mapped.entries.length}개 · 숙박 ${mapped.stays.length}개`, ...mapped.warnings] : lines,
    counts,
  };
}

/** 고른 것을 일정에 반영한다. null이면 그 일정을 지운다 */
export function decideEntry(e: PlanEntry, choice: Choice, regionOf: RegionOf): PlanEntry | null {
  const src = e.src;
  if (!src) return e;
  if (choice === 'remove') return null;
  if (choice === 'keep') {
    const next = { ...e };
    delete next.src;
    return next;
  }
  if (!src.pend) return e;
  const base: ItemSrc = { id: src.id, r: src.pend.r, h: src.pend.h };
  if (choice === 'mine') return { ...e, src: base };
  return { ...applyEntryValues(e, src.pend.v as Partial<EntryInput>, regionOf), src: base };
}

export function decideStay(s: Stay, choice: Choice): Stay | null {
  const src = s.src;
  if (!src) return s;
  if (choice === 'remove') return null;
  if (choice === 'keep') {
    const next = { ...s };
    delete next.src;
    return next;
  }
  if (!src.pend) return s;
  const base: ItemSrc = { id: src.id, r: src.pend.r, h: src.pend.h };
  if (choice === 'mine') return { ...s, src: base };
  return { ...applyStayValues(s, src.pend.v as Partial<StayInput>), src: base };
}

/** 고를 것이 있는 일정 · 숙박 수 */
export function pendingCounts(entries: PlanEntry[], stays: Stay[]) {
  const all = [...entries, ...stays];
  return {
    pend: all.filter((x) => x.src?.pend && !x.src.gone).length,
    gone: all.filter((x) => x.src?.gone).length,
  };
}
