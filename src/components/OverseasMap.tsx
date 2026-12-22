import { useEffect, useRef } from 'react';
import L from 'leaflet';
import { createBaseMap, disposeMap, textTooltip, watchLockedGestures, watchSize } from './leafletBase';
import { compareEntries, hasPoint, type EntryRow } from '../types/plan';
import { useMapLock, type LockedGesture } from './mapLock';
import { LockToast, refocusRemote } from './MapLockParts';
import { MapRemote } from './MapRemote';
import { useMyLocation } from './useMyLocation';
import styles from './MapMarks.module.css';

const START = { center: [30, 127] as L.LatLngTuple, zoom: 2 };
const FIT_PAD = 20;
const FIT_MAX = 8;

/**
 * 국외 보기 (Common GUI map.css .cg-map-card · isolation: isolate · 표준 리모컨).
 */
export function OverseasMap({ rows }: { rows: EntryRow[] }) {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const myLocLayerRef = useRef<L.LayerGroup | null>(null);
  const ptsRef = useRef<L.LatLngTuple[]>([]);
  const lock = useMapLock();
  const interactive = !lock.locked;
  const lockGestureRef = useRef<(g: LockedGesture) => void>(lock.onGesture);
  lockGestureRef.current = lock.onGesture;
  const myLoc = useMyLocation((pos) => {
    const map = mapRef.current;
    if (map) map.flyTo([pos.lat, pos.lng], Math.max(map.getZoom(), 12), { duration: 0.6 });
  });

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const map = createBaseMap(el, START.center, START.zoom);
    layerRef.current = L.layerGroup().addTo(map);
    myLocLayerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;
    const unwatch = watchSize(map, el);
    return () => {
      unwatch();
      disposeMap(map);
      mapRef.current = null;
      layerRef.current = null;
      myLocLayerRef.current = null;
    };
  }, []);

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
    return watchLockedGestures(map, el, 'is-locked', (g) => lockGestureRef.current(g));
  }, [interactive]);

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
      if (pts.length > 1) L.polyline(pts, { className: styles.route, color: 'var(--accent)', weight: 3, opacity: 0.7, interactive: false }).addTo(layer);
      list.forEach((r, i) => {
        L.circleMarker(pts[i], { radius: 7, weight: 2, className: styles.dot })
          .bindTooltip(textTooltip(`${r.planTitle} · ${r.name} (${r.date})`), { direction: 'top' })
          .addTo(layer);
      });
      all.push(...pts);
    }
    ptsRef.current = all;
    if (all.length) map.fitBounds(L.latLngBounds(all), { padding: [FIT_PAD, FIT_PAD], maxZoom: FIT_MAX });
  }, [rows]);

  useEffect(() => {
    const grp = myLocLayerRef.current;
    if (!grp) return;
    grp.clearLayers();
    if (!myLoc.loc) return;
    const { lat, lng, accuracy } = myLoc.loc;
    if (accuracy > 10) {
      L.circle([lat, lng], {
        radius: Math.min(accuracy, 2000),
        color: '#2563eb',
        fillColor: '#3b82f6',
        fillOpacity: 0.14,
        weight: 1,
        interactive: false,
      }).addTo(grp);
    }
    L.circleMarker([lat, lng], {
      radius: 7,
      color: '#ffffff',
      weight: 2.5,
      fillColor: '#2563eb',
      fillOpacity: 1,
    })
      .bindTooltip(textTooltip('내 위치'), { direction: 'top' })
      .addTo(grp);
  }, [myLoc.loc]);

  return (
    <div className="cg-map-card">
      <div className="cg-map-body">
        <div ref={boxRef} className={`cg-map-api ${styles.box}`} />
        <MapRemote
          locked={lock.locked}
          onToggleLock={lock.toggle}
          onReset={(e) => {
            fitAll();
            refocusRemote(e);
          }}
          located={myLoc.located}
          locating={myLoc.locating}
          onToggleLocate={myLoc.toggle}
          showRoadSetting={false}
          showLegendSetting={false}
        />
        <LockToast toast={lock.toast} onUnlock={lock.unlock} />
      </div>
    </div>
  );
}
