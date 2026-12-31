import { matchesSel, type ViewSel } from '../constants/views';
import { regionLabel } from '../constants/regions';
import type { Plan } from '../types/plan';
import { Icon } from './Icon';
import { dayLabel } from './planFocus';
import { SampleButton } from './SampleButton';
import page from './Page.module.css';
import styles from './PlanList.module.css';

interface Props {
  plans: Plan[];
  sel: ViewSel;
  /** 펼친 플랜(하나만) */
  openId: string | null;
  /** 제목 줄을 누르면 펼치기 · 접기 */
  onToggle: (id: string) => void;
  /** 「열기 ›」: 플랜 화면(타임라인 · 고치기)으로 */
  onOpen: (id: string) => void;
}

/**
 * 플랜 목록(한 화면의 오른쪽 위): 플랜마다 제목 · 기간 · 일정 수 한 줄.
 * 제목 줄을 누르면 그 보기에 들어가는 일정이 펼쳐지고, 펼친 줄의 「열기 ›」로 플랜 화면에 들어간다.
 */
export function PlanList({ plans, sel, openId, onToggle, onOpen }: Props) {
  const groups = plans
    .map((plan) => ({ plan, entries: plan.entries.filter((e) => matchesSel(e, sel)) }))
    .filter((g) => sel.kind === 'all' || g.entries.length > 0)
    .sort((a, b) => {
      const da = a.plan.entries[0]?.date;
      const db = b.plan.entries[0]?.date;
      if (!da || !db) return da ? -1 : db ? 1 : a.plan.title.localeCompare(b.plan.title);
      return da.localeCompare(db);
    });

  if (groups.length === 0) {
    return (
      <>
        <p className={page.muted}>
          {plans.length === 0 ? '아직 플랜이 없습니다. 위쪽의 + 를 눌러 새 플랜을 만드세요.' : '이 보기에 해당하는 일정이 없습니다.'}
        </p>
        {plans.length === 0 && <SampleButton />}
      </>
    );
  }

  return (
    <div className={styles.groups}>
      {groups.map(({ plan, entries }) => {
        const first = plan.entries[0]?.date;
        const last = plan.entries[plan.entries.length - 1]?.date;
        const open = openId === plan.id;
        return (
          <section key={plan.id} className={`${styles.group} ${open ? styles.groupOpen : ''}`}>
            <header className={styles.head}>
              <button
                className={styles.toggle}
                onClick={() => onToggle(plan.id)}
                aria-expanded={open}
                aria-controls={`plan-${plan.id}`}
              >
                <svg className={`ico ${styles.chev}`} aria-hidden="true"><use href="/icons.svg#i-chev" /></svg>
                <span className={styles.planTitle} translate="no">{plan.title}</span>
                {plan.importedFrom && (
                  <span
                    style={{
                      display: 'inline-flex',
                      flex: 'none',
                      color:
                        plan.importedFrom.status === 'broken'
                          ? 'var(--alert)'
                          : plan.importedFrom.status === 'update-available'
                            ? 'var(--accent)'
                            : 'var(--muted)',
                    }}
                    title={
                      plan.importedFrom.status === 'broken'
                        ? '원본 공유 링크가 만료되었거나 사라졌습니다'
                        : plan.importedFrom.status === 'update-available'
                          ? `원본 공유 링크에 새 버전(v${plan.importedFrom.remoteRev ?? ''})이 있습니다`
                          : '공유 링크와 연동됨'
                    }
                  >
                    <Icon name={plan.importedFrom.status === 'broken' ? 'unlink' : 'link'} size={14} />
                  </span>
                )}
                <span className={styles.meta}>
                  {first ? `${dayLabel(first)}${last !== first ? ` ~ ${dayLabel(last!)}` : ''} · ` : ''}일정 {plan.entries.length}개
                </span>
              </button>
              {open && (
                <button className={styles.openBtn} onClick={() => onOpen(plan.id)} title="플랜 화면에서 보기 · 고치기">
                  열기 ›
                </button>
              )}
            </header>
            {open && (
              <div id={`plan-${plan.id}`}>
                {entries.length === 0 ? (
                  <p className={styles.empty}>일정이 없습니다.</p>
                ) : (
                  <table className={styles.table}>
                    <tbody>
                      {entries.map((e) => (
                        <tr key={e.id}>
                          <td className={styles.nowrap}>{dayLabel(e.date)}</td>
                          <td className={styles.nowrap}>{e.time ?? ''}</td>
                          <td>{e.name}</td>
                          <td className={styles.where}>
                            {regionLabel(e) || '위치 없음'}
                            {e.place || e.address ? ` · ${e.place || e.address}` : ''}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
