import { useEffect, useState } from 'react';
import { isJapanRegion } from '../constants/regions';
import { addDays, hasPoint, planRange, todayStr, type Plan } from '../types/plan';
import { connectGeoPrefetch, geoStore } from './geo';
import { detectPC, type GeoConnection, type GeoWant, type PrefetchMode } from './geo-store';
import { connectTransitPrefetch, transitCountryAt, transitStore } from './transit';
import type { TransitWant } from './transit-store';

/**
 * 지도 미리 받기(WebApp Common GUI 「지도」 「미리 받기」): 앞으로 쓸 지도 자료를 받기 모듈(geo.ts의 geoStore)에 알리고,
 * 화면(지금 받기 · 저장한 지도 자료 · 한 번 묻기)이 받기 상태를 읽는다. 받을지 말지는 받기 모듈이 기기 · 연결 · 설정으로 정한다.
 */

/** 받기 모듈의 소식(saved · start · progress · end · removed · cleared)과 이 파일의 소식(want · mode) */
export interface GeoEvent {
  type: string;
  done?: number;
  total?: number;
  [key: string]: unknown;
}
const events = new EventTarget();
const emit = (e: GeoEvent) => events.dispatchEvent(new CustomEvent<GeoEvent>('change', { detail: e }));
/** 소식 듣기. 돌려주는 함수로 그만 듣는다 */
export function onGeoEvent(f: (e: GeoEvent) => void) {
  const h = (ev: Event) => f((ev as CustomEvent<GeoEvent>).detail);
  events.addEventListener('change', h);
  return () => events.removeEventListener('change', h);
}

/** 설정 「지도 미리 받기」의 지금 값(App이 setPrefetchMode로 알림). 받기 모듈(geo · transit)이 받을 때마다 묻는다 */
let mode: PrefetchMode = null;
connectGeoPrefetch({ getMode: () => mode, onChange: (e) => emit({ ...e, source: 'geo' }) });
connectTransitPrefetch({ getMode: () => mode, onChange: (e) => emit({ ...e, source: 'transit' }) });

/** 미리 받을 플랜: 오늘부터 30일 안에 일정이 있는 플랜(진행 중 포함, 끝난 플랜은 빼고). 사용자 결정 2026-12-19 */
export const PREFETCH_DAYS = 30;
/** 큰길 칸을 받을 범위: 나라마다 일정 좌표를 감싼 상자에서 사방 0.2°(WebApp 「지도 받기」의 묶음 범위) */
export const ROAD_MARGIN_DEG = 0.2;

/**
 * 플랜 하나에 필요한 지도 자료: 세계지도(이웃 나라 땅), 일정이 든 나라(한국 · 일본)의 광역 경계와 들른 광역의 기초 경계,
 * 나라마다 일정 범위(+0.2°)의 큰길 칸. 큰길 자료는 한국 · 일본만 있어 다른 나라 좌표로는 칸을 묻지 않는다.
 */
export function planGeoWants(plan: Plan): GeoWant[] {
  const parents = { kr: new Set<string>(), jp: new Set<string>() };
  const boxes: Partial<Record<'kr' | 'jp', [number, number, number, number]>> = {};
  for (const e of plan.entries) {
    const cc = isJapanRegion(e.regionCode) ? 'jp' : e.scope === 'domestic' && e.regionCode ? 'kr' : null;
    if (!cc) continue;
    parents[cc].add(e.regionCode!);
    if (!hasPoint(e)) continue;
    const b = boxes[cc];
    boxes[cc] = b ? [Math.min(b[0], e.lng), Math.min(b[1], e.lat), Math.max(b[2], e.lng), Math.max(b[3], e.lat)] : [e.lng, e.lat, e.lng, e.lat];
  }
  const m = ROAD_MARGIN_DEG;
  const wants: GeoWant[] = [{ world: true }];
  for (const cc of ['kr', 'jp'] as const) {
    if (parents[cc].size) wants.push({ country: cc, levels: [1, 2], parents: [...parents[cc]].sort() });
    const b = boxes[cc];
    if (b) wants.push({ roads: [b[0] - m, b[1] - m, b[2] + m, b[3] + m] });
  }
  return wants;
}

