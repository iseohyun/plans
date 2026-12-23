/**
 * 숙박 주소 검색 서비스:
 * 1) 국내 주소: Daum(Kakao) 우편번호 서비스(무료 · 키 불필요)를 동적 로드해
 *    도로명주소 / 지번주소 선택 및 공식 영문주소를 한 번에 받아온다.
 * 2) 해외 주소: OpenStreetMap Nominatim(accept-language=en)으로 검색해 주소와 영문주소를 채운다.
 */

const DAUM_POSTCODE_URL = 'https://t1.daumcdn.net/mapjsapi/bundle/postcode/prod/postcode.v2.js';

export interface KoreanAddressPick {
  selectedType: 'R' | 'J';
  roadAddress: string;
  jibunAddress: string;
  roadAddressEnglish: string;
  jibunAddressEnglish: string;
  /** 사용자가 고른 주소(도로명 또는 지번) */
  address: string;
  /** 고른 주소에 대응하는 영문 주소 */
  addressEn: string;
  buildingName?: string;
}

interface DaumPostcodeData {
  userSelectedType: 'R' | 'J';
  roadAddress?: string;
  autoRoadAddress?: string;
  jibunAddress?: string;
  autoJibunAddress?: string;
  roadAddressEnglish?: string;
  autoRoadAddressEnglish?: string;
  jibunAddressEnglish?: string;
  autoJibunAddressEnglish?: string;
  buildingName?: string;
}

interface DaumPostcodeCtor {
  new (opts: {
    oncomplete: (data: DaumPostcodeData) => void;
    onclose?: (state: string) => void;
  }): {
    open: (opts?: { q?: string; popupTitle?: string }) => void;
  };
}

let scriptPromise: Promise<DaumPostcodeCtor> | null = null;

function loadDaumPostcode(): Promise<DaumPostcodeCtor> {
  const g = window as unknown as { daum?: { Postcode?: DaumPostcodeCtor } };
  if (g.daum?.Postcode) return Promise.resolve(g.daum.Postcode);
  if (scriptPromise) return scriptPromise;
  scriptPromise = new Promise((resolve, reject) => {
    const el = document.createElement('script');
    el.src = DAUM_POSTCODE_URL;
    el.async = true;
    el.onload = () => {
      if (g.daum?.Postcode) resolve(g.daum.Postcode);
      else {
        scriptPromise = null;
        reject(new Error('주소 검색 스크립트를 초기화하지 못했습니다.'));
      }
    };
    el.onerror = () => {
      scriptPromise = null;
      reject(new Error('주소 검색 서비스를 불러오지 못했습니다. 인터넷 연결을 확인해 주세요.'));
    };
    document.head.appendChild(el);
  });
  return scriptPromise;
}

/** 국내 도로명 · 지번 주소 검색 팝업을 열고 선택한 주소 + 영문 주소를 반환한다 */
export async function openKoreanAddressSearch(initialQuery?: string): Promise<KoreanAddressPick | null> {
  const Postcode = await loadDaumPostcode();
  return new Promise((resolve) => {
    let settled = false;
    const done = (val: KoreanAddressPick | null) => {
      if (settled) return;
      settled = true;
      resolve(val);
    };
    new Postcode({
      oncomplete: (data) => {
        const road = (data.roadAddress || data.autoRoadAddress || '').trim();
        const jibun = (data.jibunAddress || data.autoJibunAddress || '').trim();
        const roadEn = (data.roadAddressEnglish || data.autoRoadAddressEnglish || '').trim();
        const jibunEn = (data.jibunAddressEnglish || data.autoJibunAddressEnglish || '').trim();
        const selectedType: 'R' | 'J' = data.userSelectedType === 'J' && jibun ? 'J' : road ? 'R' : 'J';
        const address = selectedType === 'R' ? road || jibun : jibun || road;
        const addressEn = selectedType === 'R' ? roadEn || jibunEn : jibunEn || roadEn;
        done({
          selectedType,
          roadAddress: road,
          jibunAddress: jibun,
          roadAddressEnglish: roadEn,
          jibunAddressEnglish: jibunEn,
          address,
          addressEn,
          buildingName: data.buildingName?.trim() || undefined,
        });
      },
      onclose: () => done(null),
    }).open({
      ...(initialQuery?.trim() ? { q: initialQuery.trim() } : {}),
      popupTitle: '숙박 주소 검색',
    });
  });
}

export interface GlobalAddressResult {
  address: string;
  addressEn: string;
}

/** 해외 숙소 등 Nominatim 영문 주소 검색(「해외 검색」 버튼 클릭 시에만 호출) */
export async function searchGlobalAddress(query: string): Promise<GlobalAddressResult[]> {
  const q = query.trim();
  if (!q) return [];
  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&accept-language=en&q=${encodeURIComponent(q)}`;
  const res = await fetch(url, { referrerPolicy: 'strict-origin-when-cross-origin' });
  if (!res.ok) throw new Error(`해외 주소 검색 실패 (HTTP ${res.status})`);
  const rows = (await res.json()) as Array<{ display_name: string }>;
  return rows.map((r) => ({
    address: r.display_name,
    addressEn: r.display_name,
  }));
}
