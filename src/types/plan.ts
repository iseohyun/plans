/**
 * 플랜과 일정.
 * Firestore 문서 `plans/{uid}/plans/{planId}` 하나가 플랜 하나이고, 그 안의 entries 배열이 일정들,
 * stays 배열이 숙박 예약들이다. 본인(관리자)만 읽고 쓴다. 예약자 연락처 · 예약번호도 여기에만 둔다.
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

/** 숙박 결제 방식 */
export type StayPayment = 'prepaid' | 'onsite';

/** 숙박 가격에 고를 수 있는 화폐. 맨 앞이 기본 */
export const CURRENCIES = ['KRW', 'USD', 'JPY', 'EUR', 'CNY', 'TWD', 'VND', 'THB', 'HKD', 'SGD', 'GBP'] as const;

/** 숙박 예약 하나. 체크인 날 밤부터 체크아웃 전날 밤까지 묵는다 */
export interface Stay {
  id: string;
  /** 상호명 */
  name: string;
  address?: string;
  /** 영문 주소(해외 숙소 · 택시용) */
  addressEn?: string;
  /** 체크인 날짜 YYYY-MM-DD와 받는 시각 HH:MM ~ HH:MM */
  checkIn: string;
  checkInFrom?: string;
  checkInTo?: string;
  /** 체크아웃 날짜 YYYY-MM-DD와 마감 시각 HH:MM */
  checkOut: string;
  checkOutBy?: string;
  price?: number;
  /** CURRENCIES 중 하나 */
  currency?: string;
  /** 가격에 VAT가 들어 있음 */
  vatIncluded?: boolean;
  payment?: StayPayment;
  bookingNo?: string;
  pin?: string;
  guestName?: string;
  guestNameEn?: string;
  email?: string;
  phone?: string;
  /** 예약한 객실 정보 */
  room?: string;
  breakfast?: boolean;
  /** 취소 · 환불 규정 */
  cancelPolicy?: string;
}

export type StayInput = Omit<Stay, 'id'>;

/** 묵는 밤 수 */
export function nightsOf(s: Pick<Stay, 'checkIn' | 'checkOut'>) {
  return Math.max(0, Math.round((Date.parse(s.checkOut) - Date.parse(s.checkIn)) / 86_400_000));
}

export function compareStays(a: Stay, b: Stay) {
  return a.checkIn.localeCompare(b.checkIn) || a.checkOut.localeCompare(b.checkOut) || a.name.localeCompare(b.name);
}

export interface Plan {
  id: string;
  title: string;
  entries: PlanEntry[];
  stays: Stay[];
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
