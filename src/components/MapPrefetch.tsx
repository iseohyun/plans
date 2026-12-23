import { useCallback, useEffect, useState } from 'react';
import type { Plan } from '../types/plan';
import { GEO_BASE, geoStore } from '../services/geo';
import { CACHE_NAME as GEO_CACHE_NAME } from '../services/geo-store';
import { TRANSIT_BASE, transitStore } from '../services/transit';
import { CACHE_NAME as TRANSIT_CACHE_NAME } from '../services/transit-store';
import { OFFLINE_ERROR_TEXT, downloadPlan, stopOffline, useOffline } from '../services/offline';
import { showToast } from '../services/toast';
import { MAP_PREFETCH_OPTIONS, type MapPrefetch } from '../services/settings';
import {
  POLICY_TEXT, downloadNow, fmtBytes, onGeoEvent, shownPrefetchMode, stopDownload, type PrefetchState,
} from '../services/mapPrefetch';
import { BottomSheet } from './BottomSheet';
import { Icon } from './Icon';
import { Seg } from './SettingsParts';
import styles from './MapPrefetch.module.css';

type Progress = { done: number; total: number } | null;

function prefetchPromptText(reason: string, gz: number) {
  const sizeTxt = fmtBytes(gz);
  if (reason === 'metered') return `모바일 데이터 연결 중입니다. 지도 · 교통 자료(약 ${sizeTxt})를 다운받을까요?`;
  if (reason === 'unknown-wifi' || reason === 'unknown') return `Wi-Fi 연결을 확인할 수 없습니다. 지도 · 교통 자료(약 ${sizeTxt})를 다운받을까요?`;
  if (reason === 'save-data') return `데이터 절약 모드입니다. 지도 · 교통 자료(약 ${sizeTxt})를 다운받을까요?`;
  return `지도 · 교통 자료(약 ${sizeTxt})를 다운받을까요?`;
}

/**
 * 지도 아래 다운로드 진행률(Wi-Fi 자동 · 수동) · 확인 묻기(그 외 연결) 표준 바(WebApp Common GUI 「지도」 「미리 받기」).
 */
export function PrefetchNow({ state, progress, always = false }: { state: PrefetchState | null; progress: Progress; always?: boolean }) {
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (state?.auto) setDismissed(false);
  }, [state?.auto, state?.reason]);

  if (!state) return null;
  if (state.running) {
    const p = progress && progress.total > 0 ? progress : { done: state.progress.done, total: state.progress.total };
    const total = Math.max(1, p.total || state.pending.files || 1);
    const done = Math.min(total, p.done);
    const pct = Math.min(100, Math.round((done / total) * 100));
    return (
      <div className={styles.bar} role="status" aria-live="polite" data-state="downloading">
        <span className={styles.meter} aria-hidden="true"><i style={{ width: `${pct}%` }} /></span>
        <span className={styles.count}>지도 · 교통 자료 받는 중 {done} / {total} ({pct}%)</span>
        <button type="button" className={styles.stop} onClick={stopDownload}>멈추기</button>
      </div>
    );
  }
  if (state.pending.files === 0 || (!state.offer && !always)) return null;
  if (!always && dismissed) return null;
  return (
    <div className={styles.bar} role="status" aria-live="polite" data-state="prompt">
      <span className={styles.askText} title={POLICY_TEXT[state.reason] ?? ''}>
        {prefetchPromptText(state.reason, state.pending.gz)}
      </span>
      <span className={styles.barActions}>
        <button type="button" className={styles.accept} onClick={() => void downloadNow()}>
          <Icon name="install" /> 받기
        </button>
        {!always && (
          <button type="button" className={styles.stop} onClick={() => setDismissed(true)}>
            나중에
          </button>
        )}
      </span>
    </div>
  );
}

