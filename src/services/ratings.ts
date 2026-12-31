/** 적어 둔 평점 글(details.rating) 읽기. 앱이 평점을 받아 오지는 않는다 */
export interface Rating {
  /** 플랫폼 이름(네이버 · 카카오 · 구글 · 야후 …) */
  site: string;
  score: number;
  /** 만점(5 또는 10) */
  max: number;
  count?: number;
}

/** 전체 평균을 고른 값 */
export const AVERAGE = '평균';
const NAMES: [RegExp, string][] = [
  [/네이버|naver/i, '네이버'],
  [/카카오|kakao/i, '카카오'],
  [/구글|google/i, '구글'],
  [/야후|yahoo/i, '야후'],
];
const ORDER = NAMES.map(([, n]) => n);

/** 「네이버 4.52 (1,830) · 카카오 4.1 (320) · 부킹닷컴 8.7/10」 → 플랫폼마다 하나 */
export function parseRatings(text: unknown): Rating[] {
  if (typeof text !== 'string') return [];
  const out: Rating[] = [];
  for (const m of text.matchAll(/([^\d\s·,;/()|][^\d·,;/()|]*?)\s*[:：]?\s*(\d{1,2}(?:\.\d+)?)(?:\s*\/\s*(5|10)(?:\.0)?(?!\d))?(?:\s*점)?(?:\s*\(\s*(\d[\d,]*)[^)]*\))?/g)) {
    const raw = m[1].trim();
    const site = NAMES.find(([re]) => re.test(raw))?.[1] ?? raw;
    const score = Number(m[2]);
    const max = m[3] ? Number(m[3]) : score > 5 ? 10 : 5;
    if (!site || score <= 0 || score > max || out.some((r) => r.site === site)) continue;
    out.push({ site, score, max, count: m[4] ? Number(m[4].replace(/,/g, '')) : undefined });
  }
  return out;
}

export const ratingsOf = (p: { details?: Record<string, unknown> }) => parseRatings(p.details?.rating ?? p.details?.['평점']);

/** AI의 평점 수집이 거부된 사이트 */
export const REFUSED = '네이버';
/** 수집이 거부된 날(가장 최근). `details.ratingRefused`: 「네이버 2026-12-31」 */
export function refusedOn(places: { details?: Record<string, unknown> }[]): string | undefined {
  const days = places.map((p) => {
    const v = p.details?.ratingRefused;
    return typeof v === 'string' ? (/네이버\D*(\d{4}-\d{2}-\d{2})/.exec(v)?.[1] ?? '') : '';
  });
  return days.sort().pop() || undefined;
}

/** 후보들에 하나라도 적힌 플랫폼(네이버 · 카카오 · 구글 · 야후, 나머지는 나온 차례) */
export function ratingSites(lists: Rating[][]): string[] {
  const all = [...new Set(lists.flatMap((l) => l.map((r) => r.site)))];
  const rank = (s: string) => (ORDER.includes(s) ? ORDER.indexOf(s) : ORDER.length);
  return all.sort((a, b) => rank(a) - rank(b));
}

export interface ShownRating {
  /** 5점 만점으로 맞춘 값(막대 길이) */
  five: number;
  /** 화면에 적는 글 */
  text: string;
}

/** 고른 플랫폼의 평점. 평균은 플랫폼마다 같은 무게로, 5점 만점으로 맞춰 낸다 */
export function shownRating(list: Rating[], site: string): ShownRating | null {
  if (site === AVERAGE) {
    if (!list.length) return null;
    const five = list.reduce((n, r) => n + (r.score / r.max) * 5, 0) / list.length;
    // 평가 수를 적지 않은 플랫폼은 합계에서 빠진다. 하나도 없으면 점수만
    const count = list.reduce((n, r) => n + (r.count ?? 0), 0);
    return { five, text: `${five.toFixed(1)}${count ? ` (${count.toLocaleString()})` : ''}` };
  }
  const r = list.find((x) => x.site === site);
  if (!r) return null;
  return { five: (r.score / r.max) * 5, text: `${r.score}${r.max === 10 ? '/10' : ''}${r.count !== undefined ? ` (${r.count.toLocaleString()})` : ''}` };
}
