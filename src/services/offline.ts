import { useEffect, useState } from 'react';
import { addDays, planRange, todayStr, type Plan } from '../types/plan';
import { geoStore, makeGeoStore, memoryCacheStorage } from './geo';
import type { GeoStore } from './geo-store';
import { planGeoWants } from './mapPrefetch';

/**
 * 지도 받기(오프라인, WebApp Common GUI 「지도」 「지도 받기 (오프라인)」): 플랜 하나를 한 묶음으로 기기에 받아 둔다(사용자 결정 2026-12-19).
 * - 받는 것: 화면 파일(첫 화면 · 이 페이지가 쓰는 스크립트 · 스타일 · 아이콘 · 글꼴)은 서비스 워커와 같은 캐시(plans-v1)에,
 *   그 플랜의 지도 자료(세계지도, 일정이 든 나라의 광역 경계와 들른 광역의 기초 경계, 일정 범위 +0.2°의 큰길 칸)는
 *   지도 자료 저장 공간(geo-v1)에 받기 모듈 규칙대로 따로 둔다.
 * - 받지 않는 것: 거리 지도 그림(OpenStreetMap은 대량 미리 받기를 허용하지 않음)과 주소 검색.
 *   플랜 자료와 영수증 사진은 이미 기기 사본(Firestore 기기 캐시)에 있어 따로 받지 않는다.
 * - 자동 받기: 미리 받기 규칙(기기 · 연결 · 설정 「지도 미리 받기」)으로 저절로 받을 수 있을 때, 출발 7일 전부터 끝나는 날까지 하루 한 번.
 * - 지우기: 로그아웃할 때 받은 기록과 화면 파일 캐시를, 끝나는 날 7일 뒤 그 플랜의 받은 기록을 지운다.
 *   지도 자료는 개인 자료가 아니라 지우지 않는다(설정 「저장한 지도 자료」에서 지움).
 */

/** 서비스 워커(public/sw.js)의 CACHE와 같은 이름 */
export const SHELL_CACHE = 'plans-v1';
/** 자동 받기: 출발 며칠 전부터(끝나는 날까지) */
export const AUTO_BEFORE_DAYS = 7;
/** 받은 기록을 끝나는 날 며칠 뒤에 지우는지 */
export const KEEP_AFTER_DAYS = 7;
/** 한 번에 받는 파일 수 */
const WORKERS = 4;
const STATUS_KEY = 'plans_offline_v1';
/** 글꼴은 이 두 곳에서 받는다(index.html의 Google Fonts) */
const FONT_ORIGINS = new Set(['https://fonts.googleapis.com', 'https://fonts.gstatic.com']);

/** 플랜 하나를 받은 기록 */
export interface OfflineStatus {
  /** 받은 때(ISO) */
  at: string;
  /** 묶음 크기(화면 파일 + 지도 자료, 바이트) */
  bytes: number;
  /** 묶음 파일 수(받지 못한 것 빼고) */
  files: number;
  /** 받지 못한 파일 수 */
  failed: number;
}

/** 받기를 시작하지 못했거나 멈춘 까닭 */
export type OfflineError = 'offline' | 'quota' | 'no-cache' | 'stopped';
export const OFFLINE_ERROR_TEXT: Record<OfflineError, string> = {
  offline: '통신이 안 됩니다',
  quota: '기기 저장 공간이 부족합니다',
  'no-cache': '이 브라우저에서는 기기에 받아 둘 수 없습니다',
  stopped: '받기를 멈췄습니다',
};
export type OfflineResult = { status: OfflineStatus; error?: undefined } | { status?: undefined; error: OfflineError };

