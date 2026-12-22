import { useMemo, useState } from 'react';
import { todayStr, type EntryRow } from '../types/plan';
import { KR_HOLIDAYS, holidayChar } from '../constants/holidays';
import { useSettings } from '../services/settings';
import { useAxis } from '../services/axis';
import styles from './HistoryGraph.module.css';

const DAY = 86_400_000;
const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

function ymd(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** 1년 보기 밀도 단계(1~5, 로그 눈금, WebApp Common GUI 「달력」 「1년 보기」) */
function densityLevel(n: number, max: number): number {
  if (n <= 0 || max <= 0) return 0;
  return Math.min(5, Math.max(1, Math.ceil((5 * Math.log(1 + n)) / Math.log(1 + max))));
}

interface DayCell {
  date: string;
  month: number; // 0..11
  dow: number; // 0..6
  inYear: boolean;
  inHalf: boolean;
  items: EntryRow[];
  holidays: string[];
}

function buildHalf(year: number, startMonth: number, endMonth: number, byDate: Map<string, EntryRow[]>) {
  const first = new Date(year, startMonth, 1);
  const last = new Date(year, endMonth + 1, 0);
  const start = new Date(first.getTime() - first.getDay() * DAY);
  const end = new Date(last.getTime() + (6 - last.getDay()) * DAY);
  const days: DayCell[] = [];
  for (let t = start.getTime(); t <= end.getTime(); t += DAY) {
    const d = new Date(t);
    const date = ymd(d);
    const inYear = d.getFullYear() === year;
    const m = d.getMonth();
    const inHalf = inYear && m >= startMonth && m <= endMonth;
    days.push({
      date,
      month: m,
      dow: d.getDay(),
      inYear,
      inHalf,
      items: inHalf ? byDate.get(date) ?? [] : [],
      holidays: inHalf ? KR_HOLIDAYS[date] ?? [] : [],
    });
  }
  const weeks: DayCell[][] = [];
  for (let i = 0; i < days.length; i += 7) weeks.push(days.slice(i, i + 7));
  const months = weeks.map((w) => {
    const hit = w.find((d) => d.inHalf && d.date.endsWith('-01'));
    return hit ? hit.month + 1 : null;
  });
  return { weeks, months };
}

/**
 * 한 해 잔디(1년 보기, WebApp Common GUI year-view · year-view-settings 표준):
 * - 전체 · 반화면(>600px): 1~12월 스크롤 없이 한 줄에 모두 표시
 * - 모바일(<=600px): 1~6월 · 7~12월 반년씩 두 줄로 분할
 * - 상단 설정: 요일표시 · 월 표시(해제 시 숫자만) · 휴일표시(--hol-1 + 한 글자)
 * - 밀도 색(--heat 5단계 로그 눈금), 오늘 테두리(--alert), 칸 클릭 시 그날 요약 표시
 */
function YearGrid({ year, rows }: { year: number; rows: EntryRow[] }) {
  const { yearShowWeekday, yearShowMonthUnit, yearShowHoliday } = useSettings();
  const isMobile = useAxis() === 'mobile';
  const today = todayStr();
  const [picked, setPicked] = useState<DayCell | null>(null);

  const { byDate, max, total } = useMemo(() => {
    const map = new Map<string, EntryRow[]>();
    const prefix = `${year}-`;
    for (const r of rows) {
      if (!r.date.startsWith(prefix)) continue;
      const list = map.get(r.date);
      if (list) list.push(r);
      else map.set(r.date, [r]);
    }
    let m = 0;
    for (const list of map.values()) if (list.length > m) m = list.length;
    return { byDate: map, max: m, total: map.size };
  }, [year, rows]);

  const halves = useMemo(
    () => (isMobile ? [buildHalf(year, 0, 5, byDate), buildHalf(year, 6, 11, byDate)] : [buildHalf(year, 0, 11, byDate)]),
    [year, byDate, isMobile],
  );

  return (
    <section className={styles.year}>
      <div className={styles.head}>
        <h3 className={styles.title}>
          {year}년{' '}
          <span className={styles.sub}>
            일정 있는 날 {total}일{max > 0 ? ` · 하루 최다 ${max}건` : ''}
          </span>
        </h3>
      </div>

      <div className={styles.halves}>
        {halves.map((half, hi) => (
          <div
            key={hi}
            className={styles.grid}
            style={{
              gridTemplateColumns: `${yearShowWeekday ? '22px ' : ''}repeat(${half.weeks.length}, minmax(0, 1fr))`,
            }}
          >
            {yearShowWeekday && <span />}
            {half.months.map((m, i) => (
              <span key={`m${i}`} className={styles.month}>
                {m == null ? '' : yearShowMonthUnit ? `${m}월` : String(m)}
              </span>
            ))}

            {WEEKDAYS.map((wd, r) => (
              <div key={wd} className={styles.rowWrap}>
                {yearShowWeekday && <span className={styles.wd}>{r % 2 === 1 ? wd : ''}</span>}
                {half.weeks.map((w, c) => {
                  const d = w[r];
                  if (!d || !d.inHalf) return <span key={c} className={styles.blank} />;
                  const n = d.items.length;
                  const lv = densityLevel(n, max);
                  const hasHol = yearShowHoliday && d.holidays.length > 0;
                  const isSun = d.dow === 0;
                  const isToday = d.date === today;
                  const isPicked = picked?.date === d.date;
                  const holChar = hasHol ? holidayChar(d.holidays[0]) : '';
                  const tip = [
                    `${d.date} (${WEEKDAYS[d.dow]})`,
                    hasHol ? d.holidays.join(', ') : '',
                    n ? `${n}건 · ${d.items.slice(0, 4).map((t) => `${t.time ? `${t.time} ` : ''}${t.name}`).join(', ')}` : '',
                  ]
                    .filter(Boolean)
                    .join(' · ');

                  const cls = [
                    styles.cell,
                    lv > 0 ? styles[`lv${lv}`] : hasHol ? styles.holEmpty : isSun ? styles.sunEmpty : styles.lv0,
                    hasHol && lv > 0 ? styles.holStripe : '',
                    isToday ? styles.today : '',
                    isPicked ? styles.picked : '',
                  ]
                    .filter(Boolean)
                    .join(' ');

                  return (
                    <button
                      key={c}
                      type="button"
                      className={cls}
                      title={tip}
                      aria-label={tip}
                      aria-pressed={isPicked}
                      onClick={() => setPicked((cur) => (cur?.date === d.date ? null : d))}
                    >
                      {holChar && <span className={styles.cellChar}>{holChar}</span>}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        ))}
      </div>

      {picked && (
        <div className={styles.notice} role="status">
          <div className={styles.noticeHead}>
            <strong>
              {picked.date} ({WEEKDAYS[picked.dow]})
            </strong>
            {yearShowHoliday && picked.holidays.length > 0 && (
              <span className={styles.noticeHol}>{picked.holidays.join(' · ')}</span>
            )}
            <span className={styles.sub}>{picked.items.length ? `${picked.items.length}건` : '일정 없음'}</span>
            <button type="button" className={styles.noticeClose} onClick={() => setPicked(null)} aria-label="닫기">
              ×
            </button>
          </div>
          {picked.items.length > 0 && (
            <ul className={styles.noticeList}>
              {picked.items.slice(0, 8).map((item) => (
                <li key={item.id}>
                  <span className={styles.noticeTime}>{item.time || '종일'}</span>
                  <span>{item.name}</span>
                  <span className={styles.noticePlan}>{item.planTitle}</span>
                </li>
              ))}
              {picked.items.length > 8 && (
                <li className={styles.sub}>… 외 {picked.items.length - 8}건</li>
              )}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

export function HistoryGraph({ years, rows }: { years: number[]; rows: EntryRow[] }) {
  const { yearShowHoliday } = useSettings();
  return (
    <div className={styles.card}>
      {years.map((y) => <YearGrid key={y} year={y} rows={rows} />)}
      <div className={styles.legend}>
        <span>적음</span>
        <span className={`${styles.legCell} ${styles.lv0}`} />
        <span className={`${styles.legCell} ${styles.lv1}`} />
        <span className={`${styles.legCell} ${styles.lv2}`} />
        <span className={`${styles.legCell} ${styles.lv3}`} />
        <span className={`${styles.legCell} ${styles.lv4}`} />
        <span className={`${styles.legCell} ${styles.lv5}`} />
        <span>많음</span>
        {yearShowHoliday && (
          <>
            <span className={styles.legSep} aria-hidden="true" />
            <span className={`${styles.legCell} ${styles.holEmpty}`} />
            <span>공휴일</span>
          </>
        )}
      </div>
    </div>
  );
}
