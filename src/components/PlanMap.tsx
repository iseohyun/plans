import { useEffect, useMemo, useRef, type CSSProperties, type MutableRefObject } from 'react';
import L from 'leaflet';
import { awayFromFit, createBaseMap, disposeMap, textTooltip, watchLockedGestures, watchSize } from './leafletBase';
import { useMapLock, type LockedGesture } from './mapLock';
import { LockToast, refocusRemote } from './MapLockParts';
import { MapRemote } from './MapRemote';
import { buildRouteDays, type GeoViewport } from './mapViewport';
import { isLegendShown } from './SettingsParts';
import { useSettings } from '../services/settings';
import { hasPoint, type ActualTrack, type ActualVisit, type PlanEntry } from '../types/plan';
import { trackPoints } from '../services/actual';
import { entryTitle, inFocus, stopInFocus, stopsOf, type Focus, type Stop } from './planFocus';
import { alongPath, easeInOut, moveDuration } from './RegionMap';
import { dayFramePoints } from './playFrame';
import styles from './MapMarks.module.css';
import regionStyles from './RegionMap.module.css';

export interface LatLng {
  lat: number;
  lng: number;
}

interface Props {
  locked?: boolean;
  onLockedChange?: (locked: boolean) => void;
  fullscreen?: boolean;
  onToggleFullscreen?: () => void;
  onToggleLayer?: () => void;
  playing?: boolean;
  canPlay?: boolean;
  onTogglePlay?: () => void;
  onResetExtra?: () => void;
  /** 레이어 전환 시 이어받을 중심 좌표 · 축척 (Common GUI map-layer-view-sync) */
  initialView?: GeoViewport | null;
  viewGetterRef?: MutableRefObject<(() => GeoViewport | null) | null>;
  entries: PlanEntry[];
  pick: LatLng | null;
  focusKey: number;
  onPick?: (p: LatLng) => void;
  focus: Focus;
  selected: Focus;
  selectedDate?: string | null;
  onSelectDay?: (date: string) => void;
  onHover: (f: Focus) => void;
  onSelect: (f: Focus) => void;
  large?: boolean;
  playId?: string | null;
  actual?: ActualTrack | null;
  actualStops?: ActualStop[];
  legs?: Map<string, LatLng[]>;
  roads?: Map<string, LatLng[]>;
  routeLines?: boolean;
}

export interface ActualStop {
  v: ActualVisit;
  label: string;
  note: string;
}

const numberIcon = (n: number, dayColor?: string) =>
  L.divIcon({
    className: styles.num,
    html: `<span${dayColor ? ` style="--day-color:${dayColor}"` : ''}>${n}</span>`,
    iconSize: [24, 24],
    iconAnchor: [12, 12],
  });
const pickIcon = L.divIcon({ className: styles.pick, html: '<span></span>', iconSize: [22, 22], iconAnchor: [11, 11] });

type Drawn = {
  markers: { s: Stop; m: L.Marker; k: number }[];
  segs: { a: Stop; b: Stop; pts: L.LatLngTuple[]; line: L.Polyline | null; k: number }[];
};

const FIT_PAD = 30;
const FIT_MAX = 15;
const EMPTY_VIEW = { center: [36.5, 127.8] as L.LatLngTuple, zoom: 7 };

const PLAY_FLY_S = 0.8;
const PLAY_PAD = 40;
const PLAY_MAX_ZOOM = 15;