/** 연결 종류를 모르는 휴대폰에 한 번 묻기 */
export function PrefetchAsk({ pendingGz, onAnswer, onClose }: { pendingGz: number; onAnswer: (mode: Exclude<MapPrefetch, null>) => void; onClose: () => void }) {
  return (
    <BottomSheet
      labelledBy="prefetch-ask-title"
      onClose={onClose}
      startFull
      head={
        <div className={styles.head}>
          <span className={styles.kindIcon}><Icon name="install" /></span>
          <h3 id="prefetch-ask-title" className={styles.title}>지도 미리 받기</h3>
          <button type="button" className={styles.iconBtn} onClick={onClose} title="닫기" aria-label="지도 미리 받기 닫기">
            <Icon name="x" />
          </button>
        </div>
      }
    >
      <p className={styles.text}>
        다가오는 여행의 지도 자료(경계 · 큰길, 약 {fmtBytes(pendingGz)})를 미리 받아 두면 통신이 약한 곳에서도 지도가 바로 보입니다.
        이 기기는 Wi-Fi인지 모바일 데이터인지 알 수 없어 한 번 여쭙니다.
      </p>
      <div className={styles.choices}>
        {MAP_PREFETCH_OPTIONS.map((o) => (
          <button key={o.id} type="button" className={o.id === 'wifi' ? styles.choiceMain : styles.choice} onClick={() => onAnswer(o.id)}>
            {o.label}
          </button>
        ))}
      </div>
      <p className={styles.note}>
        「Wi-Fi에서만」을 고르면 이 기기에서는 Wi-Fi인지 알 수 없으므로, 받을 것이 있을 때 지도 아래에 「지금 받기」를 보입니다. 설정에서 바꿀 수 있습니다.
      </p>
    </BottomSheet>
  );
}

/** 설정 「지도 미리 받기」: Wi-Fi에서만 · 항상 · 미리 받지 않음 */
export function PrefetchModeSetting({ value, onChange, state }: { value: MapPrefetch; onChange: (v: Exclude<MapPrefetch, null>) => void; state: PrefetchState | null }) {
  const shown = shownPrefetchMode(value);
  return (
    <>
      <Seg label="지도 미리 받기" value={shown ?? ('' as Exclude<MapPrefetch, null>)} options={MAP_PREFETCH_OPTIONS} onChange={onChange} />
      <p className={styles.note}>
        {shown === null && '정하지 않음. '}
        {state ? POLICY_TEXT[state.reason] ?? '' : ''}
      </p>
    </>
  );
}

const COUNTRY_LABELS: Record<string, string> = { kr: '한국', jp: '일본', tw: '대만', th: '태국', cn: '중국', world: '세계지도' };
const COUNTRY_ORDER = ['kr', 'jp', 'tw', 'th', 'cn', 'world'];
const regionNames = (() => {
  try {
    return new Intl.DisplayNames(['ko'], { type: 'region' });
  } catch {
    return null;
  }
})();

function countryLabel(cc: string) {
  if (COUNTRY_LABELS[cc]) return COUNTRY_LABELS[cc];
  if (/^[a-z]{2}$/.test(cc)) return regionNames?.of(cc.toUpperCase()) ?? cc.toUpperCase();
  return cc.toUpperCase();
}

interface WorldFeatLite {
  properties?: { code?: string; bbox?: number[] };
  geometry?: { type?: string; coordinates?: unknown };
}

function inRing(x: number, y: number, ring: number[][]) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function hitWorldFeature(f: WorldFeatLite, x: number, y: number) {
  const b = f.properties?.bbox;
  if (b && (x < b[0] || x > b[2] || y < b[1] || y > b[3])) return false;
  const g = f.geometry;
  if (!g?.coordinates) return false;
  const polys = (g.type === 'Polygon' ? [g.coordinates] : g.coordinates) as number[][][][];
  return polys.some((p) => inRing(x, y, p[0]) && !p.slice(1).some((h) => inRing(x, y, h)));
}

