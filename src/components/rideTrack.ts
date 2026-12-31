/**
 * 이동 구간 위치 추적(사용자 결정, 2026-12-31): 재생(예행연습) 단추 옆의 추적 단추를 켜면 지금 위치를 그 이동의 길에 맞춰 보고,
 * 내릴 곳에 다가가면 알림 · 진동으로 알린다. 화면을 옮겨도 이어지도록 컴포넌트가 아니라 여기서 한 이동만 맡는다.
 * - 위치는 기기 안에서만 쓰고 저장하거나 내보내지 않는다.
 * - 브라우저는 화면이 꺼지거나 다른 앱을 보는 동안 위치를 주지 않는다. 그래서 켜 둔 동안 화면이 꺼지지 않게 붙잡는다.
 * - 안드로이드 앱(android/의 RideService)에서는 앱이 위치와 시각을 이어 주므로 화면을 꺼도 되고, 알림도 앱이 띄운다.
 * - 지하라 위치가 끊기면 마지막으로 확인한 자리에서 걸리는 시간만큼 나아간 것으로 짐작하고, 짐작임을 적는다.
 */
import { t } from '../i18n';
import { callNative, isNative, onNative } from '../services/native';
import { distanceKm } from '../services/nearStation';
import { showToast } from '../services/toast';
import type { FocusedStepPart } from './mapViewport';

export interface Fix {
  lat: number;
  lng: number;
  accuracy: number;
}
export interface RideAlert {
  key: string;
  title: string;
  body: string;
}
/** 길 위의 자리: 몇째 구간(idx)의 어디(frac 0~1)인지, 언제 확인했는지 */
export interface RidePos {
  idx: number;
  frac: number;
  at: number;
}
export interface RideState {
  pos: RidePos | null;
  /** 이미 지나온 구간으로 되돌아가 맞추지 않게 하는 가장 앞 구간 */
  minIdx: number;
  fired: string[];
  /** 위치는 잡혔는데 길에서 벗어남 */
  off: boolean;
  done: boolean;
}
export const EMPTY_RIDE: RideState = { pos: null, minIdx: 0, fired: [], off: false, done: false };

type Kind = FocusedStepPart['step']['kind'];
/** 이보다 흐린 위치는 쓰지 않는다(m) */
const MAX_ACCURACY = 1000;
/** 위치가 이만큼 끊기면 시간으로 짐작한다 */
export const LOST_MS = 30_000;
/** 길에서 이만큼 안이면 그 구간 위에 있는 것으로 본다(km) */
const NEAR_KM: Partial<Record<Kind, number>> = { walk: 0.28, bus: 0.8, car: 1, taxi: 1, plane: 60, ship: 5 };
/** 구간 끝에서 이만큼 안이면 도착(km) */
const ARRIVE_KM: Partial<Record<Kind, number>> = { subway: 0.3, train: 0.5, bus: 0.12, walk: 0.08, plane: 3, ship: 0.3 };
const nearKm = (p: FocusedStepPart) => NEAR_KM[p.step.kind] ?? 2.2;
const arriveKm = (p: FocusedStepPart) => ARRIVE_KM[p.step.kind] ?? 0.15;
const isRide = (p: FocusedStepPart) => p.step.kind !== 'walk' && p.step.kind !== 'transfer';
const endOf = (p: FocusedStepPart) => p.pts[p.pts.length - 1];
const kmTo = (fix: Fix, at: { lat: number; lng: number }) => distanceKm([fix.lat, fix.lng], [at.lat, at.lng]);
const placeName = (t: string | undefined) => (t || '').replace(/\(\d+\)$/, '').trim();

/** 한 구간의 길에서 가장 가까운 자리 */
export function projectOn(part: FocusedStepPart, fix: Fix): { km: number; frac: number } | null {
  const { pts } = part;
  if (pts.length < 2) return null;
  // 경도 1도의 길이는 위도마다 달라 맞춰 준다
  const k = Math.cos((fix.lat * Math.PI) / 180);
  let along = 0;
  let best: { km: number; along: number } | null = null;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const dy = b.lat - a.lat;
    const dx = (b.lng - a.lng) * k;
    const len2 = dx * dx + dy * dy;
    const t = len2 > 0 ? Math.max(0, Math.min(1, ((fix.lat - a.lat) * dy + (fix.lng - a.lng) * k * dx) / len2)) : 0;
    const km = kmTo(fix, { lat: a.lat + dy * t, lng: a.lng + (b.lng - a.lng) * t });
    // 정류장 자리(stopProgressFracs)와 같은 자로 잰다
    const seg = Math.hypot(b.lat - a.lat, b.lng - a.lng);
    if (!best || km < best.km) best = { km, along: along + seg * t };
    along += seg;
  }
  return best && { km: best.km, frac: along > 0 ? Math.min(1, best.along / along) : 0 };
}

