/**
 * 플랜과 일정.
 * Firestore 문서 `plans/{uid}/plans/{planId}` 하나가 플랜 하나이고, 그 안의 entries 배열이 일정들이다.
 */
export type Scope = 'domestic' | 'overseas';

/** 일정 하나: 날짜 · 시간 · 위치 · 이름 */
export interface PlanEntry {
  id: string;
  name: string;
  /** YYYY-MM-DD */
  date: string;
  /** HH:MM. 비어 있으면 하루 종일 */
  time?: string;
  /** 장소 이름(예: 광화문역, 숙소). 타임라인에 「이름(장소 이름)」으로 보인다 */
  place?: string;
  /** 자세한 주소. 지도에서 직접 찍었으면 비어 있을 수 있음 */
  address?: string;
  lat?: number;
  lng?: number;
  /** 아래 값들은 좌표에서 정한다(services/regionLookup.ts). 위치가 없으면 비어 있음 */
  scope?: Scope;
  /** 국내: 시도 행정 코드(2자리, 예: 11 서울) */
  regionCode?: string;
  /** 서울: 자치구 행정 코드(5자리, 예: 11230 강남구) */
  sigunguCode?: string;
  /** 국외: 나라 이름(검색으로 찾았을 때만) */
  country?: string;
}

export interface Plan {
  id: string;
  title: string;
  entries: PlanEntry[];
}

/** 화면에서 여러 플랜의 일정을 한 줄로 늘어놓을 때 쓰는 모양 */
export interface EntryRow extends PlanEntry {
  planId: string;
  planTitle: string;
}

export type EntryInput = Omit<PlanEntry, 'id'>;

/** 날짜, 시간 순. 시간이 없는 일정이 그날의 맨 앞 */
export function compareEntries(a: PlanEntry, b: PlanEntry) {
  return a.date.localeCompare(b.date) || (a.time ?? '').localeCompare(b.time ?? '');
}

export function hasPoint(e: PlanEntry): e is PlanEntry & { lat: number; lng: number } {
  return typeof e.lat === 'number' && typeof e.lng === 'number';
}
