import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MutableRefObject, type PointerEvent as RPointerEvent } from 'react';
import { LEVEL_FILL, levelOf, levelRanges } from './levels';
import { EDGE_MARGIN_PX, EDGE_MIN_PX, buildEdges, drawEdges, type EdgeFrame } from './regionEdges';
import { DOT_R, LINE_PX, overlaps, placeCallouts, segHitsBox, type Box, type Seg } from './callouts';
import { dayFramePoints } from './playFrame';
import { asksToMove, useMapLock, type LockedGesture } from './mapLock';
import { LockToast, refocusRemote } from './MapLockParts';
import { MapRemote } from './MapRemote';
import { buildRouteDays, type GeoViewport } from './mapViewport';
import { isLegendShown } from './SettingsParts';
import { useSettings } from '../services/settings';
import { clipRing, contains, coveredCountry, inRing, loadGeo, loadWorld, pickFeature, polygonsOf, type GeoFeature } from '../services/geo';
import { loadRoadArea, roadLinesIn } from '../services/roads';
import styles from './RegionMap.module.css';

const W = 480;
const H = 530;
const PAD = 24;
/** 최소 배율(1 미만 축소 → 주변국 · 동아시아 조망, Common GUI map-viewport-cull) */
const MIN_ZOOM = 0.06;
/** 가장 크게 볼 때의 배율(한국 지도). 일본이 들어간 넓은 지도는 화면 폭이 경도 MIN_VIEW_DEG쯤 될 때까지 키운다 */
const MAX_ZOOM = 24;
const MIN_VIEW_DEG = 0.5;
/** 이만큼(px) 움직여야 끌기로 본다. 덜 움직이면 누르기(구역 고르기) */
const DRAG_PX = 4;
/** 도로 배경 표시 · 요청 축척 기준: 위도 1°당 화면 260px 미만이면 숨기고 요청도 멈춘다(Common GUI map-dynamic-roads-threshold) */
const ROAD_MIN_PX_PER_DEG = 260;

/** 보이는 범위(viewBox). 높이는 늘 w * H / W */
interface View { x: number; y: number; w: number }
const HOME: View = { x: 0, y: 0, w: W };

/** 너무 작거나 크지 않게, 화면 가운데가 세계 범위를 크게 벗어나지 않게 */
function clampView(v: View, maxZoom: number): View {
  const maxW = W / MIN_ZOOM;
  const w = Math.min(maxW, Math.max(W / maxZoom, v.w));
  const h = (w * H) / W;
  const padX = Math.max(W * 4, w);
  const padY = Math.max(H * 4, h);
  return {
    w,
    x: Math.min(W + padX - w / 2, Math.max(-padX - w / 2, v.x)),
    y: Math.min(H + padY - h / 2, Math.max(-padY - h / 2, v.y)),
  };
}

/** 점들이 다 들어오는 보기(가장자리는 FIT_MARGIN만큼 남기고, 이 지도의 가장 큰 배율까지) */
function fitPoints(pts: number[][], maxZoom: number): View {
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const w = Math.min(W / MIN_ZOOM, Math.max(W / maxZoom, (x1 - x0) / (1 - FIT_MARGIN * 2), ((y1 - y0) * W) / H / (1 - FIT_MARGIN * 2)));
  const h = (w * H) / W;
  return clampView({ w, x: (x0 + x1) / 2 - w / 2, y: (y0 + y1) / 2 - h / 2 }, maxZoom);
}

/** 처음 보기 범위에서 뺄 작은 조각(km²). 독도(약 0.19km²) 같은 먼 바위섬이 지도를 작게 만들지 않게 */
const HOME_MIN_KM2 = 1;

function homeView(features: GeoFeature[], pt: (c: number[]) => number[]): View {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  let skipped = false;
  for (const f of features) {
    for (const [outer] of polygonsOf(f)) {
      let twice = 0;
      let lat = 0;
      for (let i = 0, j = outer.length - 1; i < outer.length; j = i++) {
        twice += (outer[j][0] - outer[i][0]) * (outer[j][1] + outer[i][1]);
        lat += outer[i][1];
      }
      const km2 = (Math.abs(twice) / 2) * 111.32 * 110.57 * Math.cos(((lat / outer.length) * Math.PI) / 180);
      if (km2 < HOME_MIN_KM2) {
        skipped = true;
        continue;
      }
      for (const c of outer) {
        const [x, y] = pt(c);
        x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
      }
    }
  }
  if (!skipped || !(x1 > x0 && y1 > y0)) return HOME;
  const w = W / Math.max(1, Math.min((W - PAD * 2) / (x1 - x0), (H - PAD * 2) / (y1 - y0)));
  return { w, x: (x0 + x1) / 2 - w / 2, y: (y0 + y1) / 2 - (w * H) / W / 2 };
}

const GLIDE_MS = 800;
const SETTLE_MS = 140;
type Size = [number, number];

/** SVG 좌표 1단위가 실제 화면 몇 CSS px인지(preserveAspectRatio meet) */
function pxPerUnit(v: View, [bw, bh]: Size) {
  return Math.min(bw / v.w, bh / ((v.w * H) / W));
}

/** 실제 컨테이너 크기(clientWidth × clientHeight) 기반 가시 영역(지도 좌표) + 여유 */
function visibleRect(v: View, size: Size, marginPx = 0) {
  const ppu = pxPerUnit(v, size);
  const hw = (size[0] / 2 + marginPx) / ppu;
  const hh = (size[1] / 2 + marginPx) / ppu;
  const cx = v.x + v.w / 2;
  const cy = v.y + (v.w * H) / W / 2;
  return { x0: cx - hw, y0: cy - hh, x1: cx + hw, y1: cy + hh, ppu };
}

function edgeFrame(views: View[], size: Size): EdgeFrame {
  let [x0, y0, x1, y1, ppu] = [Infinity, Infinity, -Infinity, -Infinity, 0];
  for (const v of views) {
    const r = visibleRect(v, size, EDGE_MARGIN_PX);
    x0 = Math.min(x0, r.x0); y0 = Math.min(y0, r.y0); x1 = Math.max(x1, r.x1); y1 = Math.max(y1, r.y1);
    ppu = Math.max(ppu, r.ppu);
  }
  return { x0, y0, x1, y1, tol: EDGE_MIN_PX / ppu, digits: Math.min(4, Math.max(1, Math.ceil(Math.log10(8 * ppu)))) };
}

/** (px, py) 자리를 그대로 둔 채 factor배 확대 · 축소한다(MIN_ZOOM까지 축소 허용) */
function zoomAt(v: View, factor: number, px: number, py: number, maxZoom: number): View {
  const w = Math.min(W / MIN_ZOOM, Math.max(W / maxZoom, v.w / factor));
  const r = w / v.w;
  return clampView({ w, x: px - (px - v.x) * r, y: py - (py - v.y) * r }, maxZoom);
}