// ── 받은 기록(기기의 localStorage) ──
function readAll(): Record<string, OfflineStatus> {
  try {
    const v = JSON.parse(localStorage.getItem(STATUS_KEY) ?? '{}');
    return v && typeof v === 'object' ? v : {};
  } catch {
    return {};
  }
}
function writeAll(all: Record<string, OfflineStatus>) {
  try {
    if (Object.keys(all).length) localStorage.setItem(STATUS_KEY, JSON.stringify(all));
    else localStorage.removeItem(STATUS_KEY);
  } catch {
    // 기록하지 못해도 받은 파일은 그대로 쓴다
  }
}
export const offlineStatus = (planId: string): OfflineStatus | null => readAll()[planId] ?? null;

// ── 받는 중인 일(한 번에 하나) ──
interface Job {
  planId: string;
  /** 자동 받기면 데이터 요금이 드는 연결로 바뀔 때 멈춘다 */
  auto: boolean;
  progress: { done: number; total: number };
  ctl: AbortController;
  promise: Promise<OfflineResult>;
}
let job: Job | null = null;
const events = new EventTarget();
const changed = () => events.dispatchEvent(new Event('change'));
if (typeof navigator !== 'undefined') {
  (navigator as Navigator & { connection?: EventTarget }).connection?.addEventListener?.('change', () => {
    if (job?.auto && !geoStore().policy().auto) job.ctl.abort();
  });
}

/**
 * 이 페이지가 쓰는 화면 파일: 첫 화면, 문서가 부른 스크립트 · 스타일 · 아이콘 · manifest, 지금까지 받은 같은 곳 파일과 글꼴.
 * 서비스 워커 파일과 개발 서버의 모듈 파일은 뺀다. 지도 자료 · 거리 지도 그림 · Firebase는 다른 곳이라 들어가지 않는다.
 */
export function shellUrls(
  doc: Pick<Document, 'querySelectorAll'> = document,
  entries: Array<{ name: string }> = performance.getEntriesByType('resource'),
  base = location.href,
): string[] {
  const origin = new URL(base).origin;
  const out = new Set<string>(['/', '/icons.svg']);
  const add = (raw: string | null | undefined) => {
    if (!raw) return;
    let u: URL;
    try {
      u = new URL(raw, base);
    } catch {
      return;
    }
    u.hash = '';
    if (u.origin === origin) {
      if (u.pathname === '/sw.js' || /^\/(src\/|@|node_modules\/)/.test(u.pathname)) return;
      out.add(u.pathname + u.search);
    } else if (FONT_ORIGINS.has(u.origin)) out.add(u.href);
  };
  doc.querySelectorAll<HTMLScriptElement>('script[src]').forEach((s) => add(s.src));
  doc
    .querySelectorAll<HTMLLinkElement>('link[rel~="stylesheet"], link[rel~="modulepreload"], link[rel~="icon"], link[rel~="apple-touch-icon"], link[rel~="manifest"]')
    .forEach((l) => add(l.href));
  for (const e of entries) add(e.name);
  return [...out];
}

const isQuota = (err: unknown) => err instanceof DOMException && (err.name === 'QuotaExceededError' || err.code === 22);

/** 화면 파일을 4개씩 받아 plans-v1에 둔다. 하나가 실패해도 나머지는 계속 받고, 저장 공간이 모자라면 모두 멈춘다 */
async function saveShell(urls: string[], ctl: AbortController, tick: () => void) {
  const cache = await caches.open(SHELL_CACHE);
  let next = 0;
  let bytes = 0;
  let ok = 0;
  let failed = 0;
  const worker = async () => {
    while (next < urls.length && !ctl.signal.aborted) {
      const url = urls[next++];
      try {
        const res = await fetch(url, { signal: ctl.signal });
        if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
        const size = (await res.clone().blob()).size;
        await cache.put(url, res);
        bytes += size;
        ok++;
      } catch (err) {
        if (ctl.signal.aborted) return;
        if (isQuota(err)) {
          ctl.abort();
          throw err;
        }
        failed++;
      }
      tick();
    }
  };
  await Promise.all(Array.from({ length: Math.min(WORKERS, urls.length) }, worker));
  return { bytes, ok, failed };
}

