import { dayLabel } from './planFocus';

/** 행정구역도 ↔ 거리(위성)지도 전환 시 양방향 동기화하는 뷰포트(중심 좌표 + Leaflet 축척 배율) */
export interface GeoViewport {
  lat: number;
  lng: number;
  leafletZoom: number;
}

/** 일차별 경로 · 범례 구분 색 (WebApp Common GUI map-day-legend 표준 팔레트) */
export const DAY_COLORS = ['#1e88e5', '#00897b', '#fb8c00', '#8e24aa', '#e53935', '#3949ab', '#00acc1'] as const;

export interface RouteDay {
  day: number;
  date: string;
  title: string;
  subtitle: string;
  color: string;
}

/** 경로에 등장하는 날짜 목록으로 1일차, 2일차, … 범례 항목을 만든다 */
export function buildRouteDays(dates: (string | undefined)[]): RouteDay[] {
  const uniq = [...new Set(dates.filter((d): d is string => !!d))].sort();
  return uniq.map((date, idx) => ({
    day: idx + 1,
    date,
    title: `${idx + 1}일차`,
    subtitle: dayLabel(date),
    color: DAY_COLORS[idx % DAY_COLORS.length],
  }));
}