async function buildRoadCountryResolver(c: Cache, catalog: Record<string, unknown> | null) {
  const cellToCc = new Map<string, string>();
  let roadCountrySet: Set<string> | null = null;
  const rmHit = await c.match(`${GEO_BASE}roads/manifest.json`);
  if (rmHit) {
    try {
      const rm = (await rmHit.json()) as {
        countries?: Array<string | { country?: string }>;
        files?: Array<{ cell?: string; cc?: string }>;
      };
      if (Array.isArray(rm.countries)) {
        roadCountrySet = new Set(
          rm.countries.map((item) => (typeof item === 'string' ? item : item?.country ?? '')).filter(Boolean),
        );
      }
      for (const f of rm.files ?? []) {
        if (f?.cell && f.cc) cellToCc.set(f.cell, f.cc);
      }
    } catch {
      // ignore
    }
  }
  const catRoadCcs = (catalog?.roads as { countries?: string[] } | undefined)?.countries;
  if (!roadCountrySet && Array.isArray(catRoadCcs)) {
    roadCountrySet = new Set(catRoadCcs);
  }

  let worldFeatures: WorldFeatLite[] | null = null;
  for (const wp of ['world/countries.json', 'world/countries-lite.json']) {
    const wh = await c.match(`${GEO_BASE}${wp}`);
    if (wh) {
      try {
        const wd = (await wh.json()) as { features?: WorldFeatLite[] };
        if (Array.isArray(wd?.features) && wd.features.length) {
          worldFeatures = wd.features;
          break;
        }
      } catch {
        // ignore
      }
    }
  }
  const roadFeatures = worldFeatures
    ? roadCountrySet && roadCountrySet.size
      ? worldFeatures.filter((f) => f.properties?.code && roadCountrySet!.has(f.properties.code))
      : worldFeatures
    : null;

  const fallbackRoadCountry = (cell: string): string => {
    const [lat, lng] = cell.split('_').map(Number);
    if (
      (lat >= 34 && lat <= 38 && lng >= 125 && lng <= 128) ||
      (lat === 33 && lng >= 126 && lng <= 127) ||
      (lat >= 35 && lat <= 37 && lng === 129) ||
      (lat === 37 && lng === 130)
    ) return 'kr';
    if ((lat >= 24 && lat <= 45 && lng >= 129 && lng <= 146) || (lat >= 24 && lat <= 28 && lng >= 123 && lng <= 128)) return 'jp';
    if (lat >= 22 && lat <= 25 && lng >= 120 && lng <= 122) return 'tw';
    if (lat >= 42 && lat <= 51 && lng >= -5 && lng <= 8) return 'fr';
    if (lat >= 35 && lat <= 41 && lng >= 19 && lng <= 28) return 'gr';
    if (lat >= 47 && lat <= 55 && lng >= 6 && lng <= 15) return 'de';
    if (lat >= 36 && lat <= 47 && lng >= 6 && lng <= 18) return 'it';
    if (lat >= 36 && lat <= 43 && lng >= -9 && lng <= 3) return 'es';
    if (lat >= 50 && lat <= 60 && lng >= -8 && lng <= 2) return 'gb';
    if (lat >= 25 && lat <= 49 && lng >= -125 && lng <= -66) return 'us';
    if (lat >= -44 && lat <= -10 && lng >= 112 && lng <= 154) return 'au';
    if (lat >= 18 && lat <= 53 && lng >= 73 && lng <= 135) return 'cn';
    return 'world';
  };

  return function resolveRoadCountry(cell: string): string {
    const known = cellToCc.get(cell);
    if (known) return known;
    if (roadFeatures?.length) {
      const [lat, lng] = cell.split('_').map(Number);
      const votes = new Map<string, number>();
      for (let dy = 0.1; dy <= 0.9; dy += 0.2) {
        for (let dx = 0.1; dx <= 0.9; dx += 0.2) {
          const x = lng + dx;
          const y = lat + dy;
          for (const f of roadFeatures) {
            if (hitWorldFeature(f, x, y)) {
              const cc = f.properties!.code!;
              votes.set(cc, (votes.get(cc) ?? 0) + 1);
              break;
            }
          }
        }
      }
      if (votes.size) {
        const best = [...votes.entries()].sort((a, b) => b[1] - a[1])[0][0];
        cellToCc.set(cell, best);
        return best;
      }
      const cx = lng + 0.5;
      const cy = lat + 0.5;
      const nearest = (pad: number) => {
        let best: string | null = null;
        let bestD = Infinity;
        for (const f of roadFeatures) {
          const b = f.properties?.bbox;
          if (pad !== Infinity && b && (cx < b[0] - pad || cx > b[2] + pad || cy < b[1] - pad || cy > b[3] + pad)) continue;
          const g = f.geometry;
          if (!g?.coordinates) continue;
          const polys = (g.type === 'Polygon' ? [g.coordinates] : g.coordinates) as number[][][][];
          for (const p of polys) {
            for (const pt of p[0]) {
              const d = (pt[0] - cx) * (pt[0] - cx) + (pt[1] - cy) * (pt[1] - cy);
              if (d < bestD) {
                bestD = d;
                best = f.properties!.code!;
              }
            }
          }
        }
        return best;
      };
      const near = nearest(4) ?? nearest(Infinity);
      if (near) {
        cellToCc.set(cell, near);
        return near;
      }
    }
    return fallbackRoadCountry(cell);
  };
}

