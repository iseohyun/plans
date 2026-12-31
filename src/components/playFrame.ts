/**
 * 재생(◀ ▶)에서 지도가 맞출 자리: 고른 약속이 든 날의 관광 이동 경로.
 * 표준: 숙소에서 출발하는 경로와 숙소로 돌아가는 경로는 그날의 확대 범위에서 제외해,
 * 그날의 관광 일정이 의미 있게 확대되도록 한다.
 * (단, 숙소 거점 자체를 직접 선택한 경우에는 해당 숙소와 직전 구간을 비춘다.)
 * 행정구역 지도(RegionMap)와 거리 지도(PlanMap)가 함께 쓴다.
 */
export interface FrameStop {
  /** 약속의 첫 일정 id */
  id: string;
  /** 약속의 첫 일정 날짜(YYYY-MM-DD) */
  date: string;
  lat: number;
  lng: number;
  /** 앞 약속에서 여기까지 그린 길(실제로 지나간 길 · 큰길, 양 끝 약속 자리는 뺀 점들). 없으면 곧은 선 */
  path?: { lat: number; lng: number }[];
  /** 어느 약속에서 오는가(갈라진 일행이면 바로 앞 칸이 아니거나 여럿). 없으면 바로 앞 약속에서 path로 */
  from?: { k: number; path?: { lat: number; lng: number }[] }[];
}

const cameFrom = (stops: FrameStop[], i: number) => stops[i].from ?? (i > 0 ? [{ k: i - 1, path: stops[i].path }] : []);
const isStayStop = (s: FrameStop) => s.id.startsWith('stay:');

export function dayFramePoints(stops: FrameStop[], playId: string): { lat: number; lng: number }[] {
  const k = stops.findIndex((s) => s.id === playId);
  if (k < 0) return [];
  const target = stops[k];
  if (isStayStop(target)) {
    return [...cameFrom(stops, k).flatMap((l) => [stops[l.k], ...(l.path ?? [])]), target];
  }
  const day = target.date;
  const out: { lat: number; lng: number }[] = [];
  let seenInDay = false;
  stops.forEach((s, i) => {
    if (s.date !== day || isStayStop(s)) return;
    for (const l of seenInDay ? cameFrom(stops, i) : []) {
      if (stops[l.k].date === day && !isStayStop(stops[l.k])) out.push(stops[l.k], ...(l.path ?? []));
    }
    out.push(s);
    seenInDay = true;
  });
  return out.length ? out : [target];
}
