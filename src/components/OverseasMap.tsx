import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { Trip } from '../types/trip';
import styles from './RegionMap.module.css';

/** 지도 API 보기(Leaflet + OpenStreetMap). 좌표가 있는 국외 일정만 찍는다. */
export function OverseasMap({ trips }: { trips: Trip[] }) {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!boxRef.current) return;
    const map = L.map(boxRef.current, { worldCopyJump: true }).setView([30, 127], 2);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 18,
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(map);
    layerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!map || !layer) return;
    layer.clearLayers();
    const pts: L.LatLngExpression[] = [];
    for (const t of trips) {
      if (typeof t.lat !== 'number' || typeof t.lng !== 'number') continue;
      pts.push([t.lat, t.lng]);
      L.circleMarker([t.lat, t.lng], { radius: 8, weight: 2, color: '#ffffff', fillColor: '#2f7d5b', fillOpacity: 0.9 })
        .bindTooltip(`${t.title} · ${t.place ?? t.country ?? ''}`, { direction: 'top' })
        .addTo(layer);
    }
    if (pts.length) map.fitBounds(L.latLngBounds(pts), { padding: [20, 20], maxZoom: 8 });
  }, [trips]);

  return (
    <div className={styles.card}>
      <div className={styles.body} ref={boxRef} />
    </div>
  );
}
