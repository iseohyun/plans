import { useState } from 'react';
import type { Move } from '../types/plan';
import styles from './MoveSummary.module.css';

const num = (s: string) => (s ? Number(s) : undefined);

/** 찾지 않고 직접 적는 교통편: 이름 · 소요시간 · 정거장 · 비용 · 메모. 수단 그림은 위에서 고른 것(없으면 대중교통) */
export function MoveManualForm({ mode, currency, busy, saveLabel, onSave }: {
  mode: NonNullable<Move['mode']>;
  currency: 'KRW' | 'JPY';
  busy: boolean;
  saveLabel: string;
  onSave: (m: Move) => void;
}) {
  const [f, setF] = useState({ by: '', min: '', stops: '', cost: '', detail: '' });
  const field = (k: keyof typeof f, label: string, placeholder: string, max: number, numeric = true, wide = false) => (
    <label className={`${styles.field} ${wide ? styles.wide : ''}`}>
      <span>{label}</span>
      <input value={f[k]} placeholder={placeholder} maxLength={max} inputMode={numeric ? 'numeric' : undefined}
        onChange={(e) => setF({ ...f, [k]: numeric ? e.target.value.replace(/[^0-9]/g, '') : e.target.value })} />
    </label>
  );
  const save = () => {
    const [stops, cost] = [num(f.stops), num(f.cost)];
    onSave({
      by: f.by.trim(), mode,
      ...(f.min ? { min: num(f.min) } : {}),
      ...(f.detail.trim() ? { detail: f.detail.trim() } : {}),
      ...(stops !== undefined ? { stops } : {}),
      ...(cost !== undefined ? { cost, currency } : {}),
    });
  };
  return (
    <details className={styles.manual}>
      <summary>직접 입력</summary>
      <div className={styles.manualBody}>
        {field('by', '교통편 이름 (꼭)', '예: 버스 1003 → 2호선', 80, false, true)}
        {field('min', '소요시간(분)', '예: 53', 4)}
        {field('stops', '정거장 합계', '예: 17', 3)}
        {field('cost', `비용(${currency === 'JPY' ? '엔' : '원'}, 1명)`, '예: 1600', 7)}
        {field('detail', '메모', '예: 연산역 환승', 300, false)}
        <button type="button" className={styles.save} disabled={busy || !f.by.trim()} onClick={save}>{saveLabel}</button>
      </div>
    </details>
  );
}
