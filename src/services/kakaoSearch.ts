import type { GeoResult } from './geocode';

/**
 * 국내 주소 · 장소 이름 → 좌표. 카카오맵 Web SDK의 services(주소 · 키워드 검색)만 쓴다. 지도는 그리지 않는다.
 *
 * - 키는 JavaScript 키다. 카카오 개발자 사이트에 등록한 도메인에서만 쓸 수 있고, 빌드할 때 VITE_KAKAO_JS_KEY로 넣는다(저장소에는 적지 않는다).
 *   키가 없으면 아무것도 받지 않고, geocode.ts가 Nominatim으로 찾는다.
 * - 「찾기」를 눌렀을 때만 부른다. 결과는 이번 접속 동안만 기억하고, 고른 위치만 일정에 저장한다.
 * - 무료 한도(개발자 계정에서 처음 켠 앱, 2026-07-21부터): 주소 · 키워드 검색 각각 월 100,000건.
 */
const KEY = (import.meta.env.VITE_KAKAO_JS_KEY as string | undefined)?.trim();
export const kakaoReady = !!KEY;
const WAIT_MS = 7000;

interface AddressRow {
  address_name: string;
  x: string;
  y: string;
  /** REGION · ROAD는 동이나 길까지만 찾은 것, REGION_ADDR · ROAD_ADDR는 번지까지 */
  address_type?: string;
  road_address?: { building_name?: string } | null;
}
interface PlaceRow {
  place_name: string;
  address_name: string;
  road_address_name?: string;
  x: string;
  y: string;
}
type Done<T> = (rows: T[], status: string) => void;
interface Services {
  Status: { OK: string; ZERO_RESULT: string };
  Geocoder: new () => { addressSearch: (q: string, done: Done<AddressRow>, opts?: { size?: number }) => void };
  Places: new () => { keywordSearch: (q: string, done: Done<PlaceRow>, opts?: { size?: number }) => void };
}
type KakaoMaps = { load: (done: () => void) => void; services?: Services };

let loading: Promise<Services> | null = null;

function limited<T>(run: (resolve: (v: T) => void, reject: (e: Error) => void) => void): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('Kakao search timed out')), WAIT_MS);
    run((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}

function loadServices(): Promise<Services> {
  loading ??= limited<Services>((resolve, reject) => {
    const el = document.createElement('script');
    el.src = `https://dapi.kakao.com/v2/maps/sdk.js?appkey=${encodeURIComponent(KEY!)}&libraries=services&autoload=false`;
    el.async = true;
    el.onload = () => {
      const maps = (window as unknown as { kakao?: { maps?: KakaoMaps } }).kakao?.maps;
      if (!maps) return reject(new Error('Kakao search did not start'));
      maps.load(() => (maps.services ? resolve(maps.services) : reject(new Error('Kakao search did not start'))));
    };
    // 등록하지 않은 도메인 · 틀린 키도 여기로 온다
    el.onerror = () => { el.remove(); reject(new Error('Kakao SDK did not load (domain or key?)')); };
    document.head.appendChild(el);
  }).catch((err) => {
    loading = null;
    throw err;
  });
  return loading;
}

const base = { countryCode: 'kr', country: '대한민국', adminNames: [], source: 'kakao' } as const;
const point = (r: { x: string; y: string }) => ({ lat: Number(r.y), lng: Number(r.x) });

export function fromAddress(r: AddressRow): GeoResult {
  const building = r.road_address?.building_name?.trim();
  return {
    ...base, adminNames: [], ...point(r), label: building ? `${building}, ${r.address_name}` : r.address_name,
    ...(r.address_type === 'ROAD' || r.address_type === 'REGION' ? { rough: true } : {}),
  };
}
export const fromPlace = (r: PlaceRow): GeoResult => ({ ...base, adminNames: [], ...point(r), label: `${r.place_name}, ${r.road_address_name || r.address_name}` });

/** 주소로 찾고, 주소가 아니면 장소 이름으로 찾는다. 없으면 빈 목록 */
export async function searchKakao(q: string): Promise<GeoResult[]> {
  const sv = await loadServices();
  const ask = <T>(call: (done: Done<T>) => void) =>
    limited<T[]>((resolve, reject) => call((rows, status) => {
      if (status === sv.Status.OK) resolve(rows);
      else if (status === sv.Status.ZERO_RESULT) resolve([]);
      else reject(new Error('Kakao search failed'));
    }));
  const addresses = (await ask<AddressRow>((done) => new sv.Geocoder().addressSearch(q, done, { size: 5 }))).map(fromAddress);
  if (addresses.some((r) => !r.rough)) return addresses.filter((r) => !r.rough);
  const places = (await ask<PlaceRow>((done) => new sv.Places().keywordSearch(q, done, { size: 5 }))).map(fromPlace);
  return places.length ? places : addresses;
}
