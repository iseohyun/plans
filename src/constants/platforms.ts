/**
 * 예약 플랫폼 이름 → 그 플랫폼의 예약 확인 화면(주소를 확실히 아는 곳만, 나머지는 첫 화면). 폰에서는 앱이 있으면 앱으로 이어진다.
 * 예약 화면 주소(stay.bookingUrl)가 없고 캡처도 없을 때 플랫폼 이름을 누르면 여기로 간다.
 */
const PLATFORMS: [RegExp, string][] = [
  [/booking|부킹닷컴/i, 'https://secure.booking.com/mytrips.html'],
  [/agoda|아고다/i, 'https://www.agoda.com/ko-kr'],
  [/airbnb|에어비앤비/i, 'https://www.airbnb.co.kr/trips'],
  [/expedia|익스피디아/i, 'https://www.expedia.co.kr/trips'],
  [/hotels\.com|호텔스닷컴/i, 'https://kr.hotels.com/trips'],
  [/trip\.com|트립닷컴/i, 'https://kr.trip.com'],
  [/야놀자|yanolja/i, 'https://www.yanolja.com'],
  [/여기어때|yeogi|goodchoice/i, 'https://www.yeogi.com'],
  [/hostelworld/i, 'https://www.hostelworld.com'],
  [/rakuten|라쿠텐|楽天/i, 'https://travel.rakuten.co.jp'],
  [/jalan|자란|じゃらん/i, 'https://www.jalan.net'],
];

/** 링크로 열어도 되는 주소(http · https만). 아니면 null */
export function safeUrl(url?: string | null): string | null {
  const u = url?.trim();
  return u && /^https?:\/\//i.test(u) ? u : null;
}

/** 플랫폼 이름으로 찾은 주소. 모르는 플랫폼(전화 · 현장 등)이면 null */
export function platformUrl(site?: string): string | null {
  if (!site) return null;
  if (/^https?:\/\//i.test(site.trim())) return site.trim();
  return PLATFORMS.find(([re]) => re.test(site))?.[1] ?? null;
}