/** 플랜 한 개의 거리(지도 API) 지도 (Common GUI map.css · map-layer-view-sync · map-day-legend) */
export function PlanMap({
  entries,
  pick,
  focusKey,
  onPick,
  focus,
  selected,
  selectedDate,
  onSelectDay,
  onHover,
  onSelect,
  large,
  playId,
  locked,
  onLockedChange,
  fullscreen,
  onToggleFullscreen,
  onToggleLayer,
  playing,
  canPlay,
  onTogglePlay,
  onResetExtra,
  initialView,
  viewGetterRef,
  actual,
  actualStops,
  legs,
  roads,
  routeLines = true,
}: Props) {
  const settings = useSettings();
  const mapFontScale = settings.mapFontScale;
  const showLegend = isLegendShown(settings.mapShowLegend);

  const lock = useMapLock(locked, onLockedChange);
  const interactive = !lock.locked;
  const lockGestureRef = useRef<(g: LockedGesture) => void>(lock.onGesture);
  lockGestureRef.current = lock.onGesture;

  const boxRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const actualRef = useRef<L.LayerGroup | null>(null);
  const pickRef = useRef<L.Marker | null>(null);
  const drawnRef = useRef<Drawn>({ markers: [], segs: [] });
  const prevPlayRef = useRef<string | null>(null);
  const initialViewRef = useRef<GeoViewport | null>(initialView ?? null);
  const skipFirstFitRef = useRef<boolean>(!!initialView);
  const cb = useRef({ onPick, onHover, onSelect });
  cb.current = { onPick, onHover, onSelect };
  const entriesRef = useRef(entries);
  entriesRef.current = entries;

  const routeDays = useMemo(() => buildRouteDays(entries.filter(hasPoint).map((e) => e.date)), [entries]);
  const dayColorByDate = useMemo(() => {
    const m = new Map<string, string>();
    for (const d of routeDays) m.set(d.date, d.color);
    return m;
  }, [routeDays]);

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const iv = initialViewRef.current;
    const map = createBaseMap(el, iv ? [iv.lat, iv.lng] : EMPTY_VIEW.center, iv ? iv.leafletZoom : EMPTY_VIEW.zoom);
    actualRef.current = L.layerGroup().addTo(map);
    layerRef.current = L.layerGroup().addTo(map);
    map.on('click', (e: L.LeafletMouseEvent) => cb.current.onPick?.({ lat: e.latlng.lat, lng: e.latlng.lng }));
    mapRef.current = map;
    if (viewGetterRef) {
      viewGetterRef.current = () => {
        const c = map.getCenter();
        return { lat: c.lat, lng: c.lng, leafletZoom: map.getZoom() };
      };
    }
    const pts = () => entriesRef.current.filter(hasPoint).map((e) => [e.lat!, e.lng!] as L.LatLngTuple);
    const unwatch = watchSize(map, el, {
      at: () => !awayFromFit(map, pts(), FIT_PAD, FIT_MAX, EMPTY_VIEW),
      refit: () => {
        const p = pts();
        if (p.length) map.fitBounds(L.latLngBounds(p), { padding: [FIT_PAD, FIT_PAD], maxZoom: FIT_MAX, animate: false });
        else map.setView(EMPTY_VIEW.center, EMPTY_VIEW.zoom, { animate: false });
      },
    });
    return () => {
      if (viewGetterRef) viewGetterRef.current = null;
      unwatch();
      disposeMap(map);
      mapRef.current = null;
      layerRef.current = null;
      actualRef.current = null;
      pickRef.current = null;
    };
  }, [viewGetterRef]);

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    el.classList.toggle(styles.picking, !!onPick);
  }, [large, onPick]);

  // 일정 번호와 일차별 색 이동 경로
  useEffect(() => {
    const layer = layerRef.current;
    if (!layer) return;
    layer.clearLayers();
    const drawn: Drawn = { markers: [], segs: [] };
    const placed = stopsOf(entries)
      .map((s, i) => ({ s, n: i + 1 }))
      .filter(({ s }) => hasPoint(s.root));
    placed.slice(1).forEach(({ s: b }, i) => {
      const a = placed[i].s;
      const key = `${a.root.id}>${b.root.id}`;
      const via = legs?.get(key) ?? roads?.get(key) ?? [];
      const pts: L.LatLngTuple[] = [[a.root.lat!, a.root.lng!], ...via.map((p) => [p.lat, p.lng] as L.LatLngTuple), [b.root.lat!, b.root.lng!]];
      const color = dayColorByDate.get(b.root.date) ?? dayColorByDate.get(a.root.date);
      const line = routeLines
        ? L.polyline(pts, { className: styles.route, color, weight: 3.5, opacity: 1, interactive: false }).addTo(layer)
        : null;
      drawn.segs.push({ a, b, pts, line, k: i + 1 });
    });
    placed.forEach(({ s, n }, k) => {
      const e = s.root;
      const when = s.members.map((m) => `${m.date}${m.time ? ` ${m.time}` : ''}`).join(', ');
      const dayColor = dayColorByDate.get(e.date);
      const m = L.marker([e.lat!, e.lng!], { icon: numberIcon(n, dayColor), keyboard: false })
        .bindTooltip(textTooltip(`${n}. ${entryTitle(e)} · ${when}`), {
          direction: 'top',
          offset: [0, -12],
        })
        .on('mouseover', () => cb.current.onHover({ kind: 'entry', id: e.id }))
        .on('mouseout', () => cb.current.onHover(null))
        .on('click', () => cb.current.onSelect({ kind: 'entry', id: e.id }))
        .addTo(layer);
      drawn.markers.push({ s, m, k });
    });
    drawnRef.current = drawn;
  }, [entries, legs, roads, routeLines, dayColorByDate]);

  useEffect(() => {
    const layer = actualRef.current;
    if (!layer) return;
    layer.clearLayers();
    if (!actual) return;
    const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
    for (const day of actual.days) {
      const pts = trackPoints(day);
      let part: L.LatLngTuple[] = [];
      const flush = () => {
        if (part.length > 1) L.polyline(part, { className: styles.actualTrack, weight: 2.5, opacity: 1, interactive: false }).addTo(layer);
        part = [];
      };
      pts.forEach((p, i) => {
        if (i > 0 && p.time && pts[i - 1].time && toMin(p.time) - toMin(pts[i - 1].time) > 30) flush();
        part.push([p.lat, p.lng]);
      });
      flush();
    }
    for (const { v, label, note } of actualStops ?? []) {
      if (v.lat === undefined || v.lng === undefined) continue;
      L.circleMarker([v.lat, v.lng], { className: styles.actualStop, radius: 5, weight: 2 })
        .bindTooltip(textTooltip(`실제 ${v.date.slice(5).replace('-', '/')} ${v.start}~${v.end} · ${v.min}분${label ? ` · ${label}` : ''} (${note})`), { direction: 'top' })
        .addTo(layer);
    }
  }, [actual, actualStops]);

  useEffect(() => {
    const { markers, segs } = drawnRef.current;
    const cur = playId ? (markers.find((x) => x.s.root.id === playId)?.k ?? -1) : -1;
    for (const { s, m, k } of markers) {
      const on = stopInFocus(s, focus);
      const el = m.getElement();
      el?.classList.toggle(styles.on, on);
      el?.classList.toggle(styles.played, cur >= 0 && k < cur);
      el?.classList.toggle(styles.now, k === cur);
      m.setZIndexOffset(k === cur ? 1000 : on ? 500 : 0);
    }
    for (const { a, b, line, k } of segs) {
      if (!line) continue;
      const on = focus?.kind === 'entry' ? stopInFocus(a, focus) || stopInFocus(b, focus) : stopInFocus(a, focus) && stopInFocus(b, focus);
      const el = line.getElement();
      el?.classList.toggle(styles.on, on);
      el?.classList.toggle(styles.played, cur >= 0 && k < cur);
      el?.classList.toggle(styles.now, k === cur);
      if (on || k === cur) line.bringToFront();
    }
  }, [focus, entries, playId, legs, roads, routeLines]);

  useEffect(() => {
    const before = prevPlayRef.current;
    prevPlayRef.current = playId ?? null;
    const map = mapRef.current;
    if (!map || !playId) return;
    const { markers, segs } = drawnRef.current;
    const still = !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const frame = dayFramePoints(
      markers.map(({ s }) => ({
        id: s.root.id,
        date: s.root.date,
        lat: s.root.lat!,
        lng: s.root.lng!,
        path: segs.find((x) => x.b === s)?.pts.slice(1, -1).map(([lat, lng]) => ({ lat, lng })),
      })),
      playId,
    );
    const seg = before ? segs.find((x) => x.b.root.id === playId && x.a.root.id === before) : undefined;
    let raf = 0;
    let timer = 0;
    let dot: L.CircleMarker | null = null;
    let started = false;
    const move = () => {
      if (started) return;
      started = true;
      if (!seg || still) return;
      const lls = seg.pts;
      const at = alongPath(lls.map(([lat, lng]) => [lng * Math.cos((lat * Math.PI) / 180), lat]));
      if (!at) return;
      const k = Math.cos((lls[0][0] * Math.PI) / 180);
      const d = L.circleMarker(lls[0], { radius: 7, weight: 2.5, className: styles.mover, interactive: false }).addTo(map);
      dot = d;
      const dur = moveDuration(seg.a.root as LatLng, seg.b.root as LatLng);
      const t0 = performance.now();
      const tick = (now: number) => {
        const f = Math.min(1, (now - t0) / dur);
        const [x, y] = at(easeInOut(f));
        d.setLatLng([y, x / k]);
        if (f < 1) raf = requestAnimationFrame(tick);
        else d.remove();
      };
      raf = requestAnimationFrame(tick);
    };
    if (!frame.length) move();
    else {
      const bounds = L.latLngBounds(frame.map((p) => [p.lat, p.lng] as L.LatLngTuple));
      const zoom = Math.min(PLAY_MAX_ZOOM, map.getBoundsZoom(bounds, false, L.point(PLAY_PAD * 2, PLAY_PAD * 2)));
      const off = map.latLngToContainerPoint(bounds.getCenter()).distanceTo(map.getSize().divideBy(2));
      if (Math.abs(zoom - map.getZoom()) < 0.05 && off < 8) move();
      else if (still) map.fitBounds(bounds, { padding: [PLAY_PAD, PLAY_PAD], maxZoom: PLAY_MAX_ZOOM, animate: false });
      else {
        map.once('moveend', move);
        timer = window.setTimeout(move, PLAY_FLY_S * 1000 + 600);
        map.flyToBounds(bounds, { padding: [PLAY_PAD, PLAY_PAD], maxZoom: PLAY_MAX_ZOOM, duration: PLAY_FLY_S });
      }
    }
    return () => {
      map.off('moveend', move);
      clearTimeout(timer);
      cancelAnimationFrame(raf);
      dot?.remove();
    };
  }, [playId]);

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
    const pts = entriesRef.current.filter(hasPoint).map((e) => [e.lat!, e.lng!] as L.LatLngTuple);
    if (pts.length) map.flyToBounds(L.latLngBounds(pts), { padding: [FIT_PAD, FIT_PAD], maxZoom: FIT_MAX, duration: 0.5 });
    else map.setView(EMPTY_VIEW.center, EMPTY_VIEW.zoom);
  };

  const pointsKey = entries
    .filter(hasPoint)
    .map((e) => `${e.id}@${e.lat},${e.lng}`)
    .join('|');
  const prevPoints = useRef<Map<string, string> | null>(null);
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const now = new Map(pointsKey ? pointsKey.split('|').map((x) => x.split('@') as [string, string]) : []);
    const prev = prevPoints.current;
    prevPoints.current = now;
    if (!now.size) return;
    // 레이어 전환으로 동기화된 초기 뷰가 있으면 최초 fitBounds를 건너뛴다(map-layer-view-sync)
    if (!prev && skipFirstFitRef.current) {
      skipFirstFitRef.current = false;
      return;
    }
    const toLL = (v: string) => v.split(',').map(Number) as L.LatLngTuple;
    const sameIds = !!prev && prev.size === now.size && [...now.keys()].every((id) => prev.has(id));
    if (sameIds) {
      const moved = [...now].filter(([id, v]) => prev!.get(id) !== v);
      if (moved.length === 1) map.flyTo(toLL(moved[0][1]), Math.max(map.getZoom(), 14), { duration: 0.5 });
      return;
    }
    map.fitBounds(L.latLngBounds([...now.values()].map(toLL)), { padding: [FIT_PAD, FIT_PAD], maxZoom: FIT_MAX });
  }, [pointsKey]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !selected) return;
    if (playId && selected.kind === 'entry' && selected.id === playId) return;
    const pts = entriesRef.current.filter((e) => hasPoint(e) && inFocus(e, selected)).map((e) => [e.lat!, e.lng!] as L.LatLngTuple);
    if (pts.length === 1) {
      const target = L.latLng(pts[0]);
      const zoom = Math.max(map.getZoom(), 13);
      if (Math.abs(zoom - map.getZoom()) < 0.05 && map.getBounds().pad(0.5).contains(target)) {
        map.panTo(target, { animate: true, duration: playId ? 0.9 : 0.4 });
      } else {
        map.flyTo(target, zoom, { duration: playId ? 1.2 : 0.5 });
      }
    } else if (pts.length > 1) map.flyToBounds(L.latLngBounds(pts), { padding: [40, 40], maxZoom: 14, duration: 0.5 });
  }, [selected]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!pick) {
      pickRef.current?.remove();
      pickRef.current = null;
      return;
    }
    if (pickRef.current) {
      pickRef.current.setLatLng([pick.lat, pick.lng]);
      return;
    }
    const marker = L.marker([pick.lat, pick.lng], { icon: pickIcon, draggable: true, autoPan: true, zIndexOffset: 1000 });
    marker.on('dragend', () => {
      const ll = marker.getLatLng();
      cb.current.onPick?.({ lat: ll.lat, lng: ll.lng });
    });
    marker.bindTooltip(textTooltip('고른 위치 · 끌어서 옮길 수 있습니다'), { direction: 'top', offset: [0, -12] });
    marker.addTo(map);
    pickRef.current = marker;
  }, [pick]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focusKey || !pick) return;
    map.flyTo([pick.lat, pick.lng], Math.max(map.getZoom(), 16), { duration: 0.6 });
  }, [focusKey]);

  return (
    <>
      <div
        ref={boxRef}
        className={`cg-map-api ${styles.box}`}
        style={{ '--map-font-scale': String(mapFontScale) } as CSSProperties}
        role="application"
        aria-label={onPick ? '플랜 지도. 누르면 그 자리를 위치로 고릅니다.' : '플랜 지도'}
      />
      <MapRemote
        locked={lock.locked}
        onToggleLock={lock.toggle}
        fullscreen={fullscreen}
        onToggleFullscreen={onToggleFullscreen}
        onReset={(e) => {
          fitAll();
          onResetExtra?.();
          refocusRemote(e);
        }}
        layerMode={onToggleLayer ? 'street' : undefined}
        onToggleLayer={onToggleLayer}
        showRoadSetting={false}
        showLegendSetting
        playing={playing}
        canPlay={canPlay}
        onTogglePlay={onTogglePlay}
      />
      <LockToast toast={lock.toast} onUnlock={lock.unlock} />
      {showLegend && routeDays.length > 0 && (
        <div className="cg-map-corner">
          <div className="cg-map-legend" role="group" aria-label="일차별 범례">
            {routeDays.map((d) => {
              const isSel = selectedDate === d.date;
              return (
                <button
                  key={d.date}
                  type="button"
                  className={`${regionStyles.dayBtn} ${isSel ? regionStyles.dayBtnOn : ''}`}
                  aria-pressed={isSel}
                  title={`${d.title} (${d.subtitle}) 강조`}
                  onClick={() => onSelectDay?.(d.date)}
                >
                  <span className="cg-map-swatch" style={{ background: d.color, borderColor: d.color }} />
                  <span>{d.title}</span>
                  <span className={regionStyles.daySub}>{d.subtitle}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </>
  );
}
