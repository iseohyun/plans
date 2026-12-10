import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import styles from './StayView.module.css';

/**
 * 아래에서 올라오는 서랍. 처음에는 머리와 `children`(먼저 볼 것)까지만 보이고,
 * 서랍을 위로 끌어 올리면 `detail`(자세한 내용)이 보인다. 아래로 끌어 내리면 접히고, 더 내리면 닫힌다.
 * + 단추 대신 끌어 올리기(사용자 결정, 2026-12-10). 손잡이를 눌러도 펼치기 · 접기.
 * 본문(main)은 따로 겹침 층(isolation)이라, 헤더까지 덮도록 body에 그린다.
 */
export function BottomSheet({ labelledBy, head, children, detail, onClose, resetKey }: {
  labelledBy: string;
  head: ReactNode;
  children: ReactNode;
  detail?: ReactNode;
  onClose: () => void;
  /** 바뀌면 다시 접는다(다른 항목을 열 때) */
  resetKey?: string;
}) {
  const sheetRef = useRef<HTMLElement>(null);
  const peekRef = useRef<HTMLDivElement>(null);
  const [full, setFull] = useState(false);
  /** 접혔을 때 아래로 숨기는 높이(px) */
  const [peekOff, setPeekOff] = useState(0);
  const [drag, setDrag] = useState<number | null>(null);
  const start = useRef<{ y: number; moved: boolean } | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  useEffect(() => setFull(false), [resetKey]);

  // 접혔을 때 보일 높이: 먼저 볼 것의 아래 끝까지
  useLayoutEffect(() => {
    const sheet = sheetRef.current;
    const peek = peekRef.current;
    if (!sheet || !peek) return;
    const measure = () => {
      const bottom = peek.offsetTop + peek.offsetHeight + 20;
      setPeekOff(Math.max(0, sheet.offsetHeight - bottom));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(sheet);
    ro.observe(peek);
    return () => ro.disconnect();
  }, []);

  const base = full ? 0 : peekOff;
  const offset = Math.max(0, base + (drag ?? 0));
  const canGrow = peekOff > 4;

  const onDown = (e: PointerEvent) => {
    // 펼친 채 속을 굴리는 중이면 끌기가 아니다
    if (full && sheetRef.current && sheetRef.current.scrollTop > 0) return;
    if ((e.target as HTMLElement).closest('button, a, input, img')) return;
    start.current = { y: e.clientY, moved: false };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onMove = (e: PointerEvent) => {
    if (!start.current) return;
    const dy = e.clientY - start.current.y;
    if (Math.abs(dy) > 6) start.current.moved = true;
    if (start.current.moved) setDrag(dy);
  };
  const onUp = () => {
    const s = start.current;
    start.current = null;
    if (!s) return;
    if (!s.moved) {
      setDrag(null);
      return;
    }
    const end = base + (drag ?? 0);
    setDrag(null);
    if (end > peekOff + 90) onClose();
    else setFull(canGrow && end < peekOff / 2);
  };

  return createPortal(
    <>
      <div className={styles.backdrop} onClick={onClose} />
      <section
        ref={sheetRef}
        className={`${styles.sheet} ${full ? styles.sheetFull : ''} ${drag != null ? styles.dragging : ''}`}
        style={{ transform: `translateY(${offset}px)` }}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
      >
        <button
          type="button"
          className={styles.gripBtn}
          onClick={() => canGrow && setFull((v) => !v)}
          aria-expanded={full}
          aria-label={full ? '자세한 내용 접기' : '끌어 올려 자세한 내용 보기'}
          title={full ? '접기' : '끌어 올려 자세히 보기'}
        >
          <span className={styles.grip} aria-hidden="true" />
        </button>
        <div ref={peekRef}>
          {head}
          {children}
        </div>
        {detail && <div className={styles.detailWrap}>{detail}</div>}
      </section>
    </>,
    document.body,
  );
}
