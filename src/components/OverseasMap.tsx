import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { awayFromFit, createBaseMap, disposeMap, textTooltip, watchLockedGestures, watchSize } from './leafletBase';
import { compareEntries, hasPoint, type EntryRow } from '../types/plan';
import { useMapLock, type LockedGesture } from './mapLock';
import { LockButton, LockToast, refocusRemote } from './MapLockParts';
import card from './RegionMap.module.css';
import styles from './MapMarks.module.css';

/** 점이 없을 때의 자리, 전체 보기(점이 모두 들어오게)의 가장자리(px) · 가장 큰 배율 */
const START = { center: [30, 127] as L.LatLngTuple, zoom: 2 };
const FIT_PAD = 20;
const FIT_MAX = 8;

/**
 * 국외 보기: 좌표가 있는 일정을 점으로 찍고, 같은 플랜의 일정은 날짜 · 시간 순으로 이어 이동 경로를 그린다.
 * 리모컨은 지도 고정 · 전체 보기(옮겨졌을 때만). 고정 규칙은 mapLock.ts.
 */
export function OverseasMap({ rows }: { rows: EntryRow[] }) {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  /** 전체 보기에 넣을 점(지금 그린 것) */
  const ptsRef = useRef<L.LatLngTuple[]>([]);
  const lock = useMapLock();
  const interactive = !lock.locked;
  const lockGestureRef = useRef<(g: LockedGesture) => void>(lock.onGesture);
  lockGestureRef.current = lock.onGesture;
  /** 지도가 전체 보기 자리에서 옮겨졌는지(전체 보기 단추는 그때만 보인다) */
  const [moved, setMoved] = useState(false);

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const map = createBaseMap(el, START.center, START.zoom);
    // 확대 · 축소 단추(+ · −)는 두지 않는다: 휠 · 두 손가락 · 두 번 누르기로
    map.zoomControl?.remove();
    layerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;
    const unwatch = watchSize(map, el);
    const check = () => setMoved(awayFromFit(map, ptsRef.current, FIT_PAD, FIT_MAX, START));
    // 끌면 바로(관성으로 멈출 때까지 기다리지 않고) 단추를 보인다
    const dragged = () => setMoved(true);
    map.on('moveend resize', check);
    map.on('dragstart', dragged);
    return () => {
      map.off('moveend resize', check);
      map.off('dragstart', dragged);
      unwatch();
      disposeMap(map);
      mapRef.current = null;
      layerRef.current = null;
    };
  }, []);

  // 지도 고정: 풀려 있을 때만 끌기 · 휠 · 두 손가락 확대. 고정된 동안은 손짓을 보고 켤지 묻거나 저절로 푼다
  useEffect(() => {
    const map = mapRef.current;
    const el = boxRef.current;
    if (!map || !el) return;
    const hs = [map.dragging, map.touchZoom, map.scrollWheelZoom, map.doubleClickZoom, map.boxZoom, map.keyboard];
    for (const h of hs) {
      if (!h) continue;
      if (interactive) h.enable();
      else h.disable();
    }
    if (interactive) return;
    return watchLockedGestures(map, el, card.lockedBox, (g) => lockGestureRef.current(g));
  }, [interactive]);

  /** 전체 보기: 점이 모두 들어오게(없으면 처음 자리) */
  const fitAll = () => {
    const map = mapRef.current;
    if (!map) return;
    const pts = ptsRef.current;
    if (pts.length) map.flyToBounds(L.latLngBounds(pts), { padding: [FIT_PAD, FIT_PAD], maxZoom: FIT_MAX, duration: 0.5 });
    else map.setView(START.center, START.zoom);
  };

  useEffect(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!map || !layer) return;
    layer.clearLayers();
    const all: L.LatLngTuple[] = [];
    const byPlan = new Map<string, EntryRow[]>();
    for (const r of rows) {
      if (!hasPoint(r)) continue;
      byPlan.set(r.planId, [...(byPlan.get(r.planId) ?? []), r]);
    }
    for (const list of byPlan.values()) {
      const pts = list.sort(compareEntries).map((r) => [r.lat!, r.lng!] as L.LatLngTuple);
      if (pts.length > 1) L.polyline(pts, { className: styles.route, weight: 3, opacity: 0.7, interactive: false }).addTo(layer);
      list.forEach((r, i) => {
        L.circleMarker(pts[i], { radius: 7, weight: 2, className: styles.dot })
          .bindTooltip(textTooltip(`${r.planTitle} · ${r.name} (${r.date})`), { direction: 'top' })
          .addTo(layer);
      });
      all.push(...pts);
    }
    ptsRef.current = all;
    if (all.length) map.fitBounds(L.latLngBounds(all), { padding: [FIT_PAD, FIT_PAD], maxZoom: FIT_MAX });
    setMoved(awayFromFit(map, all, FIT_PAD, FIT_MAX, START));
  }, [rows]);

  return (
    <div className={card.card}>
      <div className={card.mapWrap}>
        <div ref={boxRef} className={styles.boxTall} />
        <div className={card.controls}>
          <LockButton locked={lock.locked} onToggle={lock.toggle} />
          {moved && (
            <button
              className={card.ctl}
              title="전체 보기"
              aria-label="전체 보기"
              onClick={(e) => {
                fitAll();
                refocusRemote(e);
              }}
            >
              <svg className="ico" aria-hidden="true"><use href="/icons.svg#i-reset" /></svg>
            </button>
          )}
        </div>
        <LockToast toast={lock.toast} onUnlock={lock.unlock} />
      </div>
    </div>
  );
}
