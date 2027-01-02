import { useEffect, useMemo, useRef, useState, type CSSProperties, type MutableRefObject } from 'react';
import L from 'leaflet';
import { awayFromFit, createBaseMap, disposeMap, textTooltip, watchLockedGestures, watchSize } from './leafletBase';
import { useMapLock, type LockedGesture } from './mapLock';
import { LockToast, refocusRemote } from './MapLockParts';
import { MapRemote, type MapReview } from './MapRemote';
import { useMyLocation, type MyLocation } from './useMyLocation';
import { RideTrackButton, RideTrackNote, useRideTrack } from './RideTrackParts';
import {
  buildFocusedStepParts,
  buildLegSegments,
  buildRouteDays,
  checkpointFracForStep,
  moverIconFor,
  nextStepIndexForFocus,
  prevStepIndexForFocus,
  resolveLiveTransitFromGps,
  resolveLiveTransitFromProgress,
  totalFocusedSimSeconds,
  type FocusedMoveSpec,
  type FocusedStepPart,
  type GeoViewport,
  type MoverIconId,
  type CandidatePin,
} from './mapViewport';
import { useSubwayLines, type SubwayCountry } from '../services/subwayLines';
import { subwayLineLabel } from '../services/subwayNames';
import { formatMinutes, hydrateMoveSubway, loadSubwayRegionMap, type SubwayRegionMap } from '../services/transitRecommend';
import { isLegendShown } from './SettingsParts';
import { useSettings } from '../services/settings';
import { hasPoint, type ActualTrack, type ActualVisit, type PlanEntry } from '../types/plan';
import { trackPoints } from '../services/actual';
import { PathIndex, placeBeside, textWidth } from './pathLabels';
import { placeCallouts, type Box, type Seg } from './callouts';
import { dayStops, inFocus, stopInFocus, stopLegs, stopsOf, type Focus, type Stop } from './planFocus';
import type { Party } from '../services/party';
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
  onTogglePlay?: () => void;
  onResetExtra?: () => void;
  /** 헤더의 초기화 단추를 누를 때마다 커지는 수: 처음 보기로 되돌린다 */
  resetSeq?: number;
  /** 이 날짜의 약속 · 경로만 그린다(번호 · 처음 보기는 전체 일정 그대로) */
  onlyDay?: string | null;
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
  /** 갈라져 다니는 일행(services/party.ts): 사람마다 자기 약속끼리만 잇는다 */
  party?: Party | null;
  legs?: Map<string, LatLng[]>;
  roads?: Map<string, LatLng[]>;
  routeLines?: boolean;
  /** 지도 서랍 「지도정렬」 버튼 또는 일정 선택이 요청하는 포커스 범위 */
  focusBounds?: { pts: LatLng[]; seq: number } | null;
  /** 일정 선택 시 해당 위치에 펄스 강조 애니메이션 표시 */
  highlightPin?: { lat: number; lng: number; seq: number } | null;
  /** 검토 중인 일정의 모든 후보: 기호(A · B …)와 이름표 */
  candidates?: CandidatePin[];
  /** 후보를 견주는 동안 찍어 둘 내 위치 */
  here?: MyLocation | null;
  /** 지도에서 후보를 눌렀을 때 */
  onCandidate?: (altIndex: number) => void;
  /** 후보를 견주는 동안 리모컨에 더하는 단추 */
  review?: MapReview;
  /** 선택 · 편집 중인 이동 구간 집중 모드 */
  focusedMove?: FocusedMoveSpec | null;
  /** 지하철 노선을 그릴 나라(꺼져 있으면 없음) */
  subwayCountries?: SubwayCountry[];
  onOpenFocusedMoveDetail?: () => void;
  onExitFocusedMove?: () => void;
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
const moverDivIcon = (iconId: MoverIconId, color = 'var(--alert)') =>
  L.divIcon({
    className: 'cg-map-mover-icon',
    html: `<span style="--mover-color:${color}"><svg class="ico ico-14" aria-hidden="true"><use href="/icons.svg#${iconId}"/></svg></span>`,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
  });

type Badge = { path: L.LatLngTuple[]; color: string; label: string; main: boolean; onClick?: () => void };

type Drawn = {
  markers: { s: Stop; m: L.Marker; k: number }[];
  segs: { a: Stop; b: Stop; pts: L.LatLngTuple[]; line: L.Polyline | null; k: number }[];
};

