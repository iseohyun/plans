import { provinceShort } from '../constants/regions';
import { hasPoint, type PlanEntry } from '../types/plan';

/**
 * 플랜 화면에서 강조할 대상: 일정 하나, 또는 하루.
 * 타임라인과 지도가 같은 값을 받아, 마우스를 올리거나 고른 것만 진하게 보이고 나머지는 흐리게 둔다.
 */
export type Focus = { kind: 'entry'; id: string } | { kind: 'date'; date: string } | null;

export function inFocus(e: PlanEntry, f: Focus) {
  if (!f) return false;
  return f.kind === 'entry' ? e.id === f.id : e.date === f.date;
}

export const sameFocus = (a: Focus, b: Focus) =>
  a === b || (!!a && !!b && a.kind === b.kind && (a.kind === 'entry' ? a.id === (b as { id: string }).id : a.date === (b as { date: string }).date));

/** 타임라인 갈래: 국내는 시도, 국외는 나라. 위치가 없으면 null(앞 일정의 갈래를 따른다) */
export function laneOf(e: PlanEntry): { key: string; label: string } | null {
  if (e.scope === 'overseas') return { key: `ov:${e.country || ''}`, label: e.country || '국외' };
  if (e.scope === 'domestic') return { key: `kr:${e.regionCode || ''}`, label: provinceShort(e.regionCode) || '국내' };
  return null;
}

const WEEK = ['일', '월', '화', '수', '목', '금', '토'];

/** 2026-12-11 → 12/11(금) */
export function dayLabel(date: string) {
  const [y, m, d] = date.split('-').map(Number);
  if (!y || !m || !d) return date;
  return `${String(m).padStart(2, '0')}/${String(d).padStart(2, '0')}(${WEEK[new Date(y, m - 1, d).getDay()]})`;
}

/** 타임라인에 보이는 이름: 이름(장소 이름) */
export const entryTitle = (e: PlanEntry) => (e.place ? `${e.name}(${e.place})` : e.name);

/** 약 50m. 이보다 가까우면 같은 자리로 본다(같은 곳을 두 번 검색해 좌표가 조금 다를 때) */
const SAME_SPOT_DEG = 0.0005;

const sameSpot = (a: PlanEntry, b: PlanEntry) =>
  hasPoint(a) && hasPoint(b)
    ? Math.abs(a.lat! - b.lat!) < SAME_SPOT_DEG && Math.abs(a.lng! - b.lng!) < SAME_SPOT_DEG
    : !hasPoint(a) && !hasPoint(b);

/**
 * 이어진 일정: 바로 앞 일정과 장소 이름 · 위치가 같으면 새 약속이 아니라 그 약속이 이어지는 것으로 본다.
 * 이어진 일정의 id → 그 약속의 첫 일정. 타임라인은 이름(장소)을 줄이고, 지도는 새 번호 · 경로를 만들지 않는다.
 */
export function continuations(entries: PlanEntry[]) {
  const root = new Map<string, PlanEntry>();
  entries.forEach((e, i) => {
    const p = entries[i - 1];
    const place = e.place?.trim();
    if (p && place && place === p.place?.trim() && sameSpot(e, p)) root.set(e.id, root.get(p.id) ?? p);
  });
  return root;
}

/** 약속 하나 = 첫 일정 + 이어진 일정들. 지도 번호와 재생은 이 단위로 센다. */
export interface Stop {
  root: PlanEntry;
  members: PlanEntry[];
}

export function stopsOf(entries: PlanEntry[]): Stop[] {
  const cont = continuations(entries);
  const stops: Stop[] = [];
  for (const e of entries) {
    const r = cont.get(e.id);
    if (r) stops.find((s) => s.root.id === r.id)?.members.push(e);
    else stops.push({ root: e, members: [e] });
  }
  return stops;
}

export const stopInFocus = (s: Stop, f: Focus) => s.members.some((e) => inFocus(e, f));

/** 이어진 일정 줄에 덧붙일 말: 이름이 첫 일정 이름에 덧붙은 것이면 그 덧말(예: 「(하루 종일)」), 아예 다르면 이름 */
export function continuationNote(e: PlanEntry, root: PlanEntry) {
  const name = e.name.trim();
  const base = root.name.trim();
  if (name === base) return '';
  return name.startsWith(base) ? name.slice(base.length).trim() : name;
}
