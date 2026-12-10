/** 시도 17개(통계청 행정 코드)와 서울 자치구 25개. 경계 자료(public/geo)와 같은 코드. */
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

/** 일정의 지역을 짧게: 「서울 강남구」, 「부산」, 「일본」, 「국외」. 위치가 없으면 빈 글자 */
export function regionLabel(e: { scope?: string; regionCode?: string; sigunguCode?: string; country?: string }) {
  if (e.scope === 'overseas') return e.country || '국외';
  if (e.scope === 'domestic') {
    return [PROVINCE_NAME[e.regionCode ?? ''], GU_NAME[e.sigunguCode ?? '']].filter(Boolean).join(' ') || '국내';
  }
  return '';
}