// 묶음의 지도 자료를 받는 곳: 앱의 받는 곳과 같은 저장 공간(geo-v1). 저절로는 받지 않고(never) 「미리 받기」로만 4개씩 받는다
let bundleStore: GeoStore | null = null;
let geoTick: ((done: number) => void) | null = null;
const bundle = () =>
  (bundleStore ??= makeGeoStore({
    getMode: () => 'never',
    onChange: (e) => {
      if (e.type === 'progress' && typeof e.done === 'number') geoTick?.(e.done);
    },
  }));
// 묶음 지도 자료 전체(이미 받은 것 포함)의 목록과 크기를 세는 곳: 저장 공간을 쓰지 않고 메모리에만 둔다
let listStore: GeoStore | null = null;
const lister = () => (listStore ??= makeGeoStore({ getMode: () => 'never', cachesImpl: memoryCacheStorage() }));

/** 저장 공간이 거의 찼는지(지도 자료 받기 모듈은 저장 실패를 건너뛰므로, 남은 파일이 있을 때 이것으로 가린다) */
async function nearlyFull() {
  const est = await navigator.storage?.estimate?.().catch(() => null);
  return !!est?.quota && (est.usage ?? 0) / est.quota > 0.95;
}

async function runBundle(plan: Plan, ctl: AbortController, update: (done: number, total: number) => void): Promise<OfflineResult> {
  const wants = planGeoWants(plan);
  let geoAll: Awaited<ReturnType<GeoStore['plan']>>;
  let geoTodo: typeof geoAll;
  try {
    lister().want(wants);
    geoAll = await lister().plan();
    bundle().want(wants);
    geoTodo = await bundle().plan();
  } catch {
    return { error: 'offline' }; // 지도 자료 목록을 받지 못함
  }
  const urls = shellUrls();
  const total = urls.length + geoTodo.length;
  let shellDone = 0;
  let geoDone = 0;
  update(0, total);
  await navigator.storage?.persist?.().catch(() => false); // 브라우저가 공간이 모자랄 때 지우지 않게
  let shell: Awaited<ReturnType<typeof saveShell>>;
  try {
    shell = await saveShell(urls, ctl, () => update(++shellDone + geoDone, total));
  } catch (err) {
    return { error: isQuota(err) ? 'quota' : 'offline' };
  }
  if (ctl.signal.aborted) return { error: 'stopped' };
  const stopGeo = () => bundle().stop();
  ctl.signal.addEventListener('abort', stopGeo);
  geoTick = (d) => {
    geoDone = d;
    update(shellDone + geoDone, total);
  };
  try {
    let r = await bundle().downloadNow();
    if (r.left === null && !ctl.signal.aborted) r = await bundle().downloadNow(); // 저절로 받기 차례와 겹쳐 시작하지 못했으면 한 번 더
  } finally {
    geoTick = null;
    ctl.signal.removeEventListener('abort', stopGeo);
  }
  if (ctl.signal.aborted) return { error: 'stopped' };
  const missing = new Set((await bundle().plan().catch(() => geoTodo)).map((f) => f.path));
  if (missing.size && (await nearlyFull())) return { error: 'quota' };
  if (shell.ok === 0 && missing.size === geoAll.length && !navigator.onLine) return { error: 'offline' };
  if (ctl.signal.aborted) return { error: 'stopped' }; // 그사이 로그아웃 등으로 멈췄으면 기록하지 않는다
  const geoBytes = geoAll.filter((f) => !missing.has(f.path)).reduce((s, f) => s + f.bytes, 0);
  const status: OfflineStatus = {
    at: new Date().toISOString(),
    bytes: shell.bytes + geoBytes,
    files: shell.ok + geoAll.length - missing.size,
    failed: shell.failed + missing.size,
  };
  writeAll({ ...readAll(), [plan.id]: status });
  return { status };
}

