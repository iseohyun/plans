/**
 * 실제 동선(myLore 위치 기록에서 만든 파일)을 읽고, 계획 일정과 맞춰 본다.
 * 계획은 바꾸지 않는다: 여기서 만든 결과는 화면(타임라인 · 지도)에 겹쳐 보이는 데만 쓴다.
 *
 * - 계획 일정마다: 같은 날 그 위치 400m 안에 머문 곳이 있으면 「실제 시각」.
 *   없으면 그 시각(앞뒤 45분)에 머문 다른 곳을 찾아 거리와 함께: 3km 안이면 장소가 바뀐 것(「2.7km 떨어짐」),
 *   더 멀면 「들르지 않음?」. 그 시각에 머문 곳도 없으면 그날 기록이 그 시각을 덮을 때(빈 시간 2시간 미만)만 「들르지 않음?」.
 *   기록이 없거나 빈 시간이 길면 아무것도 말하지 않는다(기록 없음 ≠ 안 감).
 * - 계획에 없던 머문 곳: 어느 일정에도 맞지 않은 머묾. 집과, 숙박이 있는 밤의 밤샘 머묾(숙소)은 뺀다.
 */
import { hasPoint, type ActualDay, type ActualTrack, type ActualVisit, type PlanEntry, type Stay } from '../types/plan';
import { distanceKm } from './nearStation';

/** 일정 위치와 머문 곳이 이만큼(km) 안이면 같은 곳 */
const MATCH_KM = 0.4;
/** 그 시각에 이만큼(km) 안에 머물렀으면 장소만 바뀐 것으로 본다 */
const MOVED_KM = 3;
/** 일정 시각과 머묾이 이만큼(분) 안에 붙어 있으면 그 일정의 머묾으로 본다 */
const NEAR_TIME_MIN = 45;
/** 그날 기록에 이보다 긴 빈 시간이 있으면 「들르지 않음?」을 말하지 않는다(분) */
const GAP_OK_MIN = 120;

/** 파일 글 → 실제 동선. 모양이 맞지 않으면 까닭을 던진다 */
export function parseActualFile(text: string): ActualTrack {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('JSON 파일이 아닙니다.');
  }
  const o = raw as Record<string, unknown>;
  if (o?.kind !== 'plans-actual' || o.version !== 1) throw new Error('실제 동선 파일(plans-actual)이 아닙니다.');
  const isDate = (v: unknown) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
  const isTime = (v: unknown) => typeof v === 'string' && /^\d{2}:\d{2}$/.test(v);
  const isNum = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
  if (!isDate(o.from) || !isDate(o.to) || !Array.isArray(o.days) || !Array.isArray(o.visits)) throw new Error('파일의 기간 · 기록이 없습니다.');
  const days: ActualDay[] = (o.days as Record<string, unknown>[]).map((d) => {
    if (!isDate(d.date) || !isNum(d.records) || typeof d.track !== 'string') throw new Error('하루 기록의 모양이 맞지 않습니다.');
    return {
      date: d.date as string,
      records: d.records as number,
      ...(isTime(d.first) ? { first: d.first as string } : {}),
      ...(isTime(d.last) ? { last: d.last as string } : {}),
      ...(isNum(d.maxGapMin) ? { maxGapMin: d.maxGapMin as number } : {}),
      track: (d.track as string).slice(0, 60_000),
    };
  });
  const visits: ActualVisit[] = (o.visits as Record<string, unknown>[]).map((v) => {
    if (!isDate(v.date) || !isTime(v.start) || !isTime(v.end) || !isNum(v.min) || typeof v.name !== 'string') {
      throw new Error('머문 곳의 모양이 맞지 않습니다.');
    }
    const hasLL = isNum(v.lat) && isNum(v.lng);
    return {
      date: v.date as string,
      start: v.start as string,
      ...(isDate(v.endDate) ? { endDate: v.endDate as string } : {}),
      end: v.end as string,
      min: v.min as number,
      name: (v.name as string).slice(0, 40) || '?',
      ...(hasLL ? { lat: v.lat as number, lng: v.lng as number } : {}),
    };
  });
  return {
    source: typeof o.source === 'string' ? o.source.slice(0, 40) : '?',
    from: o.from as string,
    to: o.to as string,
    importedAt: new Date().toISOString(),
    days,
    visits,
  };
}

