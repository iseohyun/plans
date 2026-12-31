import { useCallback, useEffect, useRef, useState, type CSSProperties, type MouseEvent, type PointerEvent } from 'react';

/** 이만큼 누르고 있으면 잡힌다 */
const HOLD_MS = 450;
/** 잡히기 전에 이만큼 움직이면 굴리기로 본다. 잡힌 뒤에는 이만큼 움직여야 끌기다 */
const SLOP = 8;
/** 끌다가 목록의 위 · 아래 끝에 가까워지면 저절로 굴린다 */
const EDGE = 44;

const scrollerOf = (el: HTMLElement): HTMLElement | null => {
  for (let x: HTMLElement | null = el; x; x = x.parentElement) {
    if (x.scrollHeight > x.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(x).overflowY)) return x;
  }
  return null;
};

/** 놓자마자 따라오는 누르기를 막는다. 놓으면서 연 서랍의 바깥이 눌려 곧바로 닫히지 않게 */
const swallowTap = () => {
  const stop = (e: Event) => {
    e.preventDefault();
    e.stopPropagation();
  };
  const kinds = ['mousedown', 'mouseup', 'click'] as const;
  kinds.forEach((k) => window.addEventListener(k, stop, true));
  window.setTimeout(() => kinds.forEach((k) => window.removeEventListener(k, stop, true)), 300);
};

interface Hold {
  index: number;
  el: HTMLElement;
  list: HTMLElement;
  scroller: HTMLElement | null;
  x: number;
  y: number;
  curY: number;
  scroll: number;
  armed: boolean;
  moved: boolean;
  timer: number;
}

/**
 * 목록의 줄을 길게 누르면 onHold(편집), 누른 채 끌면 onMove(순서 바꾸기).
 * onDrop을 주면 순서 대신 놓은 높이(목록 위에서부터 px)를 넘긴다. 줄마다 높이가 다르거나 날짜 줄이 섞인 목록에서 쓴다.
 * 줄에는 item(번호)을, 목록에는 list를 펼쳐 넣는다. 끌 수 없는 줄은 번호를 -1로 준다(길게 누르기만). onMove가 없으면 모든 줄이 길게 누르기만.
 */