/** 지금 위치가 어느 구간의 어디인지. 타고 있는 구간에 맞으면 그 구간에 머문다(겹치는 다른 길로 건너뛰지 않게) */
function locate(parts: FocusedStepPart[], fix: Fix, st: RideState): { idx: number; frac: number } | null {
  const cur = st.pos ? st.pos.idx : null;
  if (cur !== null) {
    const hit = projectOn(parts[cur], fix);
    if (hit && hit.km <= nearKm(parts[cur]) && hit.frac < 0.95) return { idx: cur, frac: hit.frac };
  }
  const pick = (from: number) => {
    let best: { idx: number; frac: number; score: number } | null = null;
    parts.forEach((p, idx) => {
      // 갈아타는 곳은 앞뒤 노선의 역과 겹쳐 자리를 가릴 수 없다
      if (idx < from || p.step.kind === 'transfer') return;
      const hit = projectOn(p, fix);
      if (!hit || hit.km > nearKm(p)) return;
      const gap = cur === null ? 0 : idx - cur;
      const score = hit.km + (gap >= 0 ? gap * 0.15 : -gap * 0.3);
      if (!best || score < best.score) best = { idx, frac: hit.frac, score };
    });
    return best as { idx: number; frac: number } | null;
  };
  return pick(st.minIdx) ?? (st.minIdx > 0 ? pick(0) : null);
}

/** 내릴 준비를 알릴 자리: 내리기 한 정거장 앞. 정거장을 모르면 3분 앞 */
export function prepFrac(part: FocusedStepPart): number {
  const named = (part.stopMarkers ?? []).flatMap((m, i) => (m.name && part.stopProgressFracs?.[i] !== undefined ? [part.stopProgressFracs[i]] : []));
  const n = part.step.stopsCount ?? 0;
  if (named.length >= 3) {
    const [a, b] = named.slice(-3);
    // 위치는 조금 늦게 오므로 그 역에 닿기 직전에 알린다
    const at = b - (b - a) * 0.15;
    // 자료에 역이 빠져 있으면(정거장 수가 더 많음) 두 정거장 앞일 수 있어 고른 간격으로 늦춘다
    return n > named.length - 1 ? Math.max(at, 1 - 1.15 / n) : at;
  }
  if (n >= 2) return 1 - 1.15 / n;
  return 1 - Math.min(3, part.weightMin * 0.4) / part.weightMin;
}

/** 내린 다음 할 일 한 줄 */
export function nextStepText(parts: FocusedStepPart[], idx: number): string {
  const n = parts[idx + 1];
  if (!n) return '여기가 목적지입니다';
  const dest = placeName(n.step.destName);
  if (n.step.kind === 'transfer') {
    const ride = parts[idx + 2];
    const line = n.step.toLineName || ride?.step.transport.split('/')[0].trim();
    return line ? `${line}으로 갈아타기${ride?.step.destName ? ` → ${placeName(ride.step.destName)}` : ''}` : '갈아타기';
  }
  if (n.step.kind === 'walk') return `${n.label}${dest ? ` → ${dest}` : ''}`;
  return `${n.step.transport.split('/')[0].trim()} 타기${dest ? ` → ${dest}` : ''}`;
}

const prepAlert = (parts: FocusedStepPart[], idx: number, est: boolean): RideAlert => {
  const dest = placeName(parts[idx].step.destName) || '내릴 곳';
  return est
    ? { key: `est:${idx}`, title: `곧 ${dest} (예상)`, body: '위치가 잡히지 않아 시간으로 짐작했습니다. 안내 방송을 확인하세요.' }
    : { key: `prep:${idx}`, title: `곧 내리세요 · ${dest}`, body: nextStepText(parts, idx) };
};

