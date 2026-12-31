import { useEffect, useState } from 'react';
import type { Move } from '../types/plan';
import { costText, isPublicRide, moveCost, stopLegs, stopsText } from '../services/moveSummary';
import { formatMinutes } from '../services/transitRecommend';
import styles from './MoveSummary.module.css';

const digits = (s: string) => s.replace(/[^0-9]/g, '');

/** 숫자 칸: 벗어날 때 저장. 비우면 셈한 값으로 돌아간다 */
function NumberField({ label, value, placeholder, max, onCommit }: { label: string; value?: number; placeholder: string; max: number; onCommit: (n?: number) => void }) {
  const saved = value === undefined ? '' : String(value);
  const [text, setText] = useState(saved);
  useEffect(() => setText(saved), [saved]);
  return (
    <label className={styles.field}>
      <span>{label}</span>
      <input inputMode="numeric" value={text} maxLength={max} placeholder={placeholder}
        onChange={(e) => setText(digits(e.target.value))}
        onBlur={() => { if (text !== saved) onCommit(text ? Number(text) : undefined); }}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }} />
    </label>
  );
}

/** 이동 하나의 요약 세 칸: 소요시간 · 정거장 합계(갈아탄 것마다의 내역) · 비용. 모르는 값은 「모름」으로 두고 직접 적게 한다 */
export function MoveSummary({ move, currency, onChange }: { move: Move; currency: 'KRW' | 'JPY'; onChange?: (next: Move) => void }) {
  const ride = isPublicRide(move);
  const legs = move.stops === undefined ? stopLegs(move) : [];
  const cost = moveCost(move);
  const rail = !!move.info?.railLegs?.length;
  return (
    <section className={styles.box} aria-label="이동 요약">
      <dl className={styles.facts}>
        <div><dt>소요시간</dt><dd>{move.min != null ? formatMinutes(move.min) : '모름'}</dd></div>
        {(ride || stopsText(move)) && <div><dt>정거장 합계</dt><dd>{stopsText(move) || '모름'}</dd></div>}
        {(ride || cost) && <div><dt>비용(1명)</dt><dd>{costText(move) || '모름'}</dd></div>}
      </dl>
      {legs.length > 1 && <p className={styles.note}>{legs.map((l) => `${l.label} ${l.stops}`).join(' + ')}정거장</p>}
      {cost?.estimated && cost.currency === 'KRW' && <p className={styles.note}>어른 교통카드 어림값입니다. 시내버스 · 지하철 환승은 통합환승으로 한 번만 셈했습니다.</p>}
      {onChange && ride && !rail && (
        <div className={styles.edit}>
          <NumberField label="정거장 직접 적기" value={move.stops} placeholder="예: 17" max={3} onCommit={(stops) => onChange({ ...move, stops })} />
          <NumberField label={`비용 직접 적기(${currency === 'JPY' ? '엔' : '원'})`} value={move.cost} placeholder="예: 1600" max={7}
            onCommit={(n) => onChange({ ...move, cost: n, currency: n === undefined ? undefined : currency })} />
        </div>
      )}
    </section>
  );
}
