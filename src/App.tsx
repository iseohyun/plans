import { useEffect, useMemo, useState } from 'react';
import { HeaderBar, type TabId } from './components/HeaderBar';
import { RightSidebar, type PanelView, type SidePage } from './components/RightSidebar';
import { ErrorBoundary } from './components/ErrorBoundary';
import { RegionMap } from './components/RegionMap';
import { OverseasMap } from './components/OverseasMap';
import { HistoryGraph } from './components/HistoryGraph';
import { TripList } from './components/TripList';
import { LoginPage } from './components/LoginPage';
import { AboutPage } from './components/AboutPage';
import { useAuthUser, useTrips } from './services/hooks';
import { applyTheme, loadSettings, saveSettings, type Settings } from './services/settings';
import {
  DATE_MENU, LOCATION_MENU, SEOUL_CODE, YEARS, matchesSel, parseSel, selId, selLabel, type MenuNode, type ViewSel,
} from './constants/views';
import page from './components/Page.module.css';
import styles from './App.module.css';

type PageId = TabId | SidePage;
const PAGES: PageId[] = ['map', 'history', 'list', 'login', 'about'];

/** 주소: #화면/보기 (예: #map/seoul, #history/2026) */
function readHash(): { page: PageId; sel: ViewSel } {
  const [p, s] = location.hash.replace(/^#/, '').split('/');
  return { page: (PAGES.includes(p as PageId) ? p : 'map') as PageId, sel: parseSel(s) };
}

export default function App() {
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const [route, setRoute] = useState(readHash);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const { user, ready } = useAuthUser();
  const { trips, error, loading } = useTrips(user?.uid ?? null);

  useEffect(() => applyTheme(settings.theme), [settings.theme]);
  useEffect(() => saveSettings(settings), [settings]);
  useEffect(() => {
    const onHash = () => setRoute(readHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setDrawerOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const go = (p: PageId, sel: ViewSel = route.sel) => {
    const hash = `#${p}${sel.kind === 'all' ? '' : `/${selId(sel)}`}`;
    if (location.hash !== hash) location.hash = hash;
    else setRoute({ page: p, sel });
  };

  const visible = useMemo(() => trips.filter((t) => matchesSel(t, route.sel)), [trips, route.sel]);

  // 사이드바 메뉴마다 일정 수 (로그인 전에는 숨김)
  const counts = useMemo(() => {
    if (!user) return null;
    const out: Record<string, number> = { all: trips.length };
    const walk = (nodes: MenuNode[]) =>
      nodes.forEach((n) => {
        out[n.id] = trips.filter((t) => matchesSel(t, n.sel)).length;
        if (n.children) walk(n.children);
      });
    walk(LOCATION_MENU);
    walk(DATE_MENU);
    return out;
  }, [user, trips]);

  const isTab = route.page === 'map' || route.page === 'history' || route.page === 'list';

  const openPanel = (view: PanelView) => {
    setSettings((s) => ({ ...s, panelView: view, panelOpen: s.panelOpen && s.panelView === view ? false : true }));
  };
  const toggleMenu = () => {
    if (window.matchMedia('(max-width: 960px)').matches) setDrawerOpen((v) => !v);
    else setSettings((s) => ({ ...s, panelOpen: !s.panelOpen }));
  };

  return (
    <ErrorBoundary>
      <div className={styles.shell}>
        <div className={styles.column}>
          <HeaderBar
            title="Plans"
            tab={isTab ? (route.page as TabId) : null}
            onTab={(t) => go(t)}
            onMenu={toggleMenu}
            theme={settings.theme}
            onTheme={(theme) => setSettings((s) => ({ ...s, theme }))}
          />
          <main className={styles.main}>
            <div className={styles.content}>
              <ErrorBoundary>
                {route.page === 'login' ? (
                  <LoginPage user={user} onDone={() => go('map')} />
                ) : route.page === 'about' ? (
                  <AboutPage />
                ) : !ready ? (
                  <p className={page.muted}>불러오는 중…</p>
                ) : !user ? (
                  <div className={page.gate}>
                    <h2>로그인이 필요합니다</h2>
                    <p>일정과 위치는 로그인한 본인에게만 보입니다.</p>
                    <button className={page.btnPrimary} onClick={() => go('login')}>로그인</button>
                  </div>
                ) : (
                  <>
                    <div className={styles.viewHead}>
                      <h2>{selLabel(route.sel)}</h2>
                      <span className={page.muted}>{loading ? '불러오는 중…' : `일정 ${visible.length}건`}</span>
                    </div>
                    {error && <p className={page.error}>일정을 읽지 못했습니다: {error}</p>}
                    {route.page === 'map' && <MapTab sel={route.sel} trips={visible} onSel={(s) => go('map', s)} />}
                    {route.page === 'history' && (
                      <HistoryGraph years={route.sel.kind === 'year' ? [route.sel.year] : [...YEARS]} trips={visible} />
                    )}
                    {route.page === 'list' && <TripList uid={user.uid} trips={visible} />}
                  </>
                )}
              </ErrorBoundary>
            </div>
          </main>
        </div>
        <RightSidebar
          panelOpen={settings.panelOpen}
          panelView={settings.panelView}
          drawerOpen={drawerOpen}
          sel={route.sel}
          counts={counts}
          userInitial={user ? (user.displayName || user.email || '?').slice(0, 1).toUpperCase() : null}
          page={isTab ? null : (route.page as SidePage)}
          onPanel={openPanel}
          onClosePanel={() => setSettings((s) => ({ ...s, panelOpen: false }))}
          onCloseDrawer={() => setDrawerOpen(false)}
          onSelect={(sel) => {
            setDrawerOpen(false);
            go(isTab ? route.page : 'map', sel);
          }}
          onPage={(p) => {
            setDrawerOpen(false);
            go(p);
          }}
        />
      </div>
    </ErrorBoundary>
  );
}

function MapTab({ sel, trips, onSel }: { sel: ViewSel; trips: import('./types/trip').Trip[]; onSel: (s: ViewSel) => void }) {
  if (sel.kind === 'loc' && sel.key === 'overseas') return <OverseasMap trips={trips} />;
  if (sel.kind === 'loc' && sel.key === 'seoul') {
    const counts: Record<string, number> = {};
    for (const t of trips) if (t.sigunguCode) counts[t.sigunguCode] = (counts[t.sigunguCode] ?? 0) + 1;
    return <RegionMap geoUrl="/geo/seoul-gu-geo.json" counts={counts} />;
  }
  const counts: Record<string, number> = {};
  for (const t of trips) if (t.scope === 'domestic' && t.regionCode) counts[t.regionCode] = (counts[t.regionCode] ?? 0) + 1;
  const overseas = trips.filter((t) => t.scope === 'overseas').length;
  return (
    <>
      <RegionMap
        geoUrl="/geo/skorea-provinces-geo.json"
        counts={counts}
        onPick={(code) => code === SEOUL_CODE && onSel({ kind: 'loc', key: 'seoul' })}
      />
      {overseas > 0 && (
        <p className={page.muted}>
          국외 일정 {overseas}건은 <button className={page.btn} onClick={() => onSel({ kind: 'loc', key: 'overseas' })}>국외</button> 보기에서 지도로 봅니다.
        </p>
      )}
    </>
  );
}
