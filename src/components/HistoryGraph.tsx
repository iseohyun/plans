import { useMemo } from 'react';
import type { EntryRow } from '../types/plan';
import { LEVEL_FILL, levelOf } from './levels';
import styles from './HistoryGraph.module.css';

const DAY = 86400000;
const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

function ymd(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** 한 해를 GitHub 기여 그래프처럼 주(열) × 요일(행) 칸으로 그린다. 칸의 진하기 = 그날의 일정 수. */
function YearGrid({ year, rows }: { year: number; rows: EntryRow[] }) {
  const { weeks, max, total, months } = useMemo(() => {
    const byDate = new Map<string, EntryRow[]>();
    for (const r of rows) byDate.set(r.date, [...(byDate.get(r.date) ?? []), r]);
    const first = new Date(year, 0, 1);
    const start = new Date(first.getTime() - first.getDay() * DAY);
    const days: { date: string; inYear: boolean; items: EntryRow[] }[] = [];
    for (let t = start.getTime(); ; t += DAY) {
      const d = new Date(t);
      if (d.getFullYear() > year && d.getDay() === 0) break;
      const date = ymd(d);
      days.push({
        date,
        inYear: d.getFullYear() === year,
        items: byDate.get(date) ?? [],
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
  }, [year, rows]);

  return (
    <section className={styles.year}>
      <h3 className={styles.title}>
        {year} <span className={styles.sub}>일정 있는 날 {total}일</span>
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
                    title={n ? `${d.date} · ${d.items.map((t) => `${t.time ? `${t.time} ` : ''}${t.name}`).join(', ')}` : d.date}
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

export function HistoryGraph({ years, rows }: { years: number[]; rows: EntryRow[] }) {
  return (
    <div className={styles.card}>
      {years.map((y) => <YearGrid key={y} year={y} rows={rows} />)}
      <div className={styles.legend}>
        적음 {LEVEL_FILL.map((f, i) => <span key={i} className={styles.cell} style={{ background: f }} />)} 많음
      </div>
    </div>
  );
}
