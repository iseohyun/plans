import { useEffect, useState } from 'react';
import { BP } from '../constants/breakpoints';

/**
 * 세 칸 축(WebApp Common GUI 「화면」 「세 칸 축」, Plans 계열 「화면 틀」 「칸마다」): 창 폭으로 정한다.
 * - mobile ≤ BP.phone: 레일 · 패널을 오른쪽 서랍으로(헤더의 메뉴 아이콘이 엶)
 * - half  BP.phone+1 ~ BP.full-1: 레일은 늘 보이고 패널은 처음에 닫혀 있다가 본문 위에 덮어 열림
 * - full  ≥ BP.full: 레일 + 본문을 미는 패널(열림 · 닫힘은 설정 panelOpen에 기억)
 * 칸 모양은 공유 파일 shell.css가 그리고, 여기서는 칸에 따라 패널 · 서랍 상태만 고른다.
 */
export type Axis = 'mobile' | 'half' | 'full';

const MOBILE = `(max-width: ${BP.phone}px)`;
const FULL = `(min-width: ${BP.full}px)`;

function axisNow(): Axis {
  if (window.matchMedia(MOBILE).matches) return 'mobile';
  return window.matchMedia(FULL).matches ? 'full' : 'half';
}

export function useAxis(): Axis {
  const [axis, setAxis] = useState<Axis>(axisNow);
  useEffect(() => {
    const queries = [MOBILE, FULL].map((q) => window.matchMedia(q));
    const onChange = () => setAxis(axisNow());
    queries.forEach((q) => q.addEventListener('change', onChange));
    return () => queries.forEach((q) => q.removeEventListener('change', onChange));
  }, []);
  return axis;
}
