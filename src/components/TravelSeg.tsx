import type { TravelBy } from '../services/reach';
import { Icon } from './Icon';
import styles from './TravelSeg.module.css';

const MODES: { id: TravelBy; icon: string; text: string; title: string }[] = [
  { id: 'car', icon: 'car', text: '자가용', title: '자가용 기준: 추천 주차장까지 거리' },
  { id: 'transit', icon: 'bus', text: '대중교통', title: '대중교통 기준: 걸리는 시간' },
];

/** 후보까지 안내의 이동 기준 고르기. 고른 쪽을 채운 모양으로 */
export function TravelSeg({ by, onChange, iconOnly = false }: { by: TravelBy; onChange: (by: TravelBy) => void; iconOnly?: boolean }) {
  return (
    <div className={styles.seg} role="group" aria-label="이동 기준">
      {MODES.map((m) => (
        <button key={m.id} type="button" title={m.title} aria-label={`${m.text} 기준`} aria-pressed={by === m.id} onClick={() => by !== m.id && onChange(m.id)}>
          <Icon name={m.icon} />
          {!iconOnly && m.text}
        </button>
      ))}
    </div>
  );
}
