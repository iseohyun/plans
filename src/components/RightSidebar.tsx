import { Icon } from './Icon';
import styles from './RightSidebar.module.css';
import { planRange, type Plan } from '../types/plan';
import { APP_VERSION_DISPLAY } from '../version';

export type SidePage = 'login' | 'about' | 'settings';

interface Props {
  panelOpen: boolean;
  drawerOpen: boolean;
  /** 로그인 전이면 null */
  plans: Plan[] | null;
  /** 지금 보고 있는 플랜 */
  currentPlanId: string | null;
  userInitial: string | null;
  page: SidePage | null;
  onTogglePanel: () => void;
  onClosePanel: () => void;
  onCloseDrawer: () => void;
  onOpenPlan: (id: string) => void;
  onPage: (page: SidePage) => void;
}

/** YYYY-MM-DD → YY/MM */
function yyMm(date: string) {
  return `${date.slice(2, 4)}/${date.slice(5, 7)}`;
}

/**
 * 오른쪽 사이드바. Common GUI의 레일 + 패널을 좌우로 뒤집어 오른쪽에 둔다.
 * 패널은 「리스트 보기」 하나: 플랜을 시작 날짜의 역순으로(날짜가 없는 새 플랜이 맨 위).
 */
export function RightSidebar(p: Props) {
  const list = (p.plans ?? [])
    .map((plan) => ({ plan, start: planRange(plan)?.start ?? '' }))
    .sort((a, b) => {
      if (!a.start || !b.start) return a.start ? 1 : b.start ? -1 : a.plan.title.localeCompare(b.plan.title);
      return b.start.localeCompare(a.start) || a.plan.title.localeCompare(b.plan.title);
    });

  return (
    <>
      {p.drawerOpen && <div className={styles.backdrop} onClick={p.onCloseDrawer} />}
      <aside className={`${styles.sidebar} ${p.drawerOpen ? styles.drawerOpen : ''}`} aria-label="리스트 보기">
        <section className={`${styles.panel} ${p.panelOpen ? styles.panelOpen : ''}`}>
          <div className={styles.panelHead}>
            <strong>리스트 보기</strong>
            <button className={styles.iconBtn} aria-label="패널 닫기" title="패널 닫기" onClick={p.onClosePanel}>
              <Icon name="x" />
            </button>
          </div>
          <div className={styles.panelBody}>
            {!p.plans ? (
              <p className={styles.hint}>로그인하면 플랜 목록이 나옵니다.</p>
            ) : list.length === 0 ? (
              <p className={styles.hint}>아직 플랜이 없습니다.</p>
            ) : (
              <ul className={styles.list}>
                {list.map(({ plan, start }) => {
                  const on = p.currentPlanId === plan.id;
                  return (
                    <li key={plan.id}>
                      <button
                        className={`${styles.item} ${on ? styles.itemOn : ''}`}
                        aria-current={on ? 'page' : undefined}
                        title={plan.title}
                        onClick={() => p.onOpenPlan(plan.id)}
                      >
                        <span className={styles.itemName}>{plan.title || '(제목 없음)'}</span>
                        {start && <span className={styles.count}>{yyMm(start)}</span>}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
          <div className={styles.panelFoot}>{APP_VERSION_DISPLAY}</div>
        </section>
        <nav className={styles.rail}>
          <div className={styles.railGroup}>
            <button
              className={`${styles.railBtn} ${p.panelOpen ? styles.railOn : ''}`}
              title="리스트 보기"
              aria-label="리스트 보기"
              onClick={p.onTogglePanel}
            >
              <Icon name="list" size={24} />
            </button>
          </div>
          <div className={styles.railGroup}>
            <button
              className={`${styles.railBtn} ${p.page === 'login' ? styles.railOn : ''}`}
              title={p.userInitial ? '계정' : '로그인'}
              aria-label={p.userInitial ? '계정' : '로그인'}
              onClick={() => p.onPage('login')}
            >
              {p.userInitial ? <span className={styles.initial}>{p.userInitial}</span> : <Icon name="login" size={24} />}
            </button>
            {/* 설정 페이지: 지도 앱 · 글자 크기 · 메모 진하기 등 */}
            <button
              className={`${styles.railBtn} ${p.page === 'settings' ? styles.railOn : ''}`}
              title="설정"
              aria-label="설정 페이지"
              onClick={() => p.onPage('settings')}
            >
              <Icon name="sliders" size={24} />
            </button>
            <button
              className={`${styles.railBtn} ${p.page === 'about' ? styles.railOn : ''}`}
              title="문서 정보"
              aria-label="문서 정보"
              onClick={() => p.onPage('about')}
            >
              <Icon name="info" size={24} />
            </button>
          </div>
        </nav>
      </aside>
    </>
  );
}
