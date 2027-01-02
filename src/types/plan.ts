import type { Companion } from '../services/companions';
import type { PlanSurvey } from '../services/planSurvey';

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
  /**
   * 타임라인에 세로로 적는 지역 이름(예: 종로, 서현). 사람이 정한 값이 있으면 이것을 쓰고,
   * 비어 있으면 주소에서 정한다(planFocus.ts의 areaOf)
   */
  area?: string;
  /**
   * 교통편(비행기 · 기차 · 버스)이면 그 예약 내용. 일정 하나로 타임라인에 출발 날짜 · 시각(date · time)에 놓인다.
   * name은 화면에 보일 요약(「KTX 101 서울 → 부산」)으로 저장할 때 만든다.
   */
  transport?: Transport;
  /** 앞 일정에서 여기까지 오는 이동 요약(예: 21분 · 3호선). 타임라인에서 두 일정 사이에 한 줄로 */
  move?: Move;
  /** 이 일정에서 다음(같은 날 일정이 아닌 것: 숙소 · 다음 날)으로 가는 이동 요약. 이 일정 아래에 한 줄 */
  moveAfter?: Move;
  /** 참여 취소. 타임라인에 취소선으로 남고, 이동 · 지도 · 일정 검증에서는 없는 일정으로 본다(services/entryCancel.ts) */
  cancelled?: boolean;
  /** 취소하면서 지운 이동. 다시 참여하면 되돌린다 */
  cancelledMoves?: CancelledMoves;
  /** 식사면 그 끼니. 타임라인에 수저 그림이 붙는다 */
  meal?: MealKind;
  /** 일정 카테고리 id 또는 이름(기본: 관광 · 식사 · 업무 · 활동, 개인 설정에서 확장 가능) */
  category?: string;
  /** 끝 시각 HH:MM(선택). 타임라인 시각 칸 둘째 줄에 「~11:30」. 교통편은 transport.arriveTime을 쓴다 */
  end?: string;
  /** 메모(선택). 타임라인 이름 아래 흐린 줄, 일정 상자에서 고친다. 교통편은 transport.memo를 쓴다 */
  memo?: string;
  /**
   * 나뉜 구간(이름에 「[일정 분리]」가 있는 일정 뒤 ~ 「[일정 합체]」 앞)에서 이 일정이 가는 갈래: L 왼쪽 · R 오른쪽.
   * 없으면 두 갈래가 같이 하는 일정. 나뉜 구간 밖에서는 쓰지 않는다(components/branches.ts). 일행(Plan.travelers)을 적은 플랜은 who를 쓴다
   */
  branch?: Branch;
  /** 이 일정을 하는 사람들(Plan.travelers의 id). 없으면 모두. 앞뒤 일정과 이동은 사람마다 따로 센다(services/party.ts) */
  who?: string[];
  /** 일정 성격: 합류 · 분리 · 보통. 없으면 who에서 저절로 읽는다 */
  turn?: 'join' | 'split' | 'none';
  /** 합류할 때 다른 데서 오는 사람의 이동. 대표(나)가 오는 이동은 move */
  partyMoves?: PartyMove[];
  /** 다른 곳(출처)에서 가져온 일정이면 그 표시(services/feedMerge.ts) */
  src?: ItemSrc;
  /**
   * 일정(식당 · 장소 등) 확장 상세 정보(JSON).
   * 메뉴명, 메뉴설명, 방문일, 끼니, 추천여부, 상호, 주소, 운영시간, 휴무일, 전화번호 등 자유 확장 필드를 그대로 보존한다.
   */
  details?: EntryDetails;
  /** 대안 시나리오 후보지 목록(0번 = Plan B, 1번 = Plan C, 2번 = Plan D …) */
  alternatives?: PlanAlternative[];
  /** 관련 URL · 포스터 이미지 목록(여러 개 등록 가능) */
  links?: EntryLink[];
}

/** 일정 관련 링크 · 포스터 URL */
export interface EntryLink {
  url: string;
  /** 링크 표시 이름(선택) */
  label?: string;
  /** 포스터 이미지로 바로 출력할지 여부 */
  poster?: boolean;
}