/**
 * 플랜 하나 받기(「미리 받기」 · 자동 받기). 같은 플랜을 받는 중이면 그 일을 이어 보고, 다른 플랜을 받는 중이면 끝난 뒤 받는다.
 * 통신이 없거나 기기에 받아 둘 수 없으면 시작하지 않는다.
 */
export function downloadPlan(plan: Plan, { auto = false } = {}): Promise<OfflineResult> {
  if (job) return job.planId === plan.id ? job.promise : job.promise.then(() => downloadPlan(plan, { auto }));
  if (typeof caches === 'undefined') return Promise.resolve({ error: 'no-cache' });
  if (!navigator.onLine) return Promise.resolve({ error: 'offline' });
  const ctl = new AbortController();
  const progress = { done: 0, total: 0 };
  const promise = runBundle(plan, ctl, (done, total) => {
    progress.done = done;
    progress.total = total;
    changed();
  })
    .catch((): OfflineResult => ({ error: 'offline' }))
    .finally(() => {
      job = null;
      changed();
    });
  job = { planId: plan.id, auto, progress, ctl, promise };
  changed();
  return promise;
}

/** 받는 중인 일을 멈춘다(받은 파일은 그대로 둔다) */
export const stopOffline = () => job?.ctl.abort();

/** 자동 받기 기간(출발 7일 전 ~ 끝나는 날) 안인지 */
export function inAutoWindow(plan: Plan, today: string) {
  const r = planRange(plan);
  return !!r && addDays(r.start, -AUTO_BEFORE_DAYS) <= today && today <= r.end;
}
/** 받은 기록을 지울 때(끝나는 날 7일 뒤)가 지났는지. 날짜가 없는 플랜은 남긴다 */
export function offlineExpired(plan: Plan, today: string) {
  const r = planRange(plan);
  return !!r && addDays(r.end, KEEP_AFTER_DAYS) < today;
}

/**
 * 자동 받기: 출발 7일 전부터 끝나는 날까지인 플랜을 하루 한 번, 저절로 받을 수 있을 때(Wi-Fi · 유선 · PC · 「항상」)만 받는다.
 * 함께 끝나는 날 7일이 지난 플랜과 지운 플랜의 받은 기록을 지운다. plans는 다 읽은 뒤의 목록이어야 한다.
 */
export async function autoOffline(plans: Plan[], today = todayStr()) {
  const all = readAll();
  let dirty = false;
  for (const id of Object.keys(all)) {
    const p = plans.find((x) => x.id === id);
    if (!p || offlineExpired(p, today)) {
      delete all[id];
      dirty = true;
    }
  }
  if (dirty) {
    writeAll(all);
    changed();
  }
  if (job || !navigator.onLine || !geoStore().policy().auto) return;
  for (const p of plans) {
    if (!inAutoWindow(p, today)) continue;
    const s = all[p.id];
    if (s && todayStr(new Date(s.at)) === today) continue; // 오늘 이미 받음
    if (!geoStore().policy().auto) return; // 받는 사이 연결이 바뀌었으면 그만
    await downloadPlan(p, { auto: true });
  }
}

/** 로그아웃: 받는 일을 멈추고 받은 기록과 화면 파일 캐시를 지운다(지도 자료는 개인 자료가 아니라 남긴다) */
export async function clearOffline() {
  job?.ctl.abort();
  writeAll({});
  if (typeof caches !== 'undefined') await caches.delete(SHELL_CACHE).catch(() => false);
}

/** 플랜 하나의 받은 기록과 받는 중인 일(진행: 받은 수 / 전체) */
export function useOffline(planId: string | undefined) {
  const [, setTick] = useState(0);
  useEffect(() => {
    const h = () => setTick((n) => n + 1);
    events.addEventListener('change', h);
    return () => events.removeEventListener('change', h);
  }, []);
  const running = job && job.planId === planId ? { ...job.progress } : null;
  return { status: planId ? offlineStatus(planId) : null, running, busyOther: !!job && job.planId !== planId };
}
