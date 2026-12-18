/**
 * 다른 곳의 일정 읽기 주소(피드). 회사 관리 앱 같은 곳이 직원에게 주는 「읽기 주소」로 플랜 일정을 받는다.
 * - 주소에는 비밀 토큰(p_token)이 들어 있다. 화면 · 콘솔 · 오류 글에 주소를 그대로 보이지 않는다.
 *   저장은 Firestore의 주인만 읽는 문서(plans/{uid}/sources/{planId})에만 한다.
 * - 응답은 늘 셋 중 하나다: 전체(일정과 판 번호), 그대로(가진 판 = 지금 판), null(주소 끊김 · 배정 빠짐 · 플랜 지움).
 * - 가진 판을 p_since로 보내면 바뀌지 않았을 때 「그대로」만 온다(작은 응답).
 */

/** 원본의 일정 항목 하나. id는 원본 플랜 안의 고정 번호(바뀌지 않고, 지운 번호는 다시 쓰지 않음) */
export interface FeedItem {
  id: number;
  /** 일차(1부터) */
  d: number;
  /** 시작 · 끝 시각 HH:MM */
  s?: string;
  e?: string;
  /** meet 집합 · task 수속(내부) · flight 항공 · move 이동 · visit 관광 · meal 식사 · hotel 숙소 · free 자유 */
  kind?: string;
  title?: string;
  /** 장소 키(places), 이동은 from · to · via */
  place?: string;
  from?: string;
  to?: string;
  via?: string;
  /** 시각을 어림한 것(가져오지 않음) */
  est?: boolean;
  note?: string;
  km?: number;
  min?: number;
  /** 조식 · 중식 · 석식 */
  meal?: string;
}

export interface FeedPlace {
  name?: string;
  /** 현지 이름 */
  ja?: string;
  lat?: number;
  lon?: number;
  addr?: string;
  tel?: string;
  hotel?: boolean;
  /** 미정 메모 */
  tbd?: string | boolean;
  /** 지도 밖(좌표를 쓰지 않음) */
  offmap?: boolean;
}

export interface FeedDay {
  d: number;
  /** 그날 밤 숙소(장소 키) */
  hotel?: string | null;
  meals?: string[];
  summary?: string;
}

export interface FeedFlight {
  airline?: string;
  no?: string;
  from?: string;
  to?: string;
  date?: string;
  dep?: string;
  arr?: string;
  dur?: string | number;
  team?: string;
}

export interface FeedItinerary {
  dates?: string[];
  dateLabels?: string[];
  items?: FeedItem[];
  places?: Record<string, FeedPlace>;
  days?: FeedDay[];
  flights?: FeedFlight[];
  meeting?: unknown;
}

export interface Feed {
  /** 원본이 알려 주는 출처 이름(관리 앱 주소 이름) */
  source: string;
  /** 원본 플랜 id · 코드 · 제목 · 기간 · 상태 */
  id: string;
  code?: string;
  title?: string;
  group_name?: string;
  start_date?: string;
  end_date?: string;
  pax?: number;
  /** draft 작성 중 · confirmed 확정 · done 종료 · cancelled 취소 */
  status?: string;
  /** 일정 판 번호(일정이 바뀐 저장마다 1씩 오름)와 그 판이 바뀐 때 */
  version: number;
  changed_at?: string;
  itinerary: FeedItinerary;
}

export type FeedResult = { kind: 'full'; feed: Feed } | { kind: 'unchanged'; version: number } | { kind: 'gone' };

export const FEED_STATUS_LABEL: Record<string, string> = {
  draft: '작성 중',
  confirmed: '확정',
  done: '종료',
  cancelled: '취소',
};

/** 사람이 붙여 넣은 읽기 주소를 검사하고 고르게 한다: https만, 토큰(p_token)이 있어야 하고, 가진 판(p_since)은 뺀다 */
export function normalizeFeedUrl(raw: string): string {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    throw new Error('주소 모양이 아닙니다. 관리 앱에서 「주소 복사」로 받은 주소를 그대로 붙여 넣어 주세요.');
  }
  if (u.protocol !== 'https:') throw new Error('https 주소만 받습니다.');
  if (!u.searchParams.get('p_token')) throw new Error('읽기 주소에 토큰(p_token)이 없습니다. 관리 앱의 「직원용 읽기 주소」를 붙여 넣어 주세요.');
  u.searchParams.delete('p_since');
  u.hash = '';
  return u.toString();
}

/** 화면에 보일 주소 이름: 호스트만(토큰은 보이지 않는다) */
export function feedHostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return '';
  }
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** 읽기 주소에서 일정을 받는다. since(가진 판)를 주면 그대로일 때 「그대로」만 온다. 통신 실패는 오류로 던진다 */
export async function fetchFeed(url: string, since?: number): Promise<FeedResult> {
  const u = new URL(normalizeFeedUrl(url));
  if (since != null) u.searchParams.set('p_since', String(since));
  let res: Response;
  try {
    res = await fetch(u.toString(), { cache: 'no-store', headers: { Accept: 'application/json' } });
  } catch {
    throw new Error('원본에 닿지 않습니다. 인터넷 연결을 확인해 주세요.');
  }
  if (!res.ok) throw new Error(`원본이 응답하지 않습니다(HTTP ${res.status}).`);
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    throw new Error('원본의 응답을 읽지 못했습니다(JSON이 아님).');
  }
  if (body == null) return { kind: 'gone' };
  if (!isObj(body)) throw new Error('원본의 응답 모양이 다릅니다.');
  if (body.unchanged === true && typeof body.version === 'number') return { kind: 'unchanged', version: body.version };
  if (typeof body.version !== 'number' || !isObj(body.itinerary) || typeof body.id !== 'string') {
    throw new Error('원본의 응답 모양이 다릅니다(판 번호 · 일정이 없음).');
  }
  return { kind: 'full', feed: body as unknown as Feed };
}