const FIT_PAD = 30;
const FIT_MAX = 15;
const EMPTY_VIEW = { center: [36.5, 127.8] as L.LatLngTuple, zoom: 7 };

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
  onTogglePlay,
  onResetExtra,
  resetSeq = 0,
  onlyDay,
  initialView,
  viewGetterRef,
  actual,
  actualStops,
  party = null,
  legs,
  roads,
  routeLines = true,
  focusBounds,
  highlightPin,
  candidates,
  here = null,
  onCandidate,
  review,
  focusedMove,
  subwayCountries,
  onOpenFocusedMoveDetail,
  onExitFocusedMove,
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
  const myLocLayerRef = useRef<L.LayerGroup | null>(null);
  const liveLayerRef = useRef<L.LayerGroup | null>(null);
  /** 60fps 재생 중 DOM 파괴 없이 setLatLng()으로만 이동시키는 전용 마커 · 링 · HUD · 보행선 ref */
  const simLayerRef = useRef<L.LayerGroup | null>(null);
  const simMarkerRef = useRef<L.Marker | null>(null);
  const simRingRef = useRef<L.CircleMarker | null>(null);
  const simHudRef = useRef<L.Marker | null>(null);
  const simWalkLineRef = useRef<L.Polyline | null>(null);
  const simStyleKeyRef = useRef<string>('');
  const simHudKeyRef = useRef<string>('');
  const pickRef = useRef<L.Marker | null>(null);
  const [focusPlayFrac, setFocusPlayFrac] = useState<number | null>(null);
  const focusPlayFracRef = useRef<number>(0);
  const isScrubbingRef = useRef<boolean>(false);
  const subwayLines = useSubwayLines(subwayCountries);
  const [subwayRegionMap, setSubwayRegionMap] = useState<SubwayRegionMap | null>(null);
  const [subwayHydrateTick, setSubwayHydrateTick] = useState(0);
  useEffect(() => {
    if (!focusedMove?.move) return;
    let alive = true;
    void hydrateMoveSubway(focusedMove.from, focusedMove.to, focusedMove.move, focusedMove.cc ?? 'kr').then((changed) => {
      if (alive && changed) setSubwayHydrateTick((n) => n + 1);
    });
    return () => { alive = false; };
  }, [focusedMove]);

  const focusedParts = useMemo(
    () => (focusedMove ? buildFocusedStepParts(focusedMove, subwayRegionMap) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [focusedMove, subwayRegionMap, subwayHydrateTick],
  );
  const ride = useRideTrack(focusedMove, focusedParts);
  const myLoc = useMyLocation((pos) => {
    const map = mapRef.current;
    if (map) map.flyTo([pos.lat, pos.lng], Math.max(map.getZoom(), 15), { duration: 0.6 });
  });
  const drawnRef = useRef<Drawn>({ markers: [], segs: [] });
  /** 경로 이름표: 화면이 멈출 때마다 선을 덮지 않는 자리에 다시 놓는다 */
  const badgeLayerRef = useRef<L.LayerGroup | null>(null);
  const badgesRef = useRef<Badge[]>([]);
  const dayOnlyRef = useRef(false);
  const markPtsRef = useRef<L.LatLngTuple[]>([]);
  const linesRef = useRef<{ route: L.LatLngTuple[][]; subway: L.LatLngTuple[][]; actual: L.LatLngTuple[][] }>({ route: [], subway: [], actual: [] });
  const placeBadgesRef = useRef<() => void>(() => {});
  const prevPlayRef = useRef<string | null>(null);
  const initialViewRef = useRef<GeoViewport | null>(initialView ?? null);
  const skipFirstFitRef = useRef<boolean>(!!initialView);
  const cb = useRef({ onPick, onHover, onSelect, onCandidate });
  cb.current = { onPick, onHover, onSelect, onCandidate };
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
    badgeLayerRef.current = L.layerGroup().addTo(map);
    liveLayerRef.current = L.layerGroup().addTo(map);
    map.on('moveend zoomend resize', () => placeBadgesRef.current());
    simLayerRef.current = L.layerGroup().addTo(map);
    myLocLayerRef.current = L.layerGroup().addTo(map);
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
      badgeLayerRef.current = null;
      pickRef.current = null;
    };
  }, [viewGetterRef]);

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    el.classList.toggle(styles.picking, !!onPick);
  }, [large, onPick]);

  // 일정 번호와 이동 구간별 고유 색 · 환승 분할 경로 · 이동 수단 배지
  useEffect(() => {
    const layer = layerRef.current;
    if (!layer) return;
    layer.clearLayers();
    const drawn: Drawn = { markers: [], segs: [] };
    badgesRef.current = [];
    markPtsRef.current = [];
    linesRef.current.route = [];
    const placed = stopsOf(entries, party)
      .map((s, i) => ({ s, n: i + 1 }))
      .filter(({ s }) => hasPoint(s.root));
    const path = stopLegs(placed.map(({ s }) => s), party);
    const dayOnly = onlyDay ? dayStops(placed.map(({ s }) => s.members.map((m) => m.date)), onlyDay, path) : null;
    dayOnlyRef.current = !!dayOnly;
    if (focusedMove) {
      for (const fp of focusedParts) {
        if (fp.step.kind === 'transfer' && fp.pts.length) {
          L.circleMarker([fp.pts[0].lat, fp.pts[0].lng], {
            radius: 9,
            color: fp.color,
            weight: 3.2,
            fillColor: '#ffffff',
            fillOpacity: 1,
            interactive: false,
          }).addTo(layer);
          L.circleMarker([fp.pts[0].lat, fp.pts[0].lng], {
            radius: 4.5,
            color: '#0f172a',
            weight: 2.2,
            fillColor: '#ffffff',
            fillOpacity: 1,
            interactive: false,
          }).addTo(layer);
          continue;
        }
        const latlngs: L.LatLngTuple[] = fp.pts.map((p) => [p.lat, p.lng]);
        if (latlngs.length < 2) continue;
        L.polyline(latlngs, { color: '#ffffff', weight: 7, opacity: 0.92, interactive: false }).addTo(layer);
        L.polyline(latlngs, { color: fp.color, weight: fp.step.kind === 'bus' ? 5.2 : 4.4, dashArray: fp.dash, opacity: 0.98, interactive: false }).addTo(layer);
        linesRef.current.route.push(latlngs);
        if (fp.label) badgesRef.current.push({ path: latlngs, color: fp.color, label: fp.label, main: fp.step.kind !== 'walk' });
      }
      const startIcon = L.divIcon({ className: `${styles.num} ${styles.pinStart}`, html: '<span>출발</span>', iconSize: [26, 26], iconAnchor: [13, 13] });
      const endIcon = L.divIcon({ className: `${styles.num} ${styles.pinEnd}`, html: '<span>도착</span>', iconSize: [26, 26], iconAnchor: [13, 13] });
      L.marker([focusedMove.from.lat, focusedMove.from.lng], { icon: startIcon, keyboard: false })
        .bindTooltip(textTooltip(`출발: ${focusedMove.from.name}`), { direction: 'top', offset: [0, -12] })
        .addTo(layer);
      L.marker([focusedMove.to.lat, focusedMove.to.lng], { icon: endIcon, keyboard: false })
        .bindTooltip(textTooltip(`도착: ${focusedMove.to.name}`), { direction: 'top', offset: [0, -12] })
        .addTo(layer);
      markPtsRef.current = [[focusedMove.from.lat, focusedMove.from.lng], [focusedMove.to.lat, focusedMove.to.lng]];
      drawnRef.current = drawn;
      placeBadgesRef.current();
      return;
    }
    path.forEach(({ from, to, move: legMove }) => {
      if (dayOnly && !dayOnly.legs.has(to)) return;
      const a = placed[from].s;
      const b = placed[to].s;
      const key = `${a.root.id}>${b.root.id}`;
      const savedRoad = legMove?.info?.roadPts && legMove.info.roadPts.length >= 2 ? legMove.info.roadPts : undefined;
      const via = legs?.get(key) ?? savedRoad ?? roads?.get(key) ?? [];
      const fullPts: L.LatLngTuple[] = [[a.root.lat!, a.root.lng!], ...via.map((p) => [p.lat, p.lng] as L.LatLngTuple), [b.root.lat!, b.root.lng!]];
      const parts = buildLegSegments(
        { lat: a.root.lat!, lng: a.root.lng! },
        { lat: b.root.lat!, lng: b.root.lng! },
        via,
        to - 1,
        legMove,
      );
      let primaryLine: L.Polyline | null = null;
      if (routeLines) {
        for (const part of parts) {
          const latlngs: L.LatLngTuple[] = part.pts.map((p) => [p.lat, p.lng]);
          const line = L.polyline(latlngs, {
            className: styles.route,
            color: part.color,
            weight: part.isMain ? 4 : 3.2,
            dashArray: part.dash,
            opacity: 1,
            interactive: false,
          }).addTo(layer);
          linesRef.current.route.push(latlngs);
          if (part.isMain) primaryLine = line;
          if (settings.showMoves && part.label && latlngs.length >= 2) {
            badgesRef.current.push({
              path: latlngs,
              color: part.color,
              label: part.label,
              main: !!part.isMain,
              onClick: () => cb.current.onSelect({ kind: 'entry', id: b.root.id }),
            });
          }
        }
      }
      drawn.segs.push({ a, b, pts: fullPts, line: primaryLine, k: to });
    });
    placed.forEach(({ s, n }, k) => {
      if (dayOnly && !dayOnly.stops.has(k)) return;
      const e = s.root;
      const when = s.members.map((m) => `${m.date}${m.time ? ` ${m.time}` : ''}`).join(', ');
      const dayColor = dayColorByDate.get(e.date);
      const m = L.marker([e.lat!, e.lng!], { icon: numberIcon(n, dayColor), keyboard: false })
        .bindTooltip(textTooltip(`${n}. ${e.name.trim()} · ${when}`), {
          direction: 'top',
          offset: [0, -12],
        })
        .on('mouseover', () => cb.current.onHover({ kind: 'entry', id: e.id }))
        .on('mouseout', () => cb.current.onHover(null))
        .on('click', () => cb.current.onSelect({ kind: 'entry', id: e.id }))
        .addTo(layer);
      drawn.markers.push({ s, m, k });
      markPtsRef.current.push([e.lat!, e.lng!]);
    });
    drawnRef.current = drawn;
    placeBadgesRef.current();
  }, [entries, party, legs, roads, routeLines, dayColorByDate, focusedMove, focusedParts, settings.showMoves, onlyDay]);

  // 경로 이름표 자리(pathLabels.ts): 보이는 어떤 선도 덮지 않는 선 옆자리. 없으면 이름을 쓰지 않는다
  placeBadgesRef.current = () => {
    const map = mapRef.current;
    const layer = badgeLayerRef.current;
    if (!map || !layer) return;
    layer.clearLayers();
    if (!badgesRef.current.length) return;
    const { x: w, y: h } = map.getSize();
    if (!w || !h) return;
    const px = (ll: L.LatLngTuple) => {
      const p = map.latLngToContainerPoint(ll);
      return [p.x, p.y];
    };
    const index = new PathIndex({ x0: 0, y0: 0, x1: w, y1: h });
    const { route, subway, actual: walked } = linesRef.current;
    for (const line of [...route, ...subway, ...walked]) index.add(line.map(px));
    const taken: Box[] = markPtsRef.current.map((ll) => {
      const [x, y] = px(ll);
      return { x0: x - 16, y0: y - 16, x1: x + 16, y1: y + 16 };
    });
    const fs = 10 * mapFontScale;
    const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    for (const b of [...badgesRef.current].sort((p, q) => Number(q.main) - Number(p.main))) {
      const at = placeBeside(b.path.map(px), 1, { w: textWidth(b.label, fs) + 29, h: fs * 1.25 + 8 }, [index], taken, { x0: 4, y0: 4, x1: w - 4, y1: h - 4 });
      if (!at) continue;
      taken.push(at.box);
      const icon = L.divIcon({
        className: styles.routeBadge,
        html: `<span style="--badge-color:${b.color}"><i></i>${esc(b.label)}</span>`,
        iconSize: [0, 0],
        iconAnchor: [0, 0],
      });
      const m = L.marker(map.containerPointToLatLng([at.x, at.y]), { icon, interactive: !!b.onClick, keyboard: false });
      if (b.onClick) m.on('click', b.onClick);
      m.addTo(layer);
    }
  };
  useEffect(() => placeBadgesRef.current(), [mapFontScale]);

  const flyToStepPart = (fp: FocusedStepPart, duration = 0.45) => {
    const map = mapRef.current;
    if (!map) return;
    if (fp.step.kind === 'transfer' && fp.pts.length) {
      map.flyTo([fp.pts[0].lat, fp.pts[0].lng], 15, { duration });
      return;
    }
    // 표준: 버스 · 지하철 모두 전체 노선이 아니라 실제 탑승~하차 구간(fp.pts)을 기준으로 확대·축소
    const pts = fp.pts;
    if (pts.length >= 2) {
      const maxZoom = fp.step.kind === 'walk' ? 18 : fp.step.kind === 'bus' ? 17 : fp.step.kind === 'subway' ? 15 : 14;
      const paddingTopLeft: [number, number] = fp.step.kind === 'walk' ? [80, 88] : fp.step.kind === 'bus' ? [64, 80] : [56, 76];
      const paddingBottomRight: [number, number] = fp.step.kind === 'walk' ? [80, 108] : fp.step.kind === 'bus' ? [64, 108] : [56, 108];
      map.flyToBounds(L.latLngBounds(pts.map((pt) => [pt.lat, pt.lng] as L.LatLngTuple)), {
        paddingTopLeft,
        paddingBottomRight,
        maxZoom,
        duration,
      });
    }
  };

  useEffect(() => {
    focusPlayFracRef.current = 0;
    setFocusPlayFrac(null);
  }, [focusedMove?.from.id, focusedMove?.to.id]);

  useEffect(() => {
    if (!focusedMove || !playing || !focusedParts.length) {
      if (!playing) return;
      setFocusPlayFrac(null);
      return;
    }
    const totalSec = totalFocusedSimSeconds(focusedParts);
    let raf = 0;
    let last = performance.now();
    let p = focusPlayFracRef.current;
    if (p >= 0.995 || p <= 0) p = 0.0005;
    focusPlayFracRef.current = p;
    setFocusPlayFrac(p);
    let prevStepIdx = -1;
    const tick = (now: number) => {
      const dt = Math.max(0, Math.min(0.1, (now - last) / 1000));
      last = now;
      if (!isScrubbingRef.current) {
        p = focusPlayFracRef.current + dt / totalSec;
        if (p >= 1) {
          // 표준: 재생이 끝나면 자동 반복하지 않고 정지하며, 다시 재생을 누르면 처음부터 시작한다
          focusPlayFracRef.current = 1;
          setFocusPlayFrac(1);
          onTogglePlay?.();
          return;
        }
        focusPlayFracRef.current = p;
        setFocusPlayFrac(p);
      } else {
        p = focusPlayFracRef.current;
      }
      const curPart = focusedParts.find((fp) => p <= fp.simFrac1 + 1e-6) ?? focusedParts[focusedParts.length - 1];
      if (curPart && curPart.idx !== prevStepIdx) {
        prevStepIdx = curPart.idx;
        flyToStepPart(curPart, 0.5);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusedMove, playing, focusedParts]);

  // 위치 추적: 타고 있는 구간이 바뀌면 그 구간을 비춘다
  const rideIdx = ride.on && !playing ? ride.overlay?.stepPart.idx ?? null : null;
  useEffect(() => {
    if (rideIdx !== null && focusedParts[rideIdx]) flyToStepPart(focusedParts[rideIdx], 0.5);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rideIdx]);

  const jumpToFocusedStep = (stepIdx: number) => {
    const fp = focusedParts[stepIdx];
    if (!fp) return;
    const nextP = checkpointFracForStep(focusedParts, stepIdx);
    focusPlayFracRef.current = nextP;
    setFocusPlayFrac(nextP);
    flyToStepPart(fp, 0.4);
  };

  const scrubFocusedProgress = (nextP: number) => {
    const clamped = Math.max(0.0005, Math.min(0.9995, nextP));
    focusPlayFracRef.current = clamped;
    setFocusPlayFrac(clamped);
    const curPart = focusedParts.find((fp) => clamped <= fp.simFrac1 + 1e-6) ?? focusedParts[focusedParts.length - 1];
    if (curPart) flyToStepPart(curPart, 0.25);
  };

  const liveOverlay = useMemo(() => {
    if (focusedMove && focusedParts.length) {
      if (ride.on && !playing) return ride.overlay;
      if (focusPlayFrac !== null) return resolveLiveTransitFromProgress(focusedParts, focusPlayFrac);
      if (myLoc.loc) return resolveLiveTransitFromGps(focusedParts, myLoc.loc);
    }
    return null;
  }, [focusedMove, focusedParts, focusPlayFrac, myLoc.loc, ride.on, ride.overlay, playing]);

  const preloadSubwayRegion = useMemo(() => {
    if (liveOverlay?.enhanced === 'subway' && liveOverlay.activeSubwayRegion) return liveOverlay.activeSubwayRegion;
    const subPart = focusedParts.find((fp) => (fp.step.kind === 'subway' || fp.step.kind === 'transfer') && (fp.step.region || fp.step.lineId));
    return subPart ? subPart.step.region || (subPart.step.lineId?.includes('-') ? subPart.step.lineId.split('-')[0] : null) : null;
  }, [liveOverlay, focusedParts]);
  const activeSubwayCc = focusedMove?.cc ?? 'kr';
  useEffect(() => {
    if (!preloadSubwayRegion) {
      setSubwayRegionMap(null);
      return;
    }
    let alive = true;
    void loadSubwayRegionMap(activeSubwayCc, preloadSubwayRegion).then((res) => {
      if (alive) setSubwayRegionMap(res);
    });
    return () => {
      alive = false;
    };
  }, [activeSubwayCc, preloadSubwayRegion]);

  // 상단 단추로 켠 지하철 노선(타는 노선이 위에 오도록 맨 뒤에 깐다)
  useEffect(() => {
    const map = mapRef.current;
    linesRef.current.subway = subwayLines.flatMap((ln) => ln.trackPolylines.map((t) => t.map((p) => [p.lat, p.lng] as L.LatLngTuple)));
    placeBadgesRef.current();
    if (!map || !subwayLines.length) return;
    const grp = L.layerGroup();
    for (const ln of subwayLines) {
      L.polyline(ln.trackPolylines.map((t) => t.map((p) => [p.lat, p.lng] as L.LatLngTuple)), { color: ln.color, weight: 3.5, opacity: 0.6 })
        .bindTooltip(subwayLineLabel(ln.name), { sticky: true })
        .addTo(grp);
    }
    grp.addTo(map);
    grp.eachLayer((l) => (l as L.Polyline).bringToBack());
    return () => {
      grp.remove();
    };
  }, [subwayLines]);

  // 1) 정적/준정적 배경 오버레이(버스 전체 노선 · 정거장 통과 상태 · 지하철 전체 노선도): 구간이나 통과 정거장이 바뀔 때만 갱신 (60fps DOM 파괴 방지)
  const liveBgKey = liveOverlay
    ? [
        liveOverlay.enhanced,
        liveOverlay.stepPart.idx,
        liveOverlay.passingStopIdx ?? -1,
        liveOverlay.isTransferStop ? 1 : 0,
        liveOverlay.activeSubwayLineId ?? '',
        liveOverlay.activeSubwayLineIds.join(','),
      ].join('|')
    : '';
  const liveOverlayRef = useRef(liveOverlay);
  liveOverlayRef.current = liveOverlay;

  useEffect(() => {
    const grp = liveLayerRef.current;
    if (!grp) return;
    grp.clearLayers();
    const cur = liveOverlayRef.current;
    const map = mapRef.current;
    const tilePane = map?.getPane('tilePane');
    const isSubwayLive = cur?.enhanced === 'subway';
    if (tilePane) tilePane.classList.toggle(styles.tileSubwayDim, isSubwayLive);
    if (!cur) return;
    // 표준: 시내버스 전체 노선(점선)·정류장은 버스 탑승~하차 구간에서만 출력
    if (cur.enhanced === 'bus' && cur.stepPart.fullRoutePts && cur.stepPart.fullRoutePts.length >= 2) {
      const fullLL = cur.stepPart.fullRoutePts.map((p) => [p.lat, p.lng] as L.LatLngTuple);
      L.polyline(fullLL, { color: '#ffffff', weight: 5.8, opacity: 0.82, interactive: false }).addTo(grp);
      L.polyline(fullLL, { color: cur.stepPart.color, weight: 3.8, dashArray: '8 5', opacity: 0.92, interactive: false }).addTo(grp);
      for (const sp of cur.stepPart.fullRouteStops ?? cur.stepPart.fullRoutePts) {
        L.circleMarker([sp.lat, sp.lng], {
          radius: 2.4,
          color: cur.stepPart.color,
          weight: 1.4,
          fillColor: '#ffffff',
          fillOpacity: 0.75,
          opacity: 0.5,
          interactive: false,
        }).addTo(grp);
      }
    }
    if ((cur.enhanced === 'bus' || cur.enhanced === 'subway') && !cur.isTransferStop) {
      const rStops = cur.stepPart.stopMarkers ?? cur.stepPart.pts;
      const fracs = cur.stepPart.stopProgressFracs ?? [];
      for (let si = 0; si < rStops.length; si++) {
        const sp = rStops[si];
        const f = fracs[si] ?? si / Math.max(1, rStops.length - 1);
        const isPassing = si === cur.passingStopIdx || Math.abs(f - cur.stepFrac) <= 0.04;
        const isPassed = !isPassing && f < cur.stepFrac;
        if (isPassing) {
          L.circleMarker([sp.lat, sp.lng], {
            radius: 9,
            color: cur.stepPart.color,
            weight: 2,
            fillColor: cur.stepPart.color,
            fillOpacity: 0.16,
            interactive: false,
          }).addTo(grp);
        }
        L.circleMarker([sp.lat, sp.lng], {
          radius: isPassing ? 5.5 : 4,
          color: isPassed ? '#ffffff' : cur.stepPart.color,
          weight: 2,
          fillColor: isPassed ? cur.stepPart.color : '#ffffff',
          fillOpacity: 1,
          interactive: false,
        }).addTo(grp);
      }
    }
    if (isSubwayLive && subwayRegionMap) {
      const activeSet = new Set(
        cur.activeSubwayLineIds.length
          ? cur.activeSubwayLineIds
          : cur.activeSubwayLineId
            ? [cur.activeSubwayLineId]
            : [],
      );
      for (const ln of subwayRegionMap.lines) {
        const isUsed = activeSet.has(ln.id);
        const srcPolys = ln.trackPolylines.length ? ln.trackPolylines : ln.polylines;
        for (const poly of srcPolys) {
          const lls = poly.map((p) => [p.lat, p.lng] as L.LatLngTuple);
          if (lls.length < 2) continue;
          L.polyline(lls, {
            color: '#ffffff',
            weight: isUsed ? 6.5 : 5.2,
            opacity: isUsed ? 0.88 : 0.68,
            interactive: false,
          }).addTo(grp);
          L.polyline(lls, {
            color: ln.color,
            weight: isUsed ? 4.8 : 3.0,
            opacity: isUsed ? 0.96 : 0.42,
            interactive: false,
          }).addTo(grp);
        }
      }
    }
  }, [liveBgKey, subwayRegionMap]);

  // 2) 매 프레임 이동하는 마커 · 링 · HUD · 보행 궤적: DOM을 재생성하지 않고 setLatLng()으로 부드럽게 이동
  useEffect(() => {
    const grp = simLayerRef.current;
    if (!grp) return;
    if (!liveOverlay) {
      grp.clearLayers();
      simMarkerRef.current = null;
      simRingRef.current = null;
      simHudRef.current = null;
      simWalkLineRef.current = null;
      simStyleKeyRef.current = '';
      simHudKeyRef.current = '';
      return;
    }
    const ll: L.LatLngTuple = [liveOverlay.pt.lat, liveOverlay.pt.lng];
    // 걷기 구간 진행 궤적
    if (liveOverlay.stepPart.step.kind === 'walk' && liveOverlay.stepPart.pts.length >= 2) {
      const walkLL: L.LatLngTuple[] = [
        [liveOverlay.stepPart.pts[0].lat, liveOverlay.stepPart.pts[0].lng],
        ll,
      ];
      if (simWalkLineRef.current) simWalkLineRef.current.setLatLngs(walkLL);
      else {
        simWalkLineRef.current = L.polyline(walkLL, {
          color: '#0f172a',
          weight: 5,
          dashArray: '4 6',
          opacity: 0.95,
          interactive: false,
        }).addTo(grp);
      }
    } else if (simWalkLineRef.current) {
      grp.removeLayer(simWalkLineRef.current);
      simWalkLineRef.current = null;
    }

    // 이동 마커 · 외곽 링
    if (liveOverlay.source === 'sim') {
      const mColor = liveOverlay.stepPart.step.kind === 'walk' ? '#0f172a' : liveOverlay.stepPart.color;
      const iconId = moverIconFor(liveOverlay.stepPart.step.kind, focusedMove?.move);
      const styleKey = `${iconId}|${mColor}`;
      if (!simRingRef.current) {
        simRingRef.current = L.circleMarker(ll, {
          radius: 17,
          color: mColor,
          weight: 2.2,
          fillColor: mColor,
          fillOpacity: 0.14,
          interactive: false,
        }).addTo(grp);
      } else {
        simRingRef.current.setLatLng(ll);
        if (simStyleKeyRef.current !== styleKey) {
          simRingRef.current.setStyle({ color: mColor, fillColor: mColor });
        }
      }
      if (!simMarkerRef.current) {
        simMarkerRef.current = L.marker(ll, {
          icon: moverDivIcon(iconId, mColor),
          interactive: false,
          keyboard: false,
          zIndexOffset: 1200,
        }).addTo(grp);
      } else {
        simMarkerRef.current.setLatLng(ll);
        if (simStyleKeyRef.current !== styleKey) {
          simMarkerRef.current.setIcon(moverDivIcon(iconId, mColor));
        }
      }
      simStyleKeyRef.current = styleKey;
    } else {
      if (simRingRef.current) { grp.removeLayer(simRingRef.current); simRingRef.current = null; }
      if (simMarkerRef.current) { grp.removeLayer(simMarkerRef.current); simMarkerRef.current = null; }
      simStyleKeyRef.current = '';
    }

    // 따라다니는 실시간 HUD 라벨
    if (liveOverlay.liveLabel) {
      const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      const hudKey = `${liveOverlay.stepPart.color}|${liveOverlay.liveLabel}`;
      if (!simHudRef.current) {
        const hudIcon = L.divIcon({
          className: styles.liveHud,
          html: `<span style="--hud-color:${liveOverlay.stepPart.color}"><i></i>${esc(liveOverlay.liveLabel)}</span>`,
          iconSize: [0, 0],
          iconAnchor: [0, 0],
        });
        simHudRef.current = L.marker(ll, { icon: hudIcon, interactive: false, keyboard: false }).addTo(grp);
      } else {
        simHudRef.current.setLatLng(ll);
        if (simHudKeyRef.current !== hudKey) {
          simHudRef.current.setIcon(
            L.divIcon({
              className: styles.liveHud,
              html: `<span style="--hud-color:${liveOverlay.stepPart.color}"><i></i>${esc(liveOverlay.liveLabel)}</span>`,
              iconSize: [0, 0],
              iconAnchor: [0, 0],
            }),
          );
        }
      }
      simHudKeyRef.current = hudKey;
    } else if (simHudRef.current) {
      grp.removeLayer(simHudRef.current);
      simHudRef.current = null;
      simHudKeyRef.current = '';
    }
  }, [liveOverlay, focusedMove?.move]);

  useEffect(() => {
    const layer = actualRef.current;
    if (!layer) return;
    layer.clearLayers();
    linesRef.current.actual = actual?.days.map((d) => trackPoints(d).map((p) => [p.lat, p.lng] as L.LatLngTuple)) ?? [];
    placeBadgesRef.current();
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
    // 하루만 그렸거나 강조할 것이 없으면 모두 또렷하게(흐리게 하면 지하철 노선에 묻힌다)
    boxRef.current?.classList.toggle(styles.clear, dayOnlyRef.current || (!focus && !playId));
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
  }, [focus, entries, playId, legs, roads, routeLines, onlyDay]);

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
        from: segs.filter((x) => x.b === s).map((x) => ({ k: markers.findIndex((m) => m.s === x.a), path: x.pts.slice(1, -1).map(([lat, lng]) => ({ lat, lng })) })).filter((l) => l.k >= 0),
      })),
      playId,
    );
    // 앞으로 갈 때만 점이 길을 따라간다. 갈라진 일행이면 바로 앞 칸이 아니라 그 사람이 있던 곳에서 온다
    const order = markers.map((m) => m.s.root.id);
    const ways = segs.filter((x) => x.b.root.id === playId);
    const seg = before && order.indexOf(before) === order.indexOf(playId) - 1 ? ways.find((x) => x.a.root.id === before) ?? ways[0] : undefined;
    let raf = 0;
    let timer = 0;
    let dot: L.Marker | null = null;
    let started = false;
    const move = () => {
      if (started) return;
      started = true;
      if (!seg || still) return;
      const lls = seg.pts;
      const midLat = (lls[0][0] + lls[lls.length - 1][0]) / 2;
      const k = Math.cos((midLat * Math.PI) / 180);
      const at = alongPath(lls.map(([lat, lng]) => [lng * k, lat]));
      if (!at) return;
      const iconId = moverIconFor(undefined, seg.b.root.move, `${seg.b.root.name} ${seg.b.root.memo ?? ''}`);
      const d = L.marker(lls[0], { icon: moverDivIcon(iconId, 'var(--alert)'), interactive: false, keyboard: false, zIndexOffset: 1200 }).addTo(map);
      dot = d;
      const dur = Math.min(1800, moveDuration(seg.a.root as LatLng, seg.b.root as LatLng));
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
        // flyToBounds 완료를 무한정 기다리면 STEP_MS(2.2초) 안에 마커가 출발도 못 하고 지워지므로,
        // 카메라 이동 시작 직후(120ms) 마커가 동시에 경로를 따라 이동하도록 시작한다.
        map.flyToBounds(bounds, { padding: [PLAY_PAD, PLAY_PAD], maxZoom: PLAY_MAX_ZOOM, duration: 0.55 });
        timer = window.setTimeout(move, 120);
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

  const seenReset = useRef(resetSeq);
  useEffect(() => {
    if (seenReset.current === resetSeq) return;
    seenReset.current = resetSeq;
    fitAll();
  }, [resetSeq]);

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
    // 후보를 견주는 동안의 보기는 focusBounds만 옮긴다(이름표를 눌러 후보를 바꿔도 지도가 튀지 않게)
    if (candidates) return;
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
    // 위치(entry) 선택 시에는 focusBounds(해당 일 ↔ 전체 일정 토글)가 카메라 이동을 담당하므로 중복 flyTo 생략
    if (selected.kind === 'entry' && highlightPin) return;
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

  // 위치 선택 시 해당 좌표에 2회 확장되는 강조 펄스 애니메이션 표시
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !highlightPin) return;
    const icon = L.divIcon({
      className: styles.pinPulse,
      html: '<span class="p1"></span><span class="p2"></span>',
      iconSize: [52, 52],
      iconAnchor: [26, 26],
    });
    const m = L.marker([highlightPin.lat, highlightPin.lng], {
      icon,
      interactive: false,
      keyboard: false,
      zIndexOffset: 1150,
    }).addTo(map);
    const t = window.setTimeout(() => m.remove(), 1450);
    return () => {
      window.clearTimeout(t);
      m.remove();
    };
  }, [highlightPin]);

  // 지도 상자 크기가 바뀌면(후보 검토를 시작 · 끝냄) 빈 자리 없이 다시 채운다
  useEffect(() => {
    const el = mapRef.current?.getContainer();
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => mapRef.current?.invalidateSize());
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // 검토 중인 일정의 모든 후보: 기호와 이름표. 이름표 자리는 배율이 바뀔 때마다 서로 겹치지 않게 다시 고른다
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !candidates?.length) return;
    const layer = L.layerGroup().addTo(map);
    const draw = () => {
      layer.clearLayers();
      const { x: w, y: h } = map.getSize();
      if (!w || !h) return;
      const pts = candidates.map((c) => map.latLngToContainerPoint([c.lat, c.lng]));
      const segs: Seg[] = linesRef.current.route.flatMap((line) => {
        const px = line.map((ll) => map.latLngToContainerPoint(ll));
        return px.slice(1).map((q, i): Seg => [px[i].x, px[i].y, q.x, q.y]);
      });
      const fs = 12.5 * mapFontScale;
      const texts = candidates.map((c) => [`${c.badge} ${c.name}`, ...(c.note ? [c.note] : [])]);
      const spots = placeCallouts(
        candidates.map((c, i) => ({ x: pts[i].x, y: pts[i].y, lines: texts[i], first: c.active })),
        segs.filter(([x1, y1, x2, y2]) => Math.max(x1, x2) > 0 && Math.max(y1, y2) > 0 && Math.min(x1, x2) < w && Math.min(y1, y2) < h),
        { x0: 4, y0: 4, x1: w - 56, y1: h - 4 },
        (t) => textWidth(t, fs) * 1.08,
      );
      candidates.forEach((c, i) => {
        const el = document.createElement('div');
        const mark = document.createElement('b');
        mark.textContent = c.badge;
        el.append(mark);
        const at = spots[i];
        if (at || c.active) {
          const name = document.createElement('span');
          name.textContent = texts[i][0];
          if (texts[i][1]) {
            const note = document.createElement('small');
            note.textContent = texts[i][1];
            name.append(note);
          }
          if (at) {
            const [dx, dy] = [at.ax - pts[i].x, at.ay - pts[i].y];
            const lead = document.createElement('i');
            lead.style.cssText = `width:${Math.hypot(dx, dy)}px;transform:rotate(${Math.atan2(dy, dx)}rad)`;
            el.prepend(lead);
            name.style.cssText = at.side > 0 ? `left:calc(50% + ${dx}px)` : `right:calc(50% - ${dx}px)`;
            name.style.bottom = `calc(50% - ${dy}px)`;
          } else name.style.cssText = 'left:50%;top:calc(100% + 4px);transform:translateX(-50%)';
          el.append(name);
        }
        const size = c.active ? 32 : 24;
        L.marker([c.lat, c.lng], {
          icon: L.divIcon({ className: `${styles.candidate} ${c.active ? styles.candidateOn : ''}`, html: el, iconSize: [size, size], iconAnchor: [size / 2, size / 2] }),
          keyboard: false,
          zIndexOffset: c.active ? 1100 : 900,
        })
          .on('click', () => cb.current.onCandidate?.(c.altIndex))
          .addTo(layer);
      });
    };
    draw();
    map.on('zoomend resize', draw);
    return () => {
      map.off('zoomend resize', draw);
      layer.remove();
    };
  }, [candidates, mapFontScale, legs, roads]);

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

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focusBounds?.pts?.length) return;
    // 검토를 시작하며 지도 높이가 바뀌었을 수 있다
    map.invalidateSize({ pan: false });
    const pts = focusBounds.pts.map((p) => [p.lat, p.lng] as L.LatLngTuple);
    if (pts.length === 1) {
      map.flyTo(pts[0], Math.max(map.getZoom(), 14), { duration: 0.6 });
    } else {
      // 후보를 견줄 때는 오른쪽 지도 단추 자리를 더 비운다
      map.flyToBounds(L.latLngBounds(pts), { paddingTopLeft: [48, 48], paddingBottomRight: [candidates?.some((c) => c.note) ? 170 : candidates ? 96 : 48, 48], maxZoom: 15, duration: 0.6 });
    }
  }, [focusBounds]);

  const myAt = ride.fix ?? myLoc.loc ?? here;
  useEffect(() => {
    const grp = myLocLayerRef.current;
    if (!grp) return;
    grp.clearLayers();
    if (!myAt) return;
    const { lat, lng, accuracy } = myAt;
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
  }, [myAt]);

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
          onExitFocusedMove?.();
          onResetExtra?.();
          refocusRemote(e);
        }}
        review={review}
        located={myLoc.located}
        locating={myLoc.locating}
        onToggleLocate={myLoc.toggle}
        layerMode={onToggleLayer ? 'street' : undefined}
        onToggleLayer={onToggleLayer}
        showRoadSetting={false}
        showLegendSetting
      />
      {focusedMove && (
        <div className={styles.focusPill}>
          <span className={styles.focusLabel}>
            {focusedMove.from.name} - {focusedMove.to.name}
          </span>
          {onOpenFocusedMoveDetail && (
            <button type="button" className={styles.focusDetail} onClick={onOpenFocusedMoveDetail}>
              상세
            </button>
          )}
          {onExitFocusedMove && (
            <button type="button" className={styles.focusExit} onClick={onExitFocusedMove}>
              전체 경로 보기 ×
            </button>
          )}
        </div>
      )}
      {focusedMove && focusedParts.length > 0 && (
        <div className={`cg-map-play-hud ${styles.simBar}`}>
          <div className={styles.simTop}>
            <button
              type="button"
              className={styles.simBtn}
              title="이전 구간 · 환승"
              aria-label="이전 구간 · 환승"
              onClick={() => jumpToFocusedStep(prevStepIndexForFocus(focusedParts, liveOverlay))}
            >
              <svg className="ico ico-14" aria-hidden="true"><use href="/icons.svg#i-chevl" /></svg>
            </button>
            <button
              type="button"
              className={styles.simBtn}
              title={playing ? '일시정지' : '구간 시뮬레이션 재생'}
              aria-label={playing ? '일시정지' : '구간 시뮬레이션 재생'}
              aria-pressed={!!playing}
              onClick={onTogglePlay}
            >
              <svg className="ico ico-14" aria-hidden="true"><use href={`/icons.svg#i-${playing ? 'pause' : 'play'}`} /></svg>
            </button>
            <RideTrackButton
              view={ride}
              onStart={() => {
                if (playing) onTogglePlay?.();
                focusPlayFracRef.current = 0;
                setFocusPlayFrac(null);
              }}
            />
            <button
              type="button"
              className={styles.simBtn}
              title="다음 구간 · 환승"
              aria-label="다음 구간 · 환승"
              onClick={() => jumpToFocusedStep(nextStepIndexForFocus(focusedParts, liveOverlay))}
            >
              <svg className="ico ico-14" aria-hidden="true"><use href="/icons.svg#i-chevr" /></svg>
            </button>
            <span className={styles.simStatus}>
              {ride.status && !playing
                ? ride.status
                : liveOverlay?.liveLabel
                ? liveOverlay.liveLabel
                : liveOverlay
                  ? `${liveOverlay.stepPart.label} · ${liveOverlay.stepPart.step.destName} (${Math.round(liveOverlay.stepFrac * 100)}%)`
                  : `${focusedMove.from.name} → ${focusedMove.to.name} · ${formatMinutes(focusedParts.reduce((a, b) => a + b.weightMin, 0))}`}
            </span>
          </div>
          <div className={styles.simTrack}>
            {focusedParts.map((fp) => (
              <button
                key={`sseg-${fp.idx}`}
                type="button"
                className={`${styles.simSeg} ${liveOverlay?.stepPart.idx === fp.idx ? styles.simSegOn : ''} ${fp.step.kind === 'transfer' ? styles.simSegXfer : ''}`}
                style={{ flex: fp.simSec, background: fp.color }}
                title={fp.label}
                aria-label={`${fp.label} 구간으로 이동`}
                onClick={() => jumpToFocusedStep(fp.idx)}
              />
            ))}
          </div>
          <input
            type="range"
            className={styles.simRange}
            min={0}
            max={1000}
            value={Math.round((ride.on && !playing ? ride.simFrac : focusPlayFrac ?? 0) * 1000)}
            disabled={ride.on && !playing}
            aria-label="이동 시뮬레이션 진행률"
            onPointerDown={() => { isScrubbingRef.current = true; }}
            onPointerUp={() => { isScrubbingRef.current = false; }}
            onPointerCancel={() => { isScrubbingRef.current = false; }}
            onChange={(e) => scrubFocusedProgress(Number(e.target.value) / 1000)}
          />
          <RideTrackNote view={ride} />
        </div>
      )}
      {!focusedMove && playing && playId && (() => {
        const stops = stopsOf(entries, party);
        const curIdx = stops.findIndex((s) => s.root.id === playId);
        if (curIdx < 0) return null;
        const curStop = stops[curIdx];
        const way = stopLegs(stops, party).find((l) => l.to === curIdx);
        const prevStop = way ? stops[way.from] : null;
        const hudIcon = moverIconFor(undefined, curStop.root.move, curStop.root.name);
        const pct = Math.round(((curIdx + 1) / Math.max(1, stops.length)) * 100);
        return (
          <div className={`cg-map-play-hud ${styles.simBar}`} role="status" aria-label="경로 재생 보조 정보">
            <div className={styles.simTop}>
              <svg className="ico ico-14" aria-hidden="true"><use href={`/icons.svg#${hudIcon}`} /></svg>
              <span className={styles.simStatus}>
                {prevStop
                  ? `${prevStop.root.name} → ${curStop.root.name}${curStop.root.move?.by ? ` · ${curStop.root.move.by}` : ''}`
                  : curStop.root.name}
              </span>
              <span style={{ color: 'var(--muted)', fontVariantNumeric: 'tabular-nums' }}>{curIdx + 1}/{stops.length}</span>
            </div>
            <div className={styles.playHudBar}>
              <div className={styles.playHudFill} style={{ width: `${Math.max(4, Math.min(100, pct))}%` }} />
            </div>
          </div>
        );
      })()}
      <LockToast toast={lock.toast} onUnlock={lock.unlock} />
      {showLegend && ((focusedMove && focusedParts.length > 0) || routeDays.length > 0) && (
        <div className="cg-map-corner">
          {focusedMove && focusedParts.length > 0 ? (
            <div className="cg-map-legend" role="group" aria-label="이동 세부 구간 범례">
              {focusedParts.map((fp) => {
                const isActive = liveOverlay?.stepPart.idx === fp.idx;
                return (
                  <button
                    key={`leg-step-${fp.idx}`}
                    type="button"
                    className={`${regionStyles.dayBtn} ${isActive ? regionStyles.dayBtnOn : ''}`}
                    aria-pressed={isActive}
                    title={`${fp.label} 구간 확대 보기`}
                    onClick={() => jumpToFocusedStep(fp.idx)}
                  >
                    <span className="cg-map-swatch" style={{ background: fp.color, borderColor: fp.color }} />
                    <span>{fp.label}</span>
                  </button>
                );
              })}
            </div>
          ) : (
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
          )}
        </div>
      )}
    </>
  );
}