const IMAGE_URL_RE = /\.(?:png|jpe?g|webp|gif|avif|svg)(?:[?#].*)?$/i;

/** 포스터 이미지로 바로 출력할 링크인지 판별 */
export function isPosterLink(link: Pick<EntryLink, 'url' | 'poster'>): boolean {
  return !!link.poster || IMAGE_URL_RE.test(link.url.trim());
}

/** 추천 주차장 하나. 차례가 곧 지도의 A · B · C … */
export interface ParkingLot {
  name: string;
  lat?: number;
  lng?: number;
  address?: string;
  /** 요금 글(예: 무료, 30분 1,000원) */
  fee?: string;
  hours?: string;
  spots?: number;
  walkMin?: number;
  memo?: string;
}

/** 주차: 대상에 주차공간이 있으면 onsite. 그러면 주변 주차장은 찾지 않는다. 일정은 details.parking, 숙소는 stay.parking에 둔다 */
export interface ParkingInfo {
  onsite?: boolean;
  note?: string;
  lots?: ParkingLot[];
}

/** 지도에 A ~ Z로 적으므로 26곳까지 */
export const MAX_PARKING_LOTS = 26;

/** AI나 사람이 파일에 적은 주차 값을 다듬는다. 쓸 것이 없으면 undefined */
export function parkingOf(raw: unknown): ParkingInfo | undefined {
  if (raw === true) return { onsite: true };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const r = raw as Record<string, unknown>;
  const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : typeof v === 'number' ? String(v) : undefined);
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
  const lots = (Array.isArray(r.lots) ? r.lots : [])
    .flatMap((x): ParkingLot[] => {
      if (!x || typeof x !== 'object') return [];
      const l = x as Record<string, unknown>;
      const name = text(l.name);
      if (!name) return [];
      const [lat, lng] = [num(l.lat), num(l.lng)];
      const placed = lat !== undefined && lng !== undefined && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
      const lot = { name, ...(placed ? { lat, lng } : {}), address: text(l.address), fee: text(l.fee), hours: text(l.hours), spots: num(l.spots), walkMin: num(l.walkMin), memo: text(l.memo) };
      return [Object.fromEntries(Object.entries(lot).filter(([, v]) => v !== undefined)) as unknown as ParkingLot];
    })
    .slice(0, MAX_PARKING_LOTS);
  const note = text(r.note);
  const out: ParkingInfo = { ...(r.onsite === true ? { onsite: true } : {}), ...(note ? { note } : {}), ...(lots.length ? { lots } : {}) };
  return Object.keys(out).length ? out : undefined;
}

/** 식당 · 장소 등 일정 확장 상세 JSON 필드 (영문 · 한글 키 모두 수용) */
export interface EntryDetails {
  menuName?: string;
  menuDesc?: string;
  visitDate?: string;
  meal?: string;
  recommended?: boolean | string;
  shopName?: string;
  address?: string;
  hours?: string;
  closedDays?: string;
  phone?: string;
  /** 한 줄 소개(20자 안팎). 지도의 후보 이름표에 덧붙인다 */
  summary?: string;
  /** 평점(AI가 모은 글). 예: 「네이버 4.5 (1,204) · 구글 4.3 (320)」 */
  rating?: string;
  /** 평점 수집을 거부당한 사이트와 날짜. 예: 「네이버 2026-12-31」 */
  ratingRefused?: string;
  /** ParkingInfo. 읽을 때는 parkingOf()로 */
  parking?: unknown;
  [key: string]: unknown;
}

/** 일정의 대안 시나리오 후보지(Plan B, C, D …) */
/** 참여를 취소한 일정에 맞닿아 있던 이동. from · to는 그때의 앞뒤 자리(일정 · 숙소) id */
export interface CancelledMoves {
  move?: Move;
  from?: string;
  moveAfter?: Move;
  to?: string;
  /** 앞뒤 일정에 적혀 있던 이동 */
  others?: { id: string; field: 'move' | 'moveAfter'; person?: string; move: Move }[];
}

export interface PlanAlternative {
  id: string;
  /** 표시 라벨(미지정 시 순서대로 Plan B, Plan C, Plan D…) */
  label?: string;
  name: string;
  place?: string;
  address?: string;
  lat?: number;
  lng?: number;
  scope?: Scope;
  regionCode?: string;
  sigunguCode?: string;
  country?: string;
  /** Plan A였을 때 사람이 정한 지역 이름과 링크. 다시 Plan A가 되면 돌려준다 */
  area?: string;
  links?: EntryLink[];
  memo?: string;
  details?: EntryDetails;
}

/** 0 → 'Plan B', 1 → 'Plan C', 2 → 'Plan D' ... */
export function planAltLabel(index: number, custom?: string): string {
  if (custom?.trim()) return custom.trim();
  const code = 66 + index; // 'B' = 66
  return code <= 90 ? `Plan ${String.fromCharCode(code)}` : `Plan B${index + 1}`;
}

/** 후보(일정의 대안이나 교통편의 Plan B)가 하나라도 있는가 */
export const hasPlanB = (p: Pick<Plan, 'entries'>) =>
  p.entries.some((e) => !!(e.alternatives?.length || e.move?.others?.length || e.moveAfter?.others?.length));

/** 일정 또는 후보지의 details에서 전화번호 추출(phone · 전화번호 · tel 키 지원) */
export function entryPhoneOf(details?: EntryDetails): string | undefined {
  if (!details) return undefined;
  const raw = details.phone ?? details['전화번호'] ?? details['tel'];
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  return trimmed || undefined;
}

/** 나뉜 구간의 갈래: L 왼쪽 · R 오른쪽 */
export type Branch = 'L' | 'R';

/**
 * 가져온 일정 · 숙박의 출처 표시. 원본이 바뀌었는지(r)와 내가 고쳤는지(h)를 지문으로 견준다.
 * 지문은 services/feedMap.ts가 만든다(원본 항목 · plans 칸 값을 정렬한 JSON의 해시).
 */
export interface ItemSrc {
  /** 원본 항목 번호(일정, 예: 「12」) 또는 열쇠(숙박, 「h:숙소 키@체크인 날짜」) */
  id: string;
  /** 가져올 때 원본의 지문 */
  r: string;
  /** 가져올 때 plans 칸 값의 지문. 지금 값의 지문과 다르면 내가 고친 것 */
  h: string;
  /** 원본도 바뀌고 나도 고친 경우: 원본의 새 값. 사람이 고를 때까지 둔다 */
  pend?: { r: string; h: string; v: Record<string, unknown> };
  /** 원본에서 빠짐. 지울지는 사람이 정한다 */
  gone?: boolean;
}

/**
 * 해외 여행 플랜인지와 어느 쪽인지. 위치가 있는 일정 중 해외가 국내보다 많거나 같으면 해외로 본다
 * (국내 공항 출발처럼 국내 일정이 조금 섞여도). 해외 일정의 반 이상이 일본 지역 코드(jp40 …)면 'jp', 그 밖의 해외는 'world'.
 */
export function abroadOf(entries: Pick<PlanEntry, 'scope' | 'regionCode'>[]): 'jp' | 'world' | null {
  let abroad = 0;
  let home = 0;
  let jp = 0;
  for (const e of entries) {
    if (e.scope === 'overseas') {
      abroad++;
      if (e.regionCode?.startsWith('jp')) jp++;
    } else if (e.scope === 'domestic') home++;
  }
  if (!abroad || abroad < home) return null;
  return jp * 2 >= abroad ? 'jp' : 'world';
}

/**
 * 해외 여행 지도에서 뺄 국내 공항 일정: 국내 위치이면서 비행기 교통편이거나(출발 공항에 놓임)
 * 이름 · 장소에 공항이 든 일정(김해공항 도착 · 인천공항 T1). 해외 쪽 공항은 그대로 둔다.
 */
export function isHomeAirport(e: Pick<PlanEntry, 'scope' | 'transport' | 'name' | 'place'>) {
  if (e.scope !== 'domestic') return false;
  return e.transport?.kind === 'flight' || /공항|airport|空港/i.test(`${e.name} ${e.place ?? ''}`);
}

/** 지도(거리 · 행정구역)와 재생에 쓸 일정: 해외 여행 플랜이면 국내 공항 일정을 뺀다 */
export function mapEntriesOf<T extends PlanEntry>(entries: T[]): T[] {
  const abroad = abroadOf(entries);
  return entries.filter((e) => !e.cancelled && !(abroad && isHomeAirport(e)));
}

/** 교통편 승차 · 하차 정류장/터미널/역/공항 위치 정보 */
export interface TransitStopInfo {
  name: string;
  region?: string;
  lat?: number;
  lng?: number;
  distanceKm?: number;
  accessNote?: string;
  ars?: string;
  code?: string;
}

/** 출발지↔승차지 / 하차지↔목적지 연계 이동 수단 */
export type TransitAccessMode = 'walk' | 'subway' | 'bus' | 'taxi';

/** 도시철도 · 지하철 노선별 세부 이동 구간 (환승역 단위 + 중간 역 목록) */
export interface TransitSubwayLeg {
  lineId: string;
  region?: string;
  lineName: string;
  color: string;
  fromName: string;
  fromLat?: number;
  fromLng?: number;
  toName: string;
  toLat?: number;
  toLng?: number;
  stations?: Array<{ name: string; lat: number; lng: number }>;
  stopsCount: number;
  rideMin: number;
  headwayMin?: number;
}

/** 철도 편을 이루는 열차 하나(일본, services/transitous.ts). 갈아타면 여러 개가 이어진다 */
export interface TransitRailLeg {
  /** 열차 · 노선 이름(이름 없는 열차는 운영사) */
  name: string;
  named?: boolean;
  highspeed?: boolean;
  /** 특급요금을 따로 내는 열차(신칸센 말고) */
  express?: boolean;
  /** 지하철 구간 */
  subway?: boolean;
  operator?: string;
  headsign?: string;
  color?: string;
  fromName: string;
  /** 역 표지판에 적힌 이름(한국어 이름과 다를 때) */
  fromLocal?: string;
  fromLat: number;
  fromLng: number;
  toName: string;
  toLocal?: string;
  toLat: number;
  toLng: number;
  dep: string;
  arr: string;
  min: number;
  stopsCount: number;
  /** 선로 좌표(줄인 것) */
  pts?: Array<{ lat: number; lng: number }>;
}

/** 이동 서랍 · 집중 지도 표시용 세부 구간 한 줄 (교통수단 · 출발/도착지 · 시간 · 정거장 수 · 경로 좌표) */
export interface TransitStep {
  kind: 'walk' | 'bus' | 'subway' | 'transfer' | 'train' | 'plane' | 'taxi' | 'car' | 'ship';
  transport: string;
  fromName?: string;
  fromLat?: number;
  fromLng?: number;
  destName: string;
  timeText: string;
  min?: number;
  stopsCount?: number;
  lineId?: string;
  fromLineId?: string;
  toLineId?: string;
  fromLineName?: string;
  toLineName?: string;
  fromColor?: string;
  toColor?: string;
  routeNo?: string;
  routeStart?: string;
  routeEnd?: string;
  region?: string;
  color?: string;
  destLat?: number;
  destLng?: number;
  pts?: Array<{ name?: string; lat: number; lng: number }>;
  rideStops?: Array<{ name?: string; lat: number; lng: number }>;
  fullRoutePts?: Array<{ name?: string; lat: number; lng: number }>;
  fullRouteStops?: Array<{ name?: string; lat: number; lng: number }>;
}

/** 연계 이동(First/Last-Mile) 선택 후보 하나 (지하철 · 시내버스 · 택시 · 도보) */
export interface TransitAccessOption {
  mode: TransitAccessMode;
  label: string;
  vehicleLabel?: string;
  min: number;
  rideMin?: number;
  stopsCount?: number;
  walkFromMin?: number;
  walkFromKm?: number;
  walkToMin?: number;
  walkToKm?: number;
  headwayMin?: number;
  fare?: number;
  distanceKm: number;
  lineColor?: string;
  fromStop?: { name: string; lat?: number; lng?: number; ars?: string; line?: string };
  toStop?: { name: string; lat?: number; lng?: number; ars?: string; line?: string };
  routeNo?: string;
  routeStart?: string;
  routeEnd?: string;
  ridePts?: Array<{ name?: string; lat: number; lng: number }>;
  rideStops?: Array<{ name?: string; lat: number; lng: number }>;
  fullRoutePts?: Array<{ name?: string; lat: number; lng: number }>;
  fullRouteStops?: Array<{ name?: string; lat: number; lng: number }>;
  subwayLegs?: TransitSubwayLeg[];
  transferStation?: string;
  headwayText?: string;
  note?: string;
  recommended?: boolean;
}

/** 출발지→승차 터미널/역(access) 또는 하차 터미널/역→목적지(egress) 연계 구간 */
export interface TransitAccessLeg {
  role: 'access' | 'egress';
  fromName: string;
  toName: string;
  fromLat?: number;
  fromLng?: number;
  toLat?: number;
  toLng?: number;
  distanceKm: number;
  selectedMode: TransitAccessMode;
  options: TransitAccessOption[];
}

/** 교통편 출발 시각표 한 편 */
export interface TransitDeparture {
  dep: string;
  arr?: string;
  label?: string;
  fare?: number;
  note?: string;
}

/** 교통편 상세 정보 (정류장 위치 · 타야 할 편 · 배차 간격 · 출발 시각표 · 연계 이동 · 지도 배지 라벨) */
export interface TransitInfo {
  serviceKind: string;
  lineName: string;
  grades?: string[];
  board?: TransitStopInfo;
  alight?: TransitStopInfo;
  /** 출발지 → 승차 정류장/터미널/역/공항 연계 이동 (지하철 · 시내버스 · 택시 · 도보) */
  accessFrom?: TransitAccessLeg;
  /** 하차 정류장/터미널/역/공항 → 도착지 연계 이동 (지하철 · 시내버스 · 택시 · 도보) */
  accessTo?: TransitAccessLeg;
  /** 본선 단독 소요 시간(분) — 연계 이동 모드 변경 시 총 소요 시간 재계산에 사용 */
  mainMin?: number;
  /** 지도 경로 위 배지에 표시할 수단 · 노선 · 차편(예: '버스 1003', 'KTX 102', 'KE1102', '부산2→1호선') */
  vehicleLabel?: string;
  /** 노선 대표 색(예: 지하철 호선 색) */
  lineColor?: string;
  /** 도시철도 본선 이용 시 노선별 세부 구간 (환승역 단위) */
  subwayLegs?: TransitSubwayLeg[];
  /** 철도 편의 열차별 구간(일본). 있으면 본선을 이것으로 그린다 */
  railLegs?: TransitRailLeg[];
  /** 예상 요금(일본 철도, services/japanFare.ts) */
  fare?: MoveFare;
  /** 시간표 출처 링크 */
  sourceUrl?: string;
  sourceLabel?: string;
  /** 시내버스 실제 탑승 정류장 및 전체 노선 도로 경로 · 정류장 좌표 */
  routeNo?: string;
  routeStart?: string;
  routeEnd?: string;
  ridePts?: Array<{ name?: string; lat: number; lng: number }>;
  rideStops?: Array<{ name?: string; lat: number; lng: number }>;
  fullRoutePts?: Array<{ name?: string; lat: number; lng: number }>;
  fullRouteStops?: Array<{ name?: string; lat: number; lng: number }>;
  /** OSRM 등 실제 도로망 라우팅으로 받아온 자동차/택시 경로 좌표(BYOS 캐싱 · 오프라인 재사용) */
  roadPts?: Array<{ lat: number; lng: number }>;
  stopsCount?: number;
  /** 시간표에서 사용자가 선택한 특정 출발 편 */
  selectedDeparture?: TransitDeparture;
  headwayText?: string;
  serviceHours?: string;
  fareText?: string;
  durationText?: string;
  refTime?: string;
  isReverseRef?: boolean;
  hasTimetable: boolean;
  departures?: TransitDeparture[];
  nextDepartures?: TransitDeparture[];
  nextDay?: boolean;
  lookupUrl?: string;
  lookupLabel?: string;
  routeUrl?: string;
  guidance?: string;
}

/** 예상 요금의 한 부분(운임 · 특급). max가 있으면 요금 구간의 경계 가까이라 두 값 사이 */
export interface MoveFarePart {
  label: string;
  /** 요금표(japanFare.ts의 FARE_SOURCES) */
  source: 'jrkyushu' | 'osakametro';
  yen: number;
  max?: number;
  /** 범위일 때 가장 그럴듯한 값 */
  mid?: number;
}

/** 이동 하나의 요금(어른 한 명) */
export interface MoveFare {
  currency: 'JPY';
  /** 셈한 합계. 하나라도 모르면 비움 */
  yen?: number;
  max?: number;
  parts?: MoveFarePart[];
  /** 요금표가 없는 회사 · 열차 */
  unknown?: string[];
  /** 사용자가 직접 적은 요금. 있으면 셈한 값보다 먼저 */
  manual?: number;
}

/** 일정 사이 이동 요약: 걸린 시간(분), 수단(3호선, 버스 146, 도보 …), 선택 수단 아이콘, 상세 교통편 정보 */
export type Move = {
  min?: number;
  by?: string;
  mode?: 'walk' | 'car' | 'bus' | 'train' | 'plane' | 'ship';
  detail?: string;
  info?: TransitInfo;
  /** 직접 적은 정거장 합계 · 비용(어른 한 명, currency 없으면 원). 있으면 셈한 값보다 먼저(services/moveSummary.ts) */
  stops?: number;
  cost?: number;
  currency?: 'KRW' | 'JPY';
  /** 같은 구간에 함께 저장한 다른 이동(services/moveOptions.ts). 이 이동이 「채택」이고 시간 · 지도 선은 채택한 것으로만 정한다 */
  others?: MoveOption[];
};

/** 대표(나)와 다른 데서 오는 사람들의 이동 */
export type PartyMove = Move & { who: string[] };

/** 일행 한 사람. me는 이 플랜을 보는 나(한 사람) */
export interface Traveler {
  id: string;
  name: string;
  me?: boolean;
}

/** 채택하지 않고 담아 둔 이동 하나 */
export type MoveOption = Omit<Move, 'others'> & {
  id: string;
  /** 타임라인에도 보이기 */
  shown?: boolean;
};

export type MealKind = 'breakfast' | 'lunch' | 'dinner' | 'snack';
export const MEAL_LABEL: Record<MealKind, string> = { breakfast: '아침', lunch: '점심', dinner: '저녁', snack: '간식' };

/** 시각에 맞는 끼니: 10:30 전 아침, 15:00 전 점심, 그 뒤 저녁 */
export function mealAt(time?: string): MealKind {
  if (!time) return 'lunch';
  return time < '10:30' ? 'breakfast' : time < '15:00' ? 'lunch' : 'dinner';
}

/** 경유지 한 곳 */
export type Via = { place: string; time?: string };

export type TransportKind = 'flight' | 'train' | 'bus';

/** 좌석 한 구간: 첫 구간은 출발부터, 다음 구간은 from(역 · 공항 · 정류장)부터 이 좌석으로 바뀐다 */
export interface SeatPart {
  from?: string;
  /** 기차 호차 */
  car?: string;
  seat?: string;
}

export interface Transport {
  kind: TransportKind;
  /** 항공사 · 코레일/SRT · 버스 회사 */
  carrier?: string;
  /** 편명 · 열차 번호 · 버스 번호(노선) */
  number?: string;
  from?: string;
  /** 경유지(역 · 공항 · 정류장), 지나는 차례대로. time은 그곳 시각(HH:MM, 선택) */
  via?: Via[];
  to?: string;
  /** 도착 날짜(YYYY-MM-DD, 출발과 다를 때만)와 시각(HH:MM). 출발은 일정의 date · time */
  arriveDate?: string;
  arriveTime?: string;
  /** 비행기: 터미널 · 게이트, 버스: 승차홈 */
  terminal?: string;
  /** 이용자(탑승자) */
  passengers?: string;
  seats?: SeatPart[];
  /** 승차권 번호 · 예약번호(PNR) */
  ticketNo?: string;
  /** 좌석 등급(일반실 · 특실 · 이코노미 …) */
  seatClass?: string;
  /** 결제 수단별 금액(포인트 + 간편결제처럼 나눠 냈을 때). price는 그 합 */
  payments?: { method: string; amount?: number }[];
  /** 예매처(예: 코레일톡, Agoda, 항공사 누리집) */
  site?: string;
  price?: number;
  currency?: string;
  /** 영수증의 결제 일시 YYYY-MM-DDTHH:MM */
  paidAt?: string;
  /** 영수증 사진: 줄인 JPEG(data URL). 플랜 문서 크기(1MB) 때문에 작게 */
  receipt?: string;
  memo?: string;
}

export const TRANSPORT_LABEL: Record<TransportKind, { name: string; icon: string; carrier: string; number: string; place: string; ticket: string; terminal: string }> = {
  flight: { name: '비행기', icon: 'plane', carrier: '항공사', number: '편명', place: '공항', ticket: '예약번호(PNR)', terminal: '터미널 · 게이트' },
  train: { name: '기차', icon: 'train', carrier: '운영사', number: '열차 번호', place: '역', ticket: '승차권 번호', terminal: '' },
  bus: { name: '버스', icon: 'bus', carrier: '버스 회사', number: '버스 번호', place: '터미널', ticket: '승차권 번호', terminal: '승차홈' },
};

/** 교통편 경로: 「서울 → 부산」. 출발 · 도착이 없으면 '' */
export function transportRoute(t: Transport) {
  return t.from || t.to ? `${t.from ?? '?'} → ${t.to ?? '?'}` : '';
}

/** 교통편 열차 · 편 이름: 「KTX 101」(없으면 종류 이름) */
export function transportVehicle(t: Transport) {
  return [t.carrier, t.number].filter(Boolean).join(' ') || TRANSPORT_LABEL[t.kind].name;
}

/** 저장하는 이름: 경로가 먼저(가장 중요), 그다음 열차 · 편 이름. 「서울 → 부산 · KTX 101」 */
export function transportTitle(t: Transport) {
  const route = transportRoute(t);
  return route ? `${route} · ${transportVehicle(t)}` : transportVehicle(t);
}

/** 숙박 결제 방식 */
export type StayPayment = 'prepaid' | 'onsite';

/** 숙박 가격에 고를 수 있는 화폐. 맨 앞이 기본 */
export const CURRENCIES = ['KRW', 'USD', 'JPY', 'EUR', 'CNY', 'TWD', 'VND', 'THB', 'HKD', 'SGD', 'GBP'] as const;

/** 숙박 예약 하나. 체크인 날 밤부터 체크아웃 전날 밤까지 묵는다 */
/** 숙소에 들르는 때. 시각이 없으면 아직 정하지 않은 것 */
export interface StayVisit {
  date: string;
  time?: string;
}

export interface Stay {
  id: string;
  /** 상호명 */
  name: string;
  address?: string;
  /** 영문 주소(해외 숙소 · 택시용) */
  addressEn?: string;
  /** 숙소 좌표(지도 거점 · 경로 경유지 포함용, 선택) */
  lat?: number;
  lng?: number;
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
  /** 예약한 곳(예: Agoda, Booking.com, 호텔 누리집, 전화) */
  site?: string;
  /** 예약 화면 주소(예약 확인 페이지). 플랫폼을 누르면 여기로 */
  bookingUrl?: string;
  /** 예약 화면 캡처(줄인 JPEG data URL). 예약 화면 주소가 없으면 플랫폼을 누를 때 이것을 보인다 */
  capture?: string;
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
  /** 특이사항. 타임라인 둘째 줄에 보인다. 저장은 private이라 공유하지 않는다 */
  memo?: string;
  /** 주차공간 · 추천 주차장 */
  parking?: ParkingInfo;
  /** 평점(AI가 모은 글). 예: 「구글 4.3 (1,204)」 */
  rating?: string;
  /** 실제로 들르는 때들(예약 날짜와 따로). 없으면 체크인할 때 한 번, 빈 목록이면 예약만 하고 들르지 않음 */
  visits?: StayVisit[];
  /** 묵는 사람들(Plan.travelers의 id). 없으면 모두 */
  who?: string[];
  /** 다른 곳(출처)에서 가져온 숙박이면 그 표시 */
  src?: ItemSrc;
}

export type StayInput = Omit<Stay, 'id'>;

/** 묵는 밤 수 */
export function nightsOf(s: Pick<Stay, 'checkIn' | 'checkOut'>) {
  return Math.max(0, Math.round((Date.parse(s.checkOut) - Date.parse(s.checkIn)) / 86_400_000));
}

export function compareStays(a: Stay, b: Stay) {
  return a.checkIn.localeCompare(b.checkIn) || a.checkOut.localeCompare(b.checkOut) || a.name.localeCompare(b.name);
}

/** BYOS 실시간 공유 링크에서 받아 연동된 플랜의 출처 · 버전 비교 상태 (SH BYOS byos-link-sync 표준) */
export type LinkedStatus = 'linked' | 'update-available' | 'broken';

export interface PlanImportedFrom {
  /** 원본 실시간 공유 참조 (예: #s/gd/{fileId}, #s/url/..., #s/od/...) */
  ref: string;
  title?: string;
  /** 내가 마지막으로 받아 반영한 원본 rev */
  rev: number;
  /** 가장 최근 확인한 원본의 rev (remoteRev > rev이면 업데이트 있음) */
  remoteRev?: number;
  importedAt: string;
  lastCheckedAt?: string;
  status: LinkedStatus;
}

/** BYOS 공유 사본(Google Drive shared/{id}.share.json) 메타 */
export interface PlanByosShare {
  id: string;
  provider: 'gdrive' | 'onedrive' | 'github' | 'url';
  fileId: string;
  audience: 'anyone' | 'emails';
  emails?: string[];
  /** ISO 8601 만료 시각 */
  expiresAt?: string;
  scope?: { from?: string; to?: string; memo: boolean; seats: boolean; booking: boolean; actual: boolean };
  sourceHash?: string;
}

/** 플랜 기본정보(플랜 맨 위에 보인다): 이동 방법 · 일행 · 숙소 같은 조건을 적은 글. 공유 사본에는 넣지 않는다 */
export interface PlanBasics {
  text: string;
  /** 여행 문진표에서 고른 조건 */
  survey?: PlanSurvey;
  /** 일행에게 부탁한 문진과 답 */
  companions?: Companion[];
}

export interface Plan {
  id: string;
  title: string;
  basics?: PlanBasics;
  /** 일행. 두 사람부터 일정마다 「누구」를 고를 수 있다(services/party.ts) */
  travelers?: Traveler[];
  entries: PlanEntry[];
  stays: Stay[];
  /** 실제 동선(myLore 위치 기록에서 가져옴). 계획(entries)과 따로 두고 계획은 바꾸지 않는다 */
  actual?: ActualTrack;
  /** 다른 곳(예: 회사 관리 앱)에서 복사해 온 플랜이면 그 출처. 확인 위치(비밀 주소)는 sources 문서에 따로 */
  source?: PlanSource;
  /** BYOS 낙관적 동시성 버전 번호(수정할 때마다 +1) */
  rev?: number;
  /** BYOS 실시간 공유 링크에서 받아온 경우 원본 연동 · 업데이트 감지 상태 */
  importedFrom?: PlanImportedFrom;
  /** 이 플랜에서 발급한 BYOS 클라우드 공유 사본 목록 */
  byosShares?: PlanByosShare[];
  /** 숨김 여부(「플랜 관리」의 「일정 숨기기」). 숨기면 기본 목록 · 홈에서 감추고 사이드바 「숨긴 일정」에서 복원 가능 */
  hidden?: boolean;
  /** 원본 사용자 메타(meta.owner, 헤더 · 공유 서랍 타이틀 표시용) */
  owner?: { name?: string; email?: string };
  /** 마지막 수정 시각(ISO 8601, meta.updatedAt) */
  updatedAt?: string;
}

/**
 * 업데이트 시각을 현재 시각 기준으로 간결하게 표시한다.
 * - 이번 해면 해 생략, 이번 달이면 월 생략, 오늘이면 일 생략(최소 HH:MM)
 */
export function formatCompactUpdatedAt(iso?: string, now = new Date()): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const time = `${hh}:${mm}`;
  if (d.getFullYear() !== now.getFullYear()) {
    return `${d.getFullYear()}.${d.getMonth() + 1}.${d.getDate()} ${time}`;
  }
  if (d.getMonth() !== now.getMonth()) {
    return `${d.getMonth() + 1}.${d.getDate()} ${time}`;
  }
  if (d.getDate() !== now.getDate()) {
    return `${d.getDate()}일 ${time}`;
  }
  return time;
}

