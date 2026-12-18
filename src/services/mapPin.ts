import { useEffect, useState, type RefObject } from 'react';
import { BP } from '../constants/breakpoints';

/**
 * home의 지도와 플랜 목록이 위아래로 쌓였는가: 본문 상자(.content, 컨테이너 content)의 안쪽 폭이 BP.homeSide보다 좁은가.
 * App.module.css의 `@container content (width < 900px)`와 같은 기준이다(둘 다 상자의 안쪽 폭을 본다).
 * 헤더의 「지도 붙이기」 단추는 이때만 보인다(WebApp 「지도」 「지도 고정」).
 */
export function useStacked(box: RefObject<HTMLElement | null>): boolean {
  const [stacked, setStacked] = useState(false);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setStacked(e.contentRect.width < BP.homeSide));
    ro.observe(el);
    return () => ro.disconnect();
  }, [box]);
  return stacked;
}

/**
 * 지도 붙이기를 켰을 때 목록 상자의 높이를 정할 두 값: 본문 스크롤 영역(main)의 보이는 높이, 붙여 둔 지도 칸의 높이.
 * 셈(본문 − 지도 − 칸 사이)은 App.module.css가 한다. 꺼져 있으면 재지 않는다(null).
 */
export function usePinSizes(
  scroller: RefObject<HTMLElement | null>,
  map: RefObject<HTMLElement | null>,
  on: boolean,
): { main: number; map: number } | null {
  const [sizes, setSizes] = useState<{ main: number; map: number } | null>(null);
  useEffect(() => {
    const sc = scroller.current;
    const mp = map.current;
    if (!on || !sc || !mp) {
      setSizes(null);
      return;
    }
    const ro = new ResizeObserver(() => setSizes({ main: sc.clientHeight, map: mp.offsetHeight }));
    ro.observe(sc);
    ro.observe(mp);
    return () => ro.disconnect();
  }, [scroller, map, on]);
  return sizes;
}
