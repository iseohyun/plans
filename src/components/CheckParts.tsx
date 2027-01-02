import { useMemo, useState } from 'react';
import { safeUrl } from '../constants/platforms';
import { LEVEL_LABEL, checkOf, checkPlan, countLevel, type CheckItem, type CheckLevel, type CheckNote } from '../services/feasibility';
import { todayStr, type EntryDetails, type Plan } from '../types/plan';
import { useAxis } from '../services/axis';
import { Icon } from './Icon';
import styles from './CheckParts.module.css';

const LEVELS: CheckLevel[] = ['bad', 'warn', 'unknown'];

function CheckRows({ items }: { items: CheckItem[] }) {
  return (
    <ul className={styles.rows}>
      {items.map((i, n) => (
        <li key={`${i.key}-${n}`}>
          <span className={styles.level} data-level={i.level}>{LEVEL_LABEL[i.level]}</span>
          <span><b>{i.label}</b> {i.text}</span>
        </li>
      ))}
    </ul>
  );
}

function Notes({ title, notes }: { title: string; notes: CheckNote[] }) {
  if (!notes.length) return null;
  return (
    <div className={styles.notes}>
      <h4>{title}</h4>
      <ul>
        {notes.map((n, i) => {
          const url = n.url ? safeUrl(n.url) : null;
          const from = [n.source ?? (url ? new URL(url).hostname : ''), n.date].filter(Boolean).join(' · ');
          return (
            <li key={i}>
              {n.text}
              {url ? <a href={url} target="_blank" rel="noopener noreferrer"><Icon name="link" size={14} /> {from}</a> : <small>{from || '출처 없음'}</small>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** 상세 서랍: 이 일정이 소화되는지 · 공지와 커뮤니티 정보(출처) */
export function CheckSection({ items, details }: { items: CheckItem[]; details?: EntryDetails }) {
  const [all, setAll] = useState(false);
  const c = checkOf(details);
  if (!items.length && !c.notices.length && !c.reports.length) return null;
  const open = items.filter((i) => i.level !== 'ok');
  const ok = items.length - open.length;
  return (
    <section className={styles.section} aria-label="일정 검증">
      {items.length > 0 && <h4 className={styles.head}>일정 검증{c.checkedAt && <small>{c.checkedAt} 확인</small>}</h4>}
      <CheckRows items={all ? items : open} />
      {ok > 0 && (
        <button type="button" className={styles.more} aria-expanded={all} onClick={() => setAll(!all)}>{all ? '맞는 것 접기' : `맞음 ${ok}개 보기`}</button>
      )}
      <Notes title="특별 공지 출처" notes={c.notices.filter((n) => n.url || n.source)} />
      <Notes title="커뮤니티 정보" notes={c.reports} />
    </section>
  );
}

/** 플랜 맨 위: 오늘부터의 일정을 모두 살핀 결과. 누르면 펼치고, 일정을 누르면 상세로 */
export function PlanCheckBar({ plan, car, onOpen }: { plan: Pick<Plan, 'entries' | 'stays' | 'basics'>; car: boolean; onOpen: (entryId: string) => void }) {
  const reports = useMemo(() => checkPlan(plan, car, todayStr()), [plan, car]);
  const phone = useAxis() === 'mobile';
  if (!reports.length) return null;
  const counts = LEVELS.map((l) => ({ l, n: countLevel(reports, l) })).filter((x) => x.n);
  // 폰: 고칠 것(문제 · 주의)만 빨간 배지. 아직 확인하지 않은 것까지 빨가면 늘 켜져 있어 아무도 안 본다
  const red = countLevel(reports, 'bad') + countLevel(reports, 'warn');
  const unknown = countLevel(reports, 'unknown');
  return (
    <details className={styles.bar}>
      <summary>
        {!phone && <Icon name="chev" />}
        <span className={styles.barTitle}>일정 검증</span>
        {phone && <span className={styles.gist}>{red ? '고칠 것' : `확인 안 됨 ${unknown}`}</span>}
        {phone && red > 0 && <span className={styles.badge}><b aria-hidden="true">!</b>{red}</span>}
        {phone && <Icon name="chevr" />}
        {!phone && counts.map(({ l, n }) => <span key={l} className={styles.level} data-level={l}>{LEVEL_LABEL[l]} {n}</span>)}
      </summary>
      <ul className={styles.list}>
        {reports.map(({ entry, items }) => (
          <li key={entry.id}>
            <button type="button" onClick={() => onOpen(entry.id)}>
              <span className={styles.when}>{Number(entry.date.slice(5, 7))}/{Number(entry.date.slice(8))} {entry.time}</span>
              <b translate="no">{entry.name}</b>
            </button>
            <CheckRows items={items.filter((i) => i.level !== 'ok')} />
          </li>
        ))}
      </ul>
    </details>
  );
}
