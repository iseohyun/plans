/**
 * 재생(◀ ▶)에서 지도가 맞출 자리: 고른 약속이 든 날의 이동 경로 전체.
 * 그날 약속들의 자리와 각 약속으로 오는 길(그날 첫 약속은 전날 마지막 약속에서 오는 길까지)의 점을 모두 돌려준다.
 * 같은 날 안에서는 늘 같은 범위라, 지도는 날이 바뀔 때만 움직이고 그 사이에는 점만 움직인다.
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
}

export function dayFramePoints(stops: FrameStop[], playId: string): { lat: number; lng: number }[] {
  const k = stops.findIndex((s) => s.id === playId);
  if (k < 0) return [];
  const day = stops[k].date;
  const out: { lat: number; lng: number }[] = [];
  stops.forEach((s, i) => {
    if (s.date !== day) return;
    if (i > 0) out.push(stops[i - 1], ...(s.path ?? []));
    out.push(s);
  });
  return out;
}
