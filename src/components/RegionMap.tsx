import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MutableRefObject, type PointerEvent as RPointerEvent } from 'react';
import { LEVEL_FILL, levelOf, levelRanges } from './levels';
import { EDGE_MARGIN_PX, EDGE_MIN_PX, buildEdges, drawEdges, type EdgeFrame } from './regionEdges';
import { DOT_R, LINE_PX, overlaps, placeCallouts, segHitsBox, type Box, type Seg } from './callouts';
import { LINE_PAD, PathIndex, placeAtPoint, placeBeside, textWidth } from './pathLabels';
import { dayFramePoints } from './playFrame';
import { asksToMove, useMapLock, type LockedGesture } from './mapLock';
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
  type LiveTransitOverlay,
  type CandidatePin,
} from './mapViewport';
import { formatMinutes, hydrateMoveSubway, loadSubwayRegionMap, type SubwayRegionMap } from '../services/transitRecommend';
import { dayStops } from './planFocus';
import { useSubwayLines, type SubwayCountry } from '../services/subwayLines';
import { subwayLineLabel } from '../services/subwayNames';
import type { Move } from '../types/plan';
import markStyles from './MapMarks.module.css';
import { isLegendShown } from './SettingsParts';
import { useSettings } from '../services/settings';
import {
  NEIGHBOR_MAX_LAT_DEG,
  NEIGHBOR_MAX_LNG_DEG,
  NEIGHBOR_MIN_PX_PER_DEG,
  cachedNeighborAdmins,
  clipRing,
  contains,
  coveredCountry,
  featuresNear,
  inRing,
  loadGeo,
  loadNeighborAdmin,
  loadWorld,
  pickFeature,
  pickVisibleNeighbors,
  polygonsOf,
  type GeoFeature,
} from '../services/geo';
import { loadRoadArea, roadLinesIn } from '../services/roads';
import styles from './RegionMap.module.css';