/** 줄인 경로 글 → 점들 */
export function trackPoints(day: ActualDay): { lat: number; lng: number; time: string }[] {
  if (!day.track) return [];
  return day.track.split(';').flatMap((p) => {
    const [a, b, t] = p.split(',');
    const lat = Number(a);
    const lng = Number(b);
    return Number.isFinite(lat) && Number.isFinite(lng) ? [{ lat, lng, time: t ?? '' }] : [];
  });
}

export type EntryActual =
  /**
   * 실제로 머문 시각(그날 안으로 자른 값: 앞날부터 머물렀으면 start가 빈 글).
   * accepted: 계획 시각과 어긋났지만 사람이 「실제로 반영」(기록대로)으로 정했다
   */
  | { kind: 'seen'; start: string; end: string; visit: ActualVisit; accepted?: boolean }
  /** 사람이 「계획대로 했음」(기록이 틀림)으로 정한 것 */
  | { kind: 'asPlanned' }
  /** 그 시각에 다른 곳(km 떨어진 곳)에 머물렀다. MOVED_KM 안이면 moved(장소가 바뀜) */
  | { kind: 'elsewhere'; start: string; end: string; km: number; moved: boolean; visit: ActualVisit }
  /** 기록은 그 시각을 덮는데 그 근처에 머문 적이 없다 */
  | { kind: 'missed' }
  /** 사람이 「바뀐 일정」으로 적은 것: 계획에 취소선, 아래에 이 머묾(label 이름으로) */
  | { kind: 'changed'; start: string; end: string; label: string; visit: ActualVisit }
  /** 사람이 「안 함(취소)」으로 적은 것 */
  | { kind: 'cancelled' };

export interface ActualMatch {
  byEntry: Map<string, EntryActual>;
  /** 계획에 없던 머문 곳(시작 날짜 · 시각 순) */
  extras: ActualVisit[];
}

/** 머문 곳의 키(메모를 붙이는 자리). 같은 파일을 다시 넣어도 바뀌지 않는다 */
export const visitKey = (v: ActualVisit) => `${v.date} ${v.start}`;
/** 화면에 보일 머문 곳 이름: 사람이 적은 이름 → 거점 이름 → 「?」 */
export function visitLabel(actual: ActualTrack | undefined, v: ActualVisit) {
  return actual?.notes?.[visitKey(v)]?.label || v.name;
}

const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const hm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
/** 머묾이 그 날짜에 걸쳐 있으면 그날 안의 [시작, 끝](분). 아니면 null */
function spanOn(v: ActualVisit, date: string): [number, number] | null {
  const endDate = v.endDate ?? v.date;
  if (date < v.date || date > endDate) return null;
  return [date === v.date ? toMin(v.start) : 0, date === endDate ? toMin(v.end) : 24 * 60];
}

