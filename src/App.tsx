import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { HeaderBar } from './components/HeaderBar';
import { RightSidebar, type PanelTab, type SidePage } from './components/RightSidebar';
import { MobileNav, type NavSlot } from './components/MobileNav';
import { MobilePlanList } from './components/MobilePlanList';
import { MorePage } from './components/MorePage';
import { TastePage } from './components/TastePage';
import { GestureTour, tourFor, type TourId } from './components/GestureTour';
import { ErrorBoundary } from './components/ErrorBoundary';
import { RegionMap } from './components/RegionMap';
import { OverseasMap } from './components/OverseasMap';
import { HistoryGraph } from './components/HistoryGraph';
import { PlanList } from './components/PlanList';
import { PlanPage } from './components/PlanPage';
import { LoginPage } from './components/LoginPage';
import { SharedPlanPage } from './components/SharedPlanPage';
import { AskPage } from './components/AskPage';
import { useAskInbox } from './services/useAskInbox';
import { AboutPage } from './components/AboutPage';
import { OpenSourcePage } from './components/OpenSourcePage';
import { HelpPage } from './components/HelpPage';
import { QnaPage } from './components/QnaPage';
import { GuidesPage } from './components/GuidesPage';
import { useAuthUser, useMyShares, usePlans } from './services/hooks';
import {
  SettingsContext,
  SettingsPatchContext,
  applyLook,
  applyTheme,
  loadSettings,
  saveSettings,
  syncSystemBars,
  type Settings,
} from './services/settings';
import { HomeScreenSettings, PlanScreenSettings } from './components/SettingsParts';
import { useLayer } from './services/layers';
import { markByosSettingsChanged, onByosSettingsSynced } from './services/byosSettings';
import { SettingsPage } from './components/SettingsPage';
import { PROVINCES_GEO, SEOUL_GU_GEO } from './services/geo';
import { travelOf } from './services/planBasics';
import { loadJapaneseFont } from './services/fonts';
import { isJapanRegion } from './constants/regions';
import { compareEntries, defaultPlan, formatPlanHeaderMeta, hasPlanB, planRange, todayStr, type EntryRow } from './types/plan';
import { useAxis } from './services/axis';
import { useDrawerSwipe } from './services/drawerSwipe';
import { showToast } from './services/toast';
import { usePinSizes, useStacked } from './services/mapPin';
import { markPrefetchAsked, prefetchAsked, setPrefetchMode, setPrefetchPlans, usePrefetch } from './services/mapPrefetch';
import { PlanOffline, PrefetchAsk, PrefetchNow } from './components/MapPrefetch';
import { autoOffline } from './services/offline';
import {
  SEOUL_CODE, YEARS, matchesSel, parseSel, selId, selLabel, type ViewSel,
} from './constants/views';
import page from './components/Page.module.css';
import styles from './App.module.css';

/** home: 지도(왼쪽 위) · 플랜 목록(오른쪽 위) · 히스토리(아래)를 한 화면에. share: 공유받은 플랜(#s/열쇠). ask: 부탁받은 문진표(#ask/열쇠) */
type PageId = 'home' | 'more' | 'record' | SidePage | 'plan' | 'share' | 'ask';
const PAGES: PageId[] = ['home', 'more', 'record', 'login', 'about', 'opensource', 'help', 'qna', 'guides', 'taste', 'settings', 'plan'];
const OLD_TABS = ['map', 'history', 'list'];
/** 모바일 목록이 이보다 많으면(한 화면을 넘으면) 헤더에 찾기를 둔다 */
const LIST_SEARCH_FROM = 10;
/** 하단 메뉴의 「일정」에 쓰는, 이 기기에서 마지막에 연 플랜 */
const LAST_PLAN_KEY = 'plans_last_plan';
/** 하단 메뉴에서 「더보기」에 딸린 화면 */
const MORE_PAGES: PageId[] = ['more', 'record', 'login', 'about', 'opensource', 'help', 'qna', 'guides', 'taste', 'settings'];

interface Route {
  page: PageId;
  sel: ViewSel;
  planId: string;
  token?: string;
  /** #plan/{id}/survey: 문진표를 바로 연다 */
  survey?: boolean;
}