const W = 480;
const H = 530;
const PAD = 24;
/** 지하철 노선 · 역을 그리기 시작하는 축척(위도 1°의 화면 픽셀) */
const SUBWAY_MIN_PX_PER_DEG = 500;
const SUBWAY_STATION_PX_PER_DEG = 2500;
/** 최소 배율(1 미만 축소 → 주변국 · 동아시아 조망, Common GUI map-viewport-cull) */
const MIN_ZOOM = 0.06;
/** 가장 크게 볼 때의 배율(걷기 150~400m 시야까지 확대 허용) */
const MAX_ZOOM = 180;
const MIN_VIEW_DEG = 0.01;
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
  onTogglePlay?: () => void;
  onResetExtra?: () => void;
  /** 헤더의 초기화 단추를 누를 때마다 커지는 수: 처음 보기로 되돌린다 */
  resetSeq?: number;
  /** 이 날짜의 약속 · 경로만 그린다(움직임 · 처음 보기 계산은 전체 일정 그대로) */
  onlyDay?: string | null;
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
  /** 지도 서랍 「지도정렬」 버튼 또는 일정 선택이 요청하는 포커스 범위 */
  focusBounds?: { pts: { lat: number; lng: number }[]; seq: number } | null;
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
  /** 약속이 걸친 날짜 모두(이어진 일정). 첫 날짜가 도착한 날 */
  dates?: string[];
  via?: { lat: number; lng: number }[];
  road?: { lat: number; lng: number }[];
  move?: Move;
  moveAfter?: Move;
  /** 여기로 오는 길들. 갈라진 일행이면 바로 앞 칸(k-1)이 아니거나 여럿이고, 첫째는 위의 via · road · move와 같다. 비면 앞이 없다 */
  from: { k: number; via?: { lat: number; lng: number }[]; road?: { lat: number; lng: number }[]; move?: Move }[];
}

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
  /** 이름이 덮으면 안 되는 선(지하철 노선) */
  tracks: PathIndex | null = null,
) {
  const placed = [...taken];
  const size = (a: AreaLabel) => (a.box[2] - a.box[0]) * (a.box[3] - a.box[1]);
  const order = [...cands].sort(
    (a, b) => Number(!!a.foreign) - Number(!!b.foreign) || Number(b.visited) - Number(a.visited) || a.level - b.level || size(b) - size(a),
  );
  const out: (AreaLabel & { px: Box })[] = [];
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
      if (placed.some((p) => overlaps(p, b)) || leads.some((s) => segHitsBox(s, b)) || tracks?.hits(b, LINE_PAD)) return null;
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
    out.push({ ...a, c: chosen.c, px: chosen.box });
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
  onTogglePlay,
  onResetExtra,
  resetSeq = 0,
  onlyDay,
  initialView,
  viewGetterRef,
  actualPaths,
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
  const [playLegProgress, setPlayLegProgress] = useState<{ stopId: string; frac: number } | null>(null);
  const [focusPlayFrac, setFocusPlayFrac] = useState<number | null>(null);
  const focusPlayFracRef = useRef<number>(0);
  const isScrubbingRef = useRef<boolean>(false);
  const subwayLines = useSubwayLines(subwayCountries);
  const [subwayRegionMap, setSubwayRegionMap] = useState<SubwayRegionMap | null>(null);
  const prevPlayRef = useRef<string | null>(null);
  const [playView, setPlayView] = useState<View | null>(null);
  /** 고른 날에 맞춘 보기: 하루만 그릴 때 장소 이름을 이 안에 둔다 */
  const [dayView, setDayView] = useState<View | null>(null);
  const [gliding, setGliding] = useState(false);
  const viewRef = useRef(view);
  viewRef.current = view;
  const userMoveRef = useRef(0);
  const ptrs = useRef(new Map<number, { sx: number; sy: number; x: number; y: number }>());
  const moved = useRef(false);
  const appliedInitialRef = useRef(false);
  const shapesRef = useRef<{ pt: (c: number[]) => number[] } | null>(null);
  const homeRef = useRef<View>(home);
  homeRef.current = home;
  const focusSeqRef = useRef(0);
  const myLoc = useMyLocation((pos) => {
    const sh = shapesRef.current;
    if (!sh) return;
    userMoveRef.current++;
    const [mx, my] = sh.pt([pos.lng, pos.lat]);
    const nextW = Math.min(viewRef.current.w, homeRef.current.w * 0.45);
    const nextH = (nextW * H) / W;
    const nextView: View = { x: mx - nextW / 2, y: my - nextH / 2, w: nextW };
    setView(nextView);
    setDrawn([nextView]);
  });

  const mainKey = (typeof geoKey === 'string' ? [geoKey] : geoKey).join('|');
  const detailKey = (detailKeys ?? []).join('|');
  useEffect(() => setError(null), [mainKey, detailKey]);
  const retry = useRetry(!!error);
  useEffect(() => {
    appliedInitialRef.current = false;
  }, [initialView]);
  useEffect(() => {
    let alive = true;
    setGeo(null);
    setHover(null);
    setView(HOME);
    setHome(HOME);
    setDrawn([HOME]);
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
    const digits = 3;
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
  const [pulsePin, setPulsePin] = useState<{ lat: number; lng: number; seq: number } | null>(null);
  useEffect(() => {
    if (!highlightPin) return;
    setPulsePin(highlightPin);
    const t = window.setTimeout(() => setPulsePin((cur) => (cur?.seq === highlightPin.seq ? null : cur)), 1450);
    return () => window.clearTimeout(t);
  }, [highlightPin]);

  const zoomCapRef = useRef(zoomCap);
  zoomCapRef.current = zoomCap;

  useEffect(() => {
    if (!focusBounds || !focusBounds.pts.length || !shapes) return;
    if (focusBounds.seq === focusSeqRef.current) return;
    focusSeqRef.current = focusBounds.seq;
    const mapped = focusBounds.pts.map((p) => shapes.pt([p.lng, p.lat]));
    if (candidates && mapped.length >= 2) {
      // 오른쪽 지도 단추에 후보와 이름표가 가리지 않게 그만큼 비운다(설명을 켰으면 더)
      const [x0, x1] = [Math.min(...mapped.map((p) => p[0])), Math.max(...mapped.map((p) => p[0]))];
      const tall = Math.max(...mapped.map((p) => p[1])) - Math.min(...mapped.map((p) => p[1]));
      mapped.push([x1 + Math.max(x1 - x0, tall * 0.6) * (candidates.some((c) => c.note) ? 0.85 : 0.3), mapped[0][1]]);
    }
    const nextView = mapped.length >= 2
      ? fitPoints(mapped, zoomCapRef.current)
      : (() => {
          const [mx, my] = mapped[0];
          const nw = Math.min(viewRef.current.w, homeRef.current.w * 0.45);
          return clampView({ x: mx - nw / 2, y: my - (nw * H) / W / 2, w: nw }, zoomCapRef.current);
        })();
    setDayView(nextView);
    const still = !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const v0 = viewRef.current;
    const same =
      Math.abs(v0.w - nextView.w) < 0.5 &&
      Math.abs(v0.x - nextView.x) < 0.5 &&
      Math.abs(v0.y - nextView.y) < 0.5;
    if (still || same) {
      userMoveRef.current++;
      setGliding(false);
      setView(nextView);
      setDrawn([nextView]);
      return;
    }
    const myMove = ++userMoveRef.current;
    const c0 = [v0.x + v0.w / 2, v0.y + ((v0.w * H) / W) / 2];
    const c1 = [nextView.x + nextView.w / 2, nextView.y + ((nextView.w * H) / W) / 2];
    const dur = 520;
    const t0 = performance.now();
    let raf = 0;
    setGliding(true);
    setDrawn([v0, nextView]);
    const glide = (now: number) => {
      if (userMoveRef.current !== myMove) {
        setGliding(false);
        return;
      }
      const t = Math.min(1, (now - t0) / dur);
      const f = easeInOut(t);
      const w = v0.w * (nextView.w / v0.w) ** f;
      const cur: View =
        t >= 1
          ? nextView
          : {
              w,
              x: c0[0] + (c1[0] - c0[0]) * f - w / 2,
              y: c0[1] + (c1[1] - c0[1]) * f - ((w * H) / W) / 2,
            };
      setView(cur);
      if (t < 1) {
        raf = requestAnimationFrame(glide);
      } else {
        setGliding(false);
        setDrawn([nextView]);
      }
    };
    raf = requestAnimationFrame(glide);
    return () => {
      cancelAnimationFrame(raf);
      setGliding(false);
    };
  }, [focusBounds, shapes]);

  // 주변국 · 세계지도 자세한 판 + 일정 축척(≥ 36 px/deg · 경도 ≤ 24° · 위도 ≤ 20°)에서 화면에 드러난 이웃 나라 1단계 행정구역 동적 수신
  const [world, setWorld] = useState<GeoFeature[]>([]);
  const [worldFailed, setWorldFailed] = useState(false);
  const worldRetry = useRetry(worldFailed);
  const [neighborAdmins, setNeighborAdmins] = useState<Record<string, GeoFeature[]>>(() => cachedNeighborAdmins());
  const [neighborOnlineVer, setNeighborOnlineVer] = useState(0);
  useEffect(() => {
    const onOnline = () => setNeighborOnlineVer((n) => n + 1);
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, []);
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

  const primaryCountries = useMemo(
    () => new Set(mainKey.split('|').map(coveredCountry).filter((c): c is string => Boolean(c))),
    [mainKey],
  );

  // 가시 영역의 이웃 나라 행정구역 동적 다운로드 (디바운스 180ms · 가시 면적 순 최대 6개국 · saveData 존중)
  const neighborLoadKey = (() => {
    if (!shapes || !world.length) return '';
    const rv = drawn[drawn.length - 1];
    const r = visibleRect(rv, size);
    const pxPerDeg = shapes.scale * r.ppu;
    const [wLng, nLat] = shapes.unpt([r.x0, r.y0]);
    const [eLng, sLat] = shapes.unpt([r.x1, r.y1]);
    if (pxPerDeg < NEIGHBOR_MIN_PX_PER_DEG || eLng - wLng > NEIGHBOR_MAX_LNG_DEG || nLat - sLat > NEIGHBOR_MAX_LAT_DEG) {
      return '';
    }
    return `${wLng.toFixed(2)},${sLat.toFixed(2)},${eLng.toFixed(2)},${nLat.toFixed(2)}`;
  })();

  useEffect(() => {
    if (!neighborLoadKey || !world.length) return;
    const navConn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
    if (navConn?.saveData) return;
    let alive = true;
    const timer = window.setTimeout(() => {
      const [wLng, sLat, eLng, nLat] = neighborLoadKey.split(',').map(Number);
      const exclude = new Set<string>([...primaryCountries, ...Object.keys(neighborAdmins)]);
      const picked = pickVisibleNeighbors(world, [wLng, sLat, eLng, nLat], exclude);
      if (!picked.length) return;
      void Promise.allSettled(picked.map((cc) => loadNeighborAdmin(cc))).then((res) => {
        if (!alive) return;
        const next: Record<string, GeoFeature[]> = {};
        let added = 0;
        res.forEach((r, idx) => {
          if (r.status === 'fulfilled' && r.value?.length) {
            next[picked[idx]] = r.value;
            added++;
          }
        });
        if (added > 0) setNeighborAdmins((prev) => ({ ...prev, ...next }));
      });
    }, 180);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [neighborLoadKey, world, mainKey, neighborOnlineVer]);

  const neighborKeys = Object.keys(neighborAdmins)
    .filter((cc) => !primaryCountries.has(cc) && neighborAdmins[cc]?.length)
    .sort()
    .join('|');

  const neighborTopos = useMemo(() => {
    if (!shapes || !neighborKeys) return [];
    return neighborKeys.split('|').map((code) => {
      const features = neighborAdmins[code];
      const list = features.map((f) => {
        const [bw, bs, be, bn] = f.properties.bbox;
        const [x0b, y0b] = shapes.pt([bw, bn]);
        const [x1b, y1b] = shapes.pt([be, bs]);
        return { f, c: shapes.pt(f.properties.center), box: [x0b, y0b, x1b, y1b] as Bounds };
      });
      return { code, features, list, topo: buildEdges(features, shapes.pt) };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shapes, neighborKeys]);

  const neighborDrawn = useMemo(() => {
    if (!neighborTopos.length) return [];
    return neighborTopos.map((nb) => {
      const drawnNb = drawEdges(nb.topo, drawFrame);
      return {
        code: nb.code,
        fills: drawnNb.fills.map((d, i) => ({ code: nb.features[i].properties.code, d })).filter((x) => Boolean(x.d)),
        edges: drawnNb.edges,
      };
    });
  }, [neighborTopos, drawFrame]);

  const seamMask = `seam${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const worldLayer = useMemo(() => {
    if (!shapes || !geo || !world.length) return null;
    const { pt, digits } = shapes;
    const ring = (r: number[][]) =>
      r.map((c, i) => { const [x, y] = pt(c); return `${i ? 'L' : 'M'}${x.toFixed(digits)},${y.toFixed(digits)}`; }).join('') + 'Z';
    // 0.06배 축소 시 주변국 전체(아시아·유라시아·태평양 등)가 끊기지 않도록 넉넉한 경위도 범위로 자름
    const reach = [-179.5, -80, 179.5, 82];
    const detailed = new Set<string>([...primaryCountries, ...(neighborKeys ? neighborKeys.split('|') : [])]);
    const meets = (b: number[], r: number[]) => b[0] < r[2] && b[2] > r[0] && b[1] < r[3] && b[3] > r[1];
    const byCode: Array<{ code: string; f: GeoFeature; d: string }> = [];
    const outlines: { code: string; text: string; rings: number[][][] }[] = [];
    for (const f of world) {
      const { code, bbox } = f.properties;
      if (!meets(bbox, reach)) continue;
      const polys = polygonsOf(f);
      const d = polys.map((p) => p.map((r) => clipRing(r, reach)).filter((r) => r.length > 2).map(ring).join('')).join('');
      if (!d) continue;
      byCode.push({ code, f, d });
      if (!primaryCountries.has(code)) {
        const rings = polys.map((p) => clipRing(p[0], reach).map(pt)).filter((r) => r.length > 2);
        if (rings.length) outlines.push({ code, text: f.properties.shortName ?? f.properties.name, rings });
      }
    }
    let foreign = '';
    for (const item of byCode) {
      if (!detailed.has(item.code)) foreign += item.d;
    }
    // 양측 국경 ±10km 이음새 마스크: 주 나라와 동적 수신된 이웃 나라 각각의 인접 육지 경계 틈을 밀봉(바다로 번지지 않음)
    const seams: Array<{ code: string; fillD: string; maskD: string }> = [];
    for (const item of byCode) {
      if (!detailed.has(item.code)) continue;
      let maskD = '';
      for (const other of byCode) {
        if (other.code === item.code || !featuresNear(item.f, other.f, 0.2)) continue;
        maskD += other.d;
      }
      if (maskD) seams.push({ code: item.code, fillD: item.d, maskD });
    }
    return { foreign, seams, band: ((2 * 10) / 111.2) * shapes.scale, outlines };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shapes, world, primaryCountries, neighborKeys]);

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

  /** 하루만 볼 때 남길 약속 · 구간. null이면 모두 그린다 */
  const dayOnly = useMemo(
    () => (onlyDay && route ? dayStops(route.map((r) => r.dates ?? [r.date ?? '']), onlyDay, route.flatMap((r, to) => r.from.map((l) => ({ from: l.k, to })))) : null),
    [route, onlyDay],
  );
  const spotsOf = (list: RouteStop[]) => {
    if (!shapes) return [];
    const out: { x: number; y: number; stops: RouteStop[] }[] = [];
    for (const r of list) {
      const [x, y] = shapes.pt([r.lng, r.lat]);
      const same = out.find((o) => Math.abs(o.x - x) < 0.05 && Math.abs(o.y - y) < 0.05);
      if (same) same.stops.push(r);
      else out.push({ x, y, stops: [r] });
    }
    return out;
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const allSpots = useMemo(() => spotsOf(route ?? []), [shapes, route]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const spots = useMemo(() => (dayOnly && route ? spotsOf(route.filter((_, k) => dayOnly.stops.has(k))) : allSpots), [allSpots, dayOnly]);

  /** 단추로 켠 지하철 노선의 선로를 지도 좌표로 옮긴 것 */
  const subwayTracks = useMemo(
    () => (shapes ? subwayLines.map((ln) => ({ ln, tracks: ln.trackPolylines.map((t) => t.map((p) => shapes.pt([p.lng, p.lat]))) })) : []),
    [shapes, subwayLines],
  );

  // 일차별 구분 색 · 범례 (Common GUI map-day-legend)
  const routeDays = useMemo(() => (route ? buildRouteDays(route.map((r) => r.date)) : []), [route]);
  const dayColorByDate = useMemo(() => {
    const m = new Map<string, string>();
    for (const d of routeDays) m.set(d.date, d.color);
    return m;
  }, [routeDays]);

  const routeKeyRef = useRef('');
  const routeKey = route?.map((r) => `${r.lat},${r.lng}`).join('|') ?? '';
  useEffect(() => {
    if (!shapes) return;
    const fit = allSpots.length ? fitPoints(allSpots.map((o) => [o.x, o.y]), shapes.maxZoom) : shapes.home;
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
    // 후보를 견주는 동안의 보기는 focusBounds만 옮긴다(이름표를 눌러 후보를 바꿔도 지도가 튀지 않게)
    if (candidates && routeKeyRef.current !== routeKey && routeKeyRef.current) {
      routeKeyRef.current = routeKey;
      return;
    }
    routeKeyRef.current = routeKey;
    setView(fit);
    setDrawn([fit]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shapes, routeKey]);

  useEffect(() => {
    if (gliding) return;
    const timer = window.setTimeout(() => setDrawn((d) => (d.length === 1 && d[0] === view ? d : [view])), SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [view, gliding]);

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

  const viewForStepPart = (fp: FocusedStepPart) => {
    if (!shapes) return null;
    if (fp.step.kind === 'transfer' && fp.pts.length) {
      const [cx, cy] = shapes.pt([fp.pts[0].lng, fp.pts[0].lat]);
      const nw = Math.max(W / shapes.maxZoom, W / 24);
      return clampView({ w: nw, x: cx - nw / 2, y: cy - ((nw * H) / W) / 2 }, shapes.maxZoom);
    }
    // 표준: 버스 · 지하철 모두 전체 노선이 아니라 실제 탑승~하차 구간(fp.pts)을 기준으로 확대·축소
    const framePts = fp.pts;
    if (!framePts.length) return null;
    const mapped = framePts.map((pt) => shapes.pt([pt.lng, pt.lat]));
    const cap =
      fp.step.kind === 'walk'
        ? shapes.maxZoom
        : fp.step.kind === 'bus'
          ? Math.min(shapes.maxZoom, 90)
          : fp.step.kind === 'subway'
            ? Math.min(shapes.maxZoom, 26)
            : Math.min(shapes.maxZoom, 48);
    return fitPoints(mapped, cap);
  };

  // 이동 집중 모드에서 재생(시뮬레이션) 시 구간별 체류 시간(환승 스탑 포함)을 보장하며 부드럽게 순회한다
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
      if (shapes) {
        const curPart = focusedParts.find((fp) => p <= fp.simFrac1 + 1e-6) ?? focusedParts[focusedParts.length - 1];
        if (curPart && curPart.idx !== prevStepIdx) {
          prevStepIdx = curPart.idx;
          const nv = viewForStepPart(curPart);
          if (nv) setView(nv);
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusedMove, playing, focusedParts, shapes]);

  // 집중 이동이 바뀌거나 해제되면 시뮬레이션 포인터 초기화
  useEffect(() => {
    focusPlayFracRef.current = 0;
    setFocusPlayFrac(null);
  }, [focusedMove?.from.id, focusedMove?.to.id]);

  const seenReset = useRef(resetSeq);
  useEffect(() => {
    if (seenReset.current === resetSeq) return;
    seenReset.current = resetSeq;
    userMoveRef.current++;
    setView(homeRef.current);
    setDrawn([homeRef.current]);
  }, [resetSeq]);

  // 위치 추적: 타고 있는 구간이 바뀌면 그 구간을 비춘다
  const rideIdx = ride.on && !playing ? ride.overlay?.stepPart.idx ?? null : null;
  useEffect(() => {
    const nv = rideIdx !== null && focusedParts[rideIdx] ? viewForStepPart(focusedParts[rideIdx]) : null;
    if (nv) setView(nv);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rideIdx]);

  const jumpToFocusedStep = (stepIdx: number) => {
    const fp = focusedParts[stepIdx];
    if (!fp) return;
    const nextP = checkpointFracForStep(focusedParts, stepIdx);
    focusPlayFracRef.current = nextP;
    setFocusPlayFrac(nextP);
    const nv = viewForStepPart(fp);
    if (nv) {
      setView(nv);
      setDrawn([nv]);
    }
  };

  const scrubFocusedProgress = (nextP: number) => {
    const clamped = Math.max(0.0005, Math.min(0.9995, nextP));
    focusPlayFracRef.current = clamped;
    setFocusPlayFrac(clamped);
    const curPart = focusedParts.find((fp) => clamped <= fp.simFrac1 + 1e-6) ?? focusedParts[focusedParts.length - 1];
    if (curPart) {
      const nv = viewForStepPart(curPart);
      if (nv) setView(nv);
    }
  };

  // 실시간 GPS 또는 시뮬레이션 중 현재 통과 중인 교통편(걷기/버스/지하철) 상태 계산
  const liveOverlay = useMemo<LiveTransitOverlay | null>(() => {
    if (focusedMove && focusedParts.length) {
      if (ride.on && !playing) return ride.overlay;
      if (focusPlayFrac !== null) return resolveLiveTransitFromProgress(focusedParts, focusPlayFrac);
      if (myLoc.loc) return resolveLiveTransitFromGps(focusedParts, myLoc.loc);
      return null;
    }
    if (playLegProgress && route) {
      const k = route.findIndex((r) => r.id === playLegProgress.stopId);
      if (k > 0 && route[k].from.length && route[k].move?.info) {
        const a = route[route[k].from[0].k];
        const b = route[k];
        const parts = buildFocusedStepParts({
          from: { id: a.id, name: a.label, lat: a.lat, lng: a.lng },
          to: { id: b.id, name: b.label, lat: b.lat, lng: b.lng },
          move: b.move!,
          viaPath: b.via?.length ? b.via : b.road,
        });
        return resolveLiveTransitFromProgress(parts, playLegProgress.frac);
      }
    }
    if (myLoc.loc && route && route.length >= 2) {
      let best: LiveTransitOverlay | null = null;
      for (let i = 1; i < route.length; i++) {
        const b = route[i];
        if (!b.move?.info || !b.from.length) continue;
        const a = route[b.from[0].k];
        const parts = buildFocusedStepParts({
          from: { id: a.id, name: a.label, lat: a.lat, lng: a.lng },
          to: { id: b.id, name: b.label, lat: b.lat, lng: b.lng },
          move: b.move,
          viaPath: b.via?.length ? b.via : b.road,
        });
        const hit = resolveLiveTransitFromGps(parts, myLoc.loc);
        if (hit) {
          best = hit;
          break;
        }
      }
      return best;
    }
    return null;
  }, [focusedMove, focusedParts, focusPlayFrac, myLoc.loc, ride.on, ride.overlay, playing, playLegProgress, route]);

  // 지하철 구간이 포함된 이동을 집중하면 즉시 권역 전체 노선도를 프리로드(탑승 즉시 끊김 없이 출력)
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

  // 도로 배경 동적 로딩 및 축척 임계치 (지하철 실시간/시뮬레이션 시 도로 숨김, Common GUI map-dynamic-roads-threshold)
  const roadArea = (() => {
    if (!shapes || roadLevel === 0 || (route && !routeLines) || liveOverlay?.hideRoads) return null;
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
    setPlayLegProgress(null);
    setGliding(false);
    const k = shapes && route && playId ? route.findIndex((r) => r.id === playId) : -1;
    if (!shapes || !route || k < 0 || focusedMove) {
      setPlayView(null);
      return;
    }
    const still = !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const pathOf = (l: RouteStop['from'][number]) => (l.via?.length ? l.via : l.road);
    const frame = fitPoints(
      dayFramePoints(route.map((r) => ({ ...r, date: r.date ?? '', from: r.from.map((l) => ({ k: l.k, path: pathOf(l) })) })), route[k].id).map((p) => shapes.pt([p.lng, p.lat])),
      shapes.maxZoom,
    );
    setPlayView(frame);
    let raf = 0;
    const move = () => {
      setGliding(false);
      if (still || k === 0 || route[k - 1].id !== before) return;
      const b = route[k];
      const way = b.from.find((l) => l.k === k - 1) ?? b.from[0];
      if (!way) return;
      const a = route[way.k];
      const at = alongPath([a, ...(pathOf(way) ?? []), b].map((p) => shapes.pt([p.lng, p.lat])));
      if (!at) return;
      const dur = moveDuration(a, b);
      const t0 = performance.now();
      const tick = (now: number) => {
        const f = Math.min(1, (now - t0) / dur);
        const ef = easeInOut(f);
        setMover(at(ef) as [number, number]);
        setPlayLegProgress(f < 1 && way === b.from[0] ? { stopId: b.id, frac: ef } : null);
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
  const frameView = playView ?? (dayOnly ? dayView : null) ?? home;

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
  // 하루만 그릴 때는 남긴 것을 흐리게 하지 않는다
  const dim = !!focused && !dayOnly;
  /** 고르지 않은 후보와, 고른 후보(그 일정의 점 자리) */
  const others = candidates?.filter((c) => !c.active) ?? [];
  const activeCand = candidates?.find((c) => c.active);
  const candLines = (c: CandidatePin) => [`${c.badge} ${c.name}`, ...(c.note ? [c.note] : [])];
  const labelLines = spots.map(({ stops }) => activeCand && stops.some((r) => r.id === activeCand.id) ? candLines(activeCand) :  stops.filter((r) => !dim || r.on).map((r) => (stops.length > 1 ? `${r.n} ${r.label}` : r.label)));
  /** 단추로 켠 지하철 노선이 보이는지 · 이동을 재생하며 까는 노선도가 보이는지 */
  const regionSubway = liveOverlay?.enhanced === 'subway' ? subwayRegionMap : null;
  const subwayOn = !!shapes && subwayTracks.length > 0 && !regionSubway && shapes.scale * ppu >= SUBWAY_MIN_PX_PER_DEG;
  /** 화면에 보이는 지하철 노선(화면 px). 이름표가 덮지 않게 */
  const subwayLinesPx = useMemo(() => {
    const at = visibleRect(view, size);
    const k = at.ppu || 1;
    const index = new PathIndex({ x0: at.x0 * k, y0: at.y0 * k, x1: at.x1 * k, y1: at.y1 * k });
    if (subwayOn) for (const { tracks } of subwayTracks) for (const t of tracks) index.add(t, k);
    if (regionSubway && shapes) {
      for (const ln of regionSubway.lines) {
        for (const t of ln.trackPolylines.length ? ln.trackPolylines : ln.polylines) index.add(t.map((p) => shapes.pt([p.lng, p.lat])), k);
      }
    }
    return index;
  }, [view, size, subwayOn, subwayTracks, regionSubway, shapes]);
  // 후보를 견줄 때 이름표를 둘 범위: 옮겨 가는 중이면 도착할 보기로 정한다(가는 도중의 보기로 정하면 도착한 뒤 화면을 벗어난다)
  const settled = candidates && dayView ? visibleRect(dayView, size) : null;
  const candVis = settled && Math.abs(settled.ppu / lz - 1) < 0.01 ? settled : vis;
  const layoutKey = [
    lz.toFixed(4), mapFontScale.toFixed(2), stopKey, labelLines.map((l) => l.join('/')).join('|'), routeLines ? 1 : 0, cur,
    route?.map((r) => r.from.map((l) => `${l.k},${l.via?.length ?? 0},${l.road?.length ?? 0}`).join('+')).join(';') ?? '', actualPaths?.map((p) => p.length).join(',') ?? '',
    frameView.x, frameView.y, frameView.w, candidates ? `${size.join()}/${dayView?.x},${dayView?.y},${candVis === vis ? 0 : 1}` : '', dayOnly ? onlyDay : '', subwayTracks.length, candidates?.map((c) => `${c.altIndex}${c.active ? '*' : ''}${c.name}/${c.note ?? ''}@${c.lat},${c.lng}`).join(';') ?? '',
  ].join('#');
  const placed = useMemo(() => {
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
      route.forEach((b, k) => dayOnly && !dayOnly.legs.has(k) ? undefined : b.from.forEach((l) => addLine([route[l.k], ...((l.via?.length ? l.via : l.road) ?? []), b].map((p) => shapes.pt([p.lng, p.lat])))));
    }
    actualPaths?.forEach((pts) => addLine(pts.map((p) => shapes.pt([p.lng, p.lat]))));
    // 후보를 견줄 때는 지금 보이는 범위에(오른쪽 지도 단추 자리는 비움)
    const keep: Box = candidates ? { x0: candVis.x0 * lz + 4, y0: candVis.y0 * lz + 4, x1: candVis.x1 * lz - 62, y1: candVis.y1 * lz - 4 } : {
      x0: frameView.x * lz,
      y0: frameView.y * lz,
      x1: (frameView.x + frameView.w) * lz - 52,
      y1: (frameView.y + (frameView.w * H) / W) * lz,
    };
    // 지하철 노선은 약속 가까이(글이 닿을 만한 곳)만 담는다
    const near = new PathIndex(
      subwayTracks.length && spots.length
        ? {
            x0: Math.min(...spots.map((s) => s.x)) * lz - 320, y0: Math.min(...spots.map((s) => s.y)) * lz - 200,
            x1: Math.max(...spots.map((s) => s.x)) * lz + 320, y1: Math.max(...spots.map((s) => s.y)) * lz + 200,
          }
        : null,
    );
    for (const { tracks } of subwayTracks) for (const t of tracks) near.add(t, lz);
    return placeCallouts(
      [...spots.map(({ x, y, stops }, si) => ({
        x: x * lz,
        y: y * lz,
        lines: labelLines[si],
        first: stops.some((r) => route!.indexOf(r) === cur) || (!!focused && stops.some((r) => r.on)) || stops.some((r) => r.id === activeCand?.id),
      })),
      ...others.map((c) => {
        const [x, y] = shapes.pt([c.lng, c.lat]);
        return { x: x * lz, y: y * lz, lines: candLines(c) };
      })],
      segs,
      keep,
      (t) => labelWidth(t, mapFontScale),
      subwayTracks.length ? (b) => near.hits(b, LINE_PAD) : undefined,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layoutKey, shapes]);
  const callouts = placed.slice(0, spots.length);
  const candPts = shapes
    ? (candidates ?? []).map((c) => {
        const [x, y] = shapes.pt([c.lng, c.lat]);
        const co = c.active ? callouts[spots.findIndex(({ stops }) => stops.some((r) => r.id === c.id))] : placed[spots.length + others.indexOf(c)];
        return { c, x, y, co };
      })
    : [];

  const stopBoxes: Box[] = [
    ...placed.flatMap((c) => (c ? [c.box] : [])),
    ...spots.map(({ x, y }) => ({ x0: x * lz - DOT_R, y0: y * lz - DOT_R, x1: x * lz + DOT_R, y1: y * lz + DOT_R })),
    ...candPts.map(({ c, x, y }) => {
      const r = c.active ? 18 : 13;
      return { x0: x * lz - r, y0: y * lz - r, x1: x * lz + r, y1: y * lz + r };
    }),
  ];
  const leads: Seg[] = callouts.flatMap((c) => (c ? [[c.p0[0], c.p0[1], c.ax, c.ay] as Seg] : []));
  const shownStops = route?.filter((_, k) => !dayOnly || dayOnly.stops.has(k));
  const visited = new Set([...(shownStops?.map((r) => r.regionCode).filter(Boolean) ?? []), ...(shownStops?.flatMap((r) => stopDetail.get(r.id) ?? []) ?? [])]);
  const markedDetail = new Set(route?.filter((r) => r.on).flatMap((r) => stopDetail.get(r.id) ?? []));

  const areaTip = (f: GeoFeature) => {
    const parent = f.properties.parent ? shapes?.list.find((x) => x.f.properties.code === f.properties.parent)?.f : undefined;
    return parent ? `${parent.properties.shortName ?? parent.properties.name} · ${f.properties.name}` : f.properties.name;
  };

  const wrap = (inner: React.ReactNode) =>
    embedded ? <>{inner}</> : <div className="cg-map-card"><div className="cg-map-body">{inner}</div></div>;

  if (error) return wrap(<p className="cg-map-msg">지도 자료를 받지 못했습니다. 연결되면 받습니다.</p>);
  if (!shapes || !areas) return wrap(<p className="cg-map-msg">지도를 불러오는 중…</p>);

  const segs = routeLines && route
    ? route.flatMap((b, k) => b.from.flatMap((way, n) => {
        const a = route[way.k];
        if (dayOnly && !dayOnly.legs.has(k)) return [];
        const on = !dim || a.on || b.on;
        const play = cur < 0 ? '' : k === cur ? 'is-now' : k < cur ? 'is-played' : '';
        const path = way.via?.length ? way.via : way.road;
        const parts = buildLegSegments(a, b, path, k - 1, way.move);
        return parts.map((part) => {
          const mapped = part.pts.map((p) => shapes.pt([p.lng, p.lat]));
          const d = mapped
            .map((xy, idx) => `${idx ? 'L' : 'M'}${xy[0].toFixed(shapes.digits)},${xy[1].toFixed(shapes.digits)}`)
            .join('');
          let lenPx = 0;
          for (let j = 1; j < mapped.length; j++) {
            lenPx += Math.hypot(mapped[j][0] - mapped[j - 1][0], mapped[j][1] - mapped[j - 1][1]) * ppu;
          }
          return {
            id: `${b.id}:${n ? `${n}:` : ''}${part.key}`,
            stopId: b.id,
            d,
            cls: `${on ? '' : 'cg-map-dim'} ${play}`,
            color: play ? undefined : part.color,
            dash: part.dash,
            label: part.label,
            isMain: part.isMain,
            pts: mapped,
            lenPx,
          };
        });
      }))
    : [];

  // 이름표가 덮으면 안 되는 선(화면 px): 지하철 노선(위에서 만든 subwayLinesPx)과 그려진 경로 · 끌줄
  const screenPx: Box = { x0: vis.x0 * ppu, y0: vis.y0 * ppu, x1: vis.x1 * ppu, y1: vis.y1 * ppu };
  const inset = (m: number): Box => ({ x0: screenPx.x0 + m, y0: screenPx.y0 + m, x1: screenPx.x1 - m, y1: screenPx.y1 - m });
  const routeLinesPx = new PathIndex(screenPx);
  if (focusedMove) {
    for (const fp of focusedParts) {
      routeLinesPx.add(fp.pts.map((p) => shapes.pt([p.lng, p.lat])), ppu);
      if (fp.fullRoutePts && liveOverlay?.enhanced === 'bus' && liveOverlay.stepPart.idx === fp.idx) {
        routeLinesPx.add(fp.fullRoutePts.map((p) => shapes.pt([p.lng, p.lat])), ppu);
      }
    }
  } else {
    for (const s of segs) routeLinesPx.add(s.pts, ppu);
    for (const l of leads) routeLinesPx.add([[l[0], l[1]], [l[2], l[3]]], ppu / lz);
  }
  actualPaths?.forEach((pts) => routeLinesPx.add(pts.map((p) => shapes.pt([p.lng, p.lat])), ppu));
  const allLinesPx = [routeLinesPx, subwayLinesPx];

  // 경로 위 이동 수단 · 차편 배지 배치 (이동 수단 표시 단추 활성화 시에만 출력 · 본선 우선).
  // 선 옆에 놓아 어떤 선도 덮지 않고, 그런 자리가 없으면 그리지 않는다(pathLabels.ts)
  const routeBadges = (() => {
    if (!settings.showMoves || focusedMove) return [];
    const taken: Box[] = [
      ...stopBoxes,
      ...spots.map(({ x, y }) => ({ x0: x * ppu - DOT_R - 4, y0: y * ppu - DOT_R - 4, x1: x * ppu + DOT_R + 4, y1: y * ppu + DOT_R + 4 })),
    ];
    const ordered = [...segs]
      .filter((s) => s.label && s.lenPx >= (s.isMain ? 30 : 44))
      .sort((a, b) => Number(b.isMain) - Number(a.isMain) || b.lenPx - a.lenPx);
    const out: Array<{ id: string; stopId: string; x: number; y: number; text: string; color: string; w: number; h: number; cls: string; box: Box }> = [];
    const fs = 10 * mapFontScale;
    const h = Math.round(fs + 8);
    for (const s of ordered) {
      const w = Math.round(textWidth(s.label, fs) + 18);
      const at = placeBeside(s.pts, ppu, { w, h }, allLinesPx, taken, inset(4));
      if (!at) continue;
      taken.push(at.box);
      out.push({ id: s.id, stopId: s.stopId, x: at.x / ppu, y: at.y / ppu, text: s.label, color: s.color || 'var(--accent)', w, h, cls: s.cls, box: at.box });
    }
    return out;
  })();

  const areaLabels = pickAreaLabels(
        [
          ...shapes.list.map(({ f, c, box }) => ({
            code: f.properties.code, text: f.properties.shortName ?? f.properties.name, level: shapes.labelLevel(f, false), c, box,
            visited: visited.has(f.properties.code), count: route ? undefined : counts[f.properties.code],
          })),
          ...shapes.details.map(({ f, c, box }) => ({
            code: f.properties.code, text: f.properties.shortName ?? f.properties.name, level: shapes.labelLevel(f, true), c, box,
            visited: visited.has(f.properties.code),
          })),
          ...neighborTopos.flatMap((nb) =>
            nb.list.map(({ f, c, box }) => ({
              code: `nb-${nb.code}-${f.properties.code}`,
              text: f.properties.shortName ?? f.properties.name,
              level: 2,
              c,
              box,
              visited: false,
              foreign: true,
            })),
          ),
          ...foreignLabels,
        ],
        vis,
        ppu,
        mapFontScale,
        [...stopBoxes, ...routeBadges.map((b) => b.box)],
        shapes.detailed,
        leads,
        subwayLinesPx,
      );

  /** 이동 집중 보기에서 이미 자리를 쓴 것(핀 · 이름표). 그리면서 채운다 */
  const focusTaken: Box[] = [];
  const linePx = LINE_PX * mapFontScale;
  shapesRef.current = shapes;
  const myAt = ride.fix ?? myLoc.loc ?? here;
  const myLocPt = myAt ? shapes.pt([myAt.lng, myAt.lat]) : null;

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
          onExitFocusedMove?.();
          onResetExtra?.();
          refocusRemote(e);
        }}
        review={review}
        located={myLoc.located}
        locating={myLoc.locating}
        onToggleLocate={myLoc.toggle}
        layerMode={onToggleLayer ? 'region' : undefined}
        onToggleLayer={onToggleLayer}
        showRoadSetting
        showLegendSetting
      />
      {focusedMove && (
        <div className={markStyles.focusPill}>
          <span className={markStyles.focusLabel}>
            {focusedMove.from.name} - {focusedMove.to.name}
          </span>
          {onOpenFocusedMoveDetail && (
            <button type="button" className={markStyles.focusDetail} onClick={onOpenFocusedMoveDetail}>
              상세
            </button>
          )}
          {onExitFocusedMove && (
            <button type="button" className={markStyles.focusExit} onClick={onExitFocusedMove}>
              전체 경로 보기 ×
            </button>
          )}
        </div>
      )}
      {focusedMove && focusedParts.length > 0 && (
        <div className={`cg-map-play-hud ${markStyles.simBar}`}>
          <div className={markStyles.simTop}>
            <button
              type="button"
              className={markStyles.simBtn}
              title="이전 구간 · 환승"
              aria-label="이전 구간 · 환승"
              onClick={() => jumpToFocusedStep(prevStepIndexForFocus(focusedParts, liveOverlay))}
            >
              <svg className="ico ico-14" aria-hidden="true"><use href="/icons.svg#i-chevl" /></svg>
            </button>
            <button
              type="button"
              className={markStyles.simBtn}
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
              className={markStyles.simBtn}
              title="다음 구간 · 환승"
              aria-label="다음 구간 · 환승"
              onClick={() => jumpToFocusedStep(nextStepIndexForFocus(focusedParts, liveOverlay))}
            >
              <svg className="ico ico-14" aria-hidden="true"><use href="/icons.svg#i-chevr" /></svg>
            </button>
            <span className={markStyles.simStatus}>
              {ride.status && !playing
                ? ride.status
                : liveOverlay?.liveLabel
                ? liveOverlay.liveLabel
                : liveOverlay
                  ? `${liveOverlay.stepPart.label} · ${liveOverlay.stepPart.step.destName} (${Math.round(liveOverlay.stepFrac * 100)}%)`
                  : `${focusedMove.from.name} → ${focusedMove.to.name} · ${formatMinutes(focusedParts.reduce((a, b) => a + b.weightMin, 0))}`}
            </span>
          </div>
          <div className={markStyles.simTrack}>
            {focusedParts.map((fp) => (
              <button
                key={`sseg-${fp.idx}`}
                type="button"
                className={`${markStyles.simSeg} ${liveOverlay?.stepPart.idx === fp.idx ? markStyles.simSegOn : ''} ${fp.step.kind === 'transfer' ? markStyles.simSegXfer : ''}`}
                style={{ flex: fp.simSec, background: fp.color }}
                title={fp.label}
                aria-label={`${fp.label} 구간으로 이동`}
                onClick={() => jumpToFocusedStep(fp.idx)}
              />
            ))}
          </div>
          <input
            type="range"
            className={markStyles.simRange}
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
      {!focusedMove && playing && cur >= 0 && route && route.length > 0 && (() => {
        const curStop = route[cur];
        const prevStop = curStop.from.length ? route[curStop.from[0].k] : null;
        const hudIcon = moverIconFor(liveOverlay?.stepPart.step.kind, curStop.move, curStop.title);
        const pct = Math.round(((cur + (playLegProgress?.frac ?? 1)) / Math.max(1, route.length)) * 100);
        return (
          <div className={`cg-map-play-hud ${markStyles.simBar}`} role="status" aria-label="경로 재생 보조 정보">
            <div className={markStyles.simTop}>
              <svg className="ico ico-14" aria-hidden="true"><use href={`/icons.svg#${hudIcon}`} /></svg>
              <span className={markStyles.simStatus}>
                {liveOverlay?.liveLabel
                  ? liveOverlay.liveLabel
                  : prevStop
                    ? `${prevStop.label} → ${curStop.label}${curStop.move?.by ? ` · ${curStop.move.by}` : ''}`
                    : curStop.label}
              </span>
              <span style={{ color: 'var(--muted)', fontVariantNumeric: 'tabular-nums' }}>{cur + 1}/{route.length}</span>
            </div>
            <div className={markStyles.playHudBar}>
              <div className={markStyles.playHudFill} style={{ width: `${Math.max(4, Math.min(100, pct))}%` }} />
            </div>
          </div>
        );
      })()}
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
        {(worldLayer?.foreign || worldLayer?.seams.length || neighborDrawn.length > 0) && (
          <g aria-hidden="true">
            {worldLayer && worldLayer.seams.length > 0 && (
              <>
                <defs>
                  {worldLayer.seams.map((sm) => (
                    <mask key={sm.code} id={`${seamMask}-${sm.code}`}>
                      <path d={sm.maskD} fill="none" stroke="#fff" strokeWidth={worldLayer.band} strokeLinejoin="round" />
                    </mask>
                  ))}
                </defs>
                {worldLayer.seams.map((sm) => (
                  <path key={`seam-${sm.code}`} d={sm.fillD} className="cg-map-seam" mask={`url(#${seamMask}-${sm.code})`} />
                ))}
              </>
            )}
            {worldLayer?.foreign && <path d={worldLayer.foreign} className="cg-map-foreign" />}
            {neighborDrawn.map((nb) => (
              <g key={`nb-${nb.code}`} data-neighbor-country={nb.code}>
                {nb.fills.map((item) => (
                  <path key={item.code} d={item.d} className="cg-map-foreign-area" />
                ))}
                {nb.edges && <path d={nb.edges} className="cg-map-foreign-edge" />}
              </g>
            ))}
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
          {areas.detailEdges && !liveOverlay?.hideRoads && <path d={areas.detailEdges} className="cg-map-edge cg-map-edge-sub" />}
          {areas.edges && <path d={areas.edges} className="cg-map-edge" />}
        </g>
        {roadPaths && !liveOverlay?.hideRoads && (
          <g aria-hidden="true">
            {roadPaths.p && <path d={roadPaths.p} className="cg-map-road cg-map-road-p" />}
            {roadPaths.t && <path d={roadPaths.t} className="cg-map-road cg-map-road-t" />}
            {roadPaths.m && <path d={roadPaths.m} className="cg-map-road cg-map-road-m" />}
          </g>
        )}
        {subwayOn && (() => {
          const r = visibleRect(view, size, 40);
          const inside = ([x, y]: number[]) => x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1;
          const near = subwayTracks.filter(({ tracks }) => tracks.some((t) => t.some(inside)));
          return (
            <g aria-hidden="true" data-subway-lines="1" pointerEvents="none">
              {near.map(({ ln, tracks }) => (
                <path
                  key={ln.id}
                  d={tracks.map((t) => t.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(shapes.digits)},${y.toFixed(shapes.digits)}`).join('')).join('')}
                  fill="none"
                  stroke={ln.color}
                  strokeWidth={3 / ppu}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  opacity={0.6}
                />
              ))}
              {shapes.scale * ppu >= SUBWAY_STATION_PX_PER_DEG &&
                near.map(({ ln }) => ln.stations.map((s) => shapes.pt([s.lng, s.lat])).filter(inside).map(([x, y], i) => (
                  <circle key={`${ln.id}-${i}`} cx={x} cy={y} r={2.4 / ppu} fill="var(--bg)" stroke={ln.color} strokeWidth={1.4 / ppu} />
                )))}
            </g>
          );
        })()}
        {liveOverlay?.enhanced === 'subway' && subwayRegionMap && (
          <g aria-hidden="true" data-subway-overlay="1">
            {subwayRegionMap.lines.map((ln) => {
              const activeSet = new Set(
                liveOverlay.activeSubwayLineIds.length
                  ? liveOverlay.activeSubwayLineIds
                  : liveOverlay.activeSubwayLineId
                    ? [liveOverlay.activeSubwayLineId]
                    : [],
              );
              const isUsed = activeSet.has(ln.id);
              const srcPolys = ln.trackPolylines.length ? ln.trackPolylines : ln.polylines;
              const ds = srcPolys
                .map((poly) =>
                  poly
                    .map((p, idx) => {
                      const [px, py] = shapes.pt([p.lng, p.lat]);
                      return `${idx ? 'L' : 'M'}${px.toFixed(shapes.digits)},${py.toFixed(shapes.digits)}`;
                    })
                    .join(''),
                )
                .filter(Boolean)
                .join('');
              if (!ds) return null;
              return (
                <g key={`sub-${ln.id}`}>
                  <path
                    d={ds}
                    fill="none"
                    stroke="var(--bg)"
                    strokeWidth={(isUsed ? 6.2 : 5.2) / ppu}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    opacity={isUsed ? 0.78 : 0.62}
                  />
                  <path
                    d={ds}
                    fill="none"
                    stroke={ln.color}
                    strokeWidth={(isUsed ? 4.4 : 2.9) / ppu}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    opacity={isUsed ? 0.94 : 0.36}
                  />
                  {!isUsed &&
                    ln.stations
                      .filter((_, si) => si % Math.max(1, Math.floor(ln.stations.length / 16)) === 0)
                      .map((stp, si) => {
                        const [sx, sy] = shapes.pt([stp.lng, stp.lat]);
                        return (
                          <circle
                            key={`sd-${ln.id}-${si}`}
                            cx={sx}
                            cy={sy}
                            r={2.1 / ppu}
                            fill="var(--bg)"
                            stroke={ln.color}
                            strokeWidth={1.3 / ppu}
                            opacity={0.48}
                          />
                        );
                      })}
                </g>
              );
            })}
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
        {focusedMove ? (
          (() => {
            const [sx0, sy0] = shapes.pt([focusedMove.from.lng, focusedMove.from.lat]);
            const [sx1, sy1] = shapes.pt([focusedMove.to.lng, focusedMove.to.lat]);
            focusTaken.push(
              { x0: sx0 * ppu - 16, y0: sy0 * ppu - 16, x1: sx0 * ppu + 16, y1: sy0 * ppu + 16 },
              { x0: sx1 * ppu - 16, y0: sy1 * ppu - 16, x1: sx1 * ppu + 16, y1: sy1 * ppu + 16 },
            );
            if (liveOverlay?.liveLabel) {
              const [hx, hy] = shapes.pt([liveOverlay.pt.lng, liveOverlay.pt.lat]);
              const hfs = 11 * mapFontScale;
              const hhh = Math.round(hfs + 10);
              const hww = Math.round(textWidth(liveOverlay.liveLabel, hfs) + 26);
              const hyc = hy * ppu - (hhh / 2 + 14);
              focusTaken.push({ x0: hx * ppu - hww / 2 - 4, y0: hyc - hhh / 2 - 4, x1: hx * ppu + hww / 2 + 4, y1: hyc + hhh / 2 + 4 });
            }
            const focusSegs: Seg[] = [];
            for (const fp of focusedParts) {
              const mapped = fp.pts.map((p) => shapes.pt([p.lng, p.lat]));
              for (let i = 1; i < mapped.length; i++) {
                focusSegs.push([mapped[i - 1][0] * ppu, mapped[i - 1][1] * ppu, mapped[i][0] * ppu, mapped[i][1] * ppu]);
              }
            }
            const focusCallouts = placeCallouts(
              [
                { x: sx0 * ppu, y: sy0 * ppu, lines: [focusedMove.from.name], first: true },
                { x: sx1 * ppu, y: sy1 * ppu, lines: [focusedMove.to.name], first: true },
              ],
              focusSegs,
              { x0: view.x * ppu + 12, y0: view.y * ppu + 12, x1: (view.x + view.w) * ppu - 12, y1: (view.y + (view.w * H) / W) * ppu - 12 },
              (t) => labelWidth(t, mapFontScale),
              (b) => subwayLinesPx.hits(b, LINE_PAD),
            );
            for (const co of focusCallouts) {
              if (co) routeLinesPx.add([co.p0, [co.ax, co.ay]]);
              if (co) focusTaken.push({ x0: co.box.x0 - 4, y0: co.box.y0 - 4, x1: co.box.x1 + 4, y1: co.box.y1 + 4 });
            }
            const cleanNorm = (s: string) => s.replace(/\s*\([^)]*\)$/, '').replace(/\s+/g, '').replace(/역$/, '');
            const endNorms = new Set([cleanNorm(focusedMove.from.name), cleanNorm(focusedMove.to.name)]);
            const seenXfer = new Set<string>();
            return (
              <>
                {focusedParts.map((fp) => {
                  const isLiveThis = liveOverlay?.stepPart.idx === fp.idx;
                  if (fp.step.kind === 'transfer' && fp.pts.length) {
                    const [tx, ty] = shapes.pt([fp.pts[0].lng, fp.pts[0].lat]);
                    return (
                      <g key={`fp-${fp.idx}`} data-step-kind="transfer">
                        <circle cx={tx} cy={ty} r={(isLiveThis ? 10.5 : 7.5) / ppu} fill="var(--bg)" stroke={fp.step.fromColor || fp.color} strokeWidth={3.5 / ppu} />
                        <circle cx={tx} cy={ty} r={(isLiveThis ? 6 : 4.2) / ppu} fill="var(--bg)" stroke={fp.step.toColor || 'var(--fg)'} strokeWidth={2.5 / ppu} />
                      </g>
                    );
                  }
                  const isDim =
                    liveOverlay?.enhanced === 'subway' &&
                    !isLiveThis &&
                    !(liveOverlay.isTransferStop && (fp.step.lineId === liveOverlay.stepPart.step.fromLineId || fp.step.lineId === liveOverlay.stepPart.step.toLineId));
                  const mapped = fp.pts.map((p) => shapes.pt([p.lng, p.lat]));
                  const d = mapped
                    .map((xy, idx) => `${idx ? 'L' : 'M'}${xy[0].toFixed(shapes.digits)},${xy[1].toFixed(shapes.digits)}`)
                    .join('');
                  // 표준: 시내버스 전체 노선(점선)·정류장은 실제 버스 탑승~하차 구간에서만 출력
                  const showBusFull = fp.step.kind === 'bus' && isLiveThis && liveOverlay?.enhanced === 'bus';
                  const fullD =
                    showBusFull && fp.fullRoutePts && fp.fullRoutePts.length >= 2
                      ? fp.fullRoutePts
                          .map((p, idx) => {
                            const [px, py] = shapes.pt([p.lng, p.lat]);
                            return `${idx ? 'L' : 'M'}${px.toFixed(shapes.digits)},${py.toFixed(shapes.digits)}`;
                          })
                          .join('')
                      : '';
                  const walkDoneD =
                    fp.step.kind === 'walk' && isLiveThis && liveOverlay && mapped.length >= 2
                      ? (() => {
                          const endPt = shapes.pt([liveOverlay.pt.lng, liveOverlay.pt.lat]);
                          return `M${mapped[0][0].toFixed(shapes.digits)},${mapped[0][1].toFixed(shapes.digits)}L${endPt[0].toFixed(shapes.digits)},${endPt[1].toFixed(shapes.digits)}`;
                        })()
                      : '';
                  const fs = 10 * mapFontScale;
                  const bh = Math.round(fs + 8);
                  const bw = Math.round(textWidth(fp.label, fs) + 18);
                  const badge =
                    fp.label && !isDim && !(isLiveThis && liveOverlay?.liveLabel)
                      ? placeBeside(mapped, ppu, { w: bw, h: bh }, allLinesPx, focusTaken, inset(4))
                      : null;
                  if (badge) focusTaken.push(badge.box);
                  let xferNode: { x: number; y: number; label: string; at: { x: number; y: number } | null } | null = null;
                  if (fp.idx < focusedParts.length - 1 && typeof fp.step.destLat === 'number' && typeof fp.step.destLng === 'number') {
                    const [tx, ty] = shapes.pt([fp.step.destLng, fp.step.destLat]);
                    const shortName = fp.step.destName.replace(/\s*\([^)]*\)$/, '').trim();
                    const norm = cleanNorm(shortName);
                    let at: { x: number; y: number } | null = null;
                    if (
                      shortName &&
                      !endNorms.has(norm) &&
                      !seenXfer.has(norm) &&
                      Math.hypot((tx - sx0) * ppu, (ty - sy0) * ppu) > 26 &&
                      Math.hypot((tx - sx1) * ppu, (ty - sy1) * ppu) > 26
                    ) {
                      const xfs = 10 * mapFontScale;
                      const spot = placeAtPoint(tx * ppu, ty * ppu, { w: Math.round(textWidth(shortName, xfs) + 6), h: Math.round(xfs + 5) }, allLinesPx, focusTaken);
                      if (spot) {
                        focusTaken.push(spot.box);
                        seenXfer.add(norm);
                        at = { x: spot.x / ppu, y: spot.y / ppu };
                      }
                    }
                    xferNode = { x: tx, y: ty, label: shortName, at };
                  }
                  return (
                    <g key={`fp-${fp.idx}`} opacity={isDim ? 0.25 : 1}>
                      {fullD && (
                        <>
                          <path
                            d={fullD}
                            fill="none"
                            stroke="var(--bg)"
                            strokeWidth={(isLiveThis ? 6 : 5.4) / ppu}
                            strokeLinecap="round"
                            opacity={0.78}
                          />
                          <path
                            d={fullD}
                            fill="none"
                            stroke={fp.color}
                            strokeWidth={(isLiveThis ? 3.8 : 3.2) / ppu}
                            strokeDasharray={`${8 / ppu} ${5 / ppu}`}
                            strokeLinecap="round"
                            opacity={isLiveThis ? 0.9 : 0.76}
                          />
                        </>
                      )}
                      <path d={d} className="cg-map-seg-case" />
                      <path
                        d={d}
                        className="cg-map-seg"
                        style={{
                          stroke: fp.color,
                          ...(fp.dash ? { strokeDasharray: fp.dash } : {}),
                          ...(fp.step.kind === 'walk' && isLiveThis ? { opacity: 0.35 } : {}),
                          ...(fp.step.kind === 'bus' ? { strokeWidth: 5.2 } : {}),
                          ...(isLiveThis && fp.step.kind === 'subway' ? { strokeWidth: 5.8 } : {}),
                        }}
                      />
                      {walkDoneD && (
                        <path
                          d={walkDoneD}
                          fill="none"
                          stroke="#0f172a"
                          strokeWidth={5 / ppu}
                          strokeDasharray={`${4 / ppu} ${6 / ppu}`}
                          strokeLinecap="round"
                        />
                      )}
                      {showBusFull &&
                        (fp.fullRouteStops ?? fp.fullRoutePts ?? []).map((pt, bi) => {
                          const [bx, by] = shapes.pt([pt.lng, pt.lat]);
                          return (
                            <circle
                              key={`bso-${fp.idx}-${bi}`}
                              cx={bx}
                              cy={by}
                              r={2.3 / ppu}
                              fill="var(--bg)"
                              stroke={fp.color}
                              strokeWidth={1.4 / ppu}
                              opacity={0.48}
                            />
                          );
                        })}
                      {showBusFull &&
                        (fp.stopMarkers ?? fp.pts).map((pt, bi, arr) => {
                          const [bx, by] = shapes.pt([pt.lng, pt.lat]);
                          const f = fp.stopProgressFracs?.[bi] ?? bi / Math.max(1, arr.length - 1);
                          const isPassing = liveOverlay ? (bi === liveOverlay.passingStopIdx || Math.abs(f - liveOverlay.stepFrac) <= 0.045) : false;
                          const isPassed = liveOverlay ? (!isPassing && f < liveOverlay.stepFrac) : false;
                          return (
                            <g key={`bs-${fp.idx}-${bi}`}>
                              {isPassing && <circle cx={bx} cy={by} r={9 / ppu} fill="none" stroke={fp.color} strokeWidth={2.2 / ppu} opacity={0.42} />}
                              <circle
                                cx={bx}
                                cy={by}
                                r={(isPassing ? 5.8 : 4.2) / ppu}
                                fill={isPassed ? fp.color : 'var(--bg)'}
                                stroke={isPassed ? 'var(--bg)' : fp.color}
                                strokeWidth={(isPassing ? 2.6 : 2) / ppu}
                              />
                            </g>
                          );
                        })}
                      {fp.step.kind === 'subway' &&
                        (!liveOverlay || isLiveThis) &&
                        (fp.stopMarkers ?? fp.pts).map((pt, si, arr) => {
                          const [sx, sy] = shapes.pt([pt.lng, pt.lat]);
                          const f = fp.stopProgressFracs?.[si] ?? si / Math.max(1, arr.length - 1);
                          const isPassing = isLiveThis && liveOverlay ? (si === liveOverlay.passingStopIdx || Math.abs(f - liveOverlay.stepFrac) <= 0.025) : false;
                          const isPassed = isLiveThis && liveOverlay ? (!isPassing && f < liveOverlay.stepFrac) : false;
                          return (
                            <circle
                              key={`st-${fp.idx}-${si}`}
                              cx={sx}
                              cy={sy}
                              r={(isPassing ? 5.2 : 3.5) / ppu}
                              fill={isPassed ? fp.color : 'var(--bg)'}
                              stroke={isPassed ? 'var(--bg)' : fp.color}
                              strokeWidth={2 / ppu}
                            />
                          );
                        })}
                      {xferNode && (
                        <g>
                          <circle cx={xferNode.x} cy={xferNode.y} r={4.8 / ppu} fill="var(--bg)" stroke={fp.color} strokeWidth={2.2 / ppu} />
                          {xferNode.at && (
                            <text
                              x={xferNode.at.x}
                              y={xferNode.at.y}
                              dy="0.35em"
                              textAnchor="middle"
                              fill="var(--fg)"
                              stroke="var(--bg)"
                              paintOrder="stroke"
                              fontWeight={600}
                              style={{ fontSize: (10 * mapFontScale) / ppu, strokeWidth: 2.8 / ppu }}
                            >
                              {xferNode.label}
                            </text>
                          )}
                        </g>
                      )}
                      {badge && (
                        <g transform={`translate(${badge.x / ppu} ${badge.y / ppu}) scale(${1 / ppu})`}>
                          <rect x={-bw / 2} y={-bh / 2} width={bw} height={bh} rx={bh / 2} fill="var(--bg)" stroke={fp.color} strokeWidth={1.5} />
                          <circle cx={-bw / 2 + 8} cy={0} r={3} fill={fp.color} />
                          <text x={3} y={0} dy="0.35em" textAnchor="middle" fill="var(--fg)" fontWeight={700} style={{ fontSize: fs }}>
                            {fp.label}
                          </text>
                        </g>
                      )}
                    </g>
                  );
                })}
                {[
                  { x: sx0, y: sy0, fill: '#16a34a', badge: '출발', name: focusedMove.from.name, co: focusCallouts[0] },
                  { x: sx1, y: sy1, fill: '#dc2626', badge: '도착', name: focusedMove.to.name, co: focusCallouts[1] },
                ].map((pin, pi) => {
                  const ax = pin.co ? pin.co.ax - pin.x * ppu : 0;
                  const ay = pin.co ? pin.co.ay - pin.y * ppu : 0;
                  const tx = pin.co ? ax + pin.co.side * 3 : 0;
                  return (
                    <g key={`fpin-${pi}`} transform={`translate(${pin.x} ${pin.y}) scale(${1 / ppu})`} className="cg-map-stop">
                      <circle r={13} className="cg-map-stop-dot" style={{ fill: pin.fill }} />
                      <text className="cg-map-stop-num" dy={3.5 * mapFontScale} style={{ fontSize: 9 * mapFontScale }}>
                        {pin.badge}
                      </text>
                      {pin.co ? (
                        <>
                          <path
                            className="cg-map-leader"
                            d={`M${(pin.co.p0[0] - pin.x * ppu).toFixed(1)},${(pin.co.p0[1] - pin.y * ppu).toFixed(1)}L${ax.toFixed(1)},${ay.toFixed(1)}L${(ax + pin.co.side * pin.co.w).toFixed(1)},${ay.toFixed(1)}`}
                          />
                          <text
                            className="cg-map-stop-label"
                            x={tx}
                            y={ay - 5}
                            textAnchor={pin.co.side > 0 ? 'start' : 'end'}
                            style={{ fontSize: 11.5 * mapFontScale, strokeWidth: 3 }}
                          >
                            {pin.name}
                          </text>
                        </>
                      ) : null}
                    </g>
                  );
                })}
              </>
            );
          })()
        ) : (
          <>
            {segs.map((s) => <path key={`c${s.id}`} d={s.d} className={`cg-map-seg-case ${s.cls}`} />)}
            {segs.map((s) => (
              <path
                key={`s${s.id}`}
                d={s.d}
                className={`cg-map-seg ${s.cls}`}
                style={{ ...(s.color ? { stroke: s.color } : {}), ...(s.dash ? { strokeDasharray: s.dash } : {}) }}
              />
            ))}
            {liveOverlay?.enhanced === 'bus' && liveOverlay.stepPart.fullRoutePts && (
              <path
                d={liveOverlay.stepPart.fullRoutePts
                  .map((p, idx) => {
                    const [px, py] = shapes.pt([p.lng, p.lat]);
                    return `${idx ? 'L' : 'M'}${px.toFixed(shapes.digits)},${py.toFixed(shapes.digits)}`;
                  })
                  .join('')}
                fill="none"
                stroke={liveOverlay.stepPart.color}
                strokeWidth={3 / ppu}
                strokeDasharray={`${6 / ppu} ${5 / ppu}`}
                opacity={0.55}
              />
            )}
            {liveOverlay?.enhanced === 'subway' && (
              <path
                d={liveOverlay.stepPart.pts
                  .map((p, idx) => {
                    const [px, py] = shapes.pt([p.lng, p.lat]);
                    return `${idx ? 'L' : 'M'}${px.toFixed(shapes.digits)},${py.toFixed(shapes.digits)}`;
                  })
                  .join('')}
                className="cg-map-seg"
                style={{ stroke: liveOverlay.stepPart.color, strokeWidth: 5 }}
              />
            )}
            {routeBadges.map((b) => (
              <g
                key={`rb${b.id}`}
                transform={`translate(${b.x} ${b.y}) scale(${1 / ppu})`}
                className={b.cls}
                style={{ cursor: 'pointer' }}
                onClick={() => onRouteSelect?.(b.stopId)}
              >
                <rect x={-b.w / 2} y={-b.h / 2} width={b.w} height={b.h} rx={b.h / 2} fill="var(--bg)" stroke={b.color} strokeWidth={1.5} />
                <circle cx={-b.w / 2 + 8} cy={0} r={3} fill={b.color} />
                <text x={3} y={0} dy="0.35em" textAnchor="middle" fill="var(--fg)" fontWeight={700} style={{ fontSize: 10 * mapFontScale }}>
                  {b.text}
                </text>
              </g>
            ))}
            {spots.map(({ x, y, stops }, si) => {
              const on = !dim || stops.some((r) => r.on);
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
                  className={`cg-map-stop ${on ? '' : 'cg-map-dim'} ${focused && stops.some((r) => r.on) ? 'is-on' : ''} ${play}`}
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
            {/* 검토 중인 일정의 후보: 고른 것을 맨 위에. 고른 후보의 이름표는 그 일정의 점 이름표 자리를 쓴다 */}
            {[...candPts].sort((a, b) => Number(a.c.active) - Number(b.c.active)).map(({ c, x, y, co }) => (
              <g key={`cand${c.altIndex}`} transform={`translate(${x} ${y}) scale(${1 / ppu})`} style={{ cursor: 'pointer' }} onClick={() => onCandidate?.(c.altIndex)}>
                <circle r={c.active ? 16 : 11} fill={c.active ? 'var(--accent)' : 'var(--surface)'} stroke={c.active ? 'var(--surface)' : 'var(--accent)'} strokeWidth={c.active ? 3 : 2} />
                <text dy="0.35em" textAnchor="middle" fill={c.active ? 'var(--surface)' : 'var(--accent)'} fontWeight={700} style={{ fontSize: (c.active ? 14 : 12) * mapFontScale }}>{c.badge}</text>
                {co && !c.active && (
                  <>
                    <path className="cg-map-leader" d={`M${(co.p0[0] - x * lz).toFixed(1)},${(co.p0[1] - y * lz).toFixed(1)}L${(co.ax - x * lz).toFixed(1)},${(co.ay - y * lz).toFixed(1)}h${(co.side * co.w).toFixed(1)}`} />
                    <text className="cg-map-stop-label" x={co.ax - x * lz + co.side * 3} y={co.ay - y * lz - 5 - (candLines(c).length - 1) * linePx} textAnchor={co.side > 0 ? 'start' : 'end'} style={{ fontSize: 11.5 * mapFontScale, strokeWidth: 3 }}>
                      {candLines(c).map((t, i) => <tspan key={i} x={co.ax - x * lz + co.side * 3} dy={i ? linePx : 0} fontWeight={i ? 400 : undefined}>{t}</tspan>)}
                    </text>
                  </>
                )}
                {!co && c.active && (
                  <text className="cg-map-stop-label" y={18 + 13 * mapFontScale} textAnchor="middle" style={{ fontSize: 12.5 * mapFontScale, strokeWidth: 3 }}>
                    {[c.name, ...(c.note ? [c.note] : [])].map((t, i) => <tspan key={i} x={0} dy={i ? linePx : 0} fontWeight={i ? 400 : undefined}>{t}</tspan>)}
                  </text>
                )}
              </g>
            ))}
            {pulsePin && shapes && (() => {
              const [px, py] = shapes.pt([pulsePin.lng, pulsePin.lat]);
              return (
                <g key={pulsePin.seq} transform={`translate(${px} ${py}) scale(${1 / ppu})`} className={styles.svgPinPulse} aria-hidden="true">
                  <circle r="10" className={styles.svgPulse1} />
                  <circle r="10" className={styles.svgPulse2} />
                </g>
              );
            })()}
          </>
        )}
        {/* 지하철 노선 이름: 경로 · 이름표를 모두 놓은 뒤 남는 자리에. 어느 선도 덮지 않는 자리가 없으면 쓰지 않는다 */}
        {subwayOn && (() => {
          const fs = 11 * mapFontScale;
          const taken: Box[] = focusedMove
            ? [...focusTaken]
            : [...stopBoxes, ...routeBadges.map((b) => b.box)];
          for (const a of areaLabels) taken.push(a.px);
          const keep = inset(40);
          return (
            <g aria-hidden="true" data-subway-names="1" pointerEvents="none">
              {subwayTracks.map(({ ln, tracks }) => {
                const text = subwayLineLabel(ln.name);
                const size = { w: textWidth(text, fs) + 4, h: fs + 4 };
                // 화면에 길게 보이는 선로부터
                const seen = tracks
                  .map((t) => ({ t, n: t.reduce((n, [x, y]) => n + Number(x >= vis.x0 && x <= vis.x1 && y >= vis.y0 && y <= vis.y1), 0) }))
                  .sort((a, b) => b.n - a.n)
                  .slice(0, 3);
                for (const { t } of seen) {
                  const at = placeBeside(t, ppu, size, allLinesPx, taken, keep);
                  if (!at) continue;
                  taken.push(at.box);
                  return (
                    <text key={ln.id} x={at.x / ppu} y={at.y / ppu} dy="0.35em" className="cg-map-label" style={{ fontSize: fs / ppu, strokeWidth: 3 / ppu, fill: ln.color }}>
                      {text}
                    </text>
                  );
                }
                return null;
              })}
            </g>
          );
        })()}
        {(() => {
          const liveMover = liveOverlay?.source === 'sim' ? shapes.pt([liveOverlay.pt.lng, liveOverlay.pt.lat]) : mover;
          const mFill = liveOverlay?.stepPart.step.kind === 'walk' ? '#0f172a' : liveOverlay?.stepPart.color;
          const activeMove = liveOverlay ? null : cur >= 0 && route ? route[cur]?.move : null;
          const iconId = moverIconFor(liveOverlay?.stepPart.step.kind, activeMove, cur >= 0 && route ? route[cur]?.title : undefined);
          return liveMover ? (
            <g transform={`translate(${liveMover[0]} ${liveMover[1]}) scale(${1 / ppu})`} pointerEvents="none">
              <circle r={15.5} fill="none" stroke={mFill || 'var(--alert)'} strokeWidth={2.5} opacity={0.55} />
              <circle r={12.5} className="cg-map-mover" style={mFill ? { fill: mFill } : undefined} />
              <svg x={-7.5} y={-7.5} width={15} height={15} viewBox="0 0 24 24" className="cg-map-mover-ico">
                <use href={`/icons.svg#${iconId}`} />
              </svg>
            </g>
          ) : null;
        })()}
        {liveOverlay?.liveLabel && (() => {
          const [hx, hy] = shapes.pt([liveOverlay.pt.lng, liveOverlay.pt.lat]);
          const fs = 11 * mapFontScale;
          const hh = Math.round(fs + 10);
          const hw = Math.round(textWidth(liveOverlay.liveLabel, fs) + 24);
          const yOff = -(hh / 2 + 14);
          return (
            <g transform={`translate(${hx} ${hy}) scale(${1 / ppu})`} pointerEvents="none">
              <rect x={-hw / 2} y={yOff - hh / 2} width={hw} height={hh} rx={hh / 2} fill="var(--fg)" stroke={liveOverlay.stepPart.color} strokeWidth={1.8} />
              <path d={`M-5,${yOff + hh / 2 - 1}L0,${yOff + hh / 2 + 5}L5,${yOff + hh / 2 - 1}Z`} fill="var(--fg)" />
              <circle cx={-hw / 2 + 10} cy={yOff} r={3.5} fill={liveOverlay.stepPart.color} />
              <text x={4} y={yOff} dy="0.35em" textAnchor="middle" fill="var(--bg)" fontWeight={700} style={{ fontSize: fs }}>
                {liveOverlay.liveLabel}
              </text>
            </g>
          );
        })()}
        {myLocPt && (
          <g className="cg-map-myloc" data-my-loc="1" aria-label="내 위치">
            <circle cx={myLocPt[0]} cy={myLocPt[1]} r={14 / ppu} fill="rgba(37, 99, 235, 0.22)" pointerEvents="none" />
            <circle cx={myLocPt[0]} cy={myLocPt[1]} r={6.5 / ppu} fill="#2563eb" stroke="#ffffff" strokeWidth={2.5 / ppu} pointerEvents="none" />
          </g>
        )}
      </svg>

      {showLegend && (focusedMove || (route && routeDays.length > 0) || !route) && (
        <div className="cg-map-corner">
          {focusedMove && focusedParts.length > 0 ? (
            <div className="cg-map-legend" role="group" aria-label="이동 세부 구간 범례">
              {focusedParts.map((fp) => {
                const isActive = liveOverlay?.stepPart.idx === fp.idx;
                return (
                  <button
                    key={`leg-step-${fp.idx}`}
                    type="button"
                    className={`${styles.dayBtn} ${isActive ? styles.dayBtnOn : ''}`}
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
          ) : route ? (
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
