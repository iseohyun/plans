import { useEffect, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import { Icon } from './Icon';
import styles from './RightSidebar.module.css';
import { planRange, type Plan } from '../types/plan';
import { APP_VERSION_DISPLAY, BUILD_TAG } from '../version';
import { useInstall } from '../services/install';
import { signInWithGoogle, signOutUser, type User } from '../services/firebase';
import { useByosSyncState } from '../services/hooks';
import { refreshPlansFromDrive } from '../services/planStore';
import { checkLinkedPlan, pullLinkedPlanUpdate } from '../services/byosLinkSync';
import { checkUpdate, type UpdateResult } from '../services/update';
import { showToast } from '../services/toast';
import { PANEL_W_MAX, PANEL_W_MIN, type PlanView, type RailSide } from '../services/settings';

export type SidePage = 'login' | 'about' | 'opensource' | 'help' | 'qna' | 'guides' | 'taste' | 'settings';
export type PanelTab = 'list' | 'login' | 'info';

interface Props {
  panelOpen: boolean;
  panelTab: PanelTab;
  panelWidth: number;
  railSide: RailSide;
  onPanelWidth: (width: number) => void;
  /** 로그인 전이면 null */
  plans: Plan[] | null;
  /** 지금 보고 있는 플랜 */
  currentPlanId: string | null;
  user: User | null;
  page: SidePage | 'home' | null;
  onHome: () => void;
  onSelectTab: (tab: PanelTab) => void;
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

/**
 * 사이드바(WebApp Common GUI + Plans 계열).
 * - 레일 위쪽 맨 위: 앱 대표 아이콘(홈으로 가기) → 리스트 보기 → (플랜 화면) 계획 · 실제 보기
 * - 레일 아래쪽: 설정(i-gear) · 로그인(i-user / 썸네일) · 정보(i-info) (+ 앱 설치)
 * - 패널은 리스트 보기 · 로그인 · 정보 서랍을 표시하며, 안쪽 가장자리(.cg-resizer) 드래그로 폭 조절·기억 지원.
 * - 패널 맨 아래 버전·빌드번호 클릭 시 최신 버전을 수동 확인한다.
 */
export function RightSidebar(p: Props) {
  const app = useInstall();
  const [avatarBroken, setAvatarBroken] = useState(false);
  const [loginBusy, setLoginBusy] = useState(false);
  const [loginErr, setLoginErr] = useState<string | null>(null);
  const [updBusy, setUpdBusy] = useState(false);
  const [updRes, setUpdRes] = useState<UpdateResult | { kind: 'error'; message: string } | null>(null);
  const [syncBusy, setSyncBusy] = useState(false);
  const syncState = useByosSyncState();
  const [resizing, setResizing] = useState(false);
  const dragRef = useRef<{ startX: number; startW: number; width: number } | null>(null);

  const linkedPlans = (p.plans ?? []).filter((x) => !!x.importedFrom?.ref);

  const doRefreshPlans = async () => {
    if (syncBusy || syncState.status === 'syncing') return;
    setSyncBusy(true);
    try {
      let drivePulled = 0;
      let drivePushed = 0;
      let driveErr: string | undefined;
      if (p.user) {
        const res = await refreshPlansFromDrive();
        if (res.cancelled && !linkedPlans.length) return;
        drivePulled = res.pulled;
        drivePushed = res.pushed;
        driveErr = res.error;
      }
      let linkedUpdated = 0;
      let linkedBroken = 0;
      for (const lp of linkedPlans) {
        const chk = await checkLinkedPlan(lp);
        if (chk?.status === 'update-available') {
          const pulled = await pullLinkedPlanUpdate(lp);
          if (pulled.ok) linkedUpdated++;
        } else if (chk?.status === 'broken') {
          linkedBroken++;
        }
      }
      if (driveErr) {
        showToast(`동기화 실패: ${driveErr}`);
      } else if (drivePulled > 0 || drivePushed > 0 || linkedUpdated > 0) {
        const parts: string[] = [];
        if (drivePulled > 0 || drivePushed > 0) parts.push(`Drive 받음 ${drivePulled} · 올림 ${drivePushed}`);
        if (linkedUpdated > 0) parts.push(`연동 일정 ${linkedUpdated}건 최신화`);
        showToast(`동기화 완료 (${parts.join(', ')})`);
      } else if (linkedBroken > 0) {
        showToast(`연동 끊긴 일정 ${linkedBroken}건이 있습니다`);
      } else {
        showToast('이미 최신 상태입니다');
      }
    } finally {
      setSyncBusy(false);
    }
  };

  useEffect(() => setAvatarBroken(false), [p.user?.photoURL]);

  const onInstall = async () => {
    if (await app.install()) return;
    alert('브라우저 메뉴에서 「홈 화면에 추가」 또는 「앱 설치」를 눌러 주세요.\n(아이폰 사파리: 공유 단추 → 홈 화면에 추가)');
  };

  const doGoogleLogin = async () => {
    setLoginErr(null);
    setLoginBusy(true);
    try {
      await signInWithGoogle();
      p.onCloseDrawer();
    } catch (err) {
      const code = (err as { code?: string }).code ?? '';
      if (code !== 'auth/popup-closed-by-user' && code !== 'auth/cancelled-popup-request') {
        console.error('[plans] 로그인 실패', err);
        setLoginErr(`로그인하지 못했습니다 (${code || (err as Error).message}).`);
      }
    } finally {
      setLoginBusy(false);
    }
  };

  const doCheckUpdate = async () => {
    if (updBusy) return;
    setUpdBusy(true);
    try {
      const r = await checkUpdate();
      setUpdRes(r);
      if (r.kind === 'newer') showToast(`새 버전(${r.tag})이 있습니다`);
      else if (r.kind === 'latest') showToast(`최신 버전입니다(${r.tag})`);
      else if (r.kind === 'older') showToast(`현재 빌드(${BUILD_TAG})가 서버보다 최신입니다`);
      else showToast('배포된 사이트에서 최신 버전을 확인할 수 있습니다');
    } catch (err) {
      console.warn('[plans] 새 판 확인 실패', err);
      const message = err instanceof Error ? err.message : String(err);
      setUpdRes({ kind: 'error', message });
      showToast('버전 확인에 실패했습니다');
    } finally {
      setUpdBusy(false);
    }
  };

  const onResizeDown = (e: RPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { startX: e.clientX, startW: p.panelWidth, width: p.panelWidth };
    setResizing(true);
    document.body.style.userSelect = 'none';
  };
  const onResizeMove = (e: RPointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d) return;
    const delta = p.railSide === 'right' ? d.startX - e.clientX : e.clientX - d.startX;
    const next = Math.round(Math.max(PANEL_W_MIN, Math.min(PANEL_W_MAX, d.startW + delta)));
    d.width = next;
    document.documentElement.style.setProperty('--panel-w', `${next}px`);
  };
  const onResizeUp = (e: RPointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d) return;
    dragRef.current = null;
    setResizing(false);
    document.body.style.userSelect = '';
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // 이미 풀렸으면 무시
    }
    if (d.width !== p.panelWidth) p.onPanelWidth(d.width);
  };

  const allSorted = (p.plans ?? [])
    .map((plan) => ({ plan, start: planRange(plan)?.start ?? '' }))
    .sort((a, b) => {
      if (!a.start || !b.start) return a.start ? 1 : b.start ? -1 : a.plan.title.localeCompare(b.plan.title);
      return b.start.localeCompare(a.start) || a.plan.title.localeCompare(b.plan.title);
    });
  const list = allSorted.filter((x) => !x.plan.hidden);
  const hiddenList = allSorted.filter((x) => x.plan.hidden);

  const panelTitle =
    p.panelTab === 'login'
      ? p.user
        ? '계정'
        : '로그인'
      : p.panelTab === 'info'
        ? '정보'
        : p.plans
          ? `일정 목록(${list.length})`
          : '일정 목록';
  const showAvatar = !!p.user?.photoURL && !avatarBroken;

  return (
    <>
      <aside className="cg-sidebar" aria-label="사이드바">
        <nav className={`cg-rail ${styles.railBox}`} aria-label="주 메뉴">
          <div className="cg-rail-group">
            {/* 레일 최상단: 앱 대표 아이콘 → 홈으로 이동 (Common GUI rail-top-home) */}
            <button
              className="cg-rail-btn"
              title="홈으로"
              aria-label="홈으로"
              aria-pressed={p.page === 'home'}
              onClick={p.onHome}
            >
              <img src="/favicon.svg" alt="" width={26} height={26} className={styles.homeLogo} />
            </button>
            <button
              className="cg-rail-btn"
              title="일정 목록"
              aria-label="일정 목록"
              aria-pressed={p.panelOpen && p.panelTab === 'list'}
              onClick={() => p.onSelectTab('list')}
            >
              <Icon name="list" size={24} />
            </button>
            {/* 플랜 화면: 계획만 깔끔하게 · 실제 동선으로 본 결과 */}
            {p.planView && (
              <>
                <span className={styles.railSep} aria-hidden="true" />
                <button
                  className="cg-rail-btn"
                  title="계획 보기"
                  aria-label="계획 보기"
                  aria-pressed={p.planView === 'plan'}
                  onClick={() => p.onPlanView('plan')}
                >
                  <Icon name="cal" size={24} />
                </button>
                <button
                  className={`cg-rail-btn ${styles.railBtn}`}
                  title={p.hasActual ? '실제 보기(위치 기록)' : '실제 보기: 「플랜 관리」에서 「+ 실제 동선」으로 위치 기록 파일을 넣으면 쓸 수 있습니다'}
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
          {/* 레일 아래쪽 기본 3종: 설정(i-gear) · 로그인(i-user) · 정보(i-info) (Common GUI rail-bottom) */}
          <div className="cg-rail-group">
            <button
              className="cg-rail-btn"
              title="전체 설정"
              aria-label="전체 설정"
              aria-pressed={p.page === 'settings'}
              aria-current={p.page === 'settings' ? 'page' : undefined}
              onClick={() => p.onPage('settings')}
            >
              <Icon name="gear" size={24} />
            </button>
            <button
              className="cg-rail-btn"
              title={p.user ? `계정 (${p.user.displayName || p.user.email || '로그인됨'})` : '로그인'}
              aria-label={p.user ? '계정' : '로그인'}
              aria-pressed={(p.panelOpen && p.panelTab === 'login') || p.page === 'login'}
              onClick={() => p.onSelectTab('login')}
            >
              {showAvatar ? (
                <img
                  src={p.user!.photoURL!}
                  alt=""
                  referrerPolicy="no-referrer"
                  className={styles.avatar}
                  onError={() => setAvatarBroken(true)}
                />
              ) : p.user ? (
                <span className={`${styles.userWrap} ${styles.userAuthed}`}>
                  <Icon name="user" size={24} />
                  <span className={styles.providerBadge} aria-hidden="true">G</span>
                </span>
              ) : (
                <Icon name="user" size={24} />
              )}
            </button>
            <button
              className="cg-rail-btn"
              title="정보"
              aria-label="정보"
              aria-pressed={
                (p.panelOpen && p.panelTab === 'info') ||
                p.page === 'about' ||
                p.page === 'opensource' ||
                p.page === 'help' ||
                p.page === 'qna'
              }
              onClick={() => p.onSelectTab('info')}
            >
              <Icon name="info" size={24} />
            </button>
            {/* 앱 설치(manifest): 맨 아래. 설치했거나 설치한 앱으로 열렸으면 숨긴다 */}
            {!app.installed && (
              <button className="cg-rail-btn" title="앱 설치" aria-label="앱 설치" onClick={onInstall}>
                <Icon name="install" size={24} />
              </button>
            )}
          </div>
        </nav>
        <section className={`cg-panel ${styles.panelBox} ${resizing ? styles.panelResizing : ''}`} aria-label={panelTitle}>
          {/* 안쪽 가장자리 드래그 폭 조절 핸들 (Common GUI drawer-resize-swipe) */}
          <div
            className={`cg-resizer ${resizing ? 'is-dragging' : ''}`}
            role="separator"
            aria-orientation="vertical"
            aria-label="패널 너비 조절"
            onPointerDown={onResizeDown}
            onPointerMove={onResizeMove}
            onPointerUp={onResizeUp}
            onPointerCancel={onResizeUp}
          />
          <div className="cg-panel-head">
            <strong>{panelTitle}</strong>
            {p.panelTab === 'list' && (
              <div className={styles.headActions}>
                {(p.user || linkedPlans.length > 0) && (() => {
                  const spinning = syncBusy || syncState.status === 'syncing';
                  const needAuth = !!p.user && (syncState.status === 'need-auth' || syncState.status === 'error');
                  const hasPending = !!p.user && syncState.pendingCount > 0;
                  const title = spinning
                    ? '동기화 중…'
                    : !p.user
                      ? '연동된 공유 일정 최신화'
                      : needAuth
                        ? 'Drive 연결 만료 · 눌러서 다시 받아오기'
                        : hasPending
                          ? `미동기화 ${syncState.pendingCount}건 · 눌러서 동기화`
                          : '목록 · 연동 일정 새로고침';
                  return (
                    <button
                      className={`cg-icon-btn ${styles.syncBtn}`}
                      aria-label={title}
                      title={title}
                      disabled={spinning}
                      onClick={doRefreshPlans}
                    >
                      <span className={spinning ? styles.spin : undefined}>
                        <Icon name="refresh" />
                      </span>
                      {!spinning && (needAuth || hasPending) && (
                        <span
                          className={`${styles.syncDot} ${needAuth ? styles.syncDotAlert : styles.syncDotPending}`}
                          aria-hidden="true"
                        />
                      )}
                    </button>
                  );
                })()}
                <button
                  className="cg-icon-btn"
                  aria-label="새 플랜 만들기"
                  title="새 플랜 만들기"
                  aria-current={p.newPlanActive ? 'page' : undefined}
                  aria-pressed={p.newPlanActive}
                  onClick={p.onNewPlan}
                >
                  <Icon name="plus" />
                </button>
              </div>
            )}
            <button className={`cg-icon-btn ${styles.closeBtn}`} aria-label="패널 닫기" title="패널 닫기" onClick={p.onClosePanel}>
              <Icon name="x" />
            </button>
          </div>
          <div className={`cg-panel-body ${styles.panelBodyBox}`}>
            {p.panelTab === 'list' ? (
              !p.plans ? (
                <p className={styles.hint}>로그인하면 플랜 목록이 나옵니다.</p>
              ) : list.length === 0 && hiddenList.length === 0 ? (
                <p className={styles.hint}>아직 플랜이 없습니다.</p>
              ) : (
                <>
                  {list.length === 0 ? (
                    <p className={styles.hint}>표시 중인 일정이 없습니다.</p>
                  ) : (
                    <ul className={styles.list}>
                      {list.map(({ plan }) => {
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
                              {plan.importedFrom && (
                                <span
                                  className={
                                    plan.importedFrom.status === 'broken'
                                      ? styles.linkBroken
                                      : plan.importedFrom.status === 'update-available'
                                        ? styles.linkUpdate
                                        : styles.linkOk
                                  }
                                  title={
                                    plan.importedFrom.status === 'broken'
                                      ? '원본 공유 링크가 만료되었거나 사라졌습니다'
                                      : plan.importedFrom.status === 'update-available'
                                        ? `원본 공유 링크에 새 버전(v${plan.importedFrom.remoteRev ?? ''})이 있습니다`
                                        : '공유 링크와 연동됨'
                                  }
                                  aria-label={
                                    plan.importedFrom.status === 'broken'
                                      ? '링크 끊김'
                                      : plan.importedFrom.status === 'update-available'
                                        ? '업데이트 있음'
                                        : '링크 연동됨'
                                  }
                                >
                                  <Icon name={plan.importedFrom.status === 'broken' ? 'unlink' : 'link'} size={14} />
                                </span>
                              )}
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                  {hiddenList.length > 0 && (
                    <details style={{ marginTop: 10 }}>
                      <summary className={styles.hint} style={{ cursor: 'pointer', listStylePosition: 'inside' }}>
                        숨긴 일정 ({hiddenList.length})
                      </summary>
                      <ul className={styles.list}>
                        {hiddenList.map(({ plan }) => {
                          const on = p.currentPlanId === plan.id;
                          return (
                            <li key={plan.id}>
                              <button
                                className={`${styles.item} ${on ? styles.itemOn : ''}`}
                                aria-current={on ? 'page' : undefined}
                                title={`${plan.title} (숨김)`}
                                onClick={() => p.onOpenPlan(plan.id)}
                                style={{ opacity: 0.72 }}
                              >
                                <span className={styles.itemName}>{plan.title || '(제목 없음)'}</span>
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    </details>
                  )}
                </>
              )
            ) : p.panelTab === 'login' ? (
              <div className={styles.loginPane}>
                {p.user ? (
                  <>
                    <div className={styles.loginUser}>
                      {showAvatar ? (
                        <img
                          src={p.user.photoURL!}
                          alt=""
                          referrerPolicy="no-referrer"
                          className={styles.avatar}
                          onError={() => setAvatarBroken(true)}
                        />
                      ) : (
                        <Icon name="user" size={24} />
                      )}
                      <div className={styles.loginMeta}>
                        <span className={styles.loginName}>{p.user.displayName || '(이름 없음)'}</span>
                        <span className={styles.loginEmail}>{p.user.email}</span>
                      </div>
                    </div>
                    <button type="button" className={styles.loginBtn} onClick={() => void signOutUser()}>
                      로그아웃
                    </button>
                  </>
                ) : (
                  <>
                    <p className={styles.hint}>일정과 위치는 로그인한 본인에게만 보입니다.</p>
                    <button
                      type="button"
                      className={`${styles.loginBtn} ${styles.loginBtnPrimary}`}
                      disabled={loginBusy}
                      onClick={() => void doGoogleLogin()}
                    >
                      {loginBusy ? '로그인 중…' : 'Google 계정으로 로그인'}
                    </button>
                    {loginErr && <p className={styles.loginErr}>{loginErr}</p>}
                  </>
                )}
                {/* 로그인 플랫폼 아래 구분선(<hr>) 뒤에 추가 서비스 배치 (Common GUI rail-bottom) */}
                <hr className={styles.panelHr} />
                <button type="button" className={styles.loginBtn} aria-current={p.page === 'taste' ? 'page' : undefined} onClick={() => p.onPage('taste')}>
                  내 성향
                </button>
                <button type="button" className={styles.loginBtn} aria-current={p.page === 'guides' ? 'page' : undefined} onClick={() => p.onPage('guides')}>
                  AI 입력 가이드
                </button>
                <a className={styles.loginBtn} href="mailto:iseohyun@naver.com?subject=%5BPlans%5D%20%EB%AC%B8%EC%9D%98">
                  메일 문의
                </a>
                <button type="button" className={styles.loginBtn} onClick={() => p.onPage('qna')}>
                  자주 묻는 질문 (QnA)
                </button>
              </div>
            ) : (
              <ul className={styles.infoList}>
                <li>
                  <button
                    type="button"
                    className={`${styles.item} ${p.page === 'about' ? styles.itemOn : ''}`}
                    aria-current={p.page === 'about' ? 'page' : undefined}
                    onClick={() => p.onPage('about')}
                  >
                    <span className={styles.itemName}>사이트 소개</span>
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    className={`${styles.item} ${p.page === 'opensource' ? styles.itemOn : ''}`}
                    aria-current={p.page === 'opensource' ? 'page' : undefined}
                    onClick={() => p.onPage('opensource')}
                  >
                    <span className={styles.itemName}>사용된 오픈소스</span>
                  </button>
                </li>
                <li className={styles.infoGroup} aria-hidden="true">도움말</li>
                <li>
                  <button
                    type="button"
                    className={`${styles.item} ${styles.infoSub} ${p.page === 'help' ? styles.itemOn : ''}`}
                    aria-current={p.page === 'help' ? 'page' : undefined}
                    onClick={() => p.onPage('help')}
                  >
                    <span className={styles.itemName}>단축키 · 사용예시</span>
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    className={`${styles.item} ${styles.infoSub} ${p.page === 'qna' ? styles.itemOn : ''}`}
                    aria-current={p.page === 'qna' ? 'page' : undefined}
                    onClick={() => p.onPage('qna')}
                  >
                    <span className={styles.itemName}>QnA</span>
                  </button>
                </li>
              </ul>
            )}
          </div>
          {/* 맨 아래 버전·빌드번호 표시: 누르면 최신 버전을 수동 확인 (Common GUI rail-bottom) */}
          <div className="cg-panel-foot">
            <button
              type="button"
              className={styles.footBtn}
              onClick={() => void doCheckUpdate()}
              disabled={updBusy}
              title="눌러서 최신 버전 확인"
              aria-label="최신 버전 확인"
            >
              <span>{APP_VERSION_DISPLAY}</span>
              <span>{updBusy ? '확인 중…' : '↻'}</span>
            </button>
            {updRes && (
              <div className={styles.footStatus} role="status">
                {updRes.kind === 'newer' ? (
                  <>
                    <span className={styles.footNewer}>새 판({updRes.tag})</span>
                    <button type="button" className={styles.footReload} onClick={() => location.reload()}>새로 고침</button>
                  </>
                ) : updRes.kind === 'latest' ? (
                  <span>최신 버전입니다</span>
                ) : updRes.kind === 'older' ? (
                  <span>로컬 최신 빌드</span>
                ) : updRes.kind === 'unknown' ? (
                  <span>개발 서버</span>
                ) : (
                  <span>확인 실패</span>
                )}
              </div>
            )}
          </div>
        </section>
      </aside>
      <div className="cg-backdrop" onClick={p.onCloseDrawer} />
    </>
  );
}
