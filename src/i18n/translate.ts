/** 한국어 글 → 옮긴 글(순수 함수, 시험: scripts/i18n-test.mjs) */
export type Translate = (text: string) => string;

const KO = /[가-힣]/;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS: Record<string, string> = { 일: 'Sun', 월: 'Mon', 화: 'Tue', 수: 'Wed', 목: 'Thu', 금: 'Fri', 토: 'Sat' };
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** 어디서나 같은 꼴로 나오는 날짜 · 시간 */
const RULES: [RegExp, (...m: string[]) => string][] = [
  [/(\d{4})년 (\d{1,2})월 (\d{1,2})일/g, (_, y, m, d) => `${MONTHS[+m - 1]} ${d}, ${y}`],
  [/(\d{1,2})월 (\d{1,2})일/g, (_, m, d) => `${MONTHS[+m - 1]} ${d}`],
  [/(\d{4})년/g, (_, y) => y],
  [/\(([일월화수목금토])\)/g, (_, d) => `(${DAYS[d]})`],
  [/(\d+)시간 (\d+)분/g, (_, h, m) => `${h} h ${m} min`],
  [/(\d+)시간/g, (_, h) => `${h} h`],
  [/(\d+)분/g, (_, m) => `${m} min`],
];

export function compile(words: Record<string, string>): Translate {
  const exact = new Map<string, string>();
  /** 글자가 많이 맞는 것부터(「{0}개」가 「일정 {0}개」를 가로채지 않게) */
  const patterns: { re: RegExp; order: number[]; out: string; weight: number }[] = [];
  for (const [ko, en] of Object.entries(words)) {
    if (!/\{\d/.test(ko)) {
      exact.set(ko, en);
      continue;
    }
    const order: number[] = [];
    const re = ko.split(/(\{\d\})/).map((p) => {
      const m = p.match(/^\{(\d)\}$/);
      if (!m) return esc(p);
      order.push(Number(m[1]));
      return '([\\s\\S]*?)';
    }).join('');
    const weight = ko.replace(/\{\d\}/g, '').replace(/[^가-힣]/g, '').length;
    if (weight) patterns.push({ re: new RegExp(`^${re}$`), order, out: en, weight });
  }
  patterns.sort((a, b) => b.weight - a.weight);
  const memo = new Map<string, string>();

  const one = (text: string, depth: number): string => {
    if (!KO.test(text)) return text;
    const hit = exact.get(text);
    if (hit !== undefined) return hit;
    if (depth < 4) {
      for (const p of patterns) {
        const m = text.match(p.re);
        if (!m) continue;
        const vals: string[] = [];
        p.order.forEach((n, i) => (vals[n] = m[i + 1]));
        return p.out.replace(/\{(\d)(\|month)?\}/g, (_, n: string, month?: string) => (month ? MONTHS[Number(vals[+n]) - 1] ?? vals[+n] : vals[+n].replace(/\S[\s\S]*\S|\S/, (v) => one(v, depth + 1))));
      }
      // 「가 · 나 · 다」처럼 이어 붙인 글은 조각마다
      for (const sep of [' · ', ', ', ' → ', ' ~ ', '·']) {
        if (text.includes(sep)) return text.split(sep).map((x) => one(x, depth + 1)).join(sep);
      }
    }
    // 「서울 강남구」처럼 아는 낱말만 이은 글
    const parts = text.split(' ');
    if (parts.length > 1 && parts.every((x) => !KO.test(x) || exact.has(x))) return parts.map((x) => exact.get(x) ?? x).join(' ');
    return RULES.reduce((s, [re, f]) => s.replace(re, f as (...m: string[]) => string), text);
  };

  return (text) => {
    if (!KO.test(text)) return text;
    const done = memo.get(text);
    if (done !== undefined) return done;
    const [, head, , tail] = text.match(/^(\s*)([\s\S]*?)(\s*)$/)!;
    const out = head + one(text.trim().replace(/\s+/g, ' '), 0) + tail;
    if (memo.size > 5000) memo.clear();
    memo.set(text, out);
    return out;
  };
}
