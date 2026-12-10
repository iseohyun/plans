import { useEffect, useRef } from 'react';

/**
 * 겹쳐 열린 판(서랍 · 설정 판 · 메뉴 서랍)의 순서. Esc는 맨 위 판 하나만 닫는다.
 * 열 때 판으로 초점을 옮기고, 닫으면 열기 전 자리로 돌려준다.
 */
const stack: symbol[] = [];

export function useLayer(open: boolean, onClose: () => void, focusRef?: React.RefObject<HTMLElement | null>) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (!open) return;
    const id = Symbol('layer');
    stack.push(id);
    const before = document.activeElement as HTMLElement | null;
    // 판이 그려진 다음(내려오는 판은 한 박자 늦게 생김)에 초점을 옮긴다
    const t = window.setTimeout(() => focusRef?.current?.focus({ preventScroll: true }), 60);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || stack[stack.length - 1] !== id) return;
      e.stopPropagation();
      closeRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('keydown', onKey);
      const i = stack.indexOf(id);
      if (i >= 0) stack.splice(i, 1);
      if (focusRef && before && document.contains(before)) before.focus({ preventScroll: true });
    };
  }, [open, focusRef]);
}
