import type { PlanEntry, Traveler } from '../types/plan';
import { isPlainMe, type Party } from '../services/party';
import styles from './WhoPicker.module.css';

const TURNS = [['', '자동'], ['none', '보통'], ['join', '합류'], ['split', '분리']] as const;

/** 사람 이름들. 「나」만 화면 언어를 따르고 사람이 적은 이름은 그대로 둔다 */
export function WhoNames({ party, ids }: { party: Party | null; ids: string[] }) {
  return ids.flatMap((id, i) => {
    const t = party?.travelers?.find((x) => x.id === id);
    return t ? [<span key={id} translate={isPlainMe(t) ? undefined : 'no'}>{`${i ? ' · ' : ''}${t.name}`}</span>] : [];
  });
}

/** 「누구」: 일정 · 교통편 · 숙박 상자가 함께 쓴다. who가 비면 모두. 일행이 두 사람보다 적으면 보이지 않는다 */
export function WhoPicker({ travelers, who, onChange, turn, onTurn }: {
  travelers?: Traveler[];
  who?: string[];
  onChange: (who: string[] | undefined) => void;
  turn?: PlanEntry['turn'];
  /** 있으면 일정 성격(합류 · 분리)도 고른다 */
  onTurn?: (turn: PlanEntry['turn']) => void;
}) {
  if (!travelers || travelers.length < 2) return null;
  const on = travelers.filter((t) => !who?.length || who.includes(t.id)).map((t) => t.id);
  const flip = (id: string) => {
    const next = on.includes(id) ? on.filter((x) => x !== id) : [...on, id];
    // 아무도 없는 일정은 없다. 모두면 비워 둔다(나중에 온 사람도 함께)
    if (next.length) onChange(next.length === travelers.length ? undefined : next);
  };
  return (
    <div className={styles.box}>
      <div className={styles.row} role="group" aria-label="누구">
        <span className={styles.label}>누구</span>
        {travelers.map((t) => (
          <button key={t.id} type="button" aria-pressed={on.includes(t.id)} translate={isPlainMe(t) ? undefined : 'no'} onClick={() => flip(t.id)}>{t.name}</button>
        ))}
      </div>
      {onTurn && (
        <div className={styles.row}>
          <span className={styles.label}>성격</span>
          <select aria-label="일정 성격" value={turn ?? ''} onChange={(e) => onTurn((e.target.value || undefined) as PlanEntry['turn'])} title="자동: 앞뒤 일정이 사람마다 다르면 합류 · 분리로 봅니다">
            {TURNS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
          </select>
        </div>
      )}
    </div>
  );
}