export function formatPlanHeaderMeta(ownerName?: string, updatedAt?: string): string | undefined {
  const parts = [ownerName?.trim(), formatCompactUpdatedAt(updatedAt)].filter(Boolean);
  return parts.length ? parts.join(' · ') : undefined;
}

/**
 * 플랜의 출처: 어디의 어느 플랜을 몇 판까지 가져왔는지. 원본이 바뀌면 바뀐 것만 더 가져온다(설계: services/feedMerge.ts).
 * 확인 위치(토큰이 든 읽기 주소)는 비밀 값이라 여기 두지 않고 `plans/{uid}/sources/{planId}`(SourceDoc)에 둔다.
 */
export interface PlanSource {
  /** 원본이 알려 준 출처 이름(관리 앱 주소 이름) */
  host: string;
  /** 원본 플랜 id · 코드 · 제목 · 상태(가져올 때) */
  planId: string;
  code?: string;
  title?: string;
  status?: string;
  /** 가져온 원본 일정 판 번호와 그 판이 바뀐 때 */
  version: number;
  changedAt?: string;
  /** 마지막으로 가져온 때(ISO) */
  importedAt: string;
  /** 가져온 적 있는 원본 항목(일정 번호 · 숙박 열쇠). 내가 지운 것을 되살리지 않으려고 */
  seen: string[];
}

