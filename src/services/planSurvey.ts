/**
 * 여행 문진표(기본정보 아래): 동행 · 관광 · 식사 · 숙소의 조건을 체크로 고른다(순수 함수, 시험: scripts/survey-test.mjs).
 * 파일에는 고른 항목의 글을 그대로 적어, AI가 표 없이 읽는다. 목록에 없는 글(AI나 옛 판이 적은 것)도 지우지 않고 보인다.
 */
export type SurveyPart = 'tour' | 'meal' | 'stay';
export interface PlanSurvey {
  /** 눌러 둔 동행(어린이 · 맵질이 …) */
  who?: string[];
  tour?: string[];
  meal?: string[];
  stay?: string[];
  /** 식당에서 기다릴 수 있는 시간(분) */
  wait?: WaitLimit;
}

/** askMin까지는 그냥 추천, 넘으면 빼기 전에 물어보고, dropMin을 넘으면 묻지 않고 뺀다 */
export interface WaitLimit {
  askMin: number;
  dropMin: number;
}
export const WAIT_MAX = 240;
export const WAIT_STEP = 10;
/** 시간으로 정하기 전에 쓰던 뜻이 흐린 항목. 시간을 정하면 뺀다 */
export const OLD_WAIT_ITEM = '오래 기다리지 않기';

const minutes = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(WAIT_MAX, Math.max(0, Math.round(v))) : undefined);
export function waitOf(raw: unknown): WaitLimit | undefined {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const [ask, drop] = [minutes(r.askMin), minutes(r.dropMin)];
  if (ask === undefined && drop === undefined) return undefined;
  const askMin = ask ?? drop!;
  return { askMin, dropMin: Math.max(askMin, drop ?? askMin) };
}
export const waitClock = (min: number) => (min < 60 ? `${min}분` : `${Math.floor(min / 60)}시간${min % 60 ? ` ${min % 60}분` : ''}`);
export function waitText({ askMin, dropMin }: WaitLimit): string {
  return [
    askMin ? `${waitClock(askMin)}까지는 그냥 추천` : '기다리지 않는 곳만 그냥 추천',
    ...(dropMin > askMin ? [`${waitClock(dropMin)}까지는 먼저 물어봄`] : []),
    dropMin ? `${waitClock(dropMin)} 넘으면 묻지 않고 뺌` : '기다려야 하면 묻지 않고 뺌',
  ].join(' · ');
}

export const SURVEY_PARTS: { id: SurveyPart; label: string; items: string[] }[] = [
  {
    id: 'tour', label: '관광',
    items: ['많이 걷지 않기', '계단 · 오르막 피하기', '실내 위주', '붐비는 곳 피하기', '쉬는 시간 넉넉히', '유아차 · 휠체어로 갈 수 있는 곳', '아이 체험 거리', '반려견과 갈 수 있는 곳', '자연 · 풍경', '역사 · 문화', '사진 찍기 좋은 곳', '카페', '시장 · 쇼핑'],
  },
  {
    id: 'meal', label: '식사',
    items: ['맵지 않은 메뉴', '아이가 먹을 메뉴', '부드러운 음식', '날것 빼기', '내장 · 선지 빼기', '향 · 비린내 강한 음식 빼기', '채식', '의자 있는 자리', '반려견과 갈 수 있는 식당', '그 고장 음식', '가성비'],
  },
  {
    id: 'stay', label: '숙소',
    items: ['침대방', '온돌방', '방 나누기', '엘리베이터 · 낮은 층', '조용한 곳', '금연', '욕조', '조식', '취사', '유아용품', '반려견과 묵을 수 있는 곳', '주차', '가성비'],
  },
];

