/** 이동 일정 하나. Firestore `plans/{uid}/trips/{id}` 문서의 모양. */
export type TripScope = 'domestic' | 'overseas';

export interface Trip {
  id: string;
  title: string;
  /** YYYY-MM-DD */
  startDate: string;
  /** YYYY-MM-DD (하루짜리면 startDate와 같음) */
  endDate: string;
  scope: TripScope;
  /** 국내: 시도 행정 코드(2자리, 예: 11 서울) */
  regionCode?: string;
  /** 국내: 시군구 행정 코드(5자리, 예: 11230 강남구). 서울 보기에서 씀 */
  sigunguCode?: string;
  /** 국외: 나라 이름 */
  country?: string;
  /** 장소 이름 */
  place?: string;
  lat?: number;
  lng?: number;
  memo?: string;
}

export type TripInput = Omit<Trip, 'id'>;
