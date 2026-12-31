import { kakaoReady, searchKakao } from './kakaoSearch';

/**
 * 주소 · 장소 이름 → 좌표. 국내는 카카오(kakaoSearch.ts), 해외이거나 카카오에서 못 찾으면 OpenStreetMap의 공개 Nominatim 서버를 쓴다.
 *
 * Nominatim 이용 규칙(https://operations.osmfoundation.org/policies/nominatim/)을 이 파일에서 지킨다.
 * - 앱 전체에서 1초에 1건까지: 요청을 한 줄로 세우고 앞 요청과 1.1초 이상 띄운다.
 * - 자동완성 금지: 글자를 칠 때 부르지 않는다. 화면에서 「찾기」를 눌렀을 때만 부른다.
 * - 같은 검색을 되풀이하지 않는다: 이번 접속 동안 결과를 기억한다. 고른 좌표는 일정에 저장되므로 다시 묻지 않는다.
 * - 앱 식별: 브라우저가 보내는 Referer(사이트 주소)로 한다. 브라우저에서는 User-Agent를 바꿀 수 없다.
 * - 출처 표시: 검색 결과 옆과 지도에 「© OpenStreetMap 기여자」를 보인다(ODbL).
 * - 개인정보를 보내지 않는다: 화면에서 집 주소 같은 곳은 검색하지 말고 지도에서 직접 찍도록 안내한다.
 * 서버를 바꿔 달라는 요청을 받으면 ENDPOINT만 바꿔 다시 배포한다.
 */
const ENDPOINT = 'https://nominatim.openstreetmap.org/search';
const MIN_GAP_MS = 1100;

export interface GeoResult {
  /** 결과 전체 이름(주소) */
  label: string;
  lat: number;
  lng: number;
  /** ISO 두 글자 나라 코드, 소문자 */
  countryCode?: string;
  country?: string;
  /** 결과 주소를 이루는 이름들(시도 · 시군구 · 동 …). 지역을 정할 때 경계 자료보다 먼저 쓴다 */
  adminNames: string[];
  source?: 'kakao';
  /** 번지는 못 찾고 길이나 동까지만 찾은 것 */
  rough?: boolean;
}

/** 도로명 · 지번처럼 번호로 끝나는 주소인가: 「범어천로 62」 · 「남산동 92-1」 */
export const hasNumber = (q: string) => /(?:[로길동리가]|번지)\s*\d+(?:-\d+)?(?:번지)?$/.test(q.trim());

/** 번지를 찾았는데 길까지만 나왔으면 그렇게 표시하고, 구간마다 되풀이되는 같은 길은 하나로 */
export function markRough(q: string, rows: (GeoResult & { number?: string })[]): GeoResult[] {
  const wants = hasNumber(q);
  const seen = new Set<string>();
  return rows.flatMap(({ number, ...r }) => {
    if (!wants || number) return [r];
    const road = r.label.replace(/, \d{5}(?=,)/, '');
    if (seen.has(road)) return [];
    seen.add(road);
    return [{ ...r, rough: true }];
  });
}

const cache = new Map<string, GeoResult[]>();
let queue: Promise<unknown> = Promise.resolve();
let lastAt = 0;

function normalize(q: string) {
  return q.trim().replace(/\s+/g, ' ');
}

async function request(q: string): Promise<GeoResult[]> {
  const gap = lastAt + MIN_GAP_MS - Date.now();
  if (gap > 0) await new Promise((r) => setTimeout(r, gap));
  lastAt = Date.now();
  const url = `${ENDPOINT}?format=jsonv2&limit=5&addressdetails=1&accept-language=ko&q=${encodeURIComponent(q)}`;
  const res = await fetch(url, { referrerPolicy: 'strict-origin-when-cross-origin' });
  if (!res.ok) {
    throw new Error(
      res.status === 429 || res.status === 403
        ? '검색 서버가 잠시 요청을 받지 않습니다. 조금 뒤에 다시 찾거나 지도에서 직접 찍어 주세요.'
        : `검색하지 못했습니다 (${res.status})`,
    );
  }
  const rows = (await res.json()) as {
    display_name: string;
    lat: string;
    lon: string;
    address?: Record<string, string>;
  }[];
  return markRough(q, rows.map((r) => ({
    number: r.address?.house_number,
    label: r.display_name,
    lat: Number(r.lat),
    lng: Number(r.lon),
    countryCode: r.address?.country_code,
    country: r.address?.country,
    adminNames: Object.values(r.address ?? {}).filter((v): v is string => typeof v === 'string'),
  })));
}

const kakaoCache = new Map<string, GeoResult[]>();

/** 「찾기」를 눌렀을 때만 부른다. abroad면 카카오를 거치지 않는다(국내의 비슷한 이름이 나오지 않게) */
export async function searchPlace(query: string, abroad = false): Promise<GeoResult[]> {
  const q = normalize(query);
  if (!q) return [];
  if (kakaoReady && !abroad) {
    try {
      const rows = kakaoCache.get(q) ?? (await searchKakao(q));
      kakaoCache.set(q, rows);
      if (rows.length) return rows;
    } catch (err) {
      console.error('[plans] 카카오 검색 실패, Nominatim으로 찾습니다', err);
    }
  }
  return searchOsm(q);
}

function searchOsm(q: string): Promise<GeoResult[]> {
  const hit = cache.get(q);
  if (hit) return Promise.resolve(hit);
  const run = queue.then(() => request(q));
  // 실패해도 다음 요청이 줄을 이어 가게 한다.
  queue = run.catch(() => undefined);
  return run.then((results) => {
    cache.set(q, results);
    return results;
  });
}

/** 결과를 찾은 곳 */
export const creditOf = (results: GeoResult[]) => (results[0]?.source === 'kakao' ? { text: '검색: 카카오맵', href: 'https://map.kakao.com' } : GEOCODER_CREDIT);

export const GEOCODER_CREDIT = {
  text: '검색: Nominatim · © OpenStreetMap 기여자',
  href: 'https://www.openstreetmap.org/copyright',
};
