import { isHomeName } from './stayOrder';

/**
 * 일정으로 넣지 말아야 할 것 알아보기(사용자 결정, 2026-12-31, 시험: scripts/stay-test.mjs).
 * 이동은 교통편으로, 집에 돌아가 쉬는 것은 숙박 줄(귀가)로 넣는다. 막지 않고 입력 상자에서 알려 주기만 한다.
 */
export type EntryMisuse = 'move' | 'home';

export function entryMisuse(name: string, categoryName?: string): EntryMisuse | undefined {
  const n = name.trim();
  if (/귀가 ?출발|(으로|로|에서) ?이동(?=$|[\s·,(])|(집|숙소|호텔|역) ?출발(?=$|[\s·,(])/.test(n)) return 'move';
  if (/귀가|낮잠/.test(n) || (isHomeName(n.replace(/집에서/, '집 ')) && /도착|휴식|복귀/.test(n))) return 'home';
  return categoryName === '이동' ? 'move' : undefined;
}

export const MISUSE_HINT: Record<EntryMisuse, string> = {
  move: '이동은 일정으로 넣지 않습니다. 앞뒤 일정을 누르고 「↑교통편」 · 「↓교통편」에서 넣어 주세요. KTX처럼 예약한 편은 「+ 교통편」입니다.',
  home: '집에 돌아가 쉬는 것은 일정으로 넣지 않습니다. 아래 분류에서 「숙박」을 고르고 귀가 시각과 메모를 적어 주세요.',
};