function classifyGeoUrl(url: string, resolveRoadCountry: (cell: string) => string): { country: string; kind: 'admin' | 'roads' } | null {
  const rel = url.startsWith(GEO_BASE)
    ? url.slice(GEO_BASE.length).replace(/\?.*$/, '')
    : url.replace(/^https?:\/\/[^/]+\//, '').replace(/^geo\//, '').replace(/\?.*$/, '');
  if (rel === 'catalog.json' || /(?:^|\/)manifest\.json$/.test(rel) || /(?:^|\/)roads\/index\.json$/.test(rel)) return null;
  const mCountries = rel.match(/(?:^|\/)(?:countries|admin)\/([a-z]{2})\//);
  if (mCountries) return { country: mCountries[1], kind: 'admin' };
  const mRootCc = rel.match(/^([a-z]{2})\//);
  if (mRootCc) return { country: mRootCc[1], kind: 'admin' };
  const mRoad = rel.match(/(?:^|\/)roads\/(-?\d+_-?\d+)\.json$/);
  if (mRoad) return { country: resolveRoadCountry(mRoad[1]), kind: 'roads' };
  if (/(?:^|\/)world\//.test(rel)) return { country: 'world', kind: 'admin' };
  return null;
}

function classifyTransitUrl(url: string): { country: string; kind: 'transit' } | null {
  const rel = url.startsWith(TRANSIT_BASE)
    ? url.slice(TRANSIT_BASE.length).replace(/\?.*$/, '')
    : url.replace(/^https?:\/\/[^/]+\//, '').replace(/\?.*$/, '');
  if (rel === 'catalog.json' || /(?:^|\/)manifest\.json$/.test(rel)) return null;
  if (rel.startsWith('global/')) return { country: 'world', kind: 'transit' };
  const mCountry = rel.match(/^countries\/([a-z]{2})\//);
  if (mCountry) return { country: mCountry[1], kind: 'transit' };
  return null;
}

interface GeoSlot {
  bytes: number;
  urls: string[];
  ver: string;
}

interface TransitSlot extends GeoSlot {
  ready: boolean;
  availGz: number;
  availVer: string;
}

interface CountryRow {
  cc: string;
  label: string;
  admin: GeoSlot;
  roads: GeoSlot;
  transit: TransitSlot;
}

/**
 * 설정 「저장한 지도 자료」(WebApp Common GUI map-saved-data-table 표준):
 * 나라별 행(한국 · 일본 · 대만 · 태국 · … · 세계지도) × 「행정지도」 · 「도로정보」 · 「교통정보」 3열 표.
 * 각 칸에 「용량 (버전)」과 개별 새로고침(i-refresh) · 삭제(i-trash) 또는 미리 받기(i-install) 아이콘 버튼을 둔다.
 */
export function SavedMapData({ state, progress }: { state: PrefetchState | null; progress: Progress }) {
  const [rows, setRows] = useState<CountryRow[] | null>(null);
  const [busyKey, setBusyKey] = useState('');

  const load = useCallback(async () => {
    if (typeof caches === 'undefined') {
      setRows([]);
      return;
    }
    try {
      const [c, tc] = await Promise.all([caches.open(GEO_CACHE_NAME), caches.open(TRANSIT_CACHE_NAME)]);
      const [keys, transitKeys] = await Promise.all([c.keys(), tc.keys()]);
      let catalog: Record<string, unknown> | null = null;
      const catHit = await c.match(`${GEO_BASE}catalog.json`);
      if (catHit) {
        try {
          catalog = (await catHit.json()) as Record<string, unknown>;
        } catch {
          // ignore
        }
      }
      if (!catalog) {
        catalog = (await geoStore().catalog().catch(() => null)) as Record<string, unknown> | null;
      }
      const [transitCatalog, resolveRoadCountry] = await Promise.all([
        transitStore().catalog().catch(() => null),
        buildRoadCountryResolver(c, catalog),
      ]);

      const groups = new Map<string, CountryRow>();
      const ensure = (cc: string) => {
        let g = groups.get(cc);
        if (!g) {
          g = {
            cc,
            label: countryLabel(cc),
            admin: { bytes: 0, urls: [], ver: '' },
            roads: { bytes: 0, urls: [], ver: '' },
            transit: { bytes: 0, urls: [], ver: '', ready: false, availGz: 0, availVer: '' },
          };
          groups.set(cc, g);
        }
        return g;
      };

      const countriesMap = (catalog?.countries ?? {}) as Record<string, { admin?: { ver?: string }; roads?: { ver?: string } }>;
      const worldVer = (catalog?.world as { ver?: string } | undefined)?.ver;
      const roadsVer = (catalog?.roads as { ver?: string } | undefined)?.ver;

      for (const req of keys) {
        const info = classifyGeoUrl(req.url, resolveRoadCountry);
        if (!info) continue;
        const res = await c.match(req);
        if (!res) continue;
        const bytes = Number(res.headers.get('x-geo-bytes')) || (await res.clone().arrayBuffer()).byteLength;
        const hash = res.headers.get('x-geo-hash') || '';
        const g = ensure(info.country);
        const slot = g[info.kind];
        slot.bytes += bytes;
        slot.urls.push(req.url);
        if (!slot.ver) {
          if (info.kind === 'admin' && info.country === 'world' && worldVer) slot.ver = `v${worldVer}`;
          else if (info.kind === 'admin' && countriesMap[info.country]?.admin?.ver) slot.ver = `v${countriesMap[info.country].admin!.ver}`;
          else if (info.kind === 'roads' && (countriesMap[info.country]?.roads?.ver || roadsVer)) {
            slot.ver = `v${countriesMap[info.country]?.roads?.ver || roadsVer}`;
          } else if (hash) slot.ver = `v.${hash.slice(0, 6)}`;
          else slot.ver = 'v1.0';
        }
      }

      // transit 준비 국가(한국·일본·대만·태국·전 세계 공항) 표시
      if (transitCatalog) {
        if (transitCatalog.global) {
          const wg = ensure('world');
          wg.transit.ready = true;
          wg.transit.availGz = transitCatalog.global.gz || transitCatalog.global.bytes || 0;
          wg.transit.availVer = transitCatalog.global.ver ? `v${transitCatalog.global.ver}` : `v${transitCatalog.ver || '1.0'}`;
        }
        for (const [cc, entry] of Object.entries(transitCatalog.countries ?? {})) {
          if (!entry || entry.status !== 'ready') continue;
          const g = ensure(cc);
          g.transit.ready = true;
          g.transit.availGz = entry.core?.gz || entry.gz || entry.bytes || 0;
          g.transit.availVer = entry.ver ? `v${entry.ver}` : `v${transitCatalog.ver || '1.0'}`;
        }
      }

      for (const req of transitKeys) {
        const info = classifyTransitUrl(req.url);
        if (!info) continue;
        const res = await tc.match(req);
        if (!res) continue;
        const bytes = Number(res.headers.get('x-transit-bytes')) || (await res.clone().arrayBuffer()).byteLength;
        const hash = res.headers.get('x-transit-hash') || '';
        const g = ensure(info.country);
        const slot = g.transit;
        slot.bytes += bytes;
        slot.urls.push(req.url);
        if (!slot.ver) {
          if (slot.availVer) slot.ver = slot.availVer;
          else if (transitCatalog?.ver) slot.ver = `v${transitCatalog.ver}`;
          else if (hash) slot.ver = `v.${hash.slice(0, 6)}`;
          else slot.ver = 'v1.0';
        }
      }

      const sorted = [...groups.values()].sort((a, b) => {
        const ia = COUNTRY_ORDER.indexOf(a.cc);
        const ib = COUNTRY_ORDER.indexOf(b.cc);
        return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.label.localeCompare(b.label, 'ko');
      });
      setRows(sorted);
    } catch (err) {
      console.warn('[plans] 저장한 지도 · 교통 자료 조회 실패', err);
      setRows([]);
    }
  }, []);

  useEffect(() => {
    void load();
    return onGeoEvent((e) => {
      if (e.type === 'end' || e.type === 'removed' || e.type === 'cleared' || e.type === 'saved') void load();
    });
  }, [load]);

  const refreshCell = async (key: string, label: string, kindLabel: string, urls: string[]) => {
    if (typeof caches === 'undefined' || !urls.length) return;
    setBusyKey(key);
    try {
      await geoStore().catalog({ force: true }).catch(() => null);
      const c = await caches.open(GEO_CACHE_NAME);
      let ok = 0;
      await Promise.allSettled(
        urls.map(async (u) => {
          const clean = u.replace(/\?.*$/, '');
          const prev = await c.match(u);
          const prevHash = prev?.headers.get('x-geo-hash') ?? '';
          const res = await fetch(`${clean}?t=${Date.now()}`, { cache: 'no-store' });
          if (res.ok) {
            const text = await res.text();
            const headers: Record<string, string> = {
              'content-type': 'application/json',
              'x-geo-bytes': String(new Blob([text]).size),
            };
            if (prevHash) headers['x-geo-hash'] = prevHash;
            await c.put(u, new Response(text, { headers }));
            ok++;
          }
        }),
      );
      showToast(ok ? `${label} ${kindLabel} 자료를 새로고침했습니다` : `${label} ${kindLabel} 새로고침에 실패했습니다`);
    } finally {
      setBusyKey('');
      void load();
    }
  };

  const deleteCell = async (key: string, cc: string, kind: 'admin' | 'roads', label: string, kindLabel: string, urls: string[]) => {
    if (typeof caches === 'undefined' || !urls.length) return;
    setBusyKey(key);
    try {
      const c = await caches.open(GEO_CACHE_NAME);
      await Promise.allSettled(urls.map((u) => c.delete(u)));
      // 행정지도 묶음 전체를 지웠으면 geoStore 메모리 캐시도 비워 준다
      if (kind === 'admin') await geoStore().remove(cc).catch(() => 0);
      showToast(`${label} ${kindLabel} 자료를 삭제했습니다`);
    } finally {
      setBusyKey('');
      void load();
    }
  };

  const downloadTransitCell = async (key: string, cc: string, label: string) => {
    setBusyKey(key);
    try {
      const ts = transitStore();
      if (cc === 'world') ts.want([{ global: true }]);
      else ts.want([{ country: cc, categories: ['air', 'rail', 'subway', 'bus', 'parking'] }]);
      await ts.downloadNow();
      showToast(`${label} 교통정보를 받았습니다`);
    } catch {
      showToast(`${label} 교통정보를 받지 못했습니다`);
    } finally {
      setBusyKey('');
      void load();
    }
  };

  const refreshTransitCell = async (key: string, cc: string, label: string) => {
    setBusyKey(key);
    try {
      const ts = transitStore();
      await ts.catalog({ force: true }).catch(() => null);
      await ts.remove(cc === 'world' ? 'global' : cc).catch(() => 0);
      if (cc === 'world') ts.want([{ global: true }]);
      else ts.want([{ country: cc, categories: ['air', 'rail', 'subway', 'bus', 'parking'] }]);
      await ts.downloadNow();
      showToast(`${label} 교통정보를 새로고침했습니다`);
    } catch {
      showToast(`${label} 교통정보 새로고침에 실패했습니다`);
    } finally {
      setBusyKey('');
      void load();
    }
  };

  const deleteTransitCell = async (key: string, cc: string, label: string) => {
    setBusyKey(key);
    try {
      await transitStore().remove(cc === 'world' ? 'global' : cc);
      showToast(`${label} 교통정보를 삭제했습니다`);
    } finally {
      setBusyKey('');
      void load();
    }
  };

  const renderCell = (r: CountryRow, kind: 'admin' | 'roads', kindLabel: string) => {
    const slot = r[kind];
    if (!slot.urls.length) return <span className={styles.geoEmpty}>—</span>;
    const cellKey = `${r.cc}:${kind}`;
    const disabled = busyKey === cellKey;
    return (
      <div className={styles.geoCell}>
        <span className={styles.geoMeta}>{fmtBytes(slot.bytes)} ({slot.ver})</span>
        <button
          type="button"
          className={styles.geoIconBtn}
          disabled={disabled}
          title={`${r.label} ${kindLabel} 새로고침`}
          aria-label={`${r.label} ${kindLabel} 새로고침`}
          onClick={() => void refreshCell(cellKey, r.label, kindLabel, slot.urls)}
        >
          <Icon name="refresh" size={14} />
        </button>
        <button
          type="button"
          className={styles.geoIconBtn}
          disabled={disabled}
          title={`${r.label} ${kindLabel} 삭제`}
          aria-label={`${r.label} ${kindLabel} 삭제`}
          onClick={() => void deleteCell(cellKey, r.cc, kind, r.label, kindLabel, slot.urls)}
        >
          <Icon name="trash" size={14} />
        </button>
      </div>
    );
  };

  const renderTransitCell = (r: CountryRow) => {
    const slot = r.transit;
    const cellKey = `${r.cc}:transit`;
    const disabled = busyKey === cellKey;
    if (!slot.urls.length) {
      if (!slot.ready) return <span className={styles.geoEmpty}>—</span>;
      return (
        <div className={styles.geoCell}>
          <span className={styles.geoEmpty}>{slot.availGz ? `미받음 · ${fmtBytes(slot.availGz)}` : '미받음'}</span>
          <button
            type="button"
            className={styles.geoIconBtn}
            disabled={disabled}
            title={`${r.label} 교통정보 미리 받기 (${slot.availVer || '최신'})`}
            aria-label={`${r.label} 교통정보 미리 받기`}
            onClick={() => void downloadTransitCell(cellKey, r.cc, r.label)}
          >
            <Icon name="install" size={14} />
          </button>
        </div>
      );
    }
    return (
      <div className={styles.geoCell}>
        <span className={styles.geoMeta}>{fmtBytes(slot.bytes)} ({slot.ver})</span>
        <button
          type="button"
          className={styles.geoIconBtn}
          disabled={disabled}
          title={`${r.label} 교통정보 새로고침`}
          aria-label={`${r.label} 교통정보 새로고침`}
          onClick={() => void refreshTransitCell(cellKey, r.cc, r.label)}
        >
          <Icon name="refresh" size={14} />
        </button>
        <button
          type="button"
          className={styles.geoIconBtn}
          disabled={disabled}
          title={`${r.label} 교통정보 삭제`}
          aria-label={`${r.label} 교통정보 삭제`}
          onClick={() => void deleteTransitCell(cellKey, r.cc, r.label)}
        >
          <Icon name="trash" size={14} />
        </button>
      </div>
    );
  };

  return (
    <>
      {rows === null ? (
        <p className={styles.note}>읽는 중…</p>
      ) : rows.length === 0 ? (
        <p className={styles.note}>저장한 지도 · 교통 자료가 없습니다.</p>
      ) : (
        <div className={styles.geoTableWrap}>
          <table className={styles.geoTable}>
            <thead>
              <tr>
                <th aria-label="나라" />
                <th>행정지도</th>
                <th>도로정보</th>
                <th>교통정보</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.cc}>
                  <th scope="row">{r.label}</th>
                  <td>{renderCell(r, 'admin', '행정지도')}</td>
                  <td>{renderCell(r, 'roads', '도로정보')}</td>
                  <td>{renderTransitCell(r)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <PrefetchNow state={state} progress={progress} always />
    </>
  );
}

const fmtAt = (iso: string) => {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}월 ${d.getDate()}일 ${p(d.getHours())}:${p(d.getMinutes())}`;
};

/** 플랜 화면의 현재 화면 설정 판: 「지도 받기(오프라인)」 */
export function PlanOffline({ plan }: { plan: Plan }) {
  const { status, running, busyOther } = useOffline(plan.id);
  const [error, setError] = useState('');
  const start = async () => {
    setError('');
    const r = await downloadPlan(plan);
    if (r.error && r.error !== 'stopped') {
      setError(OFFLINE_ERROR_TEXT[r.error]);
      showToast(OFFLINE_ERROR_TEXT[r.error]);
    } else if (r.status) showToast(r.status.failed ? `지도를 받았습니다(받지 못한 파일 ${r.status.failed}개)` : '이 플랜을 기기에 받았습니다');
  };
  const pct = running?.total ? Math.round((running.done / running.total) * 100) : 0;
  return (
    <div className={styles.offline}>
      <div className={styles.offlineHead}>
        <span>지도 받기(오프라인)</span>
        {running ? (
          <button type="button" className={styles.stop} onClick={stopOffline}>멈추기</button>
        ) : (
          <button type="button" className={styles.now} onClick={() => void start()} disabled={busyOther}>
            <Icon name="install" /> {busyOther ? '다른 플랜을 받는 중' : '미리 받기'}
          </button>
        )}
      </div>
      {running ? (
        <div className={styles.bar} role="status">
          <span className={styles.meter} aria-hidden="true"><i style={{ width: `${pct}%` }} /></span>
          <span className={styles.count}>{running.total ? `받는 중 ${running.done} / ${running.total}` : '받을 파일을 세는 중…'}</span>
        </div>
      ) : status ? (
        <p className={styles.note}>
          받은 때 {fmtAt(status.at)} · {fmtBytes(status.bytes)}
          {status.failed > 0 && ` · 받지 못한 파일 ${status.failed}개`}
        </p>
      ) : (
        <p className={styles.note}>화면 파일과 이 플랜의 경계 · 큰길 지도를 기기에 받아 둡니다. 거리 지도 그림은 받지 않습니다.</p>
      )}
      {error && <p className={styles.error} role="alert">{error}</p>}
    </div>
  );
}
