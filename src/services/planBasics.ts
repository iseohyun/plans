/**
 * 플랜 기본정보: 사용자가 자유롭게 적는 글(예: 「자차(때때로 대중교통), 40대 남자 둘, 숙소는 고정」).
 * AI가 플랜을 채울 때 먼저 읽고, 앱은 교통편을 무엇부터 찾을지만 여기서 읽는다.
 */

import type { PlanBasics } from '../types/plan';
import { companionsOf } from './companions';
import { surveyOf } from './planSurvey';

export const BASICS_MAX = 2000;

/** 글 · 문진표 · 일행의 답을 한 덩이로. 모두 비었으면 undefined */
export function basicsOf(text: string | undefined, survey: unknown, companions?: unknown): PlanBasics | undefined {
  const s = surveyOf(survey);
  const c = companionsOf(companions);
  return text || s || c ? { text: text ?? '', ...(s ? { survey: s } : {}), ...(c ? { companions: c } : {}) } : undefined;
}

const MODE = /(자차|자가용|자동차|승용차|렌트|랜트|렌터카|렌타카|운전|own car|rental car|by car|driving)|(대중교통|도보|뚜벅이|버스|지하철|전철|기차|열차|KTX|public transit|public transport|subway|on foot|by train)/gi;
/** 「렌트 없이」 · 「자차는 안 씀」처럼 쓰지 않는다는 말이 바로 뒤에 온 것 */
const NOT = /^\s*(?:은|는|이|가|을|를)?\s*(?:없|안\s|안함|말고|빼고|제외|불가|X\b)/i;

/** 먼저 나온 이동 방법이 기본이다. 「자차(때때로 대중교통)」 → car, 「대중교통(렌트 가능성 있음)」 → transit */
export function travelOf(text: string | undefined): 'car' | 'transit' | undefined {
  for (const m of (text ?? '').matchAll(MODE)) {
    if (NOT.test(text!.slice(m.index + m[0].length))) continue;
    return m[1] ? 'car' : 'transit';
  }
  return undefined;
}

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? v.toLocaleString() : '');
const obj = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** 파일의 `data.basics` → 글. 단추로 고르던 때의 꼴(travel · rent)은 글로 풀어 잃지 않게 한다 */
export function basicsText(raw: unknown): string {
  const b = obj(raw);
  if (typeof b.text === 'string') return b.text.trim().slice(0, BASICS_MAX);
  const travel = { car: '자차', walk: '대중교통', rent: '렌트' }[str(b.travel)] ?? '';
  const r = { ...obj(b.rent), ...obj(obj(b.rent).private) };
  const line = (label: string, ...keys: string[]) => {
    const v = keys.map((k) => str(r[k])).filter(Boolean).join(' ');
    return v && `${label} ${v}`;
  };
  return [
    travel, line('렌트 회사 · 차', 'company', 'car'), line('받기', 'pickupDate', 'pickupTime', 'pickupPlace'), line('돌려주기', 'returnDate', 'returnTime', 'returnPlace'),
    line('예약번호', 'bookingNo'), line('전화', 'phone'), str(r.price) && line('가격', 'price', 'currency'), str(r.memo),
  ].filter(Boolean).join('\n').slice(0, BASICS_MAX);
}
