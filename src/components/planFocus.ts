import { japanPrefShort, provinceShort, seoulGuName } from '../constants/regions';
import { hasPoint, type PlanEntry, type Stay } from '../types/plan';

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

/**
 * 타임라인에 적는 지역 이름: 「경기」처럼 넓지 않게, 누구나 아는 동네 이름으로.
 * ① 사람이 정한 area → ② 국외는 나라(일본은 도도부현: 후쿠오카 · 도쿄) → ③ 서울은 자치구(종로 · 서초) →
 * ④ 그 밖은 주소의 동 · 읍 · 면(서현1동 → 서현, 영통동 → 영통) → ⑤ 구(영통구 → 영통) → ⑥ 시 · 군(경주시 → 경주) → ⑦ 시도.
 * 위치도 주소도 없으면 null(앞 일정의 지역을 따른다).
 */
export function areaOf(e: PlanEntry): string | null {
  const own = e.area?.trim();
  if (own) return own;
  if (e.scope === 'overseas') return japanPrefShort(e.regionCode) || e.country || '국외';
  const gu = seoulGuName(e.sigunguCode);
  if (gu) return gu.replace(/구$/, '');
  // Nominatim 주소(「서현동, 분당구, 성남시, 경기도, …」)나 사람이 적은 주소(「경기도 성남시 분당구 …」) 모두
  const words = (e.address ?? '').split(/[\s,]+/).filter(Boolean);
  const pick = (re: RegExp) => {
    for (const w of words) {
      const m = w.match(re);
      if (m && m[1] && !/(특별|광역|자치)/.test(w)) return m[1];
    }
    return null;
  };
  if (e.regionCode === '11') {
    const g = pick(/^(.+?)구$/);
    if (g) return g;
  }
  const local = pick(/^([가-힣]+?)\d*(?:동|읍|면)$/) ?? pick(/^([가-힣]+?)구$/) ?? pick(/^([가-힣]+?)(?:시|군)$/);
  if (local) return local;
  if (e.scope === 'domestic') return provinceShort(e.regionCode) || '국내';
  return null;
}

/**
 * 숙소 주소의 행정구역 이름(타임라인의 숙박 블록 옆에 적는다). 접미사(구 · 동 · 시)는 남긴다.
 * 서울은 구(종로구), 그 밖은 동 · 읍 · 면(서현동), 없으면 구 · 시 · 군. 「서현1동」은 「서현동」. 못 찾으면 null.
 */
export function stayAreaOf(s: Stay): string | null {
  const words = (s.address ?? '').split(/[\s,]+/).filter(Boolean).filter((w) => !/(특별|광역|자치)/.test(w));
  const pick = (re: RegExp) => {
    for (const w of words) {
      const m = w.match(re);
      if (m) return m[1] + m[2];
    }
    return null;
  };
  const seoul = words.some((w) => w.startsWith('서울'));
  if (seoul) {
    const gu = pick(/^([가-힣]+?)(구)$/);
    if (gu) return gu;
  }
  const dong = words.map((w) => w.match(/^([가-힣]+?)\d*(동|읍|면)$/)).find(Boolean);
  if (dong) return dong[1] + dong[2];
  return pick(/^([가-힣]+?)(구)$/) ?? pick(/^([가-힣]+?)(시|군)$/);
}

/** 두 점 사이 거리(km) */
function km(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** 두 날짜를 같은 숙소에서 묵으며 오간 것인지(두 날 모두 한 숙박의 체크인 ~ 체크아웃 전날. 체크아웃 날은 떠나는 날이라 넣지 않는다) */
function sameBase(stays: Stay[], d1: string, d2: string) {
  return stays.some((s) => s.checkIn <= d1 && d2 < s.checkOut);
}

/**
 * 타임라인 구간 나누기: 가까운 곳을 오간 일정은 한 구간으로 묶고, 「길게 옮겨 간」 곳에서만 끊는다.
 * - 얼마나 멀어야 끊는지는 여행 전체 크기에 맞춘다: 가장 먼 두 점 거리의 ¼(1.5 ~ 20km).
 *   서울 · 수원 · 분당을 오가는 여행(약 40km)이면 약 10km: 서초 · 종로 · 서울역은 한 구간, 서초 → 서현(약 12km)은 끊음.
 * - 지금 구간의 가운데(들른 점들의 평균)에서 다음 점까지 잰다. 같은 숙소에 묵는 날끼리는 두 배까지 묶는다
 *   (숙소를 거점으로 오가는 것). 숙소에는 아직 좌표가 없어 날짜로만 본다.
 * - 사람이 「지역명」(area)을 적은 일정은 그 이름이 구간을 정한다(같은 이름끼리만 한 구간).
 * - 위치가 없는 일정(교통편 등)은 앞 구간, 맨 앞이면 뒤 구간을 따른다.
 * 돌려주는 것: 일정마다 구간 번호와 그 구간의 이름.
 */
export function areaGroups(entries: PlanEntry[], stays: Stay[] = []): { group: number; area: string }[] {
  const pts = entries.filter(hasPoint);
  let extent = 0;
  for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) extent = Math.max(extent, km(pts[i], pts[j]));
  const limit = Math.min(20, Math.max(1.5, extent / 4));

  type G = { members: PlanEntry[]; manual?: string; lat: number; lng: number; n: number; last?: PlanEntry };
  const groups: G[] = [];
  const idx: number[] = [];
  for (const e of entries) {
    const manual = e.area?.trim() || undefined;
    const cur = groups[groups.length - 1];
    const located = hasPoint(e);
    if (!located && !manual) {
      idx.push(cur ? groups.length - 1 : -1); // 맨 앞의 위치 없는 일정은 나중에 첫 구간으로
      if (cur) cur.members.push(e);
      continue;
    }
    let same = false;
    if (cur && (cur.n > 0 || cur.manual)) {
      if (manual || cur.manual) same = manual === cur.manual;
      else if (located) {
        const k = cur.last && sameBase(stays, cur.last.date, e.date) ? 2 : 1;
        same = km({ lat: cur.lat, lng: cur.lng }, e) <= limit * k;
      }
    }
    if (!same) groups.push({ members: [], manual, lat: 0, lng: 0, n: 0 });
    const g = groups[groups.length - 1];
    g.members.push(e);
    if (located) {
      g.lat = (g.lat * g.n + e.lat) / (g.n + 1);
      g.lng = (g.lng * g.n + e.lng) / (g.n + 1);
      g.n += 1;
    }
    g.last = e;
    idx.push(groups.length - 1);
  }
  if (!groups.length) return entries.map(() => ({ group: 0, area: '' }));

  // 구간 이름: 사람이 정한 이름 → 모두 같은 이름이면 그것 → 서울 안에서 여럿이면 「서울」 → 가장 많이 나온 이름
  const names = groups.map((g) => {
    if (g.manual) return g.manual;
    const placed = g.members.filter((m) => hasPoint(m) || m.address);
    const areas = placed.map(areaOf).filter((a): a is string => !!a);
    if (!areas.length) return '';
    const uniq = [...new Set(areas)];
    if (uniq.length === 1) return uniq[0];
    if (placed.every((m) => m.regionCode === '11')) return '서울';
    const count = new Map<string, number>();
    for (const a of areas) count.set(a, (count.get(a) ?? 0) + 1);
    return uniq.reduce((best, a) => ((count.get(a) ?? 0) > (count.get(best) ?? 0) ? a : best), uniq[0]);
  });
  return idx.map((i) => {
    const g = i < 0 ? 0 : i;
    return { group: g, area: names[g] };
  });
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