/** `plans/{uid}/sources/{planId}`: 확인 위치와 가져온 변경 기록. 주인만 읽고 쓴다 */
export interface SourceDoc {
  /** 확인 위치: 토큰이 든 읽기 주소(비밀 값) */
  url: string;
  /** 마지막으로 확인한 때(ISO)와 결과(ok: 닿음, gone: 원본에 닿지 않음 — 주소 끊김 · 배정 빠짐 · 플랜 지움) */
  checkedAt?: string;
  reach?: 'ok' | 'gone';
  /** 가져온 변경 기록(새것이 앞, 100개까지) */
  log?: SourceLog[];
}

export interface SourceLog {
  /** 가져온 때(ISO)와 원본 판 */
  at: string;
  v: number;
  lines: string[];
}

/** 실제로 머문 곳 하나(150m 안에 10분 넘게). 집 근처는 좌표 없이 이름 「집」만 */
export interface ActualVisit {
  /** 머물기 시작한 날 YYYY-MM-DD와 시각 HH:MM */
  date: string;
  start: string;
  /** 다른 날에 끝났으면 그 날 */
  endDate?: string;
  end: string;
  /** 머문 분 */
  min: number;
  /** 거점 이름(myLore에서 붙인 이름), 모르면 「?」 */
  name: string;
  lat?: number;
  lng?: number;
}