/** 새 위치 하나를 받아 자리를 고치고 울릴 알림을 낸다 */
export function onFix(parts: FocusedStepPart[], st: RideState, fix: Fix, now: number): { st: RideState; alerts: RideAlert[] } {
  const last = parts[parts.length - 1];
  if (st.done || !last || !(fix.accuracy <= MAX_ACCURACY)) return { st, alerts: [] };
  const alerts: RideAlert[] = [];
  const fired = [...st.fired];
  const fire = (a: RideAlert) => {
    if (fired.includes(a.key)) return;
    fired.push(a.key);
    alerts.push(a);
  };
  const at = (p: FocusedStepPart) => {
    const km = arriveKm(p);
    return fix.accuracy <= Math.max(100, km * 1500) && kmTo(fix, endOf(p)) <= km;
  };
  if (at(last) && (st.pos ? true : kmTo(fix, parts[0].pts[0]) > arriveKm(last))) {
    fire({ key: 'done', title: `${placeName(last.step.destName) || '목적지'} 도착`, body: '위치 추적을 마쳤습니다' });
    return { st: { ...st, pos: { idx: last.idx, frac: 1, at: now }, fired, off: false, done: true }, alerts };
  }
  const hit = locate(parts, fix, st);
  if (!hit) return { st: { ...st, off: true }, alerts };
  let { idx, frac } = hit;
  let minIdx = Math.max(Math.min(st.minIdx, idx), st.pos && idx > st.pos.idx ? idx : 0);
  const part = parts[idx];
  if (at(part) && frac >= 0.5 && idx < parts.length - 1) {
    fire({ key: `arrive:${idx}`, title: `${placeName(part.step.destName) || '내릴 곳'} 도착`, body: nextStepText(parts, idx) });
    const next = parts.findIndex((p, i) => i > idx && p.pts.length >= 2 && p.step.kind !== 'transfer');
    if (next > 0) {
      idx = next;
      frac = 0;
      minIdx = next;
    }
  } else if (isRide(part) && frac >= prepFrac(part)) {
    fire(prepAlert(parts, idx, false));
  }
  return { st: { pos: { idx, frac, at: now }, minIdx, fired, off: false, done: false }, alerts };
}

/** 지금 보일 자리. 위치가 끊겼으면 탄 구간 안에서만 시간으로 짐작한다 */
export function shownPos(parts: FocusedStepPart[], st: RideState, now: number): (RidePos & { est: boolean }) | null {
  const { pos } = st;
  const part = pos && parts[pos.idx];
  if (!pos || !part) return null;
  const gone = now - pos.at;
  if (st.done || st.off || gone < LOST_MS || !isRide(part)) return { ...pos, est: false };
  return { ...pos, frac: Math.min(1, pos.frac + gone / 60_000 / part.weightMin), est: true };
}

/** 시간이 흐른 것만으로 울릴 알림(위치가 끊긴 동안) */
export function onTick(parts: FocusedStepPart[], st: RideState, now: number): { st: RideState; alerts: RideAlert[] } {
  const p = shownPos(parts, st, now);
  if (!p?.est || p.frac < prepFrac(parts[p.idx])) return { st, alerts: [] };
  const a = prepAlert(parts, p.idx, true);
  if (st.fired.includes(a.key) || st.fired.includes(`prep:${p.idx}`)) return { st, alerts: [] };
  return { st: { ...st, fired: [...st.fired, a.key] }, alerts: [a] };
}

/* ---------- 켜 둔 추적 하나 ---------- */

export interface RideTrack {
  key: string;
  on: boolean;
  parts: FocusedStepPart[];
  st: RideState;
  fix: Fix | null;
  now: number;
  /** 마지막으로 울린 알림(막대에 남겨 둔다) */
  last: RideAlert | null;
  /** 알림 창을 띄울 수 없음(권한 없음 · 지원 안 함) */
  muted: boolean;
  /** 돌아갈 자리: 어느 플랜의 어느 이동인지(플랜 화면이 넣는다) */
  back?: { planId: string; move: unknown };
}

let track: RideTrack | null = null;
let watchId: number | null = null;
let timer: number | null = null;
let lock: { release: () => Promise<void> } | null = null;
const listeners = new Set<() => void>();
const set = (next: RideTrack | null) => {
  track = next;
  listeners.forEach((l) => l());
};
export const getTrack = () => track;
export const subscribeTrack = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

const canNotify = () => 'Notification' in window && Notification.permission === 'granted';

async function ring(a: RideAlert) {
  showToast(a.title);
  if (isNative) {
    await callNative('alert', { title: t(a.title), body: t(a.body) }).catch((e) => console.warn('[plans] 알림을 띄우지 못함', e));
    return;
  }
  try {
    navigator.vibrate?.([400, 150, 400]);
  } catch {
    // 진동이 없는 기기
  }
  if (!canNotify()) return;
  const opts = { body: t(a.body), tag: 'plans-ride', renotify: true, icon: '/icon-192.png', vibrate: [400, 150, 400] } as NotificationOptions;
  try {
    // 안드로이드 크롬은 서비스 워커로만 알림을 띄울 수 있다
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) await reg.showNotification(t(a.title), opts);
    else new Notification(t(a.title), opts);
  } catch (e) {
    console.warn('[plans] 알림을 띄우지 못함', e);
  }
}

