import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { HeaderBar } from './components/HeaderBar';
import { RightSidebar, type SidePage } from './components/RightSidebar';
import { ErrorBoundary } from './components/ErrorBoundary';
import { RegionMap } from './components/RegionMap';
import { OverseasMap } from './components/OverseasMap';
import { HistoryGraph } from './components/HistoryGraph';
import { PlanList } from './components/PlanList';
import { PlanPage } from './components/PlanPage';
import { LoginPage } from './components/LoginPage';
import { SharedPlanPage } from './components/SharedPlanPage';
import { AboutPage } from './components/AboutPage';
import { useAuthUser, useMyShares, usePlans } from './services/hooks';
import { SettingsContext, applyLook, applyTheme, loadSettings, saveSettings, syncSystemBars, type Settings } from './services/settings';
import { PlanScreenSettings } from './components/SettingsParts';
import { useLayer } from './services/layers';
import { SettingsPage } from './components/SettingsPage';
import { PROVINCES_GEO, SEOUL_GU_GEO } from './services/geo';
import { loadJapaneseFont } from './services/fonts';
import { isJapanRegion } from './constants/regions';
import { compareEntries, defaultPlan, type EntryRow } from './types/plan';
import { useAxis } from './services/axis';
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

/** home: 지도(왼쪽 위) · 플랜 목록(오른쪽 위) · 히스토리(아래)를 한 화면에. share: 공유받은 플랜(#s/열쇠) */
type PageId = 'home' | SidePage | 'plan' | 'share';
const PAGES: PageId[] = ['home', 'login', 'about', 'settings', 'plan'];
/** 예전 탭 주소(#map · #history · #list)는 한 화면(home)으로 */
const OLD_TABS = ['map', 'history', 'list'];

interface Route {
  page: PageId;
  sel: ViewSel;
  /** page가 'plan'일 때: 'new' 또는 플랜 id */
  planId: string;
  /** page가 'share'일 때: 공유 링크의 열쇠 */
  token?: string;
}

/**
 * 주소: #화면/보기 (예: #home/seoul, #home/2026), 플랜은 #plan/new · #plan/플랜id, 공유받은 플랜은 #s/열쇠.
 * 플랜 화면의 주소에는 보기가 없으므로 앞에서 고른 보기를 그대로 둔다.
 */