/** 플랜 하나에 필요한 교통 자료(전 세계 공항 + 해당 국가 핵심 철도/지하철/버스/항공 + 한국 일정 도시 정류장) */
export function planTransitWants(plan: Plan): TransitWant[] {
  const countries = new Set<'kr' | 'jp' | 'tw' | 'th'>();
  for (const e of plan.entries) {
    if (isJapanRegion(e.regionCode)) {
      countries.add('jp');
    } else if (e.scope === 'domestic' && e.regionCode) {
      countries.add('kr');
    } else if (hasPoint(e)) {
      const cc = transitCountryAt([e.lat, e.lng]);
      if (cc) countries.add(cc);
    }
  }
  const wants: TransitWant[] = [{ global: true }];
  for (const cc of [...countries].sort()) {
    wants.push({ country: cc, categories: ['air', 'rail', 'subway', 'bus', 'parking'] });
  }
  return wants;
}

/** 미리 받을 것: 앞으로 30일 안에 일정이 있는 플랜들의 지도 자료(같은 파일은 받기 모듈이 한 번만 센다) */
export function prefetchWants(plans: Plan[], today = todayStr()): GeoWant[] {
  const until = addDays(today, PREFETCH_DAYS);
  const soon = plans.filter((p) => {
    const r = planRange(p);
    return !!r && r.end >= today && r.start <= until;
  });
  return soon.length ? soon.flatMap(planGeoWants) : [];
}

export function prefetchTransitWants(plans: Plan[], today = todayStr()): TransitWant[] {
  const until = addDays(today, PREFETCH_DAYS);
  const soon = plans.filter((p) => {
    const r = planRange(p);
    return !!r && r.end >= today && r.start <= until;
  });
  const targets = soon.length ? soon : plans.slice(0, 5);
  return targets.length ? targets.flatMap(planTransitWants) : [{ global: true }, { country: 'kr', categories: ['air', 'rail', 'subway', 'bus', 'parking'] }];
}

let wants: GeoWant[] = [];
let wantsKey = '[]';
let tWants: TransitWant[] = [];
let tWantsKey = '[]';
/** 플랜이 바뀔 때마다 미리 받을 지도 · 교통 자료를 다시 알린다(같으면 그대로). 받기 모듈이 한가할 때 정책대로 받는다 */
export function setPrefetchPlans(plans: Plan[]) {
  const next = prefetchWants(plans);
  const key = JSON.stringify(next);
  const nextT = prefetchTransitWants(plans);
  const keyT = JSON.stringify(nextT);
  let changed = false;
  if (key !== wantsKey) {
    wants = next;
    wantsKey = key;
    geoStore().want(wants);
    changed = true;
  }
  if (keyT !== tWantsKey) {
    tWants = nextT;
    tWantsKey = keyT;
    transitStore().want(tWants);
    changed = true;
  }
  if (changed) emit({ type: 'want' });
}

/** 설정 「지도 미리 받기」가 바뀌면 geo · transit 받기 모듈이 다시 따져(한가할 때) 받거나 멈춘다 */
export function setPrefetchMode(next: PrefetchMode) {
  if (next === mode) return;
  mode = next;
  if (wants.length) geoStore().want(wants);
  if (tWants.length) transitStore().want(tWants);
  emit({ type: 'mode' });
}

export type PrefetchState = Awaited<ReturnType<ReturnType<typeof geoStore>['prefetchState']>>;

const connection = () => (navigator as Navigator & { connection?: GeoConnection & EventTarget }).connection;

/** 연결 종류를 아는 기기(Android Chrome의 Wi-Fi · 모바일 데이터 등)인지 */
export function knowsConnection() {
  const t = connection()?.type;
  return typeof t === 'string' && t !== 'unknown' && t !== 'other';
}

/**
 * 설정 「지도 미리 받기」에 보일 값: 정한 값, 정하지 않았으면 PC · 연결 종류를 아는 기기는 「Wi-Fi에서만」,
 * 연결 종류를 모르는 휴대폰은 「정하지 않음」(null)
 */
export function shownPrefetchMode(mode: 'wifi' | 'always' | 'never' | null) {
  return mode ?? (detectPC() || knowsConnection() ? 'wifi' : null);
}

/** 정책(받기 모듈의 reason)을 한 줄로 */
export const POLICY_TEXT: Record<string, string> = {
  wifi: '지금 Wi-Fi(또는 유선)라 저절로 받습니다.',
  pc: 'PC라 저절로 받습니다.',
  always: '모바일 데이터에서도 저절로 받습니다.',
  metered: '지금 모바일 데이터라 저절로 받지 않습니다.',
  never: '저절로 받지 않습니다.',
  'save-data': '데이터 절약 모드라 저절로 받지 않습니다.',
  offline: '지금 통신이 없습니다.',
  'unknown-wifi': '이 기기는 Wi-Fi인지 알 수 없어 저절로 받지 않습니다.',
  unknown: '이 기기는 연결 종류를 알 수 없어, 정하기 전에는 저절로 받지 않습니다.',
};

