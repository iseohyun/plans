import type { Move } from '../types/plan';
import { MOVE_MAX, bestLabels, type SavedMove } from '../services/moveOptions';
import { movePlanLabel, rideFacts } from '../services/moveSummary';
import { formatMinutes } from '../services/transitRecommend';
import styles from './SavedMoveList.module.css';

/** 견주기 한 줄: 걸리는 시간 · 정거장 합계 · 비용 */
export const moveFacts = (m: Move) =>
  [m.min != null ? formatMinutes(m.min) : '', rideFacts(m)].filter(Boolean).join(' · ');

/** 한 구간의 이동 Plan A ~ Z: 눌러서 보기 · Plan A로 올리기 · 타임라인 노출 · 지우기 · 더 넣기 */
export function SavedMoveList({ moves, viewing, onView, onAdopt, onShow, onRemove, onAdd }: {
  moves: SavedMove[];
  viewing: string;
  onView: (id: string) => void;
  onAdopt?: (id: string) => void;
  onShow?: (id: string, shown: boolean) => void;
  onRemove?: (id: string) => void;
  onAdd?: () => void;
}) {
  const labels = bestLabels(moves.map((m) => m.move));
  return (
    <section aria-label="이동 Plan 목록">
      <h4 className={styles.title}>교통편 {moves.length > 1 ? `${movePlanLabel(0)}–${movePlanLabel(moves.length - 1).slice(5)}` : movePlanLabel(0)}</h4>
      <ul className={styles.list}>
        {moves.map(({ id, move, adopted, shown }, i) => (
          <li key={id} className={`${styles.item} ${viewing === id ? styles.on : ''}`}>
            <button type="button" className={styles.main} aria-pressed={viewing === id} onClick={() => onView(id)}>
              <strong><b className={styles.letter}>{movePlanLabel(i)}</b>{move.by || '이동'}</strong>
              <span>{moveFacts(move)}</span>
              {labels[i].length > 0 && (
                <span className={styles.tags}>
                  {labels[i].map((l) => <em key={l}>{l}</em>)}
                </span>
              )}
            </button>
            {!adopted && (onAdopt || onShow || onRemove) && (
              <div className={styles.acts}>
                {onShow && (
                  <label>
                    <input type="checkbox" checked={shown} onChange={(e) => onShow(id, e.target.checked)} />
                    타임라인에 보이기
                  </label>
                )}
                {onAdopt && <button type="button" onClick={() => onAdopt(id)}>Plan A로</button>}
                {onRemove && <button type="button" aria-label={`${move.by || '이동'} 후보 지우기`} onClick={() => onRemove(id)}>지우기</button>}
              </div>
            )}
          </li>
        ))}
      </ul>
      {onAdd && moves.length < MOVE_MAX && <button type="button" className={styles.add} onClick={onAdd}>+ 교통편 더 넣기</button>}
    </section>
  );
}
