import { useEffect, useRef } from 'react';
import L from 'leaflet';
import { createBaseMap, disposeMap, textTooltip, watchSize } from './leafletBase';
import { compareEntries, hasPoint, type EntryRow } from '../types/plan';
import card from './RegionMap.module.css';
import styles from './MapMarks.module.css';

/** 국외 보기: 좌표가 있는 일정을 점으로 찍고, 같은 플랜의 일정은 날짜 · 시간 순으로 이어 이동 경로를 그린다. */
export function OverseasMap({ rows }: { rows: EntryRow[] }) {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const map = createBaseMap(el, [30, 127], 2);
    layerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;
    const unwatch = watchSize(map, el);
    return () => {
      unwatch();
      disposeMap(map);
      mapRef.current = null;
      layerRef.current = null;
    };
  }, []);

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
    if (all.length) map.fitBounds(L.latLngBounds(all), { padding: [20, 20], maxZoom: 8 });
  }, [rows]);

  return (
    <div className={card.card}>
      <div ref={boxRef} className={styles.boxTall} />
    </div>
  );
}