/** 크기를 KB · MB로(받을 양은 gzip 크기) */
export function fmtBytes(n: number) {
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))}KB`;
  return `${(n / 1024 / 1024).toFixed(1)}MB`;
}

/**
 * 받기 상태: 정책 · 받을 것(파일 수 · 크기) · 받는 중인지 · 「지금 받기」로 받는 중인지, 그리고 진행(받은 수 / 전체).
 * 받기 모듈의 소식 · 연결 변화 때 다시 읽는다(잦으면 0.3초에 한 번).
 */
export function usePrefetch(active = true) {
  const [state, setState] = useState<PrefetchState | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  useEffect(() => {
    if (!active) return;
    let alive = true;
    let timer = 0;
    let busy = false;
    let again = false;
    const refresh = () => {
      if (busy) {
        again = true;
        return;
      }
      busy = true;
      Promise.all([
        geoStore().prefetchState().catch(() => null),
        transitStore().prefetchState().catch(() => null),
      ])
        .then(([gs, ts]) => {
          if (!alive) return;
          if (!gs && !ts) {
            setState(null);
            return;
          }
          const base = gs ?? (ts as unknown as PrefetchState);
          const merged: PrefetchState = {
            ...base,
            running: Boolean(gs?.running || ts?.running),
            forced: Boolean(gs?.forced || ts?.forced),
            offer: Boolean(gs?.offer || ts?.offer),
            progress: {
              done: (gs?.progress.done ?? 0) + (ts?.progress.done ?? 0),
              total: (gs?.progress.total ?? 0) + (ts?.progress.total ?? 0),
              bytes: (gs?.progress.bytes ?? 0) + (ts?.progress.bytes ?? 0),
              errors: [...(gs?.progress.errors ?? []), ...(ts?.progress.errors ?? [])],
            },
            pending: {
              files: (gs?.pending.files ?? 0) + (ts?.pending.files ?? 0),
              bytes: (gs?.pending.bytes ?? 0) + (ts?.pending.bytes ?? 0),
              gz: (gs?.pending.gz ?? 0) + (ts?.pending.gz ?? 0),
            },
          };
          setState(merged);
        })
        .finally(() => {
          busy = false;
          if (again && alive) {
            again = false;
            later();
          }
        });
    };
    const later = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(refresh, 300);
    };
    refresh();
    const prog = { geo: { done: 0, total: 0 }, transit: { done: 0, total: 0 } };
    const syncProg = () => {
      const done = prog.geo.done + prog.transit.done;
      const total = prog.geo.total + prog.transit.total;
      setProgress(total > 0 ? { done, total } : null);
    };
    const off = onGeoEvent((e) => {
      const src = e.source === 'transit' ? 'transit' : 'geo';
      if (e.type === 'start') {
        prog[src] = { done: 0, total: e.total ?? 0 };
        syncProg();
      } else if (e.type === 'progress') {
        prog[src] = { done: e.done ?? 0, total: e.total ?? 0 };
        syncProg();
      } else if (e.type === 'end') {
        prog[src] = { done: 0, total: 0 };
        syncProg();
      }
      later();
    });
    const conn = connection();
    window.addEventListener('online', later);
    window.addEventListener('offline', later);
    conn?.addEventListener?.('change', later);
    return () => {
      alive = false;
      window.clearTimeout(timer);
      off();
      window.removeEventListener('online', later);
      window.removeEventListener('offline', later);
      conn?.removeEventListener?.('change', later);
    };
  }, [active]);
  return { state, progress };
}

/** 「지금 받기」: 지도(geo) + 교통(transit) 자료를 연결 종류와 상관없이 바로 받기 */
export const downloadNow = () =>
  Promise.all([
    geoStore().downloadNow().catch(() => null),
    transitStore().downloadNow().catch(() => null),
  ]);
/** 받기 멈추기(받던 파일은 저장하지 않는다) */
export const stopDownload = () => {
  geoStore().stop();
  transitStore().stop();
};

/** 연결 종류를 모르는 휴대폰에 한 번 물었는지(답하지 않고 닫았을 때 다시 묻지 않으려고) */
const ASKED_KEY = 'plans_map_prefetch_asked';
export const prefetchAsked = () => {
  try {
    return localStorage.getItem(ASKED_KEY) === '1';
  } catch {
    return false;
  }
};
export const markPrefetchAsked = () => {
  try {
    localStorage.setItem(ASKED_KEY, '1');
  } catch {
    // 저장하지 못해도 이번 화면에서는 다시 묻지 않는다(부르는 쪽이 닫음)
  }
};
