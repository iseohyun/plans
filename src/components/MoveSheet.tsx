import { useEffect, useState, type FormEvent } from 'react';
import type { Move } from '../types/plan';
import { BottomSheet } from './BottomSheet';
import page from './Page.module.css';
import styles from './StayView.module.css';

/**
 * 두 일정 사이의 이동 메모 쓰기(읽기 모드 연필 → ↑ 위 메모 · ↓ 아래 메모): 아래에서 올라오는 작은 서랍.
 * 머리에 「친구 만남 → 숙소」처럼 어디와 어디 사이인지 보이고, 걸린 시간(분)과 수단(3호선 → 1호선)을 적는다.
 */
export function MoveSheet({ from, to, move, busy, error, onSave, onClose }: {
  from: string;
  to: string;
  move?: Move;
  busy: boolean;
  error: string | null;
  /** undefined면 메모를 지운다 */
  onSave: (m: Move | undefined) => void;
  onClose: () => void;
}) {
  const [min, setMin] = useState(move?.min != null ? String(move.min) : '');
  const [by, setBy] = useState(move?.by ?? '');
  useEffect(() => {
    setMin(move?.min != null ? String(move.min) : '');
    setBy(move?.by ?? '');
    // 다른 플랜 · 칸이 저장될 때마다 새 객체가 오므로 값으로 비교한다(치던 글을 지우지 않게)
  }, [move?.min, move?.by, from, to]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const m: Move = {};
    if (min.trim()) m.min = Number(min);
    if (by.trim()) m.by = by.trim();
    onSave(m.min != null || m.by ? m : undefined);
  };

  return (
    <BottomSheet
      labelledBy="move-sheet"
      onClose={onClose}
      resetKey={`${from}>${to}`}
      head={
        <div className={styles.head}>
          <h3 id="move-sheet" className={styles.name}>
            <span className={styles.moveFrom}>{from || '앞'}</span> → {to || '다음'}
            <span className={styles.moveSub}>사이 이동 메모</span>
          </h3>
          <button type="button" className={styles.iconBtn} onClick={onClose} title="닫기" aria-label="이동 메모 닫기">
            <svg className="ico" aria-hidden="true"><use href="/icons.svg#i-x" /></svg>
          </button>
        </div>
      }
    >
      <form className={styles.moveForm} onSubmit={submit}>
        <label>
          걸린 시간(분)
          <input inputMode="numeric" value={min} onChange={(e) => setMin(e.target.value.replace(/[^0-9]/g, ''))} placeholder="예: 45" autoFocus />
        </label>
        <label>
          수단
          <input value={by} onChange={(e) => setBy(e.target.value)} maxLength={60} placeholder="예: 3호선 → 1호선, 버스 146, 도보" />
        </label>
        {error && <p className={page.error}>{error}</p>}
        <div className={styles.moveBtns}>
          <button className={page.btnPrimary} disabled={busy}>{busy ? '저장 중…' : '저장'}</button>
          {move && (
            <button type="button" className={page.btn} disabled={busy} onClick={() => onSave(undefined)}>메모 지우기</button>
          )}
        </div>
      </form>
    </BottomSheet>
  );
}
