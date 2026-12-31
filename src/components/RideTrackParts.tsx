import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { interpolateLatLngs, overlayAt, type FocusedMoveSpec, type FocusedStepPart, type LiveTransitOverlay } from './mapViewport';
import { getTrack, refineTrack, shownPos, startTrack, stopTrack, subscribeTrack, type Fix } from './rideTrack';
import { isNative } from '../services/native';
import styles from './MapMarks.module.css';

export const useTrack = () => useSyncExternalStore(subscribeTrack, getTrack);
export const trackKeyOf = (m: FocusedMoveSpec) => `${m.from.id ?? m.from.name}|${m.to.id ?? m.to.name}`;

export interface RideTrackView {
  on: boolean;
  /** 길 위의 지금 자리(지도 이름표 · 막대) */
  overlay: LiveTransitOverlay | null;
  /** 막대의 손잡이 자리(0~1) */
  simFrac: number;
  fix: Fix | null;
  status: string;
  note: string;
  toggle: () => void;
}

/** 집중해 보고 있는 이동의 위치 추적. 두 지도의 아래 막대가 함께 쓴다 */
export function useRideTrack(move: FocusedMoveSpec | null | undefined, parts: FocusedStepPart[]): RideTrackView {
  const all = useTrack();
  const key = move ? trackKeyOf(move) : '';
  const t = all && all.key === key ? all : null;
  useEffect(() => {
    if (key && parts.length) refineTrack(key, parts);
  }, [key, parts]);
  const pos = t && shownPos(t.parts, t.st, t.now);
  const part = pos ? parts[pos.idx] : undefined;
  const overlay = useMemo(() => {
    if (!t?.on || t.st.off || !pos || !part) return null;
    const at = !pos.est && t.fix ? { lat: t.fix.lat, lng: t.fix.lng } : interpolateLatLngs(part.pts, pos.frac);
    const o = overlayAt(part, pos.frac, at);
    return pos.est && o.liveLabel ? { ...o, liveLabel: `${o.liveLabel} (예상)` } : o;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t, part]);
  const status = !t
    ? ''
    : t.st.done
      ? '도착했습니다'
      : t.st.off
        ? '길에서 벗어남 · 계속 확인 중'
        : !pos
          ? t.fix
            ? '위치가 흐림 · 계속 확인 중'
            : '위치 찾는 중'
          : overlay?.liveLabel || (part ? `${part.label} · ${part.step.destName}` : '');
  const note = !t
    ? ''
    : t.last
      ? `${t.last.title} · ${t.last.body}`
      : t.on
        ? `${t.muted ? '알림이 꺼져 있어 진동과 이 줄로만 알립니다. ' : ''}내릴 곳 앞에서 알립니다. ${isNative ? '화면을 꺼도 됩니다.' : '화면을 켜 두세요.'}`
        : '';
  return {
    on: !!t?.on,
    overlay,
    simFrac: part && pos ? part.simFrac0 + (part.simFrac1 - part.simFrac0) * pos.frac : 0,
    fix: t?.on ? t.fix : null,
    status,
    note,
    toggle: () => (t?.on ? stopTrack() : key && parts.length ? startTrack(key, parts) : undefined),
  };
}

/** 재생 단추 옆 추적 단추 */
export function RideTrackButton({ view, onStart }: { view: RideTrackView; onStart: () => void }) {
  const label = view.on ? '위치 추적 끄기' : '지금 위치로 따라가며 내릴 곳 알림';
  return (
    <button
      type="button"
      className={`${styles.simBtn} ${view.on ? styles.simBtnOn : ''}`}
      title={label}
      aria-label={label}
      aria-pressed={view.on}
      onClick={() => {
        if (!view.on) onStart();
        view.toggle();
      }}
    >
      <svg className="ico ico-14" aria-hidden="true"><use href="/icons.svg#i-trail" /></svg>
    </button>
  );
}

export function RideTrackNote({ view }: { view: RideTrackView }) {
  return view.note ? <p className={styles.simNote} role="status">{view.note}</p> : null;
}
