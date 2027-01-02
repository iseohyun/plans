import { markByosTasteChanged } from './byosSettings';
import { SURVEY_PARTS, surveyOf, type PlanSurvey } from './planSurvey';

/**
 * 내 성향: 여행마다 바뀌지 않는 것(못 먹는 음식 · 걷는 정도 · 숙소 취향 · 기다릴 시간)을 문진표와 같은 꼴로 한 번만 적어 둔다.
 * - 새 플랜을 만들 때 문진표로 복사한다. 그 뒤 성향을 고쳐도 이미 만든 플랜은 바뀌지 않는다.
 * - 앱 설정과 따로 둔다(「기본값으로 되돌리기」에 지워지지 않게). 내 Drive의 plans.settings.json으로만 다른 기기에 간다.
 */
const KEY = 'plans_taste_v1';

export function loadTaste(): PlanSurvey | undefined {
  try {
    return surveyOf(JSON.parse(localStorage.getItem(KEY) || 'null'));
  } catch {
    return undefined;
  }
}

/** 이 기기에만 적는다(Drive에서 받았을 때). 사용자가 고쳤으면 saveTaste */
export function storeTaste(taste: PlanSurvey | undefined): void {
  try {
    if (taste) localStorage.setItem(KEY, JSON.stringify(taste));
    else localStorage.removeItem(KEY);
  } catch (err) {
    console.warn('[plans] 내 성향 저장 실패', err);
  }
}

export function saveTaste(taste: PlanSurvey | undefined): void {
  storeTaste(surveyOf(taste));
  markByosTasteChanged();
}

/** 나 자신에게 해당하는 동행 단추. 어린이 · 반려견처럼 함께 가는 쪽은 여행마다 고른다 */
export const TASTE_WHO = ['맵질이', '비위 약함', '채식'];
/** 함께 가는 아이 · 반려견이 있을 때만 뜻이 있는 항목 */
export const isTripItem = (item: string) => /아이|유아|반려견/.test(item);

/** 고른 항목 수(동행 단추는 딸린 항목으로 이미 센다) */
export const tasteCount = (t: PlanSurvey | undefined) => (t ? SURVEY_PARTS.reduce((n, p) => n + (t[p.id]?.length ?? 0), 0) + (t.wait ? 1 : 0) : 0);
