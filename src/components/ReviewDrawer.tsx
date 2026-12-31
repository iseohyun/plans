import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useLayer } from '../services/layers';
import styles from './ReviewDrawer.module.css';

/** 끌어서 정한 서랍 높이(화면 높이의 %). 이 브라우저에만 남긴다(기기마다 화면이 달라 드라이브로 옮기지 않음) */
const KEY = 'plans_review_drawer_v1';
const MIN = 22;
const MAX = 85;
const DEFAULT = 44;
/** 이보다 낮게 끌어 내리면 닫는다 */
const CLOSE = 14;

const clamp = (n: number) => Math.min(MAX, Math.max(MIN, Math.round(n)));

export function loadDrawerHeight() {
  try {
    const n = Number(localStorage.getItem(KEY));
    return n > 0 ? clamp(n) : DEFAULT;
  } catch {
    return DEFAULT;
  }
}

function saveDrawerHeight(n: number) {
  try {
    localStorage.setItem(KEY, String(n));
  } catch {
    // 저장할 수 없는 브라우저: 이번에만 쓴다
  }
}

/**
 * 지도와 일정을 함께 볼 수 없는 화면의 후보 서랍. 뒤를 가리지 않아(배경막 없음) 위의 지도를 보며 고른다.
 * 머리(손잡이 · 제목 줄)를 끌어 높이를 정하고, 속은 따로 굴린다.
 */
export function ReviewDrawer({ label, head, children, height, onHeight, onClose }: {
  label: string;
  head: ReactNode;
  children: ReactNode;
  /** 화면 높이의 % */
  height: number;
  /** 끌기를 마쳤을 때만 알린다(지도를 끄는 내내 다시 그리지 않게) */
  onHeight: (height: number) => void;
  onClose: () => void;
}) {
  const [drag, setDrag] = useState<number | null>(null);
  const start = useRef<{ y: number; moved: boolean } | null>(null);
  useLayer(true, onClose);

  const commit = (n: number) => {
    const next = clamp(n);
    saveDrawerHeight(next);
    onHeight(next);
  };
  const at = (y: number) => height + ((start.current!.y - y) / window.innerHeight) * 100;
  const onDown = (e: PointerEvent<HTMLElement>) => {
    const t = e.target as HTMLElement;
    if (!e.isPrimary || e.button !== 0 || (!t.closest('[data-grip]') && t.closest('button'))) return;
    start.current = { y: e.clientY, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onMove = (e: PointerEvent) => {
    const s = start.current;
    if (!s) return;
    if (Math.abs(e.clientY - s.y) > 4) s.moved = true;
    if (s.moved) setDrag(Math.min(MAX, Math.max(4, at(e.clientY))));
  };
  const onEnd = (e: PointerEvent) => {
    const s = start.current;
    if (!s) return;
    const end = at(e.clientY);
    start.current = null;
    setDrag(null);
    if (!s.moved || e.type === 'pointercancel') return;
    if (end < CLOSE) onClose();
    else commit(end);
  };
  const onKey = (e: KeyboardEvent) => {
    const step = e.key === 'ArrowUp' ? 5 : e.key === 'ArrowDown' ? -5 : 0;
    if (!step) return;
    e.preventDefault();
    commit(height + step);
  };

  // 지도에서 후보를 고르면 그 줄이 서랍 안에서 보이게
  const bodyRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const [box, on] = [bodyRef.current, bodyRef.current?.querySelector('[data-hold]:has([aria-pressed="true"])')];
    if (!box || !on) return;
    const [b, r] = [box.getBoundingClientRect(), on.getBoundingClientRect()];
    if (r.top < b.top) box.scrollTop += r.top - b.top;
    else if (r.bottom > b.bottom) box.scrollTop += Math.min(r.bottom - b.bottom + 8, r.top - b.top);
  }, [children]);

  return createPortal(
    <section className={styles.drawer} style={{ height: `${drag ?? height}dvh` }} role="region" aria-label={label}>
      <div className={styles.head} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onEnd} onPointerCancel={onEnd}>
        <div
          className={styles.grip}
          data-grip
          role="separator"
          tabIndex={0}
          aria-orientation="horizontal"
          aria-label="서랍 높이 조절"
          aria-valuemin={MIN}
          aria-valuemax={MAX}
          aria-valuenow={Math.round(drag ?? height)}
          title="끌어서 높이 조절"
          onKeyDown={onKey}
        />
        {head}
      </div>
      <div className={styles.body} ref={bodyRef}>{children}</div>
    </section>,
    document.body,
  );
}
