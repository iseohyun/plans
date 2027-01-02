import { useEffect, useRef, useState, type MouseEvent, type PointerEvent, type RefObject } from 'react';

const HOLD_MS = 450;
const PULL_AT = 64;

/** 길게 누른 손을 뗄 때 생기는 누르기(click) 하나를 버린다. 그러지 않으면 막 열린 판의 바깥을 누른 것이 되어 바로 닫힌다 */
function dropNextClick() {
  const drop = (e: Event) => {
    e.stopPropagation();
    e.preventDefault();
    off();
  };
  const off = () => {
    window.removeEventListener('click', drop, true);
    window.removeEventListener('pointerdown', off, true);
  };
  window.addEventListener('click', drop, true);
  // 누르기가 생기지 않았으면 다음에 누를 때 그만둔다
  window.addEventListener('pointerdown', off, true);
}

/** 줄을 길게 누르기. 손가락이 움직이면(굴리기) 그만둔다 */
export function useLongPress(onHold: (id: string) => void) {
  const s = useRef({ timer: 0, x: 0, y: 0 });
  const stop = () => window.clearTimeout(s.current.timer);
  useEffect(() => stop, []);
  return (id: string, onTap: () => void) => ({
    onPointerDown: (e: PointerEvent) => {
      stop();
      s.current = { x: e.clientX, y: e.clientY, timer: 0 };
      if (e.button !== 0) return;
      s.current.timer = window.setTimeout(() => {
        dropNextClick();
        navigator.vibrate?.(15);
        onHold(id);
      }, HOLD_MS);
    },
    onPointerMove: (e: PointerEvent) => {
      if (Math.hypot(e.clientX - s.current.x, e.clientY - s.current.y) > 10) stop();
    },
    onPointerUp: stop,
    onPointerCancel: stop,
    onPointerLeave: stop,
    onContextMenu: (e: MouseEvent) => e.preventDefault(),
    onClick: onTap,
  });
}

/** 맨 위에서 아래로 당겨 새로고침. ref를 단 줄의 높이를 당긴 만큼 늘린다 */
export function usePullRefresh(inside: RefObject<HTMLElement | null>, onRefresh: () => Promise<void>) {
  const ref = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<'idle' | 'pull' | 'ready' | 'busy'>('idle');
  const run = useRef(onRefresh);
  run.current = onRefresh;
  useEffect(() => {
    const main = inside.current?.closest('main');
    if (!main) return;
    let from: { x: number; y: number } | null = null;
    let now: typeof state = 'idle';
    const set = (next: typeof state, h: number) => {
      if (ref.current) ref.current.style.height = `${h}px`;
      if (next !== now) setState((now = next));
    };
    const start = (e: TouchEvent) => {
      from = now === 'idle' && main.scrollTop <= 0 && e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
    };
    const move = (e: TouchEvent) => {
      if (!from) return;
      const dy = e.touches[0].clientY - from.y;
      // 위로 굴리거나 옆으로 밀면 당기기가 아니다
      if (now === 'idle' && (dy < 0 || Math.abs(e.touches[0].clientX - from.x) > dy)) {
        from = null;
        return;
      }
      if (now === 'idle' && dy < 8) return;
      if (e.cancelable) e.preventDefault();
      const h = Math.max(0, Math.min(96, dy * 0.5));
      set(h >= PULL_AT ? 'ready' : 'pull', h);
    };
    const end = () => {
      if (!from) return;
      from = null;
      if (now !== 'ready') return set('idle', 0);
      set('busy', 48);
      void run.current().catch((err) => console.error('[plans] 새로고침', err)).finally(() => set('idle', 0));
    };
    const cancel = () => {
      from = null;
      if (now !== 'busy') set('idle', 0);
    };
    main.addEventListener('touchstart', start, { passive: true });
    main.addEventListener('touchmove', move, { passive: false });
    main.addEventListener('touchend', end);
    main.addEventListener('touchcancel', cancel);
    return () => {
      main.removeEventListener('touchstart', start);
      main.removeEventListener('touchmove', move);
      main.removeEventListener('touchend', end);
      main.removeEventListener('touchcancel', cancel);
    };
  }, [inside]);
  return { ref, state };
}

/** 열려 있는 동안 폰의 뒤로 가기가 화면을 떠나지 않고 이 판만 닫게 한다 */
export function useBackToClose(onClose: () => void) {
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const mark = `sheet-${Date.now()}`;
    // 한 박자 늦게 넣어, 개발 모드가 효과를 두 번 돌려도 기록이 하나만 생기게 한다
    const t = window.setTimeout(() => history.pushState({ ...(history.state as object | null), sheet: mark }, ''), 0);
    const ours = () => (history.state as { sheet?: string } | null)?.sheet === mark;
    const onPop = () => {
      if (!ours()) close.current();
    };
    window.addEventListener('popstate', onPop);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('popstate', onPop);
      if (ours()) history.back();
    };
  }, []);
}