async function holdScreen() {
  if (!track?.on || document.visibilityState !== 'visible') return;
  try {
    const wl = (navigator as { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } }).wakeLock;
    const got = await wl?.request('screen');
    if (!got) return;
    if (track?.on) lock = got;
    else void got.release();
  } catch {
    // 배터리 절약 등으로 거절되면 그냥 둔다
  }
}

function apply(r: { st: RideState; alerts: RideAlert[] }, more: Partial<RideTrack>) {
  if (!track) return;
  set({ ...track, ...more, st: r.st, last: r.alerts[r.alerts.length - 1] ?? track.last });
  r.alerts.forEach((a) => void ring(a));
  if (r.st.done) halt();
  else if (isNative) tellApp();
}

let told = '';
/** 앱의 「추적 중」 알림에 지금 구간을 적는다. 글이 바뀔 때만 */
function tellApp() {
  const p = track && shownPos(track.parts, track.st, track.now);
  const part = p && track?.parts[p.idx];
  const text = track?.st.off ? '길에서 벗어남 · 계속 확인 중' : part ? `${part.label} → ${placeName(part.step.destName)}` : '위치 찾는 중';
  if (text === told) return;
  told = text;
  void callNative('rideText', { text: t(text) }).catch(() => {});
}

/** 위치 받기를 멈춘다. 마지막 모습은 남긴다 */
function halt() {
  if (isNative && track?.on) void callNative('ride', { on: false }).catch(() => {});
  told = '';
  if (watchId !== null) navigator.geolocation.clearWatch(watchId);
  if (timer !== null) window.clearInterval(timer);
  document.removeEventListener('visibilitychange', holdScreen);
  void lock?.release().catch(() => {});
  watchId = timer = lock = null;
  if (track?.on) set({ ...track, on: false });
}

export function stopTrack() {
  halt();
  set(null);
}

function gotFix(fix: Fix) {
  if (!track?.on) return;
  const now = Date.now();
  apply(onFix(track.parts, track.st, fix, now), { fix, now });
}
function tick() {
  if (!track?.on) return;
  const now = Date.now();
  apply(onTick(track.parts, track.st, now), { now });
}
if (isNative) {
  onNative<Fix>('fix', gotFix);
  onNative('tick', tick);
  // 알림의 「추적 끄기」를 눌렀거나 앱이 이어 가지 못함
  onNative('rideEnd', stopTrack);
}

export function startTrack(key: string, parts: FocusedStepPart[]) {
  if (!isNative && !('geolocation' in navigator)) {
    showToast('이 브라우저는 위치 정보를 지원하지 않습니다');
    return;
  }
  stopTrack();
  set({ key, on: true, parts, st: EMPTY_RIDE, fix: null, now: Date.now(), last: null, muted: !isNative && !canNotify() });
  if (isNative) {
    callNative<{ notify: boolean }>('ride', { on: true }).then(
      (r) => {
        if (track?.on && track.key === key) set({ ...track, muted: !r.notify });
      },
      (e: Error) => {
        if (track?.key === key) stopTrack();
        showToast(e.message);
      },
    );
    return;
  }
  if ('Notification' in window && Notification.permission === 'default') {
    void Promise.resolve(Notification.requestPermission()).then(() => {
      if (track) set({ ...track, muted: !canNotify() });
    });
  }
  watchId = navigator.geolocation.watchPosition(
    (p) => {
      gotFix({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy || 0 });
    },
    (err) => {
      // 지하에서 잠깐 못 찾는 것은 계속 기다린다
      if (err.code !== err.PERMISSION_DENIED) return;
      stopTrack();
      showToast('위치 권한이 막혀 있습니다. 브라우저 설정에서 허용해 주세요.');
    },
    { enableHighAccuracy: true, timeout: 20_000, maximumAge: 5_000 },
  );
  timer = window.setInterval(tick, 5_000);
  document.addEventListener('visibilitychange', holdScreen);
  void holdScreen();
}

/** 노선 선로를 늦게 받아 길이 더 자세해지면 바꿔 넣는다 */
export function refineTrack(key: string, parts: FocusedStepPart[]) {
  if (!track?.on || track.key !== key || track.parts === parts || track.parts.length !== parts.length) return;
  set({ ...track, parts });
}

export function rememberBack(key: string, back: RideTrack['back']) {
  if (track?.key === key) track.back = back;
}