const RETRY_MS = 30_000;
function useRetry(failed: boolean) {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!failed) return;
    const again = () => setN((v) => v + 1);
    const timer = window.setTimeout(again, RETRY_MS);
    window.addEventListener('online', again);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('online', again);
    };
  }, [failed, n]);
  return n;
}

interface Props {
  /** PlanPage의 .cg-map-card/.cg-map-body 안에 직접 넣을 때 true(중복 카드 감싸기 생략) */
  embedded?: boolean;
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
  geoKey: string | string[];
  detailKeys?: string[];
  counts: Record<string, number>;
  selected?: string;
  marked?: string[];
  onPick?: (code: string) => void;
  route?: RouteStop[];
  actualPaths?: { lat: number; lng: number }[][];
  routeLines?: boolean;
  focused?: boolean;
  /** 범례에서 일차 강조용으로 현재 선택된 날짜(YYYY-MM-DD) */
  selectedDate?: string | null;
  onSelectDay?: (date: string) => void;
  onRouteHover?: (id: string | null) => void;
  onRouteSelect?: (id: string) => void;
  playId?: string | null;
}

export interface RouteStop {
  id: string;
  n: number;
  lat: number;
  lng: number;
  label: string;
  title: string;
  regionCode?: string;
  on: boolean;
  date?: string;
  via?: { lat: number; lng: number }[];
  road?: { lat: number; lng: number }[];
}

const textWidth = (t: string, fs = 11.5) =>
  [...t].reduce((w, c) => w + (c.charCodeAt(0) > 0x1100 ? fs : fs * 0.56), 0);

let measurer: CanvasRenderingContext2D | null | undefined;
const measured = new Map<string, number>();
function labelWidth(t: string, scale = 1) {
  const fs = 11.5 * scale;
  const key = `${fs.toFixed(1)}|${t}`;
  const hit = measured.get(key);
  if (hit != null) return hit;
  if (measurer === undefined) measurer = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d');
  if (!measurer) return textWidth(t, fs);
  const family = getComputedStyle(document.documentElement).getPropertyValue('--font-body').trim() || 'sans-serif';
  measurer.font = `700 ${fs}px ${family}`;
  const w = measurer.measureText(t).width * 1.04;
  if (document.fonts?.status === 'loaded') measured.set(key, w);
  return w;
}

export function alongPath(pts: number[][]) {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const total = cum[cum.length - 1];
  if (!total) return null;
  return (f: number) => {
    const d = Math.max(0, Math.min(1, f)) * total;
    let i = 1;
    while (i < cum.length - 1 && cum[i] < d) i++;
    const seg = cum[i] - cum[i - 1];
    const t = seg ? (d - cum[i - 1]) / seg : 0;
    return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t];
  };
}

export const easeInOut = (f: number) => (f < 0.5 ? 2 * f * f : 1 - (-2 * f + 2) ** 2 / 2);

export function moveDuration(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const km = Math.hypot((b.lng - a.lng) * Math.cos((((a.lat + b.lat) / 2) * Math.PI) / 180), b.lat - a.lat) * 111.2;
  return Math.min(2000, Math.max(900, 600 + km * 12));
}

type Bounds = [number, number, number, number];

interface AreaLabel {
  code: string;
  text: string;
  level: number;
  c: number[];
  box: Bounds;
  visited: boolean;
  count?: number;
  foreign?: boolean;
}

const AREA_FONT = [12.5, 10.5, 9];
const ROAD_GRID_DEG = 0.25;
const PARENT_YIELD_PX = 320;

/** 8방향 동심원 오프셋 방향 (Common GUI map-admin-label-avoid-omit 표준) */
const AVOID_DIRS: readonly [number, number][] = [
  [0, -1], [0, 1], [1, 0], [-1, 0],
  [0.707, -0.707], [-0.707, -0.707], [0.707, 0.707], [-0.707, 0.707],
];

function pickAreaLabels(
  cands: AreaLabel[],
  vis: { x0: number; y0: number; x1: number; y1: number },
  ppu: number,
  fontScale: number,
  taken: Box[],
  yieldCodes: Set<string>,
  leads: Seg[] = [],
) {
  const placed = [...taken];
  const size = (a: AreaLabel) => (a.box[2] - a.box[0]) * (a.box[3] - a.box[1]);
  const order = [...cands].sort(
    (a, b) => Number(!!a.foreign) - Number(!!b.foreign) || Number(b.visited) - Number(a.visited) || a.level - b.level || size(b) - size(a),
  );
  const out: AreaLabel[] = [];
  for (const a of order) {
    const [cx, cy] = a.c;
    if (cx < vis.x0 || cx > vis.x1 || cy < vis.y0 || cy > vis.y1) continue;
    const sw = (a.box[2] - a.box[0]) * ppu;
    const sh = (a.box[3] - a.box[1]) * ppu;
    if (yieldCodes.has(a.code) && sw > PARENT_YIELD_PX) continue;
    const fs = AREA_FONT[Math.min(a.level, AREA_FONT.length - 1)] * fontScale;
    const tw = textWidth(a.text, fs);
    if (sw < tw * (a.visited ? 0.35 : 0.6) || sh < fs * (a.visited ? 0.6 : 1)) continue;
    const lines = a.count ? 2 : 1;

    const tryPos = (px: number, py: number): Box | null => {
      if (px < a.box[0] || px > a.box[2] || py < a.box[1] || py > a.box[3]) return null;
      if (px < vis.x0 || px > vis.x1 || py < vis.y0 || py > vis.y1) return null;
      const sx = px * ppu;
      const sy = py * ppu;
      const b: Box = {
        x0: sx - tw / 2 - 2,
        y0: sy - fs * 0.85 - 1,
        x1: sx + tw / 2 + 2,
        y1: sy + fs * 0.3 + (lines - 1) * (11 * fontScale) + 1,
      };
      if (placed.some((p) => overlaps(p, b)) || leads.some((s) => segHitsBox(s, b))) return null;
      return b;
    };

    // 1) 중심점 우선 시도 → 2) 겹치면 자기 구역 안에서 8방향 동심원 오프셋 회피 → 3) 불가 시 생략
    let chosen: { c: [number, number]; box: Box } | null = null;
    const b0 = tryPos(cx, cy);
    if (b0) {
      chosen = { c: [cx, cy], box: b0 };
    } else {
      const radii = [fs * 0.95, fs * 1.8, fs * 2.7];
      outer: for (const rPx of radii) {
        const rU = rPx / ppu;
        for (const [dx, dy] of AVOID_DIRS) {
          const nx = cx + dx * rU;
          const ny = cy + dy * rU;
          const b = tryPos(nx, ny);
          if (b) {
            chosen = { c: [nx, ny], box: b };
            break outer;
          }
        }
      }
    }
    if (!chosen) continue;
    placed.push(chosen.box);
    out.push({ ...a, c: chosen.c });
  }
  return out;
}

const FIT_MARGIN = 0.12;
const VISITED_FILL = 'color-mix(in srgb, var(--accent) 22%, var(--surface))';