function readHash(prevSel: ViewSel): Route {
  const [p, s] = location.hash.replace(/^#/, '').split('/');
  if (p === 's') return { page: 'share', sel: prevSel, planId: '', token: s ?? '' };
  const pageId = (PAGES.includes(p as PageId) && !OLD_TABS.includes(p) ? p : 'home') as PageId;
  if (pageId === 'plan') return { page: 'plan', sel: prevSel, planId: s || 'new' };
  return { page: pageId, sel: parseSel(s), planId: '' };
}

export default function App() {
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const [route, setRoute] = useState<Route>(() => readHash({ kind: 'all' }));
  const [drawerOpen, setDrawerOpen] = useState(false);
  /** 세 칸 축(mobile · half · full). 전체는 설정 panelOpen을 기억하고, 반쪽 패널은 처음에 닫혀 있다가 본문 위에 덮어 열린다 */
  const axis = useAxis();
  const [halfPanel, setHalfPanel] = useState(false);
  /** 플랜 화면의 편집 모드(헤더의 연필). 아니면 읽기만. 다른 화면 · 다른 플랜으로 가면 끈다 */
  const [editMode, setEditMode] = useState(false);
  /** 플랜 목록에서 펼친 플랜. 지도는 그 플랜의 구역을 굵게 보인다 */
  const [openId, setOpenId] = useState<string | null>(null);
  const { user, ready } = useAuthUser();
  const { plans, error, loaded } = usePlans(user?.uid ?? null);
  /** 내가 만든 공유 링크. 플랜이 바뀌면 링크로 보이는 사본도 여기서 맞춘다(플랜을 오류 없이 받은 주인만) */
  const shares = useMyShares(user?.uid ?? null, plans, loaded && !error);
  /** 공유받은 플랜 화면의 제목(헤더) */
  const [sharedTitle, setSharedTitle] = useState('');
  /** 주소 없이(#…) 들어왔으면 플랜을 다 읽은 뒤 기본 플랜(진행 중 · 가장 가까운)을 연다. 한 번만 */
  const landing = useRef(!location.hash.replace(/^#/, ''));
  /** 본문 스크롤 영역 · 본문 상자 · home의 지도 칸(지도 붙이기가 잰다) */
  const mainRef = useRef<HTMLElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const mapBoxRef = useRef<HTMLElement | null>(null);
  /** home의 지도와 플랜 목록이 위아래로 쌓였는가(본문 상자 폭 < BP.homeSide). 그때만 헤더에 「지도 붙이기」 */
  const stacked = useStacked(contentRef);

  useEffect(() => applyTheme(settings.theme), [settings.theme]);
  // 테마가 「시스템」이면 기기의 밝게 · 어둡게가 바뀔 때 폰 막대 색도 따라간다
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', syncSystemBars);
    return () => mq.removeEventListener('change', syncSystemBars);
  }, []);
  useEffect(() => applyLook(settings), [settings]);
  useEffect(() => saveSettings(settings), [settings]);
  useEffect(() => {
    const onHash = () => setRoute((prev) => readHash(prev.sel));
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  // 메뉴 서랍 · 반쪽에서 덮어 연 패널도 판 하나: Esc는 맨 위 판만 닫는다
  useLayer(drawerOpen, () => setDrawerOpen(false));
  useLayer(axis === 'half' && halfPanel, () => setHalfPanel(false));
  // 칸이 바뀌면 그 칸에 맞지 않는 서랍 · 덮은 패널을 닫는다(반쪽은 다시 들어오면 닫힌 채로 시작)
  useEffect(() => {
    if (axis !== 'mobile') setDrawerOpen(false);
    if (axis !== 'half') setHalfPanel(false);
  }, [axis]);

  const patchSettings = (patch: Partial<Settings>) => setSettings((s) => ({ ...s, ...patch }));

  const go = (p: 'home' | SidePage, sel: ViewSel = route.sel) => {
    const hash = `#${p}${sel.kind === 'all' ? '' : `/${selId(sel)}`}`;
    if (location.hash !== hash) location.hash = hash;
    else setRoute({ page: p, sel, planId: '' });
  };

  /** replace: 방금 만든 플랜으로 갈 때처럼 「새 플랜」 화면을 방문 기록에 남기지 않을 때 */
  const openPlan = (id: string, replace = false) => {
    const hash = `#plan/${id}`;
    if (location.hash === hash) return;
    if (replace) location.replace(hash);
    else location.hash = hash;
  };

  useEffect(() => {
    if (!landing.current || !user || !loaded) return;
    landing.current = false;
    if (location.hash.replace(/^#/, '')) return; // 그새 다른 화면으로 갔으면 그대로
    const p = defaultPlan(plans);
    if (p) openPlan(p.id, true);
  }, [user, loaded, plans]);

  useEffect(() => setEditMode(false), [route.page, route.planId]);

  // 지도 미리 받기: 설정값과, 앞으로 30일 안의 플랜 지도 자료를 받기 모듈에 알린다(받을지는 기기 · 연결 · 설정으로 받기 모듈이 정함)
  useEffect(() => setPrefetchMode(settings.mapPrefetch), [settings.mapPrefetch]);
  useEffect(() => {
    if (!user) setPrefetchPlans([]);
    else if (loaded) setPrefetchPlans(plans);
  }, [user, loaded, plans]);
  // 지도 받기(오프라인) 자동 받기: 출발 7일 전 ~ 끝나는 날인 플랜을 하루 한 번, 화면을 그리고 조금 뒤에
  useEffect(() => {
    if (!user || !loaded) return;
    const t = window.setTimeout(() => void autoOffline(plans), 8000);
    return () => window.clearTimeout(t);
  }, [user, loaded, plans]);
  const { state: prefetch, progress: prefetchProgress } = usePrefetch(!!user);
  /** 연결 종류를 모르는 휴대폰에 「지도 미리 받기」를 한 번 묻는 서랍(답하지 않고 닫아도 다시 묻지 않음) */
  const [askDone, setAskDone] = useState(prefetchAsked);
  const askPrefetch = !!prefetch?.ask && prefetch.pending.files > 0 && settings.mapPrefetch === null && !askDone;
  const closeAsk = () => {
    markPrefetchAsked();
    setAskDone(true);
  };

  // 모든 플랜의 일정을 한 줄로. 지도 · 히스토리는 이것으로 센다.
  const rows = useMemo<EntryRow[]>(
    () =>
      plans
        .flatMap((p) => p.entries.map((e) => ({ ...e, planId: p.id, planTitle: p.title })))
        .sort(compareEntries),
    [plans],
  );
  // 일본 일정(또는 다른 곳에서 가져온 플랜)이 있으면 일본어 글꼴을 붙인다. 일본 한자가 네모로 보이지 않게
  useEffect(() => {
    if (plans.some((p) => p.source || p.entries.some((e) => isJapanRegion(e.regionCode)))) loadJapaneseFont();
  }, [plans]);
  /** 보고 있는 플랜(플랜 화면일 때만) */
  const currentPlan = user && route.page === 'plan' ? plans.find((p) => p.id === route.planId) : undefined;
  const visible = useMemo(() => rows.filter((r) => matchesSel(r, route.sel)), [rows, route.sel]);

  /** 패널(리스트 보기)이 열렸나: 전체는 설정, 반쪽은 이번에 연 것, 모바일은 서랍 안에 늘 펼침 */
  const panelOpen = axis === 'full' ? settings.panelOpen : axis === 'half' ? halfPanel : true;
  const setPanel = (open: boolean) => {
    if (axis === 'full') setSettings((s) => ({ ...s, panelOpen: open }));
    else if (axis === 'half') setHalfPanel(open);
  };
  /** 사이드바에서 무언가를 골랐을 때: 모바일 서랍과 반쪽의 덮은 패널을 닫는다(전체의 패널은 그대로) */
  const closeOverlays = () => {
    setDrawerOpen(false);
    setHalfPanel(false);
  };

  // 지도 붙이기(WebApp 「지도 고정」): home에서 지도와 목록이 쌓였을 때만. 켜면 지도는 헤더 아래에 남고 목록만 상자 안에서 넘긴다
  const onHomeDash = route.page === 'home' && !!user;
  const pinSizes = usePinSizes(mainRef, mapBoxRef, onHomeDash && stacked && settings.mapPinned);
  const toggleMapPin = () => {
    const on = !settings.mapPinned;
    patchSettings({ mapPinned: on });
    showToast(on ? '지도 붙이기 — 목록만 아래 상자 안에서 넘깁니다' : '지도 붙이기 해제 — 화면을 밀면 지도가 위로 올라갑니다');
  };

  const body = () => {
    if (route.page === 'login') return <LoginPage user={user} onDone={() => go('home')} />;
    if (route.page === 'about') return <AboutPage />;
    if (route.page === 'settings') return <SettingsPage settings={settings} onChange={patchSettings} onBack={() => (history.length > 1 ? history.back() : go('home'))} />;
    if (!ready) return <p className={page.muted}>불러오는 중…</p>;
    // 공유받은 플랜: 로그인 없이(정한 계정이면 그 계정으로) 읽기만
    if (route.page === 'share') return <SharedPlanPage token={route.token ?? ''} user={user} onTitle={setSharedTitle} />;
    if (!user) {
      return (
        <div className={page.gate}>
          <h2>로그인이 필요합니다</h2>
          <p>일정과 위치는 로그인한 본인에게만 보입니다.</p>
          <button className={page.btnPrimary} onClick={() => go('login')}>로그인</button>
        </div>
      );
    }
    const readError = error && <p className={page.error}>일정을 읽지 못했습니다: {error}</p>;
    if (route.page === 'plan') {
      return (
        <>
          {readError}
          <PlanPage
            uid={user.uid}
            plans={plans}
            planId={route.planId}
            loaded={loaded}
            editMode={editMode}
            view={settings.planView}
            onOpen={openPlan}
            onBack={() => go('home')}
            prefetch={{ state: prefetch, progress: prefetchProgress }}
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
            <MapTab sel={route.sel} rows={visible} onSel={(s) => go('home', s)} openId={openId} />
            <PrefetchNow state={prefetch} progress={prefetchProgress} />
          </section>
          <section className={styles.dashList} aria-label="플랜 목록">
            <PlanList
              plans={plans}
              sel={route.sel}
              openId={openId}
              onToggle={(id) => setOpenId((cur) => (cur === id ? null : id))}
              onOpen={(id) => openPlan(id)}
            />
          </section>
          <section className={styles.dashHistory} aria-label="히스토리">
            <HistoryGraph years={route.sel.kind === 'year' ? [route.sel.year] : [...YEARS]} rows={visible} />
          </section>
        </div>
      </>
    );
  };

  return (
    <SettingsContext.Provider value={settings}>
    <ErrorBoundary>
      {/* 화면 틀: 공유 파일 shell.css(WebApp Common GUI, 고치지 않음). Plans 계열은 레일 · 패널을 오른쪽에(data-side="right") */}
      <div className="cg-shell" data-side="right" data-panel={panelOpen ? 'open' : undefined} data-drawer={drawerOpen ? 'open' : undefined}>
        <RightSidebar
          panelOpen={panelOpen}
          plans={user ? plans : null}
          currentPlanId={route.page === 'plan' ? route.planId : null}
          userInitial={user ? (user.displayName || user.email || '?').slice(0, 1).toUpperCase() : null}
          page={route.page === 'login' || route.page === 'about' || route.page === 'settings' ? route.page : null}
          onTogglePanel={() => setPanel(!panelOpen)}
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
        />
        <div className={`cg-column ${styles.column}`}>
          <HeaderBar
            title={(route.page === 'share' ? sharedTitle : currentPlan?.title) || 'Plans'}
            onMenu={axis === 'mobile' ? () => setDrawerOpen((v) => !v) : undefined}
            theme={settings.theme}
            onTheme={(theme) => setSettings((s) => ({ ...s, theme }))}
            screenSettings={route.page === 'plan' && route.planId !== 'new' ? (
              <>
                <PlanScreenSettings settings={settings} onChange={patchSettings} />
                {currentPlan && <PlanOffline plan={currentPlan} />}
              </>
            ) : undefined}
            onSettingsPage={() => {
              closeOverlays();
              go('settings');
            }}
            onEdit={currentPlan ? () => setEditMode((v) => !v) : undefined}
            editActive={editMode}
            shareLink={currentPlan && user ? { uid: user.uid, plan: currentPlan, shares: shares.filter((x) => x.planId === currentPlan.id) } : undefined}
            onHome={route.page === 'plan' ? () => {
              closeOverlays();
              go('home');
            } : undefined}
            mapPin={onHomeDash && stacked ? { on: settings.mapPinned, onToggle: toggleMapPin } : undefined}
          />
          <main ref={mainRef} className={`cg-main ${styles.main}`}>
            <div ref={contentRef} className={`cg-content ${styles.content}`}>
              <ErrorBoundary>{body()}</ErrorBoundary>
            </div>
          </main>
        </div>
      </div>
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
    </SettingsContext.Provider>
  );
}

/** 한 화면의 지도(왼쪽 위): 국외는 실제 지도 위에 점과 이동 경로, 서울은 자치구, 나머지는 시도별 일정 수. */
function MapTab({ sel, rows, onSel, openId }: { sel: ViewSel; rows: EntryRow[]; onSel: (s: ViewSel) => void; openId: string | null }) {
  // 펼친 플랜이 들른 구역(시도 · 서울 자치구)은 굵은 테두리로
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
