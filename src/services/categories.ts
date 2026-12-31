/**
 * UniPalette 7×3 기본 팔레트(7가지 색상 × 3단계 채도/명암) 및
 * 최대 거리(Farthest-First) 색 배치 알고리즘 기반 일정 카테고리 관리 모듈.
 * - 인접 색 배열 [1, 2, 3, 4, 5, 6, 7]에서 가장 먼 색을 우선 배치:
 *   1 → 4 → 2 → 6 → 3 → 7 → 5 (0-indexed: 0, 3, 1, 5, 2, 6, 4).
 */

export interface PlanCategory {
  id: string;
  name: string;
  /** HEX 색상 (#RRGGBB) */
  color: string;
}

/**
 * 색상환 인접 색 배열(길이 n)에서 이미 배정된 색들과 원형 거리가 가장 먼 색을 우선 선택하는 인덱스 순서.
 * - 빨강(1)과 보라(7)는 색상환에서 인접하므로 원형 거리 min(|a-b|, n-|a-b|)를 사용한다.
 * - n = 7일 때: 1 → 4 → 2 → 6 → 3 → 7 → 5 (0-indexed: 0, 3, 1, 5, 2, 6, 4).
 */
export function farthestFirstOrder(n: number): number[] {
  if (n <= 0) return [];
  if (n === 1) return [0];
  if (n === 7) return [0, 3, 1, 5, 2, 6, 4];
  const order: number[] = [0];
  const used = new Set<number>([0]);
  while (order.length < n) {
    let bestIdx = -1;
    let bestDist = -1;
    for (let i = 0; i < n; i++) {
      if (used.has(i)) continue;
      let minDist = Infinity;
      for (const u of used) {
        const diff = Math.abs(i - u);
        const d = Math.min(diff, n - diff);
        if (d < minDist) minDist = d;
      }
      if (minDist > bestDist) {
        bestDist = minDist;
        bestIdx = i;
      }
    }
    if (bestIdx < 0) break;
    used.add(bestIdx);
    order.push(bestIdx);
  }
  return order;
}

/**
 * UniPalette 7×3 기본 팔레트 (7가지 색상 × 3단계 채도: 선명 · 표준 · 부드러움).
 * - 행(row 0..6): 빨강 · 주황 · 연두/노랑 · 초록 · 청록/하늘 · 파랑 · 보라 (인접색 순서)
 * - 열(col 0..2): 3단계 채도/명암 (0: 진함/고채도, 1: 표준/중채도, 2: 부드러움/저채도)
 */
export const UNIPALETTE_7X3: readonly (readonly [string, string, string])[] = [
  ['#D9383A', '#E0605E', '#E38B8A'], // 1: 빨강 계열
  ['#D97706', '#E5953A', '#EBB575'], // 2: 주황/황토 계열
  ['#7CA316', '#98B844', '#B5CC78'], // 3: 연두 계열
  ['#0F9D58', '#3BB273', '#72C999'], // 4: 초록 계열
  ['#0891B2', '#38ABC5', '#74C5D7'], // 5: 청록 계열
  ['#2563EB', '#5685EE', '#8AAAF2'], // 6: 파랑 계열
  ['#7C3AED', '#9B6AF0', '#BC9AF5'], // 7: 보라 계열
] as const;

/**
 * 최대 거리 배치 순서(1, 4, 2, 6, 3, 7, 5)로 7×3 팔레트를 1차원 추천 순서로 전개한다.
 * 1~7번째는 표준 채도(열 1), 8~14번째는 고채도(열 0), 15~21번째는 저채도(열 2) 순으로 배정.
 */
export function buildOrderedPaletteColors(): string[] {
  const hueOrder = farthestFirstOrder(UNIPALETTE_7X3.length); // [0, 3, 1, 5, 2, 6, 4]
  const satOrder = [1, 0, 2];
  const out: string[] = [];
  for (const s of satOrder) {
    for (const h of hueOrder) {
      out.push(UNIPALETTE_7X3[h][s]);
    }
  }
  return out;
}

const ORDERED_PALETTE = buildOrderedPaletteColors();

/** 기본 제공 일정 카테고리 5종 (1, 4, 2, 6, 3번 색 자동 배정). 숙박은 고르면 숙박 상자로 바뀐다 */
export const DEFAULT_CATEGORIES: PlanCategory[] = [
  { id: 'sightseeing', name: '관광', color: ORDERED_PALETTE[0] }, // 1번 색
  { id: 'meal', name: '식사', color: ORDERED_PALETTE[1] },        // 4번 색
  { id: 'work', name: '업무', color: ORDERED_PALETTE[2] },        // 2번 색
  { id: 'activity', name: '활동', color: ORDERED_PALETTE[3] },    // 6번 색
  { id: 'stay', name: '숙박', color: ORDERED_PALETTE[4] },        // 3번 색
];

/** 숙박 분류인가: 기본 분류이거나 사람이 만든 「숙박」 · 「숙소」 */
export const isStayCategory = (c: Pick<PlanCategory, 'id' | 'name'>) => c.id === 'stay' || c.name === '숙박' || c.name === '숙소';

/** 기존 카테고리들이 사용 중인 색을 피해 최대 거리 순서로 다음 추천 색을 고른다 */
export function pickNextCategoryColor(existing: PlanCategory[]): string {
  const used = new Set(existing.map((c) => c.color.toUpperCase()));
  for (const hex of ORDERED_PALETTE) {
    if (!used.has(hex.toUpperCase())) return hex;
  }
  return ORDERED_PALETTE[existing.length % ORDERED_PALETTE.length];
}

/** 색 점 대신 그림으로 보일 분류: 식사는 포크와 나이프, 숙박은 침대 */
export function categoryIcon(cat?: PlanCategory): 'meal' | 'bed' | undefined {
  if (!cat) return undefined;
  if (cat.id === 'meal' || cat.name === '식사') return 'meal';
  return isStayCategory(cat) ? 'bed' : undefined;
}

/** id 또는 이름으로 카테고리 찾기 */
export function findCategory(categories: PlanCategory[], ref?: string): PlanCategory | undefined {
  if (!ref) return undefined;
  return categories.find((c) => c.id === ref || c.name === ref);
}