export function matchActual(entries: PlanEntry[], stays: Stay[], actual: ActualTrack | undefined): ActualMatch {
  const byEntry = new Map<string, EntryActual>();
  if (!actual) return { byEntry, extras: [] };
  const used = new Set<ActualVisit>();
  const dayOf = new Map(actual.days.map((d) => [d.date, d]));
  for (const e of entries) {
    if (e.transport || !hasPoint(e)) continue;
    if (e.date < actual.from || e.date > actual.to) continue;
    const near = actual.visits.filter(
      (v) => v.lat !== undefined && v.lng !== undefined && spanOn(v, e.date) && distanceKm([e.lat!, e.lng!], [v.lat, v.lng!]) <= MATCH_KM,
    );
    if (near.length) {
      // 일정 시각에 가장 가까운 머묾
      const at = e.time ? toMin(e.time) : 12 * 60;
      const off = (v: ActualVisit) => {
        const [a, b] = spanOn(v, e.date)!;
        return at < a ? a - at : at > b ? at - b : 0;
      };
      const v = near.reduce((m, x) => (off(x) < off(m) ? x : m));
      near.forEach((x) => used.add(x));
      const [a, b] = spanOn(v, e.date)!;
      byEntry.set(e.id, { kind: 'seen', start: a === 0 && v.date < e.date ? '' : hm(a), end: b === 24 * 60 ? '' : hm(b), visit: v });
      continue;
    }
    // 그 시각(앞뒤 45분)에 머문 다른 곳
    if (e.time) {
      const t = toMin(e.time);
      const at = actual.visits.filter((v) => {
        const sp = spanOn(v, e.date);
        return v.lat !== undefined && v.lng !== undefined && sp && sp[0] - NEAR_TIME_MIN <= t && t <= sp[1] + NEAR_TIME_MIN;
      });
      if (at.length) {
        const gap = (v: ActualVisit) => { const [a, b] = spanOn(v, e.date)!; return t < a ? a - t : t > b ? t - b : 0; };
        const v = at.reduce((m, x) => (gap(x) < gap(m) ? x : m));
        const km = distanceKm([e.lat!, e.lng!], [v.lat!, v.lng!]);
        const [a, b] = spanOn(v, e.date)!;
        if (km <= MOVED_KM) used.add(v);
        byEntry.set(e.id, { kind: 'elsewhere', start: a === 0 && v.date < e.date ? '' : hm(a), end: b === 24 * 60 ? '' : hm(b), km, moved: km <= MOVED_KM, visit: v });
        continue;
      }
    }
    const day = dayOf.get(e.date);
    if (!e.time || !day?.records || !day.first || !day.last) continue;
    const t = toMin(e.time);
    if (t >= toMin(day.first) && t <= toMin(day.last) && (day.maxGapMin ?? 0) < GAP_OK_MIN) byEntry.set(e.id, { kind: 'missed' });
  }
  // 사람이 적은 메모가 맞춰 본 결과보다 먼저다
  for (const [key, note] of Object.entries(actual.notes ?? {})) {
    if (!note.forEntry) continue;
    const v = actual.visits.find((x) => visitKey(x) === key);
    const e = entries.find((x) => x.id === note.forEntry);
    if (!v || !e) continue;
    used.add(v);
    const sp = spanOn(v, e.date) ?? [toMin(v.start), toMin(v.end)];
    byEntry.set(e.id, {
      kind: 'changed', start: sp[0] === 0 && v.date < e.date ? '' : hm(sp[0]), end: sp[1] === 24 * 60 ? '' : hm(sp[1]),
      label: note.label || (v.name !== '?' ? v.name : ''), visit: v,
    });
  }
  for (const id of actual.cancelled ?? []) if (!byEntry.has(id) || byEntry.get(id)!.kind !== 'changed') byEntry.set(id, { kind: 'cancelled' });
  // 「!」에서 정한 것: 바뀐 일정 · 안 함이 먼저다
  for (const [id, d] of Object.entries(actual.decided ?? {})) {
    const cur = byEntry.get(id);
    if (cur?.kind === 'changed' || cur?.kind === 'cancelled' || !entries.some((x) => x.id === id)) continue;
    if (d === 'plan') byEntry.set(id, { kind: 'asPlanned' });
    else if (cur?.kind === 'seen') byEntry.set(id, { ...cur, accepted: true });
  }
  const sleptInStay = (v: ActualVisit) =>
    !!v.endDate && v.endDate > v.date && v.min >= 240 && stays.some((s) => s.checkIn <= v.date && v.date < s.checkOut
      // 예약하고 다른 곳에서 잤을 수 있으므로, 위치를 알면 그 숙소 곁일 때만
      && (s.lat === undefined || s.lng === undefined || v.lat === undefined || v.lng === undefined || distanceKm([s.lat, s.lng], [v.lat, v.lng]) <= MATCH_KM));
  const extras = actual.visits.filter((v) => !used.has(v) && v.name !== '집' && !sleptInStay(v));
  return { byEntry, extras };
}

