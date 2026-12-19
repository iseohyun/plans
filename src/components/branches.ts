import { compareEntries, type PlanEntry } from '../types/plan';

/**
 * 일정 나누기 · 합치기(사용자 결정 2026-12-19).
 * 이름에 「[일정 분리]」가 있는 일정 다음부터 「[일정 합체]」가 있는 일정 앞까지는 일행이 두 갈래로 나뉘어 따로 다닌다.
 * 그 사이의 일정은 저마다 왼쪽(L) · 오른쪽(R) 갈래이고, 고르지 않은 일정은 두 갈래가 같이 한다.
 * 나뉜 동안은 지역이 바뀌어도 갈래를 건너가지 않는다(components/PlanTimeline.tsx).
 */
export const SPLIT_MARK = '[일정 분리]';
export const MERGE_MARK = '[일정 합체]';

/**
 * 타임라인에서 일정이 맡는 자리.
 *  - trunk: 나뉘지 않은 곳(한 줄)
 *  - split: 여기서 두 갈래로 나뉨  - merge: 여기서 두 갈래가 하나로 합침
 *  - L · R: 나뉜 동안 왼쪽 · 오른쪽 갈래만  - both: 나뉜 동안 두 갈래가 같이
 */
export type BranchRole = 'trunk' | 'split' | 'merge' | 'L' | 'R' | 'both';

export const isSplitMark = (e: Pick<PlanEntry, 'name'>) => e.name.includes(SPLIT_MARK);
export const isMergeMark = (e: Pick<PlanEntry, 'name'>) => e.name.includes(MERGE_MARK);

/** 날짜 · 시각 차례로 놓인 일정들의 자리. 나뉜 동안의 「[일정 분리]」와 나뉘지 않았을 때의 「[일정 합체]」는 보통 일정이다 */
export function branchRoles(entries: PlanEntry[]): BranchRole[] {
  let open = false;
  return entries.map((e) => {
    if (!open && isSplitMark(e)) {
      open = true;
      return 'split';
    }
    if (open && isMergeMark(e)) {
      open = false;
      return 'merge';
    }
    if (!open) return 'trunk';
    return e.branch ?? 'both';
  });
}

/**
 * 날짜 · 시각(새 일정이면 그 자리)이 나뉜 구간 안인지: 고치기 상자에서 「갈래」를 보일지 정한다.
 * self는 고치는 일정(자기 자신은 빼고 센다). 같은 날짜 · 시각의 일정 뒤에 놓인다고 본다.
 */
export function inSplitAt(entries: PlanEntry[], date: string, time: string, selfId?: string | null): boolean {
  const others = entries.filter((e) => e.id !== selfId).sort(compareEntries);
  let open = false;
  for (const e of others) {
    if (e.date > date || (e.date === date && (e.time ?? '') > time)) break;
    if (!open && isSplitMark(e)) open = true;
    else if (open && isMergeMark(e)) open = false;
  }
  return open;
}
