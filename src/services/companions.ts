import { SURVEY_PARTS, SURVEY_WHO, surveyOf, type PlanSurvey } from './planSurvey';

/**
 * 일행의 문진(순수 함수, 시험: scripts/companion-test.mjs). 이름과 답은 플랜 파일 `data.basics.companions`에만 둔다.
 * 답을 받는 자리(Firestore planAsks)에는 이름 · 플랜 제목을 올리지 않는다(services/askStore.ts).
 */
export interface Companion {
  id: string;
  name: string;
  /** 답을 기다리는 링크. 답을 받으면 없앤다 */
  ask?: { token: string; expiresAt: string };
  survey?: PlanSurvey;
  answeredAt?: string;
}

export const COMPANION_MAX = 20;
export const NAME_MAX = 30;
export const ASK_DAYS = 14;

/** 파일의 `data.basics.companions` → 일행. 없으면 undefined */
export function companionsOf(raw: unknown): Companion[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: Companion[] = [];
  for (const x of raw as Record<string, unknown>[]) {
    if (!x || typeof x !== 'object' || typeof x.id !== 'string' || !x.id || typeof x.name !== 'string') continue;
    if (out.some((c) => c.id === x.id)) continue;
    const ask = x.ask as Companion['ask'] | undefined;
    const survey = surveyOf(x.survey);
    out.push({
      id: x.id,
      name: x.name.trim().slice(0, NAME_MAX) || '일행',
      ...(ask && typeof ask.token === 'string' && typeof ask.expiresAt === 'string' ? { ask: { token: ask.token, expiresAt: ask.expiresAt } } : {}),
      ...(survey ? { survey } : {}),
      ...(typeof x.answeredAt === 'string' ? { answeredAt: x.answeredAt } : {}),
    });
  }
  return out.length ? out.slice(0, COMPANION_MAX) : undefined;
}

const KNOWN: Record<string, string[]> = { who: SURVEY_WHO.map((w) => w.id), ...Object.fromEntries(SURVEY_PARTS.map((p) => [p.id, p.items])) };

/** 밖에서 온 답은 문진표에 있는 항목만 받는다. 링크로 다른 글(AI에게 하는 지시 따위)을 넣지 못하게 */
export function answerOf(raw: unknown): PlanSurvey | undefined {
  const s = surveyOf(raw);
  if (!s) return undefined;
  const only = (k: 'who' | 'tour' | 'meal' | 'stay') => s[k]?.filter((x) => KNOWN[k].includes(x));
  return surveyOf({ who: only('who'), tour: only('tour'), meal: only('meal'), stay: only('stay'), wait: s.wait });
}

/** 답을 그 일행에 적는다. 이미 받았거나 없는 일행이면 그대로(같은 배열) */
export function withAnswer(list: Companion[], id: string, raw: unknown, answeredAt: string): Companion[] {
  const cur = list.find((c) => c.id === id);
  if (!cur || cur.answeredAt) return list;
  const survey = answerOf(raw);
  return list.map((c) => (c.id === id ? { id: c.id, name: c.name, ...(survey ? { survey } : {}), answeredAt } : c));
}

export type AskStep = 'save' | 'delete' | 'keep';
/**
 * 수집함의 문서 하나를 어떻게 할지.
 * 답은 플랜에 적고(save), 그 플랜이 Drive까지 올라간 뒤에만 지운다(delete). 올리기 전에 지우면 기기를 잃을 때 답도 잃는다
 */
export function askStep(doc: { status: string; expiresAt: number }, companion: Companion | undefined, planSaved: boolean, now: number): AskStep {
  if (doc.status === 'answered' && companion) return companion.answeredAt ? (planSaved ? 'delete' : 'keep') : 'save';
  return doc.expiresAt <= now ? 'delete' : 'keep';
}
