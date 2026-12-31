import { MEAL_LABEL, type PlanEntry } from '../types/plan';

/**
 * 타임라인에 보이는 이름(사용자 결정, 2026-12-31, 시험: scripts/stay-test.mjs).
 * - 보통: 이름(장소). 이름에 장소가 이미 들어 있으면 이름만.
 * - 식사: 끼니:식당(장소). 「양산 점심 (북정국밥)」 + 양산역 → 「점심:북정국밥(양산역)」
 * - 괄호를 잇달아 붙이지 않는다.
 */
type Titled = Pick<PlanEntry, 'name' | 'place' | 'meal' | 'category' | 'transport'>;

const bare = (s: string) => s.replace(/[\s·,.()[\]:/-]/g, '').toLowerCase();

function withPlace(name: string, place?: string): string {
  if (!place?.trim() || bare(name).includes(bare(place))) return name;
  return /\)$/.test(name) ? `${name} · ${place}` : `${name}(${place})`;
}

export function entryTitle(e: Titled): string {
  const name = e.name.trim();
  if (e.transport || !(e.meal || e.category === 'meal' || e.category === '식사')) return withPlace(name, e.place);
  const word = /(^|\s)(아침|점심|저녁|간식)(?=$|[\s:(])\s*:?\s*/;
  const meal = name.match(word)?.[2] ?? (e.meal ? MEAL_LABEL[e.meal] : '');
  if (!meal) return withPlace(name, e.place);
  // 「지역 끼니 (식당)」은 괄호 안이 식당 이름
  const shop = name.match(/(?:아침|점심|저녁|간식)\s*\(([^()]+)\)$/)?.[1] ?? name.replace(word, ' ').trim();
  return `${meal}:${withPlace(shop || e.place || '', e.place)}`.replace(/:$/, '');
}

/** 이름 아래 줄에 보일 메모 첫 줄. 이름을 그대로 되풀이한 메모는 보이지 않는다 */
export function memoLine(memo: string | undefined, name: string): string {
  const line = memo?.trim().split('\n')[0].trim() ?? '';
  return line && bare(line) !== bare(name) ? line : '';
}