/** 하루의 기록: 기록 수 · 처음 · 끝 · 가장 긴 빈 시간과 줄인 경로(「위도,경도,HH:MM」을 ;로 이음) */
export interface ActualDay {
  date: string;
  records: number;
  first?: string;
  last?: string;
  maxGapMin?: number;
  track: string;
}

export interface ActualTrack {
  /** 어디서 가져왔나(예: myLore) */
  source: string;
  from: string;
  to: string;
  importedAt: string;
  days: ActualDay[];
  visits: ActualVisit[];
  /**
   * 사람이 붙인 메모(머문 곳 키 「YYYY-MM-DD HH:MM」 → 이름 · 바뀐 일정). 계획(entries)은 그대로 두고 여기에만 적는다.
   * forEntry가 있으면 그 계획 일정이 이 머문 곳으로 바뀐 것: 화면에서 계획에 취소선을 긋고 아래에 바뀐 일정을 보인다
   */
  notes?: Record<string, ActualNote>;
  /** 실제로는 하지 않은(취소된) 계획 일정 id. 화면에서 취소선만 긋는다 */
  cancelled?: string[];
  /**
   * 「!」(계획과 다름)에서 사람이 정한 것: 계획 일정 id → actual(기록대로: 실제 시각을 받아들임) ·
   * plan(계획대로 했음: 기록이 틀림). 정하면 그 일정은 실제와 맞춘 것으로 보고 「!」를 내린다
   */
  decided?: Record<string, 'actual' | 'plan'>;
}

