import { useEffect } from 'react';
import type { Axis } from './axis';
import type { RailSide } from './settings';

const EDGE_PX = 28;
const SWIPE_PX = 44;

/**
 * 화면 좌·우 가장자리 스와이프로 서랍(모바일) · 덮개 패널(반쪽)을 여닫는다(WebApp Common GUI drawer-resize-swipe).
 * 레일이 오른쪽이면 오른쪽 끝에서 왼쪽으로 밀어 열고 오른쪽으로 밀어 닫는다(왼쪽이면 반대).
 */
export function useDrawerSwipe({
  axis,
  railSide,
  open,
  onOpen,
  onClose,
}: {
  axis: Axis;
  railSide: RailSide;
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
}) {
  useEffect(() => {
    if (axis === 'full') return;
    let start: { x: number; y: number; edge: boolean; closing: boolean } | null = null;

    const onStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) {
        start = null;
        return;
      }
      const target = e.target as Element | null;
      // 잠금 풀린 지도나 입력 요소 안의 터치는 가로채지 않는다
      if (target?.closest('.cg-map-body:not(:has(.is-still, .is-locked)), input, textarea, select')) {
        start = null;
        return;
      }
      const t = e.touches[0];
      const vw = window.innerWidth;
      const onRailEdge = railSide === 'right' ? t.clientX >= vw - EDGE_PX : t.clientX <= EDGE_PX;
      if (!open && onRailEdge) {
        start = { x: t.clientX, y: t.clientY, edge: true, closing: false };
      } else if (open) {
        start = { x: t.clientX, y: t.clientY, edge: false, closing: true };
      } else {
        start = null;
      }
    };

    const onEnd = (e: TouchEvent) => {
      if (!start || !e.changedTouches.length) return;
      const t = e.changedTouches[0];
      const dx = t.clientX - start.x;
      const dy = t.clientY - start.y;
      const cur = start;
      start = null;
      if (Math.abs(dx) < SWIPE_PX || Math.abs(dx) < Math.abs(dy) * 1.4) return;
      // 안쪽 방향: 레일이 오른쪽이면 왼쪽(-), 왼쪽이면 오른쪽(+)
      const inward = railSide === 'right' ? dx < 0 : dx > 0;
      if (cur.edge && inward) onOpen();
      else if (cur.closing && !inward) onClose();
    };

    const onCancel = () => {
      start = null;
    };

    window.addEventListener('touchstart', onStart, { passive: true });
    window.addEventListener('touchend', onEnd, { passive: true });
    window.addEventListener('touchcancel', onCancel, { passive: true });
    return () => {
      window.removeEventListener('touchstart', onStart);
      window.removeEventListener('touchend', onEnd);
      window.removeEventListener('touchcancel', onCancel);
    };
  }, [axis, railSide, open, onOpen, onClose]);
}
