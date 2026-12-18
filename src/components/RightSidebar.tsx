import { Icon } from './Icon';
import styles from './RightSidebar.module.css';
import { planRange, type Plan } from '../types/plan';
import { APP_VERSION_DISPLAY } from '../version';
import { useInstall } from '../services/install';
import type { PlanView } from '../services/settings';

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
  /** 새 플랜 만들기(리스트 보기 머리 오른쪽 +) */
  onNewPlan: () => void;
  newPlanActive: boolean;
  /** 플랜 화면이면 지금 보기(계획 · 실제), 아니면 null(단추를 숨긴다) */
  planView: PlanView | null;
  /** 보고 있는 플랜에 실제 동선(위치 기록)이 있나. 없으면 「실제」는 누를 수 없다 */
  hasActual: boolean;
  onPlanView: (v: PlanView) => void;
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
  const app = useInstall();
  const onInstall = async () => {
    if (await app.install()) return;
    // 브라우저가 설치 창을 띄워 주지 않을 때(아이폰 사파리 등)는 메뉴에서 직접 하도록 안내
    alert('브라우저 메뉴에서 「홈 화면에 추가」 또는 「앱 설치」를 눌러 주세요.\n(아이폰 사파리: 공유 단추 → 홈 화면에 추가)');
  };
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
            {/* 새 플랜 만들기: 헤더에서 옮겨 옴(사용자 결정, 2026-12-11) */}
            <button
              className={`${styles.iconBtn} ${styles.headPlus} ${p.newPlanActive ? styles.iconOn : ''}`}
              aria-label="새 플랜 만들기"
              title="새 플랜 만들기"
              aria-current={p.newPlanActive ? 'page' : undefined}
              onClick={p.onNewPlan}
            >
              <Icon name="plus" />
            </button>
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
            {/* 플랜 화면: 계획만 깔끔하게 · 실제 동선으로 본 결과 */}
            {p.planView && (
              <>
                <span className={styles.railSep} aria-hidden="true" />
                <button
                  className={`${styles.railBtn} ${p.planView === 'plan' ? styles.railOn : ''}`}
                  title="계획 보기"
                  aria-label="계획 보기"
                  aria-pressed={p.planView === 'plan'}
                  onClick={() => p.onPlanView('plan')}
                >
                  <Icon name="cal" size={24} />
                </button>
                <button
                  className={`${styles.railBtn} ${p.planView === 'actual' ? styles.railOn : ''}`}
                  title={p.hasActual ? '실제 보기(위치 기록)' : '실제 보기: 편집 모드에서 「+ 실제 동선」으로 위치 기록 파일을 넣으면 쓸 수 있습니다'}
                  aria-label="실제 보기"
                  aria-pressed={p.planView === 'actual'}
                  disabled={!p.hasActual}
                  onClick={() => p.onPlanView('actual')}
                >
                  <Icon name="steps" size={24} />
                </button>
              </>
            )}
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
            {/* 앱 설치(manifest): 맨 아래. 설치했거나 설치한 앱으로 열렸으면 숨긴다 */}
            {!app.installed && (
              <button className={styles.railBtn} title="앱 설치" aria-label="앱 설치" onClick={onInstall}>
                <Icon name="install" size={24} />
              </button>
            )}
          </div>
        </nav>
      </aside>
    </>
  );
}