export function useHoldDrag({ enabled, onHold, onMove, onDrop }: { enabled: boolean; onHold: (index: number) => void; onMove?: (from: number, to: number) => void; onDrop?: (index: number, y: number) => void }) {
  const cb = useRef({ onHold, onMove, onDrop });
  cb.current = { onHold, onMove, onDrop };
  const hold = useRef<Hold | null>(null);
  /** 잡았다 놓은 뒤에 따라오는 누르기(click)는 무시한다 */
  const swallow = useRef(false);
  const [drag, setState] = useState<{ index: number; to: number; dy: number; y: number; moved: boolean } | null>(null);
  const dragRef = useRef(drag);
  const setDrag = useCallback((d: typeof drag) => {
    dragRef.current = d;
    setState(d);
  }, []);

  /** 잡은 줄이 놓일 차례: 그 줄을 뺀 나머지 가운데 가운데선이 손가락보다 위에 있는 수 */
  const update = useCallback(() => {
    const h = hold.current;
    if (!h?.armed) return;
    let to = h.index;
    const dragging = !!(cb.current.onMove || cb.current.onDrop) && h.index >= 0 && h.moved;
    if (dragging && !cb.current.onDrop) {
      to = [...h.list.querySelectorAll<HTMLElement>('[data-hold]')].filter((el) => {
        const i = Number(el.dataset.hold);
        if (i < 0 || i === h.index) return false;
        const r = el.getBoundingClientRect();
        return r.top + r.height / 2 < h.curY;
      }).length;
    }
    setDrag({ index: h.index, to, dy: dragging ? h.curY - h.y + (h.scroller?.scrollTop ?? 0) - h.scroll : 0, y: h.curY - h.list.getBoundingClientRect().top, moved: dragging });
  }, [setDrag]);

  const end = useCallback((commit: boolean) => {
    const h = hold.current;
    hold.current = null;
    if (!h) return;
    window.clearTimeout(h.timer);
    if (!h.armed) return;
    swallowTap();
    const d = dragRef.current;
    setDrag(null);
    if (!commit || !d) return;
    if (!h.moved) cb.current.onHold(h.index);
    else if (cb.current.onDrop) cb.current.onDrop(h.index, d.y);
    else if (d.to !== d.index) cb.current.onMove?.(d.index, d.to);
  }, [setDrag]);

  useEffect(() => {
    const onMove = (e: globalThis.PointerEvent) => {
      const h = hold.current;
      if (!h) return;
      const far = Math.hypot(e.clientX - h.x, e.clientY - h.y) > SLOP;
      if (!h.armed) {
        if (far) end(false);
        return;
      }
      h.curY = e.clientY;
      if (far) h.moved = true;
      update();
    };
    const onUp = () => end(true);
    const onCancel = () => end(false);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      if (hold.current) window.clearTimeout(hold.current.timer);
      hold.current = null;
    };
  }, [end, update]);

  const dragging = drag !== null;
  useEffect(() => {
    if (!dragging) return;
    let raf = 0;
    const tick = () => {
      const h = hold.current;
      if (h?.moved && h.index >= 0 && h.scroller && (cb.current.onMove || cb.current.onDrop)) {
        const r = h.scroller.getBoundingClientRect();
        const by = h.curY < r.top + EDGE ? -6 : h.curY > r.bottom - EDGE ? 6 : 0;
        const before = h.scroller.scrollTop;
        if (by) h.scroller.scrollTop += by;
        if (h.scroller.scrollTop !== before) update();
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [dragging, update]);

  // 잡은 뒤에는 화면이 굴러가지 않게. React의 touchmove는 막을 수 없어 직접 단다
  const listEl = useRef<HTMLElement | null>(null);
  const stopScroll = useRef((e: TouchEvent) => {
    if (hold.current?.armed && e.cancelable) e.preventDefault();
  });
  const listRef = useCallback((el: HTMLElement | null) => {
    listEl.current?.removeEventListener('touchmove', stopScroll.current);
    listEl.current = el;
    el?.addEventListener('touchmove', stopScroll.current, { passive: false });
  }, []);

  const list = {
    ref: listRef,
    onClickCapture: (e: MouseEvent) => {
      if (!swallow.current) return;
      swallow.current = false;
      e.preventDefault();
      e.stopPropagation();
    },
    // 길게 누르면 뜨는 브라우저 메뉴를 막는다(마우스 오른쪽 단추는 그대로)
    onContextMenu: (e: MouseEvent) => hold.current && e.preventDefault(),
  };

  const item = (index: number) => ({
    'data-hold': index,
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      swallow.current = false;
      const t = e.target as HTMLElement;
      if (!enabled || !e.isPrimary || e.button !== 0 || hold.current || !listEl.current || t.closest('[data-no-hold]')) return;
      const el = e.currentTarget;
      const scroller = scrollerOf(listEl.current);
      const h: Hold = {
        index, el, list: listEl.current, scroller, x: e.clientX, y: e.clientY, curY: e.clientY, scroll: scroller?.scrollTop ?? 0, armed: false, moved: false,
        timer: window.setTimeout(() => {
          h.armed = true;
          swallow.current = true;
          navigator.vibrate?.(15);
          update();
        }, HOLD_MS),
      };
      hold.current = h;
    },
    /** 잡은 줄 · 놓일 자리(그 줄의 앞 · 뒤에 선) */
    'data-held': drag?.index === index && dragging ? '' : undefined,
    'data-drop': drag && drag.index >= 0 && drag.to !== drag.index && drag.to === index ? (drag.to < drag.index ? 'before' : 'after') : undefined,
    style: (drag?.index === index && drag.dy ? { transform: `translateY(${drag.dy}px)`, zIndex: 3, position: 'relative' } : undefined) as CSSProperties | undefined,
  });

  return { list, item, drag };
}