/**
 * 행정구역 보기 (WebApp Common GUI 지도 표준):
 * - 공유 map.css(.cg-map-*) · z-index 격리(isolation: isolate) · 표준 리모컨(MapRemote)
 * - 실제 컨테이너 크기 기반 컬링 + ResizeObserver + 1배 미만 축소(주변국 세계지도 조망)
 * - 실제 화면 축척(1 / ppu) 보정으로 확대·축소·크게보기에서도 레이블 px 크기 일정 유지 + mapFontScale
 * - 위도 1°당 260px 이상에서만 1°×1° 도로 동적 로딩 · 도로 단계(0/1/2) 반영
 * - 경로 지도 일차별 색 · 클릭 연동 범례(1일차, 2일차, …)
 * - 행정구역도 ↔ 거리 지도 중심 좌표 · 축척 양방향 동기화
 */
export function RegionMap({
  embedded = false,
  geoKey,
  detailKeys,
  counts,
  selected,
  marked,
  onPick,
  route,
  focused,
  selectedDate,
  onSelectDay,
  onRouteHover,
  onRouteSelect,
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
  actualPaths,
  routeLines = true,
}: Props) {
  const settings = useSettings();
  const roadLevel = settings.mapRoadLevel;
  const mapFontScale = settings.mapFontScale;
  const showLegend = isLegendShown(settings.mapShowLegend);

  const lock = useMapLock(locked, onLockedChange);
  const interactive = !lock.locked;
  const interactiveRef = useRef(interactive);
  interactiveRef.current = interactive;
  const lockGestureRef = useRef<(g: LockedGesture) => void>(lock.onGesture);
  lockGestureRef.current = lock.onGesture;
  const lockPtr = useRef<{ id: number; sx: number; sy: number; x: number; y: number; mouse: boolean; asked: boolean } | null>(null);

  const [geo, setGeo] = useState<{ main: GeoFeature[]; detail: GeoFeature[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hover, setHover] = useState<GeoFeature | null>(null);
  const [hoverStop, setHoverStop] = useState<RouteStop[] | null>(null);
  const [view, setView] = useState<View>(HOME);
  const [home, setHome] = useState<View>(HOME);
  const [drawn, setDrawn] = useState<View[]>([HOME]);
  const [size, setSize] = useState<Size>([W, H]);
  const sizeRef = useRef<Size>(size);
  sizeRef.current = size;
  const [dragging, setDragging] = useState(false);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [mover, setMover] = useState<[number, number] | null>(null);
  const prevPlayRef = useRef<string | null>(null);
  const [playView, setPlayView] = useState<View | null>(null);
  const [gliding, setGliding] = useState(false);
  const viewRef = useRef(view);
  viewRef.current = view;
  const userMoveRef = useRef(0);
  const ptrs = useRef(new Map<number, { sx: number; sy: number; x: number; y: number }>());
  const moved = useRef(false);
  const appliedInitialRef = useRef(false);

  const mainKey = (typeof geoKey === 'string' ? [geoKey] : geoKey).join('|');
  const detailKey = (detailKeys ?? []).join('|');
  useEffect(() => setError(null), [mainKey, detailKey]);
  const retry = useRetry(!!error);
  useEffect(() => {
    let alive = true;
    setGeo(null);
    setHover(null);
    setView(HOME);
    setHome(HOME);
    setDrawn([HOME]);
    appliedInitialRef.current = false;
    const detail = detailKey ? detailKey.split('|').map((k) => loadGeo(k).catch(() => [] as GeoFeature[])) : [];
    Promise.all([Promise.all(mainKey.split('|').map((k) => loadGeo(k))), Promise.all(detail)])
      .then(([main, sub]) => {
        if (!alive) return;
        setError(null);
        setGeo({ main: main.flat(), detail: sub.flat() });
      })
      .catch((err: Error) => alive && setError(err.message));
    return () => {
      alive = false;
    };
  }, [mainKey, detailKey, retry]);

  const shapes = useMemo(() => {
    if (!geo) return null;
    const { main, detail } = geo;
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const f of main) {
      const [a, b, c, d] = f.properties.bbox;
      x0 = Math.min(x0, a); y0 = Math.min(y0, b); x1 = Math.max(x1, c); y1 = Math.max(y1, d);
    }
    const k = Math.cos((((y0 + y1) / 2) * Math.PI) / 180);
    const scale = Math.min((W - PAD * 2) / ((x1 - x0) * k), (H - PAD * 2) / (y1 - y0));
    const ox = (W - (x1 - x0) * k * scale) / 2;
    const oy = (H - (y1 - y0) * scale) / 2;
    const pt = ([lng, lat]: number[]) => [ox + (lng - x0) * k * scale, oy + (y1 - lat) * scale];
    const unpt = ([x, y]: number[]) => [x0 + (x - ox) / (k * scale), y1 - (y - oy) / scale];
    const home = homeView(main, pt);
    const hz = W / home.w;
    const maxZoom = Math.max(MAX_ZOOM * hz, W / (k * scale) / MIN_VIEW_DEG);
    const digits = maxZoom > MAX_ZOOM * hz ? 2 : 1;
    const draw = (f: GeoFeature) => {
      const [bw, bs, be, bn] = f.properties.bbox;
      const [x0b, y0b] = pt([bw, bn]);
      const [x1b, y1b] = pt([be, bs]);
      return { f, c: pt(f.properties.center), box: [x0b, y0b, x1b, y1b] as Bounds };
    };
    const detailed = new Set(detail.flatMap((f) => (f.properties.parent ? [f.properties.parent] : [])));
    const top = main.reduce((m, f) => Math.min(m, f.properties.level ?? 1), 9);
    const labelLevel = (f: GeoFeature, sub: boolean) => Math.max(1, (f.properties.level ?? top + (sub ? 1 : 0)) - top + 1);
    return {
      list: main.map(draw), details: detail.map(draw), detailed, labelLevel, pt, unpt, k, scale, maxZoom, digits,
      home: clampView(home, maxZoom),
      topo: buildEdges(main, pt),
      detailTopo: buildEdges(detail, pt),
    };
  }, [geo]);

  // 현재 행정구역도의 중심 좌표(위도·경도)와 Leaflet 축척 배율을 외부로 제공(map-layer-view-sync)
  useEffect(() => {
    if (!viewGetterRef) return;
    viewGetterRef.current = () => {
      if (!shapes) return null;
      const v = viewRef.current;
      const sz = sizeRef.current;
      const [lng, lat] = shapes.unpt([v.x + v.w / 2, v.y + ((v.w * H) / W) / 2]);
      const ppu = pxPerUnit(v, sz);
      const pxPerLng = shapes.k * shapes.scale * ppu;
      const leafletZoom = Math.max(1, Math.min(18, Math.log2((pxPerLng * 360) / 256)));
      return { lat, lng, leafletZoom };
    };
    return () => {
      viewGetterRef.current = null;
    };
  }, [shapes, viewGetterRef]);

  const drawFrame = useMemo(() => edgeFrame(drawn, size), [drawn, size]);
  const areas = useMemo(() => {
    if (!shapes) return null;
    const main = drawEdges(shapes.topo, drawFrame);
    const detail = drawEdges(shapes.detailTopo, drawFrame);
    return {
      list: shapes.list.map((s, i) => ({ ...s, d: main.fills[i] })),
      details: shapes.details.map((s, i) => ({ ...s, d: detail.fills[i] })),
      edges: main.edges,
      detailEdges: detail.edges,
    };
  }, [shapes, drawFrame]);

  const zoomCap = shapes?.maxZoom ?? MAX_ZOOM;
  const zoomCapRef = useRef(zoomCap);
  zoomCapRef.current = zoomCap;

  // 주변국 · 세계지도 (1배 미만 축소 시 동아시아·세계까지 조망할 수 있도록 전체 범위 유지)
  const [world, setWorld] = useState<GeoFeature[]>([]);
  const [worldFailed, setWorldFailed] = useState(false);
  const worldRetry = useRetry(worldFailed);
  useEffect(() => {
    let alive = true;
    loadWorld()
      .then((w) => {
        if (!alive) return;
        setWorld(w);
        setWorldFailed(false);
      })
      .catch((err: Error) => {
        console.warn('[plans] 세계지도를 받지 못했습니다(이웃 나라 땅 없이 그립니다)', err);
        if (alive) setWorldFailed(true);
      });
    return () => {
      alive = false;
    };
  }, [worldRetry]);

  const seamMask = `seam${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const worldLayer = useMemo(() => {
    if (!shapes || !geo || !world.length) return null;
    const { pt, digits } = shapes;
    const ring = (r: number[][]) =>
      r.map((c, i) => { const [x, y] = pt(c); return `${i ? 'L' : 'M'}${x.toFixed(digits)},${y.toFixed(digits)}`; }).join('') + 'Z';
    // 0.06배 축소 시 주변국 전체(아시아·유라시아·태평양 등)가 끊기지 않도록 넉넉한 경위도 범위로 자름
    const reach = [-179.5, -80, 179.5, 82];
    const covered = new Set(mainKey.split('|').map(coveredCountry).filter(Boolean));
    const near = world.filter((f) => covered.has(f.properties.code)).map((f) => f.properties.bbox.map((v, i) => v + (i < 2 ? -0.2 : 0.2)));
    const meets = (b: number[], r: number[]) => b[0] < r[2] && b[2] > r[0] && b[1] < r[3] && b[3] > r[1];
    let foreign = '';
    let border = '';
    let seam = '';
    const outlines: { code: string; text: string; rings: number[][][] }[] = [];
    for (const f of world) {
      const { code, bbox } = f.properties;
      if (!meets(bbox, reach)) continue;
      const polys = polygonsOf(f);
      const d = polys.map((p) => p.map((r) => clipRing(r, reach)).filter((r) => r.length > 2).map(ring).join('')).join('');
      if (!d) continue;
      if (covered.has(code)) {
        seam += d;
        continue;
      }
      foreign += d;
      if (near.some((b) => meets(bbox, b))) border += d;
      const rings = polys.map((p) => clipRing(p[0], reach).map(pt)).filter((r) => r.length > 2);
      if (rings.length) outlines.push({ code, text: f.properties.shortName ?? f.properties.name, rings });
    }
    return { foreign, seam: border ? seam : '', border, band: ((2 * 10) / 111.2) * shapes.scale, outlines };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shapes, world]);

  const stopKey = route?.map((r) => `${r.id}@${r.lat},${r.lng}@${r.regionCode ?? ''}`).join('|') ?? '';
  const stopDetail = useMemo(() => {
    const out = new Map<string, string>();
    if (!geo || !shapes || !route) return out;
    for (const r of route) {
      if (!r.regionCode || !shapes.detailed.has(r.regionCode)) continue;
      const hit = pickFeature(geo.detail.filter((f) => f.properties.parent === r.regionCode), r.lng, r.lat);
      if (hit) out.set(r.id, hit.code);
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [geo, shapes, stopKey]);

  const spots = useMemo(() => {
    if (!shapes || !route?.length) return [];
    const out: { x: number; y: number; stops: RouteStop[] }[] = [];
    for (const r of route) {
      const [x, y] = shapes.pt([r.lng, r.lat]);
      const same = out.find((o) => Math.abs(o.x - x) < 0.05 && Math.abs(o.y - y) < 0.05);
      if (same) same.stops.push(r);
      else out.push({ x, y, stops: [r] });
    }
    return out;
  }, [shapes, route]);

  // 일차별 구분 색 · 범례 (Common GUI map-day-legend)
  const routeDays = useMemo(() => (route ? buildRouteDays(route.map((r) => r.date)) : []), [route]);
  const dayColorByDate = useMemo(() => {
    const m = new Map<string, string>();
    for (const d of routeDays) m.set(d.date, d.color);
    return m;
  }, [routeDays]);

  const routeKey = route?.map((r) => `${r.lat},${r.lng}`).join('|') ?? '';
  useEffect(() => {
    if (!shapes) return;
    const fit = spots.length ? fitPoints(spots.map((o) => [o.x, o.y]), shapes.maxZoom) : shapes.home;
    setHome(fit);
    // 레이어 전환 직후 initialView가 전달되었으면 그 중심 좌표 · 축척으로 복원(초기화하지 않음)
    if (initialView && !appliedInitialRef.current) {
      appliedInitialRef.current = true;
      const sz = sizeRef.current;
      const fitSz = Math.min(sz[0], (sz[1] * W) / H) || W;
      const pxPerLng = (256 * 2 ** initialView.leafletZoom) / 360;
      const targetPpu = pxPerLng / (shapes.k * shapes.scale);
      const w = fitSz / targetPpu;
      const [cx, cy] = shapes.pt([initialView.lng, initialView.lat]);
      const restored = clampView({ w, x: cx - w / 2, y: cy - ((w * H) / W) / 2 }, shapes.maxZoom);
      setView(restored);
      setDrawn([restored]);
      return;
    }
    setView(fit);
    setDrawn([fit]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shapes, routeKey]);

  useEffect(() => {
    if (gliding) return;
    const timer = window.setTimeout(() => setDrawn((d) => (d.length === 1 && d[0] === view ? d : [view])), SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [view, gliding]);

  // 도로 배경 동적 로딩 및 축척 임계치 (Common GUI map-dynamic-roads-threshold: 위도 1°당 260px 미만이면 표시·요청 중단)
  const roadArea = (() => {
    if (!shapes || roadLevel === 0 || (route && !routeLines)) return null;
    const rv = drawn[drawn.length - 1];
    const r = visibleRect(rv, size);
    const pxPerLat = shapes.scale * r.ppu;
    if (pxPerLat < ROAD_MIN_PX_PER_DEG) return null;
    const q = ROAD_GRID_DEG;
    const [vw, vn] = shapes.unpt([r.x0, r.y0]);
    const [ve, vs] = shapes.unpt([r.x1, r.y1]);
    const box = [Math.floor(vs / q) * q - q, Math.floor(vw / q) * q - q, Math.ceil(vn / q) * q + q, Math.ceil(ve / q) * q + q];
    const [hx, hy] = [(ve - vw) / 2, (vn - vs) / 2];
    const load = [
      Math.min(box[0], Math.floor((vs - hy) / q) * q),
      Math.min(box[1], Math.floor((vw - hx) / q) * q),
      Math.max(box[2], Math.ceil((vn + hy) / q) * q),
      Math.max(box[3], Math.ceil((ve + hx) / q) * q),
    ];
    return {
      box,
      key: box.join(','),
      load,
      loadKey: load.join(','),
      detail: roadLevel >= 2,
      step: Math.round(Math.log2(Math.max(0.25, r.ppu))),
    };
  })();

  const [roadVer, setRoadVer] = useState(0);
  useEffect(() => {
    if (!roadArea) return;
    let alive = true;
    const [s, w, n, e] = roadArea.load;
    loadRoadArea(s, w, n, e).then((got) => {
      if (alive && got) setRoadVer((v) => v + 1);
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roadArea?.loadKey]);

  const roadDrawKey = roadArea ? `${roadArea.key}|${roadArea.detail ? 1 : 0}|${roadArea.step}` : '';
  const roadPaths = useMemo(() => {
    if (!shapes || !roadArea) return null;
    const [s, w, n, e] = roadArea.box;
    const tol = 0.75 / 2 ** roadArea.step;
    const out = { m: '', t: '', p: '' };
    const keep = (c: number) => c <= 1 || (roadArea.detail && (c === 2 || c === 6));
    for (const { c, pts } of roadLinesIn(s, w, n, e, keep)) {
      const xy = pts.map((p) => shapes.pt(p));
      const xs = xy.map((q) => q[0]);
      const ys = xy.map((q) => q[1]);
      if (Math.max(...xs) - Math.min(...xs) < tol && Math.max(...ys) - Math.min(...ys) < tol) continue;
      let d = '';
      let lx = 0;
      let ly = 0;
      xy.forEach(([x, y], i) => {
        if (i && i < xy.length - 1 && Math.abs(x - lx) < tol && Math.abs(y - ly) < tol) return;
        d += `${i ? 'L' : 'M'}${x.toFixed(shapes.digits)},${y.toFixed(shapes.digits)}`;
        lx = x;
        ly = y;
      });
      out[c === 0 ? 'm' : c === 1 ? 't' : 'p'] += d;
    }
    return out.m || out.t || out.p ? out : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shapes, roadDrawKey, roadVer]);

  // 재생: 고른 약속이 든 날의 이동 경로로 지도를 옮긴 뒤 점 이동
  useEffect(() => {
    const before = prevPlayRef.current;
    prevPlayRef.current = playId ?? null;
    setMover(null);
    setGliding(false);
    const k = shapes && route && playId ? route.findIndex((r) => r.id === playId) : -1;
    if (!shapes || !route || k < 0) {
      setPlayView(null);
      return;
    }
    const still = !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const pathOf = (r: RouteStop) => (r.via?.length ? r.via : r.road);
    const frame = fitPoints(
      dayFramePoints(route.map((r) => ({ ...r, date: r.date ?? '', path: pathOf(r) })), route[k].id).map((p) => shapes.pt([p.lng, p.lat])),
      shapes.maxZoom,
    );
    setPlayView(frame);
    let raf = 0;
    const move = () => {
      setGliding(false);
      if (still || k === 0 || route[k - 1].id !== before) return;
      const a = route[k - 1];
      const b = route[k];
      const at = alongPath([a, ...(pathOf(b) ?? []), b].map((p) => shapes.pt([p.lng, p.lat])));
      if (!at) return;
      const dur = moveDuration(a, b);
      const t0 = performance.now();
      const tick = (now: number) => {
        const f = Math.min(1, (now - t0) / dur);
        setMover(at(easeInOut(f)) as [number, number]);
        if (f < 1) raf = requestAnimationFrame(tick);
        else setMover(null);
      };
      raf = requestAnimationFrame(tick);
    };
    const v0 = viewRef.current;
    const near = (p: number, q: number) => Math.abs(p - q) < frame.w * 0.01;
    if (near(v0.w, frame.w) && near(v0.x, frame.x) && near(v0.y, frame.y)) move();
    else if (still) {
      setView(frame);
      setDrawn([frame]);
    } else {
      const user = userMoveRef.current;
      const c0 = [v0.x + v0.w / 2, v0.y + ((v0.w * H) / W) / 2];
      const c1 = [frame.x + frame.w / 2, frame.y + ((frame.w * H) / W) / 2];
      const t0 = performance.now();
      setGliding(true);
      setDrawn([v0, frame]);
      const glide = (now: number) => {
        if (userMoveRef.current !== user) return move();
        const t = Math.min(1, (now - t0) / GLIDE_MS);
        const f = easeInOut(t);
        const w = v0.w * (frame.w / v0.w) ** f;
        setView(t >= 1 ? frame : { w, x: c0[0] + (c1[0] - c0[0]) * f - w / 2, y: c0[1] + (c1[1] - c0[1]) * f - ((w * H) / W) / 2 });
        if (t < 1) raf = requestAnimationFrame(glide);
        else move();
      };
      raf = requestAnimationFrame(glide);
    }
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playId]);

  const toUser = (cx: number, cy: number) => {
    const svg = svgRef.current;
    const m = svg?.getScreenCTM();
    if (!svg || !m) return null;
    const p = new DOMPoint(cx, cy).matrixTransform(m.inverse());
    return { x: p.x, y: p.y, per: 1 / m.a };
  };

  const hasShapes = !!shapes;
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const onWheel = (e: WheelEvent) => {
      if (!interactiveRef.current) {
        if (!e.ctrlKey) {
          if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) lockGestureRef.current('pan');
          return;
        }
        lockGestureRef.current('zoom');
      }
      e.preventDefault();
      userMoveRef.current++;
      const u = toUser(e.clientX, e.clientY);
      if (!u) return;
      const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      setView((v) => zoomAt(v, Math.exp(-dy * 0.002), u.x, u.y, zoomCapRef.current));
    };
    svg.addEventListener('wheel', onWheel, { passive: false });
    return () => svg.removeEventListener('wheel', onWheel);
  }, [hasShapes]);

  useLayoutEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const measure = () => {
      const box = svg.getBoundingClientRect();
      const width = svg.clientWidth || box.width;
      const height = svg.clientHeight || box.height;
      if (width > 0 && height > 0) setSize((s) => (s[0] === width && s[1] === height ? s : [width, height]));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(svg);
    return () => ro.disconnect();
  }, [hasShapes]);

  const onPointerDown = (e: RPointerEvent<SVGSVGElement>) => {
    if (!interactive) {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      const first = lockPtr.current;
      if (first && !e.isPrimary && first.id !== e.pointerId) {
        lock.onGesture('zoom');
        lockPtr.current = null;
        userMoveRef.current++;
        moved.current = true;
        ptrs.current.clear();
        ptrs.current.set(first.id, { sx: first.sx, sy: first.sy, x: first.x, y: first.y });
        ptrs.current.set(e.pointerId, { sx: e.clientX, sy: e.clientY, x: e.clientX, y: e.clientY });
        for (const id of ptrs.current.keys()) {
          try {
            e.currentTarget.setPointerCapture(id);
          } catch {
            // ignore
          }
        }
        return;
      }
      moved.current = false;
      lockPtr.current = { id: e.pointerId, sx: e.clientX, sy: e.clientY, x: e.clientX, y: e.clientY, mouse: e.pointerType === 'mouse', asked: false };
      return;
    }
    userMoveRef.current++;
    if (e.pointerType === 'mouse') {
      if (e.button !== 0) return;
      ptrs.current.clear();
    }
    if (ptrs.current.size === 0) moved.current = false;
    ptrs.current.set(e.pointerId, { sx: e.clientX, sy: e.clientY, x: e.clientX, y: e.clientY });
    if (ptrs.current.size === 2) {
      moved.current = true;
      for (const id of ptrs.current.keys()) e.currentTarget.setPointerCapture(id);
    }
  };

  const onPointerMove = (e: RPointerEvent<SVGSVGElement>) => {
    const lp = lockPtr.current;
    if (lp && lp.id === e.pointerId) {
      lp.x = e.clientX;
      lp.y = e.clientY;
      if (!lp.asked && asksToMove(e.clientX - lp.sx, e.clientY - lp.sy, lp.mouse)) {
        lp.asked = true;
        moved.current = true;
        lock.onGesture('pan');
      }
      return;
    }
    const p = ptrs.current.get(e.pointerId);
    if (!p) return;
    const all = [...ptrs.current.values()];
    if (all.length >= 2) {
      const [a, b] = all;
      const other = a === p ? b : a;
      const before = { d: Math.hypot(p.x - other.x, p.y - other.y), mx: (p.x + other.x) / 2, my: (p.y + other.y) / 2 };
      p.x = e.clientX;
      p.y = e.clientY;
      const after = { d: Math.hypot(p.x - other.x, p.y - other.y), mx: (p.x + other.x) / 2, my: (p.y + other.y) / 2 };
      const u = toUser(after.mx, after.my);
      if (!u || !before.d) return;
      setView((v) => {
        const z = zoomAt(v, after.d / before.d, u.x, u.y, zoomCap);
        return clampView({ ...z, x: z.x - (after.mx - before.mx) * u.per, y: z.y - (after.my - before.my) * u.per }, zoomCap);
      });
      return;
    }
    if (!moved.current && Math.hypot(e.clientX - p.sx, e.clientY - p.sy) < DRAG_PX) return;
    if (!moved.current) {
      moved.current = true;
      setDragging(true);
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    const u = toUser(e.clientX, e.clientY);
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    p.x = e.clientX;
    p.y = e.clientY;
    if (u) setView((v) => clampView({ ...v, x: v.x - dx * u.per, y: v.y - dy * u.per }, zoomCap));
  };

  const onPointerUp = (e: RPointerEvent<SVGSVGElement>) => {
    if (lockPtr.current?.id === e.pointerId) lockPtr.current = null;
    ptrs.current.delete(e.pointerId);
    if (ptrs.current.size === 0) setDragging(false);
  };

  const max = Math.max(0, ...Object.values(counts));
  const ranges = levelRanges(max);
  /** 실제 화면 축척(CSS px / SVG unit): 확대·축소·크게보기 무관하게 레이블 화면 크기를 일정하게 유지 */
  const vis = visibleRect(view, size);
  const ppu = vis.ppu || 1;
  const lz = gliding && playView ? pxPerUnit(playView, size) || 1 : ppu;
  const frameView = playView ?? home;

  // 주변국 이름표(실제 가시 영역 기준)
  const foreignLabels = useMemo(() => {
    if (!worldLayer || !shapes || !geo) return [];
    const vb = [vis.x0, vis.y0, vis.x1, vis.y1];
    const out: AreaLabel[] = [];
    for (const o of worldLayer.outlines) {
      let best: { area: number; c: number[]; box: Bounds } | null = null;
      for (const r of o.rings) {
        const q = clipRing(r, vb);
        if (q.length < 3) continue;
        let a = 0;
        let cx = 0;
        let cy = 0;
        q.forEach(([x1, y1], i) => {
          const [x2, y2] = q[(i + 1) % q.length];
          const k = x1 * y2 - x2 * y1;
          a += k;
          cx += (x1 + x2) * k;
          cy += (y1 + y2) * k;
        });
        if (Math.abs(a) < 1e-6) continue;
        const area = Math.abs(a) / 2;
        if (best && area <= best.area) continue;
        const c = [cx / (3 * a), cy / (3 * a)];
        if (!inRing(c[0], c[1], q)) continue;
        const [lng, lat] = shapes.unpt(c);
        if (geo.main.some((m) => contains(m, lng, lat))) continue;
        const xs = q.map((v) => v[0]);
        const ys = q.map((v) => v[1]);
        best = { area, c, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] };
      }
      if (best) out.push({ code: `w-${o.code}`, text: o.text, level: 0, c: best.c, box: best.box, visited: false, foreign: true });
    }
    return out;
  }, [worldLayer, shapes, geo, vis.x0, vis.y0, vis.x1, vis.y1]);

  const cur = playId && route ? route.findIndex((r) => r.id === playId) : -1;
  const labelLines = spots.map(({ stops }) => stops.filter((r) => !focused || r.on).map((r) => (stops.length > 1 ? `${r.n} ${r.label}` : r.label)));
  const layoutKey = [
    lz.toFixed(4), mapFontScale.toFixed(2), stopKey, labelLines.map((l) => l.join('/')).join('|'), routeLines ? 1 : 0, cur,
    route?.map((r) => `${r.via?.length ?? 0},${r.road?.length ?? 0}`).join(';') ?? '', actualPaths?.map((p) => p.length).join(',') ?? '',
    frameView.x, frameView.y, frameView.w,
  ].join('#');
  const callouts = useMemo(() => {
    if (!shapes) return [];
    const segs: Seg[] = [];
    const addLine = (pts: number[][]) => {
      let last: number[] | null = null;
      pts.forEach((p, k) => {
        const q = [p[0] * lz, p[1] * lz];
        if (last && k < pts.length - 1 && Math.hypot(q[0] - last[0], q[1] - last[1]) < 3) return;
        if (last) segs.push([last[0], last[1], q[0], q[1]]);
        last = q;
      });
    };
    if (routeLines && route) {
      route.slice(1).forEach((b, k) => addLine([route[k], ...((b.via?.length ? b.via : b.road) ?? []), b].map((p) => shapes.pt([p.lng, p.lat]))));
    }
    actualPaths?.forEach((pts) => addLine(pts.map((p) => shapes.pt([p.lng, p.lat]))));
    const keep: Box = {
      x0: frameView.x * lz,
      y0: frameView.y * lz,
      x1: (frameView.x + frameView.w) * lz - 52,
      y1: (frameView.y + (frameView.w * H) / W) * lz,
    };
    return placeCallouts(
      spots.map(({ x, y, stops }, si) => ({
        x: x * lz,
        y: y * lz,
        lines: labelLines[si],
        first: stops.some((r) => route!.indexOf(r) === cur) || (!!focused && stops.some((r) => r.on)),
      })),
      segs,
      keep,
      (t) => labelWidth(t, mapFontScale),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layoutKey, shapes]);

  const stopBoxes: Box[] = [
    ...callouts.flatMap((c) => (c ? [c.box] : [])),
    ...spots.map(({ x, y }) => ({ x0: x * lz - DOT_R, y0: y * lz - DOT_R, x1: x * lz + DOT_R, y1: y * lz + DOT_R })),
  ];
  const leads: Seg[] = callouts.flatMap((c) => (c ? [[c.p0[0], c.p0[1], c.ax, c.ay] as Seg] : []));
  const visited = new Set([...(route?.map((r) => r.regionCode).filter(Boolean) ?? []), ...stopDetail.values()]);
  const markedDetail = new Set(route?.filter((r) => r.on).flatMap((r) => stopDetail.get(r.id) ?? []));

  const areaLabels = shapes
    ? pickAreaLabels(
        [
          ...shapes.list.map(({ f, c, box }) => ({
            code: f.properties.code, text: f.properties.shortName ?? f.properties.name, level: shapes.labelLevel(f, false), c, box,
            visited: visited.has(f.properties.code), count: route ? undefined : counts[f.properties.code],
          })),
          ...shapes.details.map(({ f, c, box }) => ({
            code: f.properties.code, text: f.properties.shortName ?? f.properties.name, level: shapes.labelLevel(f, true), c, box,
            visited: visited.has(f.properties.code),
          })),
          ...foreignLabels,
        ],
        vis,
        ppu,
        mapFontScale,
        stopBoxes,
        shapes.detailed,
        leads,
      )
    : [];

  const areaTip = (f: GeoFeature) => {
    const parent = f.properties.parent ? shapes?.list.find((x) => x.f.properties.code === f.properties.parent)?.f : undefined;
    return parent ? `${parent.properties.shortName ?? parent.properties.name} · ${f.properties.name}` : f.properties.name;
  };

  const wrap = (inner: React.ReactNode) =>
    embedded ? <>{inner}</> : <div className="cg-map-card"><div className="cg-map-body">{inner}</div></div>;

  if (error) return wrap(<p className="cg-map-msg">지도 자료를 받지 못했습니다. 연결되면 받습니다.</p>);
  if (!shapes || !areas) return wrap(<p className="cg-map-msg">지도를 불러오는 중…</p>);

  const segs = routeLines && route
    ? route.slice(1).map((b, i) => {
        const a = route[i];
        const k = i + 1;
        const [x1, y1] = shapes.pt([a.lng, a.lat]);
        const [x2, y2] = shapes.pt([b.lng, b.lat]);
        const path = b.via?.length ? b.via : b.road;
        const mid = (path ?? []).map((p) => { const [x, y] = shapes.pt([p.lng, p.lat]); return `L${x.toFixed(shapes.digits)},${y.toFixed(shapes.digits)}`; }).join('');
        const on = !focused || a.on || b.on;
        const play = cur < 0 ? '' : k === cur ? 'is-now' : k < cur ? 'is-played' : '';
        const color = (b.date && dayColorByDate.get(b.date)) || (a.date && dayColorByDate.get(a.date)) || undefined;
        return { id: b.id, d: `M${x1},${y1}${mid}L${x2},${y2}`, cls: `${on ? '' : 'cg-map-dim'} ${play}`, color: play ? undefined : color };
      })
    : [];

  const linePx = LINE_PX * mapFontScale;

  return wrap(
    <>
      <MapRemote
        locked={lock.locked}
        onToggleLock={lock.toggle}
        fullscreen={fullscreen}
        onToggleFullscreen={onToggleFullscreen}
        onReset={(e) => {
          userMoveRef.current++;
          setView(home);
          setDrawn([home]);
          onResetExtra?.();
          refocusRemote(e);
        }}
        layerMode={onToggleLayer ? 'region' : undefined}
        onToggleLayer={onToggleLayer}
        showRoadSetting
        showLegendSetting
        playing={playing}
        canPlay={canPlay}
        onTogglePlay={onTogglePlay}
      />
      <LockToast toast={lock.toast} onUnlock={lock.unlock} />
      <svg
        ref={svgRef}
        viewBox={`${view.x} ${view.y} ${view.w} ${(view.w * H) / W}`}
        className={`cg-map-svg ${dragging ? 'is-dragging' : ''} ${interactive ? '' : 'is-still'}`}
        role="img"
        aria-label={`${route ? '행정구역 위 이동 경로' : '행정구역별 일정 수'}. 휠이나 두 손가락으로 확대·축소하고 끌어서 옮깁니다.`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onClickCapture={(e) => {
          if (moved.current) e.stopPropagation();
        }}
        onDoubleClick={(e) => {
          if (!interactiveRef.current) lock.onGesture('zoom');
          userMoveRef.current++;
          const u = toUser(e.clientX, e.clientY);
          if (u) setView((v) => zoomAt(v, e.shiftKey ? 1 / 2 : 2, u.x, u.y, zoomCap));
        }}
      >
        {worldLayer?.foreign && (
          <g aria-hidden="true">
            {worldLayer.seam && (
              <defs>
                <mask id={seamMask}>
                  <path d={worldLayer.border} fill="none" stroke="#fff" strokeWidth={worldLayer.band} strokeLinejoin="round" />
                </mask>
              </defs>
            )}
            <path d={worldLayer.foreign} className="cg-map-foreign" />
            {worldLayer.seam && <path d={worldLayer.seam} className="cg-map-seam" mask={`url(#${seamMask})`} />}
          </g>
        )}
        {areas.list.map(({ f, d }) => {
          if (!d) return null;
          const code = f.properties.code;
          const fill = route
            ? (visited.has(code) && !shapes.detailed.has(code) ? VISITED_FILL : LEVEL_FILL[0])
            : LEVEL_FILL[levelOf(counts[code] ?? 0, max)];
          return (
            <path
              key={code}
              d={d}
              className="cg-map-area"
              style={{ fill }}
              onMouseEnter={() => setHover(f)}
              onMouseLeave={() => setHover(null)}
              onClick={() => onPick?.(code)}
            />
          );
        })}
        {areas.details.map(({ f, d }) =>
          d ? (
            <path
              key={f.properties.code}
              d={d}
              className="cg-map-area"
              style={{ fill: visited.has(f.properties.code) ? VISITED_FILL : LEVEL_FILL[0] }}
              onMouseEnter={() => setHover(f)}
              onMouseLeave={() => setHover(null)}
            />
          ) : null,
        )}
        <g aria-hidden="true">
          {areas.detailEdges && <path d={areas.detailEdges} className="cg-map-edge cg-map-edge-sub" />}
          {areas.edges && <path d={areas.edges} className="cg-map-edge" />}
        </g>
        {roadPaths && (
          <g aria-hidden="true">
            {roadPaths.p && <path d={roadPaths.p} className="cg-map-road cg-map-road-p" />}
            {roadPaths.t && <path d={roadPaths.t} className="cg-map-road cg-map-road-t" />}
            {roadPaths.m && <path d={roadPaths.m} className="cg-map-road cg-map-road-m" />}
          </g>
        )}
        {areas.list
          .filter(({ f, d }) => d && (selected === f.properties.code || (marked?.includes(f.properties.code) && !shapes.detailed.has(f.properties.code))))
          .map(({ f, d }) => <path key={`on${f.properties.code}`} d={d} className="cg-map-outline cg-map-on" />)}
        {areas.details
          .filter(({ f, d }) => d && markedDetail.has(f.properties.code))
          .map(({ f, d }) => <path key={`on${f.properties.code}`} d={d} className="cg-map-outline cg-map-on" />)}
        {hover && [...areas.list, ...areas.details]
          .filter(({ f, d }) => d && f === hover)
          .map(({ f, d }) => <path key={`hv${f.properties.code}`} d={d} className="cg-map-outline cg-map-hover" />)}
        {areaLabels.map((a) => (
          <text
            key={`t${a.code}`}
            x={a.c[0]}
            y={a.c[1]}
            className={`cg-map-label ${a.foreign ? 'cg-map-label-foreign' : a.level === 0 ? styles.labelCountry : a.level >= 2 ? 'cg-map-label-sub' : ''} ${route && !a.foreign ? 'cg-map-label-quiet' : ''}`}
            style={{
              fontSize: (AREA_FONT[Math.min(a.level, AREA_FONT.length - 1)] * mapFontScale) / ppu,
              strokeWidth: 3 / ppu,
            }}
          >
            {a.text}
            {!!a.count && (
              <tspan x={a.c[0]} dy={(11 * mapFontScale) / ppu} className={styles.labelCount} style={{ fontSize: (9 * mapFontScale) / ppu }}>
                {a.count}
              </tspan>
            )}
          </text>
        ))}
        {shapes && actualPaths?.map((pts, i) => (
          <path
            key={`act${i}`}
            className="cg-map-actual"
            d={pts.map((p, j) => { const [x, y] = shapes.pt([p.lng, p.lat]); return `${j ? 'L' : 'M'}${x.toFixed(shapes.digits)},${y.toFixed(shapes.digits)}`; }).join('')}
          />
        ))}
        {segs.map((s) => <path key={`c${s.id}`} d={s.d} className={`cg-map-seg-case ${s.cls}`} />)}
        {segs.map((s) => (
          <path
            key={`s${s.id}`}
            d={s.d}
            className={`cg-map-seg ${s.cls}`}
            style={s.color ? { stroke: s.color } : undefined}
          />
        ))}
        {mover && <circle cx={mover[0]} cy={mover[1]} r={7 / ppu} className="cg-map-mover" />}
        {spots.map(({ x, y, stops }, si) => {
          const on = !focused || stops.some((r) => r.on);
          const many = stops.length > 1;
          const ks = stops.map((r) => route!.indexOf(r));
          const play = cur < 0 ? '' : ks.includes(cur) ? 'is-now' : Math.min(...ks) < cur ? 'is-played' : '';
          const lines = labelLines[si];
          const co = callouts[si];
          const ax = co ? co.ax - x * lz : 0;
          const ay = co ? co.ay - y * lz : 0;
          const tx = co ? ax + co.side * 3 : 0;
          const dayColor = !play && stops[0].date ? dayColorByDate.get(stops[0].date) : undefined;
          return (
            <g
              key={`p${stops[0].id}`}
              transform={`translate(${x} ${y}) scale(${1 / ppu})`}
              className={`cg-map-stop ${on ? '' : 'cg-map-dim'} ${focused && on ? 'is-on' : ''} ${play}`}
              style={dayColor ? ({ '--accent': dayColor } as CSSProperties) : undefined}
              onMouseEnter={() => {
                setHoverStop(stops);
                onRouteHover?.(stops[0].id);
              }}
              onMouseLeave={() => {
                setHoverStop(null);
                onRouteHover?.(null);
              }}
              onClick={() => onRouteSelect?.(stops[0].id)}
            >
              <circle r={play === 'is-now' ? 13 : DOT_R} className="cg-map-stop-dot" />
              <text className="cg-map-stop-num" dy={4 * mapFontScale} style={{ fontSize: 11 * mapFontScale }}>
                {many ? `${stops[0].n}+` : stops[0].n}
              </text>
              {co && (
                <>
                  <path
                    className="cg-map-leader"
                    d={`M${(co.p0[0] - x * lz).toFixed(1)},${(co.p0[1] - y * lz).toFixed(1)}L${ax.toFixed(1)},${ay.toFixed(1)}L${(ax + co.side * co.w).toFixed(1)},${ay.toFixed(1)}`}
                  />
                  <text
                    className="cg-map-stop-label"
                    x={tx}
                    y={ay - 5 - (lines.length - 1) * linePx}
                    textAnchor={co.side > 0 ? 'start' : 'end'}
                    style={{ fontSize: 11.5 * mapFontScale, strokeWidth: 3 }}
                  >
                    {lines.map((t, i) => (
                      <tspan key={i} x={tx} dy={i ? linePx : 0}>{t}</tspan>
                    ))}
                  </text>
                </>
              )}
            </g>
          );
        })}
      </svg>

      {showLegend && ((route && routeDays.length > 0) || !route) && (
        <div className="cg-map-corner">
          {route ? (
            <div className="cg-map-legend" role="group" aria-label="일차별 범례">
              {routeDays.map((d) => {
                const isSel = selectedDate === d.date;
                return (
                  <button
                    key={d.date}
                    type="button"
                    className={`${styles.dayBtn} ${isSel ? styles.dayBtnOn : ''}`}
                    aria-pressed={isSel}
                    title={`${d.title} (${d.subtitle}) 강조`}
                    onClick={() => onSelectDay?.(d.date)}
                  >
                    <span className="cg-map-swatch" style={{ background: d.color, borderColor: d.color }} />
                    <span>{d.title}</span>
                    <span className={styles.daySub}>{d.subtitle}</span>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="cg-map-legend">
              {LEVEL_FILL.map((fill, i) => (
                <div key={i} className="cg-map-legend-row">
                  <span className="cg-map-swatch" style={{ background: fill }} />
                  {ranges[i]}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {(hoverStop || hover) && (
        <div className="cg-map-tip">
          {hoverStop
            ? hoverStop.map((r) => `${r.n}. ${r.title}`).join(' / ')
            : route
              ? areaTip(hover!)
              : `${hover!.properties.name} · ${counts[hover!.properties.code] ?? 0}건`}
        </div>
      )}
    </>,
  );
}