export interface ActualNote {
  /** 머문 곳 이름(사람이 적음) */
  label?: string;
  /** 이 머묾으로 바뀐 계획 일정 id */
  forEntry?: string;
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

/** 플랜의 기간: 일정 날짜와 숙박(체크인 ~ 체크아웃)을 모두 덮는 첫날 ~ 끝날(YYYY-MM-DD). 날짜가 없으면 null */
export function planRange(plan: Plan): { start: string; end: string } | null {
  const dates = [
    ...plan.entries.map((e) => e.date),
    ...(plan.stays ?? []).flatMap((s) => [s.checkIn, s.checkOut]),
  ].filter(Boolean).sort();
  return dates.length ? { start: dates[0], end: dates[dates.length - 1] } : null;
}

/** 오늘(기기 시간대) YYYY-MM-DD */
export function todayStr(now = new Date()) {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

/** YYYY-MM-DD에서 n일 뒤(앞이면 음수)의 YYYY-MM-DD */
export function addDays(date: string, n: number) {
  const [y, m, d] = date.split('-').map(Number);
  return todayStr(new Date(y, m - 1, d + n));
}

/**
 * 기본으로 보일 플랜: 오늘이 기간 안에 든 플랜(여럿이면 늦게 시작한 것),
 * 없으면 오늘에서 가장 가까운 플랜(거리가 같으면 앞으로 올 플랜). 날짜 있는 플랜이 없으면 null.
 */
export function defaultPlan(plans: Plan[], today = todayStr()): Plan | null {
  const day = (d: string) => Date.parse(d) / 86_400_000;
  const t = day(today);
  let best: { plan: Plan; dist: number; ahead: boolean; start: string } | null = null;
  for (const plan of plans) {
    const r = planRange(plan);
    if (!r) continue;
    const ahead = r.start > today;
    const dist = r.start <= today && today <= r.end ? 0 : ahead ? day(r.start) - t : t - day(r.end);
    const better =
      !best || dist < best.dist ||
      (dist === best.dist && (ahead !== best.ahead ? ahead : r.start > best.start));
    if (better) best = { plan, dist, ahead, start: r.start };
  }
  return best?.plan ?? null;
}

export function hasPoint(e: PlanEntry): e is PlanEntry & { lat: number; lng: number } {
  return typeof e.lat === 'number' && typeof e.lng === 'number';
}
