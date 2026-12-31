import { useEffect, useRef, useState } from 'react';
import type { MoveFare, TransitInfo } from '../types/plan';
import { FARE_SOURCES, farePartText, fareText, withoutExpress, yahooTransitUrl } from '../services/japanFare';
import styles from './MoveFareBox.module.css';

/**
 * 일본 철도 편의 요금 칸: 예상 요금과 그 내역 · 요금표 출처 · Yahoo에서 확인하기 · 직접 적기.
 * 셈할 수 없으면 짐작하지 않고 「요금 모름」과 까닭을 보인다.
 */
export function MoveFareBox({ info, date, onChange }: {
  info: TransitInfo;
  date?: string;
  /** 없으면 보기만 */
  onChange?: (fare: MoveFare) => void;
}) {
  const fare = info.fare;
  const saved = fare?.manual !== undefined ? String(fare.manual) : '';
  const [text, setText] = useState(saved);
  /** 이미 넘긴 값(저장이 끝나 돌아오기 전에 두 번 넘기지 않게) */
  const sent = useRef(saved);
  useEffect(() => {
    setText(saved);
    sent.current = saved;
  }, [saved]);
  const commit = () => {
    if (text === saved || text === sent.current) return;
    sent.current = text;
    const next: MoveFare = { ...(fare ?? { currency: 'JPY' }) };
    if (text) next.manual = Number(text);
    else delete next.manual;
    onChange?.(next);
  };
  // 칸을 벗어나지 않고 서랍을 닫아도(뒤로 가기 · Esc) 적던 값을 저장한다
  const last = useRef(commit);
  last.current = commit;
  useEffect(() => () => last.current(), []);
  if (!info.railLegs?.length) return null;

  const sources = [...new Set((fare?.parts ?? []).map((p) => p.source))].map((id) => ({ id, ...FARE_SOURCES[id] }));
  const yahoo = yahooTransitUrl(info.railLegs, date);
  const slow = withoutExpress(fare);
  const slowUrl = info.railLegs.some((l) => l.express || l.highspeed) ? yahooTransitUrl(info.railLegs, date, true) : null;

  return (
    <section className={styles.box} aria-label="요금">
      <p className={styles.sum}>
        <strong>{fareText(fare)}</strong>
        {fare?.manual !== undefined ? <span>직접 적은 요금</span> : fare?.yen !== undefined && <span>어른 한 명 · 보통 때 · 패스 없이</span>}
      </p>
      {!!fare?.parts?.length && <p className={styles.note}>{fare.parts.map(farePartText).join(' + ')}</p>}
      {slow && <p className={styles.note}>특급 없이 보통열차만 타면 {fareText(slow)}입니다(더 오래 걸리며, 후보 목록에는 나오지 않을 수 있습니다).</p>}
      {!!fare?.unknown?.length && <p className={styles.note}>{fare.unknown.join(' · ')} 구간은 요금표가 없어 셈하지 못했습니다.</p>}
      {fare?.max && fare.manual === undefined && <p className={styles.note}>거리가 요금 구간의 경계에 가까워 두 값 사이로 보입니다.</p>}
      {onChange && (
        <label className={styles.manual}>
          <span>직접 적기(엔)</span>
          <input
            inputMode="numeric"
            value={text}
            maxLength={7}
            placeholder="예: 1090"
            onChange={(e) => setText(e.target.value.replace(/[^0-9]/g, ''))}
            onBlur={commit}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }}
          />
        </label>
      )}
      <div className={styles.links}>
        {yahoo && <a href={yahoo} target="_blank" rel="noopener noreferrer">Yahoo에서 요금 보기 ↗</a>}
        {slowUrl && <a href={slowUrl} target="_blank" rel="noopener noreferrer">Yahoo에서 보통열차만 보기 ↗</a>}
        {sources.map((s) => (
          <a key={s.id} href={s.url} target="_blank" rel="noopener noreferrer">{s.name}({s.checkedOn} 확인) ↗</a>
        ))}
      </div>
    </section>
  );
}
