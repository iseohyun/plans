import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useLayer } from '../services/layers';
import styles from './StayView.module.css';

/**
 * 아래에서 올라오는 서랍. 처음에는 머리와 `children`(먼저 볼 것)까지만 보이고,
 * 서랍을 위로 끌어 올리면 `detail`(자세한 내용)이 보인다. 아래로 끌어 내리면 접히고, 더 내리면 닫힌다.
 * 서랍은 화면 높이의 85%까지이고, 펼쳤을 때 넘치면 속을 세로로 굴린다. 먼저 볼 것만으로 가득 차면 늘 펼친 채로 둔다.
 * + 단추 대신 끌어 올리기(사용자 결정, 2026-12-10). 손잡이를 눌러도 펼치기 · 접기.
 * 본문(main)은 따로 겹침 층(isolation)이라, 헤더까지 덮도록 body에 그린다.
 */
export function BottomSheet({ labelledBy, head, children, detail, onClose, resetKey, startFull = false }: {
  labelledBy: string;
  head: ReactNode;
  children: ReactNode;
  detail?: ReactNode;
  onClose: () => void;
  /** 바뀌면 다시 접는다(다른 항목을 열 때) */
  resetKey?: string;
  /** 처음부터 펼친 채로 연다(먼저 볼 것과 자세한 내용을 함께 보아야 하는 서랍: 공유 링크) */
  startFull?: boolean;
}) {
  const sheetRef = useRef<HTMLElement>(null);
  const peekRef = useRef<HTMLDivElement>(null);
  const [full, setFull] = useState(startFull);
  /** 접혔을 때 아래로 숨기는 높이(px) */
  const [peekOff, setPeekOff] = useState(0);
  const [drag, setDrag] = useState<number | null>(null);
  const start = useRef<{ y: number; moved: boolean } | null>(null);

  // Esc는 맨 위 판만 닫는다. 열면 서랍으로 초점, 닫으면 돌려준다
  useLayer(true, onClose, sheetRef);
  /** 방금 끌었으면 손잡이의 누르기(click)는 무시한다 */
  const justDragged = useRef(false);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => setFull(startFull), [resetKey]);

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

  const canGrow = peekOff > 4;
  // 먼저 볼 것만으로 서랍이 가득 차면(화면의 85%) 접을 것이 없다: 늘 펼친 것으로 두고 속을 세로로 굴린다.
  // 그러지 않으면 한 번 끈 뒤 잘린 채로 굴리지도 펼치지도 못한다
  const open = full || !canGrow;
  const base = open ? 0 : peekOff;
  const offset = Math.max(0, base + (drag ?? 0));

  const onDown = (e: PointerEvent) => {
    // 펼친 채 속을 굴리는 중이면 끌기가 아니다
    if (open && sheetRef.current && sheetRef.current.scrollTop > 0) return;
    // 손잡이는 끌 수 있다. 그 밖의 단추 · 링크 · 입력 칸 · 글 이름표는 누르기 그대로
    const t = e.target as HTMLElement;
    if (!t.closest('[data-grip]') && t.closest('[data-hold], button, a, input, img, label, textarea, select, summary')) return;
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
    justDragged.current = true;
    window.setTimeout(() => (justDragged.current = false), 0);
    if (end > peekOff + 90) onClose();
    else setFull(canGrow && end < peekOff / 2);
  };

  return createPortal(
    <>
      <div className={styles.backdrop} onClick={onClose} />
      <section
        ref={sheetRef}
        className={`${styles.sheet} ${open ? styles.sheetFull : ''} ${drag != null ? styles.dragging : ''}`}
        style={{ transform: `translateY(${offset}px)` }}
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        aria-labelledby={labelledBy}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onWheel={(e) => {
          if (!open && canGrow && e.deltaY > 12) setFull(true);
        }}
      >
        <button
          type="button"
          className={styles.gripBtn}
          data-grip
          onClick={() => !justDragged.current && canGrow && setFull((v) => !v)}
          aria-expanded={open}
          aria-label={open ? '자세한 내용 접기' : '끌어 올려 자세한 내용 보기'}
          title={open ? '접기' : '끌어 올려 자세히 보기'}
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