function readHash(prevSel: ViewSel): Route {
  const raw = location.hash.replace(/^#/, '');
  // #s/ 뒤 전체를 token으로 보존(기존 32자 Firestore 토큰과 BYOS #s/z/... · #s/url/... · #s/gd/... · #s/od/... 모두 수용)
  if (raw.startsWith('s/')) return { page: 'share', sel: prevSel, planId: '', token: raw.slice(2) };
  if (raw.startsWith('ask/')) return { page: 'ask', sel: prevSel, planId: '', token: raw.slice(4) };
  const [p, s, sub] = raw.split('/');
  const pageId = (PAGES.includes(p as PageId) && !OLD_TABS.includes(p) ? p : 'home') as PageId;
  if (pageId === 'plan') return { page: 'plan', sel: prevSel, planId: s || 'new', survey: sub === 'survey' };
  return { page: pageId, sel: parseSel(s), planId: '' };
}

export default function App() {
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const [route, setRoute] = useState<Route>(() => readHash({ kind: 'all' }));
  const [drawerOpen, setDrawerOpen] = useState(false);
  const axis = useAxis();
  const [halfPanel, setHalfPanel] = useState(false);
  const [panelTab, setPanelTab] = useState<PanelTab>('list');
  /** 헤더 「…」의 「플랜 관리」 서랍 */
  const [manageOpen, setManageOpen] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const { user, ready } = useAuthUser();
  const { plans, error, loaded } = usePlans(user?.uid ?? null);
  const shares = useMyShares(user?.uid ?? null, plans, loaded && !error);
  useAskInbox(user?.uid ?? null, plans, loaded && !error);
  const [sharedTitle, setSharedTitle] = useState('');
  const [sharedMeta, setSharedMeta] = useState('');
  const landing = useRef(!location.hash.replace(/^#/, ''));
  const mainRef = useRef<HTMLElement | null>(null);
  /** 헤더의 초기화 단추: 플랜 화면을 처음 보기(전체 일정)로 */
  const [viewReset, setViewReset] = useState(0);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const mapBoxRef = useRef<HTMLElement | null>(null);
  const stacked = useStacked(contentRef);

  /** 설정 화면 진입 직전 화면 기억(이전 화면이 세팅이 아니면 헤더에 유턴 되돌아가기 아이콘 i-undo 표시) */
  const prevNonSettingsHashRef = useRef<string | null>(route.page === 'settings' ? null : location.hash || '#home');
  useEffect(() => {
    if (route.page !== 'settings') {
      prevNonSettingsHashRef.current = location.hash || '#home';
    }
  }, [route]);

  useEffect(() => applyTheme(settings.theme), [settings.theme]);
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', syncSystemBars);
    return () => mq.removeEventListener('change', syncSystemBars);
  }, []);
  useEffect(() => applyLook(settings), [settings]);
  useEffect(() => saveSettings(settings), [settings]);
  useEffect(() => onByosSettingsSynced((synced) => setSettings(synced)), []);
  useEffect(() => {
    const onHash = () => setRoute((prev) => readHash(prev.sel));
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  useLayer(drawerOpen, () => setDrawerOpen(false));
  useLayer(axis === 'half' && halfPanel, () => setHalfPanel(false));
  useEffect(() => {
    if (axis !== 'mobile') setDrawerOpen(false);
    if (axis !== 'half') setHalfPanel(false);
  }, [axis]);

  const patchSettings = useCallback((patch: Partial<Settings>) => {
    setSettings((s) => {
      const next = { ...s, ...patch };
      saveSettings(next);
      return next;
    });
    markByosSettingsChanged();
  }, []);

  const go = (p: 'home' | 'more' | 'record' | SidePage, sel: ViewSel = route.sel) => {
    const hash = `#${p}${sel.kind === 'all' ? '' : `/${selId(sel)}`}`;
    if (location.hash !== hash) location.hash = hash;
    else setRoute({ page: p, sel, planId: '' });
  };

  const openPlan = (id: string, replace = false) => {
    const hash = `#plan/${id}`;
    if (location.hash === hash) return;
    if (replace) location.replace(hash);
    else location.hash = hash;
  };

  const activeUid = user?.uid ?? 'local';

  useEffect(() => {
    if (!landing.current || !loaded) return;
    landing.current = false;
    if (location.hash.replace(/^#/, '')) return;
    const p = defaultPlan(plans);
    if (p) openPlan(p.id, true);
  }, [loaded, plans]);

  useEffect(() => setManageOpen(false), [route.page, route.planId]);

  useEffect(() => setPrefetchMode(settings.mapPrefetch), [settings.mapPrefetch]);
  useEffect(() => {
    if (loaded) setPrefetchPlans(plans);
  }, [loaded, plans]);
  useEffect(() => {
    if (!loaded || plans.length === 0) return;
    const t = window.setTimeout(() => void autoOffline(plans), 8000);
    return () => window.clearTimeout(t);
  }, [loaded, plans]);
  const { state: prefetch, progress: prefetchProgress } = usePrefetch(loaded);
  const [askDone, setAskDone] = useState(prefetchAsked);
  const askPrefetch = !!prefetch?.ask && prefetch.pending.files > 0 && settings.mapPrefetch === null && !askDone;
  const closeAsk = () => {
    markPrefetchAsked();
    setAskDone(true);
  };

  const activePlans = useMemo(() => plans.filter((p) => !p.hidden), [plans]);
  const rows = useMemo<EntryRow[]>(
    () =>
      activePlans
        .flatMap((p) => p.entries.filter((e) => !e.cancelled).map((e) => ({ ...e, planId: p.id, planTitle: p.title })))
        .sort(compareEntries),
    [activePlans],
  );
  useEffect(() => {
    if (plans.some((p) => p.source || p.entries.some((e) => isJapanRegion(e.regionCode)))) loadJapaneseFont();
  }, [plans]);
  const currentPlan = route.page === 'plan' ? plans.find((p) => p.id === route.planId) : undefined;
  const visible = useMemo(() => rows.filter((r) => matchesSel(r, route.sel)), [rows, route.sel]);

  const panelOpen = axis === 'full' ? settings.panelOpen : axis === 'half' ? halfPanel : true;
  const setPanel = useCallback(
    (open: boolean) => {
      if (axis === 'full') setSettings((s) => ({ ...s, panelOpen: open }));
      else if (axis === 'half') setHalfPanel(open);
      else setDrawerOpen(open);
    },
    [axis],
  );
  const closeOverlays = useCallback(() => {
    setDrawerOpen(false);
    setHalfPanel(false);
  }, []);

  /** 레일 탭 선택(리스트 · 로그인 · 정보): 이미 열려 있는 같은 탭이면 닫고, 다른 탭이면 전환하며 연다.
   *  표준(info-rail-default-qna): 레일에서 정보를 클릭해 열면 기본적으로 QnA 페이지를 함께 표시한다. */
  const INFO_PAGES: PageId[] = ['qna', 'about', 'opensource', 'help'];
  const selectPanelTab = (tab: PanelTab) => {
    if (axis === 'mobile') {
      setPanelTab(tab);
      setDrawerOpen(true);
      if (tab === 'info' && !INFO_PAGES.includes(route.page)) go('qna');
      return;
    }
    if (panelOpen && panelTab === tab) {
      setPanel(false);
    } else {
      setPanelTab(tab);
      setPanel(true);
      if (tab === 'info' && !INFO_PAGES.includes(route.page)) go('qna');
    }
  };

  // 화면 좌·우 가장자리 스와이프로 서랍(모바일) · 덮개 패널(반쪽) 여닫기 (Common GUI drawer-resize-swipe)
  useDrawerSwipe({
    // 시제품: 모바일에는 옆 서랍이 없으므로 가장자리 밀기를 받지 않는다
    axis: axis === 'mobile' ? 'full' : axis,
    railSide: settings.railSide,
    open: halfPanel,
    onOpen: useCallback(() => {
      if (axis === 'half') setHalfPanel(true);
    }, [axis]),
    onClose: closeOverlays,
  });

  // 하단 메뉴(시제품, 모바일): 일정 · 목록 · 더보기
  const mobile = axis === 'mobile';
  /** 목록에서 찾는 말 */
  const [listQuery, setListQuery] = useState('');
  const [lastPlanId, setLastPlanId] = useState(() => localStorage.getItem(LAST_PLAN_KEY));
  /** 앱을 켠 뒤에 연 일정. 이것이 있으면 첫 칸은 늘 이 일정이다 */
  const [pickedId, setPickedId] = useState<string | null>(null);
  const openedId = currentPlan?.id;
  useEffect(() => {
    if (!openedId) return;
    localStorage.setItem(LAST_PLAN_KEY, openedId);
    setLastPlanId(openedId);
    setPickedId(openedId);
  }, [openedId]);
  // 첫 칸의 일정: 켠 뒤에 연 것 → 오늘 진행 중인 것 → 지난번에 본 것 → 가장 가까운 것
  const nearest = defaultPlan(activePlans);
  const nearRange = nearest && planRange(nearest);
  const today = todayStr();
  const ongoing = nearRange && nearRange.start <= today && today <= nearRange.end ? nearest : null;
  const nowPlan = plans.find((p) => p.id === pickedId) ?? ongoing ?? activePlans.find((p) => p.id === lastPlanId) ?? nearest;
  const navSlot: NavSlot | null =
    route.page === 'plan' && route.planId !== 'new' ? 'current' : route.page === 'home' || route.page === 'plan' ? 'list' : MORE_PAGES.includes(route.page) ? 'more' : null;
  const pickSlot = (slot: NavSlot) => {
    if (slot === navSlot && (slot === 'current' || route.page === (slot === 'list' ? 'home' : 'more'))) mainRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
    else if (slot === 'more') go('more');
    else if (slot === 'current' && nowPlan) openPlan(nowPlan.id);
    else {
      go('home', { kind: 'all' });
      if (slot === 'current') showToast('아직 일정이 없습니다');
    }
  };

  /** 「따라 해 보기」: 목록 · 일정에 처음 들어왔을 때 한 번, 더보기에서 언제든 */
  const [tour, setTour] = useState<TourId | null>(null);
  const tourPage: TourId | null = !mobile || !loaded || askPrefetch ? null : route.page === 'home' ? 'list' : currentPlan && !route.survey ? 'plan' : null;
  useEffect(() => {
    if (tourPage && tourFor(tourPage)) setTour(tourPage);
  }, [tourPage]);

  // 모바일에서는 지도 · 기록(잔디)을 「더보기」의 따로 둔 화면으로 옮기고, 목록은 고르는 일만 한다
  const onHomeDash = mobile ? route.page === 'record' : route.page === 'home' || route.page === 'record';
  const pinSizes = usePinSizes(mainRef, mapBoxRef, onHomeDash && stacked && settings.mapPinned);
  const toggleMapPin = () => {
    const on = !settings.mapPinned;
    patchSettings({ mapPinned: on });
    showToast(on ? '지도 붙이기 — 목록만 아래 상자 안에서 넘깁니다' : '지도 붙이기 해제 — 화면을 밀면 지도가 위로 올라갑니다');
  };

  const settingsBack = () => {
    const target = prevNonSettingsHashRef.current;
    if (target && target !== '#settings') location.hash = target;
    else go('home');
  };

  /** 헤더 제목 (보조 페이지 포함 — 본문 내 중복 타이틀을 제거하고 헤더에 표시, Common GUI no-dup-page-title) */
  const headerTitle = (() => {
    if (route.page === 'more') return '더보기';
    if (route.page === 'record') return '다녀온 곳 지도 · 기록';
    if (route.page === 'home' && mobile) return '목록';
    if (route.page === 'settings') return '전체 설정';
    if (route.page === 'login') return user ? '계정' : '로그인';
    if (route.page === 'about') return '사이트 소개';
    if (route.page === 'opensource') return '사용된 오픈소스';
    if (route.page === 'help') return '도움말 · 단축키';
    if (route.page === 'qna') return 'QnA';
    if (route.page === 'guides') return 'AI 입력 가이드';
    if (route.page === 'taste') return '내 성향';
    if (route.page === 'share') return sharedTitle || 'Plans';
    if (route.page === 'ask') return '여행 문진표';
    if (route.page === 'plan') return route.planId === 'new' ? '새 플랜' : currentPlan?.title || 'Plans';
    return 'Plans';
  })();

  /** 헤더 제목 옆 괄호 메타: 플랜 · 공유 플랜 화면에서 원본 소유자 이름과 업데이트 시각 표시 */
  const headerTitleMeta = (() => {
    if (route.page === 'plan' && route.planId !== 'new' && currentPlan) {
      const ownerName =
        currentPlan.owner?.name || (!currentPlan.importedFrom ? user?.displayName ?? undefined : undefined);
      return formatPlanHeaderMeta(ownerName, currentPlan.updatedAt);
    }
    if (route.page === 'share') return sharedMeta || undefined;
    return undefined;
  })();

  const body = () => {
    if (route.page === 'more') return <MorePage user={user} onPage={(p) => go(p)} onTour={() => setTour('all')} />;
    if (route.page === 'login') return <LoginPage user={user} onDone={() => go('home')} />;
    if (route.page === 'about') return <AboutPage />;
    if (route.page === 'opensource') return <OpenSourcePage />;
    if (route.page === 'help') return <HelpPage />;
    if (route.page === 'qna') return <QnaPage />;
    if (route.page === 'guides') return <GuidesPage />;
    if (route.page === 'taste') return <TastePage />;
    if (route.page === 'settings') {
      return (
        <SettingsPage
          settings={settings}
          onChange={patchSettings}
          user={user}
          plans={plans}
          onOpenPlan={openPlan}
        />
      );
    }
    if (route.page === 'ask') return <AskPage token={route.token ?? ''} />;
    if (!ready) return <p className={page.muted}>불러오는 중…</p>;
    if (route.page === 'share') {
      return (
        <SharedPlanPage
          token={route.token ?? ''}
          user={user}
          onTitle={setSharedTitle}
          onMeta={setSharedMeta}
          onImported={openPlan}
        />
      );
    }
    if (mobile && route.page === 'home') {
      return (
        <MobilePlanList plans={plans} currentId={nowPlan?.id} uid={user?.uid ?? null} query={plans.length > LIST_SEARCH_FROM ? listQuery : null} onQuery={setListQuery} onOpen={openPlan} />
      );
    }
    const readError = error && <p className={page.error}>일정을 읽지 못했습니다: {error}</p>;
    if (route.page === 'plan') {
      return (
        <>
          {readError}
          {mobile && currentPlan?.actual && (
            <div className={styles.viewSeg} role="group" aria-label="보기">
              {(['plan', 'actual'] as const).map((v) => (
                <button key={v} type="button" aria-pressed={settings.planView === v} onClick={() => patchSettings({ planView: v })}>
                  {v === 'plan' ? '계획' : '실제'}
                </button>
              ))}
            </div>
          )}
          <PlanPage
            uid={activeUid}
            plans={plans}
            planId={route.planId}
            loaded={loaded}
            manageOpen={manageOpen}
            onManageClose={() => setManageOpen(false)}
            view={settings.planView}
            onOpen={openPlan}
            onBack={() => go('home')}
            prefetch={{ state: prefetch, progress: prefetchProgress }}
            resetSeq={viewReset}
            openSurvey={route.survey}
            onSurveyClosed={() => {
              if (!route.survey) return;
              history.replaceState(null, '', `#plan/${route.planId}`);
              setRoute((r) => ({ ...r, survey: false }));
            }}
          />
        </>
      );
    }
    return (
      <>
        <div className={styles.viewHead}>
          <h2>{selLabel(route.sel)}</h2>
          <span className={page.muted}>{loaded ? `일정 ${visible.length}개` : '불러오는 중…'}</span>
        </div>
        {readError}
        <div
          className={`${styles.dash} ${settings.mapPinned ? styles.pinned : ''}`}
          style={pinSizes ? ({ '--pin-main-h': `${pinSizes.main}px`, '--pin-map-h': `${pinSizes.map}px` } as CSSProperties) : undefined}
        >
          <section ref={mapBoxRef} className={styles.dashMap} aria-label="지도">
            <MapTab sel={route.sel} rows={visible} onSel={(s) => go(mobile ? 'record' : 'home', s)} openId={openId} />
            <PrefetchNow state={prefetch} progress={prefetchProgress} />
          </section>
          {!mobile && <section className={styles.dashList} aria-label="플랜 목록">
            <PlanList
              plans={activePlans}
              sel={route.sel}
              openId={openId}
              onToggle={(id) => setOpenId((cur) => (cur === id ? null : id))}
              onOpen={(id) => openPlan(id)}
            />
          </section>}
          <section className={styles.dashHistory} aria-label="히스토리">
            <HistoryGraph years={route.sel.kind === 'year' ? [route.sel.year] : [...YEARS]} rows={visible} />
          </section>
        </div>
      </>
    );
  };

  /** 화면별 설정(상단 톱니): home은 잔디+지도, plan은 지도+타임라인+오프라인(전체 설정과 100% 동기화) */
  const screenSettings =
    route.page === 'plan' && route.planId !== 'new' ? (
      <>
        <PlanScreenSettings settings={settings} onChange={patchSettings} />
        {currentPlan && <PlanOffline plan={currentPlan} />}
      </>
    ) : onHomeDash ? (
      <HomeScreenSettings settings={settings} onChange={patchSettings} />
    ) : undefined;

  const sidePage: SidePage | 'home' | null =
    route.page === 'home' ||
    route.page === 'login' ||
    route.page === 'about' ||
    route.page === 'opensource' ||
    route.page === 'help' ||
    route.page === 'qna' ||
    route.page === 'guides' ||
    route.page === 'taste' ||
    route.page === 'settings'
      ? route.page
      : null;

  /** 페이지 공유 아이콘: 공유가 지원되는 화면(내 플랜 · 공유받은 플랜)에서만 노출(Common GUI share-opt-in) */
  const showShare = (route.page === 'plan' && route.planId !== 'new' && !!currentPlan) || route.page === 'share';

  return (
    <SettingsContext.Provider value={settings}>
      <SettingsPatchContext.Provider value={patchSettings}>
        <ErrorBoundary>
          {/* 화면 틀: 공유 파일 shell.css. 레일 위치는 사용자 설정(railSide, Plans 계열 기본 right)이 우선 */}
          <div
            className="cg-shell"
            data-side={settings.railSide}
            data-panel={panelOpen ? 'open' : undefined}
            data-drawer={drawerOpen ? 'open' : undefined}
          >
            {!mobile && <RightSidebar
              panelOpen={panelOpen}
              panelTab={panelTab}
              panelWidth={settings.panelWidth}
              railSide={settings.railSide}
              onPanelWidth={(panelWidth) => patchSettings({ panelWidth })}
              plans={plans}
              currentPlanId={route.page === 'plan' ? route.planId : null}
              user={user}
              page={sidePage}
              onHome={() => {
                closeOverlays();
                go('home');
              }}
              onSelectTab={selectPanelTab}
              onClosePanel={() => setPanel(false)}
              onCloseDrawer={() => setDrawerOpen(false)}
              onOpenPlan={(id) => {
                closeOverlays();
                openPlan(id);
              }}
              onPage={(p) => {
                closeOverlays();
                go(p);
              }}
              onNewPlan={() => {
                closeOverlays();
                openPlan('new');
              }}
              newPlanActive={route.page === 'plan' && route.planId === 'new'}
              planView={currentPlan ? (currentPlan.actual ? settings.planView : 'plan') : null}
              hasActual={!!currentPlan?.actual}
              onPlanView={(planView) => {
                closeOverlays();
                patchSettings({ planView });
              }}
            />}
            <div className={`cg-column ${styles.column}`}>
              <HeaderBar
                title={headerTitle}
                titleMeta={headerTitleMeta}
                onBack={mobile && MORE_PAGES.includes(route.page) && route.page !== 'more' ? () => go('more') : undefined}
                onNew={mobile && route.page === 'home' ? () => openPlan('new') : undefined}
                bigTitle={mobile && (route.page === 'home' || route.page === 'more')}
                theme={settings.theme}
                onTheme={(theme) => patchSettings({ theme })}
                screenSettings={screenSettings}
                onSettingsPage={() => {
                  closeOverlays();
                  go('settings');
                }}
                onResetView={
                  currentPlan
                    ? () => {
                        setViewReset((n) => n + 1);
                        mainRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
                      }
                    : undefined
                }
                planBToggle={
                  currentPlan && hasPlanB(currentPlan)
                    ? {
                        on: settings.showPlanB,
                        onToggle: () => {
                          const next = !settings.showPlanB;
                          patchSettings({ showPlanB: next });
                          showToast(next ? 'Plan B 보이기' : 'Plan B 숨기기');
                        },
                      }
                    : undefined
                }
                travelToggle={
                  currentPlan && currentPlan.entries.some((e) => e.alternatives?.length)
                    ? {
                        by: settings.travelBy[currentPlan.id] ?? travelOf(currentPlan.basics?.text) ?? 'car',
                        onChange: (by) => patchSettings({ travelBy: { ...settings.travelBy, [currentPlan.id]: by } }),
                      }
                    : undefined
                }
                handoffPlan={currentPlan}
                movesToggle={
                  currentPlan
                    ? {
                        on: settings.showMoves,
                        onToggle: () => {
                          const next = !settings.showMoves;
                          patchSettings({ showMoves: next });
                          showToast(next ? '이동 수단 표시' : '이동 수단 생략');
                        },
                      }
                    : undefined
                }
                subwayToggle={
                  currentPlan
                    ? {
                        on: settings.mapSubway,
                        onToggle: () => {
                          const next = !settings.mapSubway;
                          patchSettings({ mapSubway: next });
                          showToast(next ? '지하철 노선 켜짐' : '지하철 노선 꺼짐');
                        },
                      }
                    : undefined
                }
                edit={currentPlan ? { hidden: settings.hideEditIcon, onHidden: (hideEditIcon) => patchSettings({ hideEditIcon }), onManage: () => setManageOpen(true) } : undefined}
                showShare={showShare}
                shareLink={
                  currentPlan
                    ? {
                        uid: activeUid,
                        plan: currentPlan,
                        shares: shares.filter((x) => x.planId === currentPlan.id),
                        owner: user ? { name: user.displayName ?? undefined, email: user.email ?? undefined } : null,
                        onRequestLogin: () => (mobile ? go('login') : selectPanelTab('login')),
                      }
                    : undefined
                }
                onHome={
                  route.page === 'plan' && !mobile
                    ? () => {
                        closeOverlays();
                        go('home');
                      }
                    : undefined
                }
                mapPin={onHomeDash && stacked && !mobile ? { on: settings.mapPinned, onToggle: toggleMapPin } : undefined}
                hideSettingsIcon={route.page === 'settings' || route.page === 'more' || (mobile && route.page === 'home')}
                onSettingsBack={
                  route.page === 'settings' && !mobile && prevNonSettingsHashRef.current !== null ? settingsBack : undefined
                }
              />
              <main ref={mainRef} className={`cg-main ${styles.main}`}>
                <div ref={contentRef} className={`cg-content ${styles.content}`}>
                  <ErrorBoundary>{body()}</ErrorBoundary>
                </div>
              </main>
              {mobile && route.page !== 'ask' && <MobileNav active={navSlot} onPick={pickSlot} />}
            </div>
          </div>
          {tour && mobile && <GestureTour key={tour} id={tour} onClose={() => setTour(null)} />}
          {askPrefetch && prefetch && (
            <PrefetchAsk
              pendingGz={prefetch.pending.gz}
              onAnswer={(mapPrefetch) => {
                patchSettings({ mapPrefetch });
                closeAsk();
              }}
              onClose={closeAsk}
            />
          )}
        </ErrorBoundary>
      </SettingsPatchContext.Provider>
    </SettingsContext.Provider>
  );
}

function MapTab({ sel, rows, onSel, openId }: { sel: ViewSel; rows: EntryRow[]; onSel: (s: ViewSel) => void; openId: string | null }) {
  const opened = openId ? rows.filter((r) => r.planId === openId) : [];
  const noPoint = rows.filter((r) => !r.scope).length;
  const noPointNote = noPoint > 0 && <p className={page.muted}>위치가 없는 일정 {noPoint}개는 지도에 나오지 않습니다.</p>;

  if (sel.kind === 'loc' && sel.key === 'overseas') return <OverseasMap rows={rows} />;
  if (sel.kind === 'loc' && sel.key === 'seoul') {
    const counts: Record<string, number> = {};
    for (const r of rows) if (r.sigunguCode) counts[r.sigunguCode] = (counts[r.sigunguCode] ?? 0) + 1;
    return <RegionMap geoKey={SEOUL_GU_GEO} counts={counts} marked={opened.flatMap((r) => (r.sigunguCode ? [r.sigunguCode] : []))} />;
  }
  const counts: Record<string, number> = {};
  for (const r of rows) if (r.scope === 'domestic' && r.regionCode) counts[r.regionCode] = (counts[r.regionCode] ?? 0) + 1;
  const overseas = rows.filter((r) => r.scope === 'overseas').length;
  return (
    <>
      <RegionMap
        geoKey={PROVINCES_GEO}
        counts={counts}
        marked={opened.flatMap((r) => (r.scope === 'domestic' && r.regionCode ? [r.regionCode] : []))}
        onPick={(code) => code === SEOUL_CODE && onSel({ kind: 'loc', key: 'seoul' })}
      />
      {overseas > 0 && (
        <p className={page.muted}>
          국외 일정 {overseas}개는{' '}
          <button className={page.btn} onClick={() => onSel({ kind: 'loc', key: 'overseas' })}>국외</button> 보기에서 지도로 봅니다.
        </p>
      )}
      {noPointNote}
    </>
  );
}
