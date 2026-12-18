/** 시도 17개(통계청 행정 코드)와 서울 자치구 25개. 경계 자료(지도 자료 저장소의 국내 시도 · 서울 자치구)와 같은 코드. */
export const PROVINCES: [code: string, short: string][] = [
  ['11', '서울'], ['21', '부산'], ['22', '대구'], ['23', '인천'], ['24', '광주'], ['25', '대전'],
  ['26', '울산'], ['29', '세종'], ['31', '경기'], ['32', '강원'], ['33', '충북'], ['34', '충남'],
  ['35', '전북'], ['36', '전남'], ['37', '경북'], ['38', '경남'], ['39', '제주'],
];

export const SEOUL_GU: [code: string, name: string][] = [
  ['11010', '종로구'], ['11020', '중구'], ['11030', '용산구'], ['11040', '성동구'], ['11050', '광진구'],
  ['11060', '동대문구'], ['11070', '중랑구'], ['11080', '성북구'], ['11090', '강북구'], ['11100', '도봉구'],
  ['11110', '노원구'], ['11120', '은평구'], ['11130', '서대문구'], ['11140', '마포구'], ['11150', '양천구'],
  ['11160', '강서구'], ['11170', '구로구'], ['11180', '금천구'], ['11190', '영등포구'], ['11200', '동작구'],
  ['11210', '관악구'], ['11220', '서초구'], ['11230', '강남구'], ['11240', '송파구'], ['11250', '강동구'],
];

const PROVINCE_NAME: Record<string, string> = Object.fromEntries(PROVINCES);

/** 시도 짧은 이름(예: 11 → 서울). 모르는 코드면 빈 글자 */
export const provinceShort = (code?: string) => PROVINCE_NAME[code ?? ''] ?? '';
const GU_NAME: Record<string, string> = Object.fromEntries(SEOUL_GU);
/** 서울 자치구 이름(예: 11010 → 종로구). 모르는 코드면 빈 글자 */
export const seoulGuName = (code?: string) => GU_NAME[code ?? ''] ?? '';

/**
 * 일본 도도부현 47개의 한국어 짧은 이름(전국지방공공단체 코드 01~47 차례). 일본 지역 코드는 앞에 jp를 붙인다(jp40 후쿠오카).
 * 경계 자료(지도 자료 저장소의 일본 도도부현, 그 저장소의 tools/build-jp.mjs가 만듦)와 같은 이름.
 */
const JAPAN_PREF_SHORT = ('홋카이도 아오모리 이와테 미야기 아키타 야마가타 후쿠시마 이바라키 도치기 군마 사이타마 지바 도쿄 가나가와 니가타 '
  + '도야마 이시카와 후쿠이 야마나시 나가노 기후 시즈오카 아이치 미에 시가 교토 오사카 효고 나라 와카야마 돗토리 시마네 '
  + '오카야마 히로시마 야마구치 도쿠시마 가가와 에히메 고치 후쿠오카 사가 나가사키 구마모토 오이타 미야자키 가고시마 오키나와').split(' ');

/** 일본 도도부현 코드(jp01 ~ jp47)인지 */
export const isJapanRegion = (code?: string) => /^jp(0[1-9]|[1-3]\d|4[0-7])$/.test(code ?? '');
/** 일본 도도부현 짧은 이름(예: jp40 → 후쿠오카). 일본 코드가 아니면 빈 글자 */
export const japanPrefShort = (code?: string) => (isJapanRegion(code) ? JAPAN_PREF_SHORT[Number(code!.slice(2)) - 1] : '');

/** 일정의 지역을 짧게: 「서울 강남구」, 「부산」, 「일본 후쿠오카」, 「미국」, 「국외」. 위치가 없으면 빈 글자 */
export function regionLabel(e: { scope?: string; regionCode?: string; sigunguCode?: string; country?: string }) {
  if (e.scope === 'overseas') {
    const pref = japanPrefShort(e.regionCode);
    return pref ? `${e.country || '일본'} ${pref}` : e.country || '국외';
  }
  if (e.scope === 'domestic') {
    return [PROVINCE_NAME[e.regionCode ?? ''], GU_NAME[e.sigunguCode ?? '']].filter(Boolean).join(' ') || '국내';
  }
  return '';
}
