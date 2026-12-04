import { matchesSel, type ViewSel } from '../constants/views';
import { regionLabel } from '../constants/regions';
import type { Plan } from '../types/plan';
import page from './Page.module.css';
import styles from './PlanList.module.css';

/** 목록 탭: 플랜마다 그 보기에 들어가는 일정을 보여 준다. 제목을 누르면 플랜 화면으로 간다. */
export function PlanList({ plans, sel, onOpen }: { plans: Plan[]; sel: ViewSel; onOpen: (id: string) => void }) {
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
      <p className={page.muted}>
        {plans.length === 0 ? '아직 플랜이 없습니다. 위쪽의 + 를 눌러 새 플랜을 만드세요.' : '이 보기에 해당하는 일정이 없습니다.'}
      </p>
    );
  }

  return (
    <div className={styles.groups}>
      {groups.map(({ plan, entries }) => {
        const first = plan.entries[0]?.date;
        const last = plan.entries[plan.entries.length - 1]?.date;
        return (
          <section key={plan.id} className={styles.group}>
            <header className={styles.head}>
              <button className={styles.planLink} onClick={() => onOpen(plan.id)}>{plan.title}</button>
              <span className={page.muted}>
                {first ? `${first}${last !== first ? ` ~ ${last}` : ''} · ` : ''}일정 {plan.entries.length}개
              </span>
            </header>
            {entries.length === 0 ? (
              <p className={styles.empty}>일정이 없습니다.</p>
            ) : (
              <table className={styles.table}>
                <tbody>
                  {entries.map((e) => (
                    <tr key={e.id}>
                      <td className={styles.nowrap}>{e.date}</td>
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
          </section>
        );
      })}
    </div>
  );
}
