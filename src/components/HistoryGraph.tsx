import { useMemo } from 'react';
import type { Trip } from '../types/trip';
import { LEVEL_FILL, levelOf } from './levels';
import styles from './HistoryGraph.module.css';

const DAY = 86400000;
const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

function ymd(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** 한 해를 GitHub 기여 그래프처럼 주(열) × 요일(행) 칸으로 그린다. 칸의 진하기 = 그날 걸친 일정 수. */
function YearGrid({ year, trips }: { year: number; trips: Trip[] }) {
  const { weeks, max, total, months } = useMemo(() => {
    const first = new Date(year, 0, 1);
    const start = new Date(first.getTime() - first.getDay() * DAY);
    const days: { date: string; inYear: boolean; items: Trip[] }[] = [];
    for (let t = start.getTime(); ; t += DAY) {
      const d = new Date(t);
      if (d.getFullYear() > year && d.getDay() === 0) break;
      const date = ymd(d);
      days.push({
        date,
        inYear: d.getFullYear() === year,
        items: trips.filter((tr) => tr.startDate <= date && tr.endDate >= date),
      });
    }
    const weeks: (typeof days)[] = [];
    for (let i = 0; i < days.length; i += 7) weeks.push(days.slice(i, i + 7));
    const months = weeks.map((w, i) => {
      const firstOfMonth = w.find((d) => d.inYear && d.date.endsWith('-01'));
      return firstOfMonth ? { col: i, label: `${Number(firstOfMonth.date.slice(5, 7))}월` } : null;
    }).filter(Boolean) as { col: number; label: string }[];
    const inYear = days.filter((d) => d.inYear);
    return {
      weeks,
      months,
      max: Math.max(0, ...inYear.map((d) => d.items.length)),
      total: inYear.filter((d) => d.items.length > 0).length,
    };
  }, [year, trips]);

  return (
    <section className={styles.year}>
      <h3 className={styles.title}>
        {year} <span className={styles.sub}>밖에 있던 날 {total}일</span>
      </h3>
      <div className={styles.scroll}>
        <div className={styles.grid} style={{ gridTemplateColumns: `28px repeat(${weeks.length}, 12px)` }}>
          <span />
          {weeks.map((_, i) => {
            const m = months.find((x) => x.col === i);
            return <span key={`m${i}`} className={styles.month}>{m?.label ?? ''}</span>;
          })}
          {WEEKDAYS.map((wd, r) => (
            <div key={wd} className={styles.rowWrap}>
              <span className={styles.wd}>{r % 2 === 1 ? wd : ''}</span>
              {weeks.map((w, c) => {
                const d = w[r];
                if (!d || !d.inYear) return <span key={c} className={styles.blank} />;
                const n = d.items.length;
                return (
                  <span
                    key={c}
                    className={styles.cell}
                    style={{ background: LEVEL_FILL[levelOf(n, max)] }}
                    title={n ? `${d.date} · ${d.items.map((t) => t.title).join(', ')}` : d.date}
                  />
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

export function HistoryGraph({ years, trips }: { years: number[]; trips: Trip[] }) {
  return (
    <div className={styles.card}>
      {years.map((y) => <YearGrid key={y} year={y} trips={trips} />)}
      <div className={styles.legend}>
        적음 {LEVEL_FILL.map((f, i) => <span key={i} className={styles.cell} style={{ background: f }} />)} 많음
      </div>
    </div>
  );
}