/** 그날(date)에 걸친 머문 곳들(바뀐 일정 고르기) */
export function visitsOn(actual: ActualTrack, date: string) {
  return actual.visits.filter((v) => v.lat !== undefined && spanOn(v, date));
}

/** 같은 곳이라도 도착이 계획보다 이만큼(분) 넘게 어긋나면 「!」 */
export const LATE_MIN = 30;

/** 같은 곳에 머물렀지만 도착이 계획 시각과 LATE_MIN분 넘게 어긋났나 */
export function isLate(e: PlanEntry, a: EntryActual | undefined) {
  return a?.kind === 'seen' && !!a.start && !!e.time && Math.abs(toMin(a.start) - toMin(e.time)) >= LATE_MIN;
}

/**
 * 실제 보기에서 「!」를 띄울 일정: 다른 곳에 있었음 · 기록상 안 감 · 도착이 30분 넘게 어긋남.
 * 사람이 정했으면(실제로 반영 · 바뀐 일정 · 안 함 · 계획대로 했음) 띄우지 않는다
 */
export function needsCheck(e: PlanEntry, a: EntryActual | undefined) {
  if (!a) return false;
  if (a.kind === 'elsewhere' || a.kind === 'missed') return true;
  return isLate(e, a) && !(a.kind === 'seen' && a.accepted);
}

/** 실제 보기의 시각: 실제로 머문 시작 시각(있으면), 아니면 계획 시각 */
export function actualTimeOf(e: PlanEntry, a: EntryActual | undefined) {
  if ((a?.kind === 'seen' || a?.kind === 'changed') && a.start) return a.start;
  return e.time;
}

/** 실제 보기의 일정 순서: 날짜마다 실제 시각 순(같으면 원래 순서) */
export function actualOrder(entries: PlanEntry[], byEntry: Map<string, EntryActual>) {
  const key = (e: PlanEntry) => `${e.date} ${actualTimeOf(e, byEntry.get(e.id)) ?? ''}`;
  return entries.map((e, i) => ({ e, i, k: key(e) })).sort((a, b) => a.k.localeCompare(b.k) || a.i - b.i).map((x) => x.e);
}

/** 계획 일정과 짝이 된 실제 머묾(같은 곳에 머묾 · 바뀐 일정으로 반영). 계획대로 했음 · 다른 곳 · 안 감은 없음 */
export function matchedVisit(a: EntryActual | undefined): ActualVisit | null {
  return a?.kind === 'seen' || a?.kind === 'changed' ? a.visit : null;
}

/**
 * 두 머묾 사이에 실제로 지나간 길: from 머묾이 끝난 때부터 to 머묾이 시작한 때까지의 줄인 경로 점들.
 * 그 사이 기록이 없으면 빈 배열(그때는 계획대로 곧은 선)
 */
export function legBetween(actual: ActualTrack, from: ActualVisit, to: ActualVisit): { lat: number; lng: number }[] {
  const a = `${from.endDate ?? from.date} ${from.end}`;
  const b = `${to.date} ${to.start}`;
  if (b <= a) return [];
  const out: { lat: number; lng: number }[] = [];
  for (const d of actual.days) {
    if (d.date < a.slice(0, 10) || d.date > b.slice(0, 10)) continue;
    for (const p of trackPoints(d)) {
      const at = `${d.date} ${p.time}`;
      if (p.time && at >= a && at <= b) out.push({ lat: p.lat, lng: p.lng });
    }
  }
  return out;
}