/** 동행 단추: 누르면 아래 항목을 함께 체크한다 */
export const SURVEY_WHO: ({ id: string } & Partial<Record<SurveyPart, string[]>>)[] = [
  { id: '어린이', tour: ['많이 걷지 않기', '쉬는 시간 넉넉히', '아이 체험 거리'], meal: ['맵지 않은 메뉴', '아이가 먹을 메뉴', '날것 빼기'], stay: ['유아용품', '금연'] },
  { id: '맵질이', meal: ['맵지 않은 메뉴'] },
  { id: '비위 약함', meal: ['날것 빼기', '내장 · 선지 빼기', '향 · 비린내 강한 음식 빼기'] },
  { id: '노인', tour: ['많이 걷지 않기', '계단 · 오르막 피하기', '쉬는 시간 넉넉히'], meal: ['부드러운 음식', '의자 있는 자리'], stay: ['침대방', '엘리베이터 · 낮은 층', '조용한 곳'] },
  { id: '임산부', tour: ['많이 걷지 않기', '계단 · 오르막 피하기', '쉬는 시간 넉넉히'], meal: ['날것 빼기', '의자 있는 자리'], stay: ['침대방', '금연'] },
  { id: '유아차 · 휠체어', tour: ['계단 · 오르막 피하기', '유아차 · 휠체어로 갈 수 있는 곳'], meal: ['의자 있는 자리'], stay: ['엘리베이터 · 낮은 층'] },
  { id: '반려견', tour: ['반려견과 갈 수 있는 곳'], meal: ['반려견과 갈 수 있는 식당'], stay: ['반려견과 묵을 수 있는 곳'] },
  { id: '채식', meal: ['채식'] },
];

const KEYS = ['who', 'tour', 'meal', 'stay'] as const;
const LIST_MAX = 40;
const TEXT_MAX = 60;

/** 파일의 `data.basics.survey` → 문진표. 고른 것이 없으면 undefined */
export function surveyOf(raw: unknown): PlanSurvey | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const out: PlanSurvey = {};
  for (const k of KEYS) {
    const v = (raw as Record<string, unknown>)[k];
    if (!Array.isArray(v)) continue;
    const list = [...new Set(v.filter((x): x is string => typeof x === 'string').map((x) => x.trim().slice(0, TEXT_MAX)).filter(Boolean))].slice(0, LIST_MAX);
    if (list.length) out[k] = list;
  }
  const wait = waitOf((raw as Record<string, unknown>).wait);
  if (wait) out.wait = wait;
  return Object.keys(out).length ? out : undefined;
}

/** 기다릴 시간을 정하거나(wait) 정하지 않음으로 */
export function setWait(s: PlanSurvey, wait: WaitLimit | undefined): PlanSurvey {
  const { wait: _old, ...rest } = s;
  return wait ? { ...rest, meal: (s.meal ?? []).filter((x) => x !== OLD_WAIT_ITEM), wait } : rest;
}

const flip = (list: string[] = [], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

/** 항목 하나를 켜고 끈다 */
export function toggleItem(s: PlanSurvey, part: SurveyPart, item: string): PlanSurvey {
  return { ...s, [part]: flip(s[part], item) };
}

/** 동행을 켜면 딸린 항목을 함께 켜고, 끄면 남은 동행에 딸리지 않은 것만 끈다 */
export function toggleWho(s: PlanSurvey, id: string): PlanSurvey {
  const who = flip(s.who, id);
  const on = who.includes(id);
  const out: PlanSurvey = { ...s, who };
  const preset = SURVEY_WHO.find((w) => w.id === id);
  for (const { id: part } of SURVEY_PARTS) {
    const mine = preset?.[part];
    if (!mine) continue;
    const kept = new Set(SURVEY_WHO.filter((w) => who.includes(w.id)).flatMap((w) => w[part] ?? []));
    const now = s[part] ?? [];
    out[part] = on ? [...new Set([...now, ...mine])] : now.filter((x) => !mine.includes(x) || kept.has(x));
  }
  return out;
}

/** 보일 항목: 목록에 있는 것 + 목록에 없지만 적혀 있던 것 */
export const itemsOf = (part: SurveyPart, s: PlanSurvey): string[] => {
  const items = SURVEY_PARTS.find((p) => p.id === part)!.items;
  return [...items, ...(s[part] ?? []).filter((x) => !items.includes(x))];
};
