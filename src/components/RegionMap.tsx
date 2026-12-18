import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import { LEVEL_FILL, levelOf, levelRanges } from './levels';
import { EDGE_MARGIN_PX, EDGE_MIN_PX, buildEdges, drawEdges, type EdgeFrame } from './regionEdges';
import { DOT_R, LINE_PX, overlaps, placeCallouts, segHitsBox, type Box, type Seg } from './callouts';
import { dayFramePoints } from './playFrame';
import { asksToMove, useMapLock, type LockedGesture } from './mapLock';
import { LockButton, LockToast, refocusRemote } from './MapLockParts';
import { KOREA_GEO_CREDIT, clipRing, contains, coveredCountry, inRing, loadGeo, loadWorld, parseGeoKey, pickFeature, polygonsOf, type GeoFeature } from '../services/geo';
import { ROADS_CREDIT, loadRoadArea, roadLinesIn } from '../services/roads';
import styles from './RegionMap.module.css';

const W = 480;
const H = 530;
const PAD = 24;
/** 가장 크게 볼 때의 배율(한국 지도). 일본이 들어간 넓은 지도는 화면 폭이 경도 MIN_VIEW_DEG쯤 될 때까지 키운다 */
const MAX_ZOOM = 12;
const MIN_VIEW_DEG = 0.7;
/** 이만큼(px) 움직여야 끌기로 본다. 덜 움직이면 누르기(구역 고르기) */
const DRAG_PX = 4;

/** 보이는 범위(viewBox). 높이는 늘 w * H / W */
interface View { x: number; y: number; w: number }
const HOME: View = { x: 0, y: 0, w: W };

/** 너무 작거나 크지 않게, 화면 가운데가 지도 밖으로 나가지 않게. maxZoom은 이 지도에서 가장 크게 볼 배율 */
function clampView(v: View, maxZoom: number): View {
  const w = Math.min(W, Math.max(W / maxZoom, v.w));
  const h = (w * H) / W;
  return { w, x: Math.min(W - w / 2, Math.max(-w / 2, v.x)), y: Math.min(H - h / 2, Math.max(-h / 2, v.y)) };
}

/** 점들이 다 들어오는 보기(가장자리는 FIT_MARGIN만큼 남기고, 이 지도의 가장 큰 배율까지) */
function fitPoints(pts: number[][], maxZoom: number): View {
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const w = Math.min(W, Math.max(W / maxZoom, (x1 - x0) / (1 - FIT_MARGIN * 2), ((y1 - y0) * W) / H / (1 - FIT_MARGIN * 2)));
  const h = (w * H) / W;
  return clampView({ w, x: (x0 + x1) / 2 - w / 2, y: (y0 + y1) / 2 - h / 2 }, maxZoom);
}

/** 처음 보기 범위에서 뺄 작은 조각(km²). 독도(약 0.19km²) 같은 먼 바위섬이 지도를 작게 만들지 않게 */
const HOME_MIN_KM2 = 1;

/**
 * 처음 보기: HOME_MIN_KM2보다 작은 조각을 뺀 범위에 여백 PAD를 두고 맞춘 보기. 뺀 조각이 없으면 전체(HOME).
 * pt는 [경도, 위도] → 지도 좌표(전체 범위로 맞춘 것).
 */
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

/** 재생에서 그날 경로로 지도를 옮기는 시간(ms). 다 옮긴 뒤 점이 움직인다 */
const GLIDE_MS = 800;

/** 끌기 · 확대가 멈추고 이만큼(ms) 지나면 지금 보기로 면 · 경계선을 다시 그린다. 움직이는 동안은 그린 그림을 옮기기만 한다 */
const SETTLE_MS = 140;
/** 지도 상자 크기(화면 px) */
type Size = [number, number];

/** 지도 1칸이 화면 몇 px인지: 지도는 상자 안에 맞춰 들어간다(preserveAspectRatio meet) */
function pxPerUnit(v: View, [bw, bh]: Size) {
  return Math.min(bw / v.w, bh / ((v.w * H) / W));
}

/** 상자에 실제로 보이는 범위(지도 좌표)를 상하좌우 marginPx만큼 넓혀서. 상자가 보기(viewBox)보다 넓으면 옆이, 높으면 위아래가 더 보인다 */
function visibleRect(v: View, size: Size, marginPx = 0) {
  const ppu = pxPerUnit(v, size);
  const hw = (size[0] / 2 + marginPx) / ppu;
  const hh = (size[1] / 2 + marginPx) / ppu;
  const cx = v.x + v.w / 2;
  const cy = v.y + (v.w * H) / W / 2;
  return { x0: cx - hw, y0: cy - hh, x1: cx + hw, y1: cy + hh, ppu };
}

/**
 * 면 · 경계선을 다시 그릴 범위: 보기들(재생으로 옮기는 동안은 처음과 끝. 그 사이 보기는 둘을 둘러싼 범위 안에 든다)이 다 들어오게
 * 화면 밖 여유 EDGE_MARGIN_PX까지. 점은 가장 크게 보는 배율로 덜고, 좌표는 화면 0.1px 안팎(0.125px 이하)까지 적는다
 */
function edgeFrame(views: View[], size: Size): EdgeFrame {
  let [x0, y0, x1, y1, ppu] = [Infinity, Infinity, -Infinity, -Infinity, 0];
  for (const v of views) {
    const r = visibleRect(v, size, EDGE_MARGIN_PX);
    x0 = Math.min(x0, r.x0); y0 = Math.min(y0, r.y0); x1 = Math.max(x1, r.x1); y1 = Math.max(y1, r.y1);
    ppu = Math.max(ppu, r.ppu);
  }
  return { x0, y0, x1, y1, tol: EDGE_MIN_PX / ppu, digits: Math.min(4, Math.max(1, Math.ceil(Math.log10(8 * ppu)))) };
}

/** (px, py) 자리를 그대로 둔 채 factor배 확대한다 */
function zoomAt(v: View, factor: number, px: number, py: number, maxZoom: number): View {
  const w = Math.min(W, Math.max(W / maxZoom, v.w / factor));
  const r = w / v.w;
  return clampView({ w, x: px - (px - v.x) * r, y: py - (py - v.y) * r }, maxZoom);
}

/** 받지 못한 지도 자료를 다시 받을 때까지(ms). 받기 모듈도 받지 못한 파일을 이만큼 다시 묻지 않는다 */
const RETRY_MS = 30_000;
/**
 * 받지 못한 동안(failed) 연결이 돌아오거나(online) RETRY_MS가 지날 때마다 1씩 느는 수.
 * 받는 효과의 의존 값에 넣으면 그때 다시 받는다(WebApp Common GUI 「지도」의 「실패 기억」)
 */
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
  /**
   * 지도 고정(리모컨의 자물쇠). 고정이면 끌기 · 휠 · 두 손가락 확대를 받지 않고 화면이 그대로 굴러간다(규칙은 mapLock.ts).
   * 주지 않으면 이 지도가 따로 정한다(터치 기기는 고정, 마우스면 풀림)
   */
  locked?: boolean;
  onLockedChange?: (locked: boolean) => void;
  /** 지도 리모컨 맨 아래(지도 바꾸기 · 크게 보기)에 더할 단추 */
  remoteBottom?: React.ReactNode;
  /**
   * 경계 자료 열쇠(services/geo.ts의 PROVINCES_GEO 등, 지도 자료 저장소에서 받는다). 여럿이면 한 지도에 함께 그린다
   * (국내 시도 + 일본 도도부현). 받지 못하면 「연결되면 받습니다」를 보이고, 연결이 돌아오면(또는 30초마다) 다시 받는다.
   */
  geoKey: string | string[];
  /**
   * 그 위에 가는 선으로 더 그릴 자세한 경계의 열쇠(일본 시정촌, 들른 현 것만). 경로 약속이 든 구역을 칠하고,
   * 이 경계를 받은 큰 구역(parent)은 바탕만 둔다. 못 받으면 빼고 그린다.
   */
  detailKeys?: string[];
  /** 행정 코드 → 건수 */
  counts: Record<string, number>;
  selected?: string;
  /** 굵은 테두리로 강조할 구역들 */
  marked?: string[];
  onPick?: (code: string) => void;
  /**
   * 이동 경로(플랜 화면). 주면 건수 진하기 · 범례 대신 약속 번호 · 이동선 · 날짜를 그리고,
   * 들른 구역만 옅게 칠하며, 처음 보기를 경로가 다 들어오게 맞춘다.
   */
  route?: RouteStop[];
  /** 실제 동선(위치 기록): 하루마다 줄인 경로. 점선으로 경로 아래에 그린다 */
  actualPaths?: { lat: number; lng: number }[][];
  /** 약속 사이 이동선을 그릴지(실제 보기에서는 실제 동선이 경로라 뺀다) */
  routeLines?: boolean;
  /** 강조한 일정 · 날짜가 있으면 true: 그때는 on인 약속만 진하게, 나머지는 흐리게 */
  focused?: boolean;
  onRouteHover?: (id: string | null) => void;
  onRouteSelect?: (id: string) => void;
  /** 재생 중인 약속 id. 지난 약속 · 지나온 선은 옅은 붉은색, 지금 약속과 거기로 온 선은 진한 붉은색 */
  playId?: string | null;
}

/** 경로의 약속 하나 */
export interface RouteStop {
  /** 약속의 첫 일정 id */
  id: string;
  /** 약속 번호(거리 지도와 같음) */
  n: number;
  lat: number;
  lng: number;
  /** 번호 옆 글: 장소 이름 */
  label: string;
  /** 올렸을 때 보일 긴 글 */
  title: string;
  /** 국내 시도(11) 또는 일본 도도부현(jp40) */
  regionCode?: string;
  on: boolean;
  /** 약속의 첫 일정 날짜(YYYY-MM-DD). 재생에서 그날 이동 경로에 지도를 맞출 때 쓴다 */
  date?: string;
  /** 앞 약속에서 여기까지 실제로 지나간 길(계획 보기에서 앞뒤가 실제와 맞은 구간). 없으면 road, 그것도 없으면 곧은 선 */
  via?: { lat: number; lng: number }[];
  /** 앞 약속에서 여기까지 큰길을 따라 찾은 길(양 끝 약속 자리는 뺀 점들) */
  road?: { lat: number; lng: number }[];
}

/** 글 너비 어림(화면 px): 한글은 넓게, 숫자 · 기호는 좁게 */
const textWidth = (t: string) => [...t].reduce((w, c) => w + (c.charCodeAt(0) > 0x1100 ? 11.5 : 6.5), 0);

let measurer: CanvasRenderingContext2D | null | undefined;
const measured = new Map<string, number>();
/** 약속 글 한 줄의 너비(화면 px, 굵게 쓴 11.5px 기준): 캔버스로 재고, 못 재면 어림. 웹 글꼴을 받은 뒤의 값만 기억한다 */
function labelWidth(t: string) {
  const hit = measured.get(t);
  if (hit != null) return hit;
  if (measurer === undefined) measurer = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d');
  if (!measurer) return textWidth(t);
  const family = getComputedStyle(document.documentElement).getPropertyValue('--font-body').trim() || 'sans-serif';
  measurer.font = `700 11.5px ${family}`;
  const w = measurer.measureText(t).width * 1.04;
  if (document.fonts?.status === 'loaded') measured.set(t, w);
  return w;
}

/** 꺾은선을 따라 비율 f(0~1)만큼 간 자리를 돌려주는 함수. 길이가 0이면 null */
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

/** 앞뒤로 천천히: 출발 · 도착 때 느리고 가운데서 빠르게 */
export const easeInOut = (f: number) => (f < 0.5 ? 2 * f * f : 1 - (-2 * f + 2) ** 2 / 2);

/** 재생에서 점이 한 구간을 가는 시간(ms): 먼 구간일수록 조금 길게(0.9~2초) */
export function moveDuration(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const km = Math.hypot((b.lng - a.lng) * Math.cos((((a.lat + b.lat) / 2) * Math.PI) / 180), b.lat - a.lat) * 111.2;
  return Math.min(2000, Math.max(900, 600 + km * 12));
}

/** 지도 좌표(viewBox)의 사각형 [x0, y0, x1, y1] */
type Bounds = [number, number, number, number];

/** 지역 이름표 후보 하나 */
interface AreaLabel {
  code: string;
  text: string;
  /** 0 나라 · 1 광역 · 2 기초 */
  level: number;
  /** 이름을 놓을 자리(지도 좌표) */
  c: number[];
  /** 구역을 두른 사각형(지도 좌표) */
  box: Bounds;
  /** 경로가 들른 구역: 먼저 놓고, 조금 작아도 보인다 */
  visited: boolean;
  /** 이름 아래 건수(행정구역별 일정 수 보기) */
  count?: number;
  /** 이웃 나라(세계지도) 이름: 이 지도의 지역 이름을 다 놓은 뒤에 흐리게 */
  foreign?: boolean;
}

/** 단계별 이름 글자 크기(화면 px). 나라 > 광역 > 기초 */
const AREA_FONT = [12.5, 10.5, 9];
/** 큰길 배경: 플랜 지도를 화면 폭이 경도 이만큼 아래가 되게 확대하면 고속 · 국도를, ROAD_DETAIL_DEG 아래면 주요 도로까지(연결로는 그리지 않음) */
const ROAD_VIEW_DEG = 3;
const ROAD_DETAIL_DEG = 1.2;
/** 큰길을 그릴 범위를 이 격자(도)로 맞추고 한 칸씩 넓힌다: 조금 옮길 때마다 다시 받거나 다시 그리지 않게 */
const ROAD_GRID_DEG = 0.25;
/** 큰 구역을 이만큼(화면 px) 넓게 볼 때부터는 그 안의 자세한 구역 이름에 자리를 내준다 */
const PARENT_YIELD_PX = 320;

/**
 * 배율에 맞는 지역 이름만 고른다(화면 px 기준, 확대 · 이동할 때마다 다시).
 * - 구역이 이름보다 많이 작으면 뺀다: 멀리서는 나라 · 광역 이름만, 가까이 갈수록 기초 이름이 나온다.
 * - 들른 구역 → 큰 단계 → 넓은 구역 순으로 놓고, 먼저 놓은 이름 · 약속 점 · 날짜 글과 겹치면 뺀다.
 * - 자세한 경계가 있는 큰 구역은 충분히 가까이 보면 이름을 빼고 그 안의 기초 이름에 자리를 준다.
 */
function pickAreaLabels(cands: AreaLabel[], view: View, zoom: number, taken: Box[], yieldCodes: Set<string>, leads: Seg[] = []) {
  const vh = (view.w * H) / W;
  const placed = [...taken];
  const size = (a: AreaLabel) => (a.box[2] - a.box[0]) * (a.box[3] - a.box[1]);
  const order = [...cands].sort(
    (a, b) => Number(!!a.foreign) - Number(!!b.foreign) || Number(b.visited) - Number(a.visited) || a.level - b.level || size(b) - size(a),
  );
  const out: AreaLabel[] = [];
  for (const a of order) {
    const [cx, cy] = a.c;
    if (cx < view.x || cx > view.x + view.w || cy < view.y || cy > view.y + vh) continue;
    const sw = (a.box[2] - a.box[0]) * zoom;
    const sh = (a.box[3] - a.box[1]) * zoom;
    if (yieldCodes.has(a.code) && sw > PARENT_YIELD_PX) continue;
    const fs = AREA_FONT[Math.min(a.level, AREA_FONT.length - 1)];
    const tw = (textWidth(a.text) * fs) / 11.5;
    if (sw < tw * (a.visited ? 0.35 : 0.6) || sh < fs * (a.visited ? 0.6 : 1)) continue;
    const x = cx * zoom;
    const y = cy * zoom;
    const lines = a.count ? 2 : 1;
    const b: Box = { x0: x - tw / 2 - 2, y0: y - fs * 0.85 - 1, x1: x + tw / 2 + 2, y1: y + fs * 0.3 + (lines - 1) * 11 + 1 };
    // 약속 글 · 점과 끌줄도 피한다
    if (placed.some((p) => overlaps(p, b)) || leads.some((s) => segHitsBox(s, b))) continue;
    placed.push(b);
    out.push(a);
  }
  return out;
}

/** 경로에 맞출 때 사방에 남길 몫(보이는 폭에 대한 비율). 번호 · 장소 글이 잘리지 않게 */
const FIT_MARGIN = 0.12;
/** 경로 보기에서 들른 구역의 바탕 */
const VISITED_FILL = 'color-mix(in srgb, var(--accent) 22%, var(--surface))';

/**
 * 행정구역 보기: 경계선만 그려 구역별 건수를 진하기로 보여 준다(한 화면의 지도).
 * 경로(route)를 주면 건수 대신 언제 어디로 옮겨 갔는지(번호 · 이동선 · 날짜)를 보여 준다(플랜 화면).
 * 거리 지도처럼 휠 · 두 손가락 · 두 번 누르기 · ＋/− 버튼으로 확대하고, 끌어서 옮긴다.
 * 선 굵기와 이름 크기는 확대해도 화면에서 같은 크기로 둔다.
 */
export function RegionMap({ geoKey, detailKeys, counts, selected, marked, onPick, route, focused, onRouteHover, onRouteSelect, playId, locked, onLockedChange, remoteBottom, actualPaths, routeLines = true }: Props) {
  const lock = useMapLock(locked, onLockedChange);
  /** 고정이 풀려 있어 끌기 · 휠 · 두 손가락 확대를 받는지 */
  const interactive = !lock.locked;
  const interactiveRef = useRef(interactive);
  interactiveRef.current = interactive;
  /** 고정된 지도의 손짓을 알린다(휠은 한 번 붙인 처리기라 늘 최신 것을 부르게) */
  const lockGestureRef = useRef<(g: LockedGesture) => void>(lock.onGesture);
  lockGestureRef.current = lock.onGesture;
  /** 고정된 지도에서 누르고 있는 손가락 · 마우스 하나: 옆으로 밀면(마우스는 끌면) 켤지 한 번 묻는다 */
  const lockPtr = useRef<{ id: number; sx: number; sy: number; x: number; y: number; mouse: boolean; asked: boolean } | null>(null);
  const [geo, setGeo] = useState<{ main: GeoFeature[]; detail: GeoFeature[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hover, setHover] = useState<GeoFeature | null>(null);
  const [hoverStop, setHoverStop] = useState<RouteStop[] | null>(null);
  const [showLegend, setShowLegend] = useState(true);
  const [view, setView] = useState<View>(HOME);
  /** 처음 보기(전체 보기 버튼이 돌아갈 곳): 경로가 있으면 경로에 맞춘 범위 */
  const [home, setHome] = useState<View>(HOME);
  /** 면 · 경계선 · 큰길을 그린 보기: 움직이는 동안은 그대로(그림을 옮기기만), 멈추고 SETTLE_MS 뒤 지금 보기로. 재생으로 옮기는 동안은 [처음, 끝] */
  const [drawn, setDrawn] = useState<View[]>([HOME]);
  /** 지도 상자 크기(화면 px): 실제로 보이는 범위 · 점 덜기 배율을 정한다 */
  const [size, setSize] = useState<Size>([W, H]);
  const [dragging, setDragging] = useState(false);
  const svgRef = useRef<SVGSVGElement | null>(null);
  /** 재생: 앞 약속에서 지금 약속까지 경로를 따라 움직이는 점(지도 좌표) */
  const [mover, setMover] = useState<[number, number] | null>(null);
  const prevPlayRef = useRef<string | null>(null);
  /** 재생: 그날 이동 경로에 맞춘 보기(재생 중일 때만). 약속 글을 될 수 있으면 이 안에 놓는다 */
  const [playView, setPlayView] = useState<View | null>(null);
  /** 재생으로 지도를 옮기는 중: 약속 글 자리 · 큰길 배경은 옮겨 갈 보기로 미리 정해 글이 흔들리지 않게 */
  const [gliding, setGliding] = useState(false);
  const viewRef = useRef(view);
  viewRef.current = view;
  /** 사용자가 지도를 직접 움직인 횟수. 재생으로 지도를 옮기는 중에 바뀌면 옮기기를 멈추고 바로 점을 움직인다 */
  const userMoveRef = useRef(0);
  /** 눌린 손가락 · 마우스: 시작 자리와 마지막 자리(화면 px) */
  const ptrs = useRef(new Map<number, { sx: number; sy: number; x: number; y: number }>());
  const moved = useRef(false);

  const mainKey = (typeof geoKey === 'string' ? [geoKey] : geoKey).join('|');
  const detailKey = (detailKeys ?? []).join('|');
  /** 국내 경계(통계청 SGIS 가공본)를 그리는 지도. 출처 자리에 국내 경계 출처를 적는다 */
  const krDrawn = mainKey.split('|').some((k) => parseGeoKey(k).country === 'kr');
  // 다른 지도로 바뀌면 앞 지도의 받기 실패는 지운다. 같은 지도를 다시 받을 때(retry)는 받을 때까지 그대로 둔다
  useEffect(() => setError(null), [mainKey, detailKey]);
  const retry = useRetry(!!error);
  useEffect(() => {
    let alive = true;
    setGeo(null);
    setHover(null);
    setView(HOME);
    setHome(HOME);
    setDrawn([HOME]);
    // 자세한 경계를 못 받아도 지도는 그린다(그 현은 통째로 칠한다. 원인은 loadGeo가 콘솔에)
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
    /** 지도 좌표 → [경도, 위도] */
    const unpt = ([x, y]: number[]) => [x0 + (x - ox) / (k * scale), y1 - (y - oy) / scale];
    // 처음 보기: 아주 작은 조각(HOME_MIN_KM2 미만, 독도 같은 먼 바위섬)은 빼고 그 범위에 맞춘다(사용자 결정, 2026-12-19).
    // 좌표는 전체 범위로 두므로 줄이거나 끌면 그 섬까지 닿는다. 배율은 처음 보기를 1배로 센다.
    const home = homeView(main, pt);
    const hz = W / home.w;
    // 가장 크게 볼 배율: 한국 지도는 처음 보기의 MAX_ZOOM배, 일본이 들어간 넓은 지도는 화면 폭이 경도 MIN_VIEW_DEG쯤 될 때까지.
    // 크게 볼수록 좌표를 더 자세히 적는다(이웃 나라 땅 · 큰길. 소수 한 자리면 40배에서 4px씩 어긋난다. 면 · 경계선은 그릴 때 배율로 정함)
    const maxZoom = Math.max(MAX_ZOOM * hz, W / (k * scale) / MIN_VIEW_DEG);
    const digits = maxZoom > MAX_ZOOM * hz ? 2 : 1;
    const draw = (f: GeoFeature) => {
      const [bw, bs, be, bn] = f.properties.bbox;
      const [x0b, y0b] = pt([bw, bn]);
      const [x1b, y1b] = pt([be, bs]);
      return { f, c: pt(f.properties.center), box: [x0b, y0b, x1b, y1b] as Bounds };
    };
    /** 자세한 경계를 받은 큰 구역(일본 도도부현 코드) */
    const detailed = new Set(detail.flatMap((f) => (f.properties.parent ? [f.properties.parent] : [])));
    // 이름표 단계: 이 지도의 큰 구역을 광역(1)으로 센다(서울 자치구 지도의 구 이름은 광역 크기). 단계가 없으면 큰 구역 1, 자세한 구역 2
    const top = main.reduce((m, f) => Math.min(m, f.properties.level ?? 1), 9);
    const labelLevel = (f: GeoFeature, sub: boolean) => Math.max(1, (f.properties.level ?? top + (sub ? 1 : 0)) - top + 1);
    return {
      list: main.map(draw), details: detail.map(draw), detailed, labelLevel, pt, unpt, maxZoom, digits, scale, home: clampView(home, maxZoom),
      // 단계마다 경계 위상(이웃이 같이 쓰는 경계는 한 조각): 자료마다 한 번만 계산하고, 그릴 때는 이 조각을 덜어 면과 선을 같이 만든다
      topo: buildEdges(main, pt),
      detailTopo: buildEdges(detail, pt),
    };
  }, [geo]);
  /** 그린 보기의 범위 · 점 덜기(움직이는 동안은 그대로) */
  const drawFrame = useMemo(() => edgeFrame(drawn, size), [drawn, size]);
  /** 그린 면(구역마다 경로, 그릴 범위 밖이면 '')과 단계마다 경계선 한 겹 */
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

  // 이웃 나라 땅(세계지도): 이 지도가 자세히 그리지 않는 나라만, 끌어서 닿을 수 있는 범위로 잘라 흐리게 깐다.
  // 자세히 그린 나라(한국 · 일본)와 이웃 나라 사이에 두 자료가 어긋나 생긴 틈은 국경 가까이에서만 그 나라의 세계지도 땅으로 메운다.
  // 세계지도는 지도 자료 저장소에서 받는다. 받지 못하면(연결 없음 · 처음 받기 전) 이웃 나라 땅 없이 그리고, 연결이 돌아오면 다시 받는다.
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
    const { pt, unpt, digits } = shapes;
    const ring = (r: number[][]) =>
      r.map((c, i) => { const [x, y] = pt(c); return `${i ? 'L' : 'M'}${x.toFixed(digits)},${y.toFixed(digits)}`; }).join('') + 'Z';
    // 끌어서 닿는 범위: 처음 보기에서 반 폭씩 더(clampView), 가장자리 선이 안 보이게 조금 넉넉히
    const [rw, rn] = unpt([-0.6 * W, -0.6 * H]);
    const [re, rs] = unpt([1.6 * W, 1.6 * H]);
    const reach = [rw, rs, re, rn];
    const covered = new Set(mainKey.split('|').map(coveredCountry).filter(Boolean));
    const near = world.filter((f) => covered.has(f.properties.code)).map((f) => f.properties.bbox.map((v, i) => v + (i < 2 ? -0.2 : 0.2)));
    const meets = (b: number[], r: number[]) => b[0] < r[2] && b[2] > r[0] && b[1] < r[3] && b[3] > r[1];
    let foreign = '';
    let border = '';
    let seam = '';
    /** 이웃 나라마다 닿는 범위 안 바깥 고리(지도 단위) — 이름 자리는 보기마다 그 안 보이는 조각에서 고른다 */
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
    // 틈 메우기 띠: 자세히 그린 나라 가까운 이웃 나라의 테두리 양쪽 10km
    return { foreign, seam: border ? seam : '', border, band: ((2 * 10) / 111.2) * shapes.scale, outlines };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shapes, world]);

  // 경로 약속이 든 자세한 구역(일본 시정촌): 일정에 적어 두지 않으므로 그린 경계로 정한다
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

  // 경로의 약속 자리(지도 좌표). 같은 자리에 다시 온 약속은 한 점에 모아 날짜를 줄줄이 적는다.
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

  // 경로가 바뀌면(위치를 고쳤을 때만) 경로가 다 들어오게 맞춘다. 강조만 바뀔 때는 그대로.
  const routeKey = route?.map((r) => `${r.lat},${r.lng}`).join('|') ?? '';
  useEffect(() => {
    if (!shapes) return;
    const fit = spots.length ? fitPoints(spots.map((o) => [o.x, o.y]), shapes.maxZoom) : shapes.home;
    setHome(fit);
    setView(fit);
    setDrawn([fit]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shapes, routeKey]);

  // 움직이는 동안은 그린 그림을 옮기기만(viewBox만 바뀜) 하고, 멈추고 SETTLE_MS가 지나면 지금 보기로 다시 그린다.
  // 재생으로 옮기는 동안은 처음과 끝을 다 그려 두었으니 기다리지 않는다(다 옮긴 뒤 다시 그림). 바로 건너뛰는 곳은 그 자리에서 setDrawn
  useEffect(() => {
    if (gliding) return;
    const timer = window.setTimeout(() => setDrawn((d) => (d.length === 1 && d[0] === view ? d : [view])), SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [view, gliding]);

  // 큰길 배경(계획 보기의 플랜 지도): 확대하면 보이는 범위(격자로 넓힘)의 칸을 받아 고속 · 국도(더 확대하면 주요 도로 · 섬의 보조 간선까지)를 흐리게 그린다.
  // 그리기는 그린 보기에서 상자에 실제로 보이는 범위를 격자로 맞추고 한 칸씩 넓힌 곳, 받기는 거기서 상하좌우로 반 화면씩 더(끌어 옮겨도 바로 이어 보이게)
  const roadArea = (() => {
    if (!shapes || !route || !routeLines) return null;
    const rv = drawn[drawn.length - 1];
    const [w0] = shapes.unpt([rv.x, rv.y]);
    const [e0] = shapes.unpt([rv.x + rv.w, rv.y]);
    const span = e0 - w0;
    if (span > ROAD_VIEW_DEG) return null;
    const q = ROAD_GRID_DEG;
    const r = visibleRect(rv, size);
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
    return { box, key: box.join(','), load, loadKey: load.join(','), detail: span <= ROAD_DETAIL_DEG, step: Math.round(Math.log2(W / rv.w)) };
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
    // 화면 1px(배율 단계 기준)보다 가까운 점은 덜어내고, 통째로 1px 안에 드는 줄기는 뺀다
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
  /** 큰길 자료를 그렸는지(지도 안에 출처를 적는다) */
  const roadsShown = !!roadPaths || ((routeLines || !!playView) && !!route?.some((r) => r.road?.length && !r.via?.length));

  // 재생: 고른 약속이 든 날의 이동 경로가 다 들어오게 지도를 옮기고(같은 날이면 그대로), 다 옮긴 뒤
  // 바로 앞 약속에서 왔으면 그 길(실제로 지나간 길 → 큰길 → 곧은 선 차례)을 따라 점이 움직인다. 실제 보기에서도 같다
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
      // 가운데는 곧게, 폭은 배율 비로 옮긴다(확대 · 축소가 고르게 보이게). 사용자가 지도를 만지면 멈추고 바로 점을 움직인다
      const user = userMoveRef.current;
      const c0 = [v0.x + v0.w / 2, v0.y + (v0.w * H) / W / 2];
      const c1 = [frame.x + frame.w / 2, frame.y + (frame.w * H) / W / 2];
      const t0 = performance.now();
      setGliding(true);
      // 옮기는 동안 지나는 보기는 처음과 끝을 둘러싼 범위 안에 든다: 둘을 함께 그려 두고 옮기기만
      setDrawn([v0, frame]);
      const glide = (now: number) => {
        if (userMoveRef.current !== user) return move();
        const t = Math.min(1, (now - t0) / GLIDE_MS);
        const f = easeInOut(t);
        const w = v0.w * (frame.w / v0.w) ** f;
        setView(t >= 1 ? frame : { w, x: c0[0] + (c1[0] - c0[0]) * f - w / 2, y: c0[1] + (c1[1] - c0[1]) * f - (w * H) / W / 2 });
        if (t < 1) raf = requestAnimationFrame(glide);
        else move();
      };
      raf = requestAnimationFrame(glide);
    }
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playId]);

  /** 화면 좌표 → 지도(viewBox) 좌표, 그리고 화면 1px이 지도 몇 칸인지 */
  const toUser = (cx: number, cy: number) => {
    const svg = svgRef.current;
    const m = svg?.getScreenCTM();
    if (!svg || !m) return null;
    const p = new DOMPoint(cx, cy).matrixTransform(m.inverse());
    return { x: p.x, y: p.y, per: 1 / m.a };
  };

  // 휠 확대: React의 onWheel은 수동(passive)이라 화면이 같이 굴러가므로 직접 붙인다.
  const hasShapes = !!shapes;
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const onWheel = (e: WheelEvent) => {
      if (!interactiveRef.current) {
        // 고정된 지도: 세로로 굴리면 화면이 굴러가고, 옆으로 굴리면 켤지 묻는다.
        // Ctrl+휠(터치패드 모으기)은 화면 확대가 아니라 지도 확대라 고정을 풀고 그대로 확대한다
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

  // 지도 상자 크기: 처음 그리기 전에 한 번 재고(옆이 빈 채로 한 번 그려지지 않게), 상자가 바뀌면 다시
  useLayoutEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const measure = () => {
      // 레이아웃 크기(조상의 transform 배율은 빼고). 읽지 못하는 브라우저만 화면에 보이는 크기로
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
    // 고정된 지도는 끌기 · 확대를 받지 않는다(누르기는 그대로). 옆으로 밀면 켤지 묻고,
    // 두 번째 손가락이 오면 확대하려는 것이라 고정을 풀고 그 두 손가락으로 바로 확대한다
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
            // 이미 뗀 손가락이면 그대로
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
      // 마우스는 하나뿐: 지도 밖에서 뗀 누르기가 남아 있으면 버린다.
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
        // 끌고 난 뒤의 누르기는 구역 고르기가 아니다
        moved.current = true;
        lock.onGesture('pan');
      }
      return;
    }
    const p = ptrs.current.get(e.pointerId);
    if (!p) return;
    const all = [...ptrs.current.values()];
    if (all.length >= 2) {
      // 두 손가락: 거리 비율만큼 확대하고, 가운데가 움직인 만큼 옮긴다.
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

  /** 지금 보기가 처음 보기(전체 보기)인지. 리모컨의 전체 보기 단추는 지도가 옮겨졌을 때만 보인다 */
  const atHome = [view.x - home.x, view.y - home.y, view.w - home.w].every((d) => Math.abs(d) < home.w * 1e-3);

  const max = Math.max(0, ...Object.values(counts));
  const ranges = levelRanges(max);
  /** 지금 배율. 이름 크기를 나눠 화면에서 늘 같은 크기로 */
  const zoom = W / view.w;
  /** 약속 글을 놓는 배율: 재생으로 지도를 옮기는 동안은 옮겨 갈 배율(글이 점을 따라 그대로 움직이게) */
  const lz = gliding && playView ? W / playView.w : zoom;
  /** 약속 글을 될 수 있으면 둘 범위: 재생 중이면 그날 경로 보기, 아니면 처음 보기 */
  const frameView = playView ?? home;
  // 이웃 나라 이름: 지금 보이는 가장 넓은 조각의 무게중심에(그 조각 안이고 이 지도의 구역 밖일 때만).
  // 축소해서 이웃 나라가 보이기 시작하면 이름도 보인다
  const foreignLabels = useMemo(() => {
    if (!worldLayer || !shapes || !geo) return [];
    const vb = [view.x, view.y, view.x + view.w, view.y + (view.w * H) / W];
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
  }, [worldLayer, shapes, geo, view]);
  /** 재생 중인 약속의 경로 차례(없으면 -1) */
  const cur = playId && route ? route.findIndex((r) => r.id === playId) : -1;
  /** 약속 글: 일정 하나 · 하루를 강조할 때는 그 약속 글만. 같은 자리에 모인 약속은 번호를 붙여 줄줄이 */
  const labelLines = spots.map(({ stops }) => stops.filter((r) => !focused || r.on).map((r) => (stops.length > 1 ? `${r.n} ${r.label}` : r.label)));
  // 약속 글 자리(화면 px): 점에서 떨어진 곳에 놓고 빨간 끌줄로 밑줄 끝과 잇는다. 점 · 이동선 · 다른 글 · 다른 끌줄을 덮지 않게
  const layoutKey = [
    lz.toFixed(4), stopKey, labelLines.map((l) => l.join('/')).join('|'), routeLines ? 1 : 0, cur,
    route?.map((r) => `${r.via?.length ?? 0},${r.road?.length ?? 0}`).join(';') ?? '', actualPaths?.map((p) => p.length).join(',') ?? '',
    frameView.x, frameView.y, frameView.w,
  ].join('#');
  const callouts = useMemo(() => {
    if (!shapes) return [];
    // 글이 피할 선(화면 px): 약속 사이 이동선과 실제 동선. 3px 안쪽 점은 덜어 낸다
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
    // 될 수 있으면 처음 보기 안에(오른쪽 위 지도 리모컨 자리는 비켜)
    const keep: Box = { x0: frameView.x * lz, y0: frameView.y * lz, x1: (frameView.x + frameView.w) * lz - 52, y1: (frameView.y + (frameView.w * H) / W) * lz };
    return placeCallouts(
      spots.map(({ x, y, stops }, si) => ({
        x: x * lz,
        y: y * lz,
        lines: labelLines[si],
        first: stops.some((r) => route!.indexOf(r) === cur) || (!!focused && stops.some((r) => r.on)),
      })),
      segs,
      keep,
      labelWidth,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layoutKey, shapes]);
  /** 약속 글 · 점이 차지한 자리와 끌줄(화면 px). 지역 이름은 이것들을 피해 놓는다 */
  const stopBoxes: Box[] = [
    ...callouts.flatMap((c) => (c ? [c.box] : [])),
    ...spots.map(({ x, y }) => ({ x0: x * lz - DOT_R, y0: y * lz - DOT_R, x1: x * lz + DOT_R, y1: y * lz + DOT_R })),
  ];
  const leads: Seg[] = callouts.flatMap((c) => (c ? [[c.p0[0], c.p0[1], c.ax, c.ay] as Seg] : []));
  const visited = new Set([...(route?.map((r) => r.regionCode).filter(Boolean) ?? []), ...stopDetail.values()]);
  /** 강조한 약속이 든 자세한 구역(일본 시정촌). 그 큰 구역(현)은 테두리 대신 이것을 굵게 */
  const markedDetail = new Set(route?.filter((r) => r.on).flatMap((r) => stopDetail.get(r.id) ?? []));

  // 배율에 맞는 지역 이름: 큰 구역과 자세한 구역에서 고른다(단계는 shapes.labelLevel)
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
        view,
        zoom,
        stopBoxes,
        shapes.detailed,
        leads,
      )
    : [];

  /** 올린 구역의 이름. 자세한 구역(시정촌)은 큰 구역 이름을 앞에: 「후쿠오카 · 福岡市博多区」 */
  const areaTip = (f: GeoFeature) => {
    const parent = f.properties.parent ? shapes?.list.find((x) => x.f.properties.code === f.properties.parent)?.f : undefined;
    return parent ? `${parent.properties.shortName ?? parent.properties.name} · ${f.properties.name}` : f.properties.name;
  };

  // 받은 적 없는 경계를 받지 못함(연결 없음 · 자료 저장소에 닿지 않음): 원인은 loadGeo가 콘솔에 남긴다
  if (error) return <div className={styles.card}><p className={styles.msg}>지도 자료를 받지 못했습니다. 연결되면 받습니다.</p></div>;
  if (!shapes || !areas) return <div className={styles.card}><p className={styles.msg}>지도를 불러오는 중…</p></div>;
  // 약속 사이 구간: 앞뒤가 실제와 맞은 구간은 실제로 지나간 길을, 아니면 찾아 둔 큰길을 따라 꺾은선(없으면 곧은 선)
  const segs = routeLines && route
    ? route.slice(1).map((b, i) => {
        const a = route[i];
        const k = i + 1;
        const [x1, y1] = shapes.pt([a.lng, a.lat]);
        const [x2, y2] = shapes.pt([b.lng, b.lat]);
        const path = b.via?.length ? b.via : b.road;
        const mid = (path ?? []).map((p) => { const [x, y] = shapes.pt([p.lng, p.lat]); return `L${x.toFixed(shapes.digits)},${y.toFixed(shapes.digits)}`; }).join('');
        const on = !focused || a.on || b.on;
        const play = cur < 0 ? '' : k === cur ? styles.now : k < cur ? styles.played : '';
        return { id: b.id, d: `M${x1},${y1}${mid}L${x2},${y2}`, cls: `${on ? '' : styles.dim} ${play}` };
      })
    : [];

  return (
    <div className={styles.card}>
      <div className={styles.body}>
        {/* 지도 리모컨: 지도 고정 · 전체 보기(옮겨졌을 때만) · (경로가 없으면) 범례 (+ 지도 바꾸기 · 크게 보기) */}
        <div className={styles.controls}>
          <LockButton locked={lock.locked} onToggle={lock.toggle} />
          {!atHome && (
            <button
              className={styles.ctl}
              title="전체 보기"
              aria-label="전체 보기"
              onClick={(e) => {
                userMoveRef.current++;
                setView(home);
                setDrawn([home]);
                refocusRemote(e);
              }}
            >
              <svg className="ico" aria-hidden="true"><use href="/icons.svg#i-reset" /></svg>
            </button>
          )}
          {!route && (
            <>
              <span className={styles.ctlSep} aria-hidden="true" />
              <button
                className={`${styles.ctl} ${showLegend ? styles.ctlOn : ''}`}
                title="범례"
                aria-label="범례"
                aria-pressed={showLegend}
                onClick={() => setShowLegend((v) => !v)}
              >
                <svg className="ico" aria-hidden="true"><use href="/icons.svg#i-info" /></svg>
              </button>
            </>
          )}
          {remoteBottom}
        </div>
        <LockToast toast={lock.toast} onUnlock={lock.unlock} />
        <svg
          ref={svgRef}
          viewBox={`${view.x} ${view.y} ${view.w} ${(view.w * H) / W}`}
          className={`${styles.svg} ${dragging ? styles.dragging : ''} ${interactive ? '' : styles.still}`}
          role="img"
          aria-label={`${route ? '행정구역 위 이동 경로' : '행정구역별 일정 수'}. 휠이나 두 손가락으로 확대하고 끌어서 옮깁니다(지도가 고정되어 있으면 확대할 때 풀립니다).`}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onClickCapture={(e) => {
            // 끌고 난 뒤의 누르기는 구역 고르기가 아니다.
            if (moved.current) e.stopPropagation();
          }}
          onDoubleClick={(e) => {
            // 고정된 지도에서 두 번 누르면(확대) 고정을 풀고 그대로 확대한다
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
              <path d={worldLayer.foreign} className={styles.foreign} />
              {worldLayer.seam && <path d={worldLayer.seam} className={styles.seam} mask={`url(#${seamMask})`} />}
            </g>
          )}
          {/* 면은 채우기만(테두리 없음). 그릴 범위 밖 구역은 빼고 그린다 */}
          {areas.list.map(({ f, d }) => {
            if (!d) return null;
            const code = f.properties.code;
            // 자세한 경계를 받은 구역은 바탕만: 들른 곳은 그 위 시정촌이 칠한다
            const fill = route
              ? (visited.has(code) && !shapes.detailed.has(code) ? VISITED_FILL : LEVEL_FILL[0])
              : LEVEL_FILL[levelOf(counts[code] ?? 0, max)];
            return (
              <path
                key={code}
                d={d}
                className={styles.area}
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
                className={styles.area}
                style={{ fill: visited.has(f.properties.code) ? VISITED_FILL : LEVEL_FILL[0] }}
                onMouseEnter={() => setHover(f)}
                onMouseLeave={() => setHover(null)}
              />
            ) : null,
          )}
          {/* 경계선: 모든 면 위에 단계마다 한 경로로 한 겹(이웃이 같이 쓰는 경계는 한 번). 큰 구역 경계를 자세한 경계보다 굵게 위에 */}
          <g aria-hidden="true">
            {areas.detailEdges && <path d={areas.detailEdges} className={`${styles.edge} ${styles.edgeSub}`} />}
            {areas.edges && <path d={areas.edges} className={styles.edge} />}
          </g>
          {roadPaths && (
            <g aria-hidden="true">
              {roadPaths.p && <path d={roadPaths.p} className={`${styles.road} ${styles.roadP}`} />}
              {roadPaths.t && <path d={roadPaths.t} className={`${styles.road} ${styles.roadT}`} />}
              {roadPaths.m && <path d={roadPaths.m} className={`${styles.road} ${styles.roadM}`} />}
            </g>
          )}
          {/*
            고른 권역 · 마우스를 올린 권역의 테두리는 모든 권역 위에 한 번 더 그린다.
            권역 path 안에서 굵게 하면 뒤에 그려진 이웃 권역이 맞닿은 경계를 덮어 테두리가 잘려 보인다.
          */}
          {areas.list
            .filter(({ f, d }) => d && (selected === f.properties.code || (marked?.includes(f.properties.code) && !shapes.detailed.has(f.properties.code))))
            .map(({ f, d }) => <path key={`on${f.properties.code}`} d={d} className={`${styles.outline} ${styles.areaOn}`} />)}
          {areas.details
            .filter(({ f, d }) => d && markedDetail.has(f.properties.code))
            .map(({ f, d }) => <path key={`on${f.properties.code}`} d={d} className={`${styles.outline} ${styles.areaOn}`} />)}
          {hover && [...areas.list, ...areas.details]
            .filter(({ f, d }) => d && f === hover)
            .map(({ f, d }) => <path key={`hv${f.properties.code}`} d={d} className={`${styles.outline} ${styles.areaHover}`} />)}
          {areaLabels.map((a) => (
            <text
              key={`t${a.code}`}
              x={a.c[0]}
              y={a.c[1]}
              className={`${styles.label} ${a.foreign ? styles.labelForeign : a.level === 0 ? styles.labelCountry : a.level >= 2 ? styles.labelSub : ''} ${route && !a.foreign ? styles.labelQuiet : ''}`}
              style={{ fontSize: AREA_FONT[Math.min(a.level, AREA_FONT.length - 1)] / zoom, strokeWidth: 3 / zoom }}
            >
              {a.text}
              {!!a.count && (
                <tspan x={a.c[0]} dy={11 / zoom} className={styles.labelCount} style={{ fontSize: 9 / zoom }}>{a.count}</tspan>
              )}
            </text>
          ))}
          {shapes && actualPaths?.map((pts, i) => (
            <path key={`act${i}`} className={styles.actualPath}
              d={pts.map((p, j) => { const [x, y] = shapes.pt([p.lng, p.lat]); return `${j ? 'L' : 'M'}${x.toFixed(shapes.digits)},${y.toFixed(shapes.digits)}`; }).join('')} />
          ))}
          {/* 경로 선 밑에 표면색 테두리를 먼저 모두 깐다: 어두운 바다 위에서도 강조색 경로가 보인다(땅 위에서는 거의 묻힘) */}
          {segs.map((s) => <path key={`c${s.id}`} d={s.d} className={`${styles.segCase} ${s.cls}`} />)}
          {segs.map((s) => <path key={`s${s.id}`} d={s.d} className={`${styles.seg} ${s.cls}`} />)}
          {mover && <circle cx={mover[0]} cy={mover[1]} r={7 / zoom} className={styles.mover} />}
          {spots.map(({ x, y, stops }, si) => {
            const on = !focused || stops.some((r) => r.on);
            const many = stops.length > 1;
            const ks = stops.map((r) => route!.indexOf(r));
            const play = cur < 0 ? '' : ks.includes(cur) ? styles.now : Math.min(...ks) < cur ? styles.played : '';
            const lines = labelLines[si];
            // 끌줄 · 밑줄 · 글(이 점을 0으로 둔 화면 px)
            const co = callouts[si];
            const ax = co ? co.ax - x * lz : 0;
            const ay = co ? co.ay - y * lz : 0;
            const tx = co ? ax + co.side * 3 : 0;
            return (
              <g
                key={`p${stops[0].id}`}
                transform={`translate(${x} ${y}) scale(${1 / zoom})`}
                className={`${styles.stop} ${on ? '' : styles.dim} ${focused && on ? styles.stopOn : ''} ${play}`}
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
                <circle r={DOT_R} className={styles.stopDot} />
                <text className={styles.stopNum} dy={4}>{many ? `${stops[0].n}+` : stops[0].n}</text>
                {co && (
                  <>
                    <path
                      className={styles.leader}
                      d={`M${(co.p0[0] - x * zoom).toFixed(1)},${(co.p0[1] - y * zoom).toFixed(1)}L${ax.toFixed(1)},${ay.toFixed(1)}L${(ax + co.side * co.w).toFixed(1)},${ay.toFixed(1)}`}
                    />
                    <text className={styles.stopLabel} x={tx} y={ay - 5 - (lines.length - 1) * LINE_PX} textAnchor={co.side > 0 ? 'start' : 'end'}>
                      {lines.map((t, i) => (
                        <tspan key={i} x={tx} dy={i ? LINE_PX : 0}>{t}</tspan>
                      ))}
                    </text>
                  </>
                )}
              </g>
            );
          })}
        </svg>
        {/* 오른쪽 아래 구석: 범례 위에 출처(국내 경계 · 큰길, WebApp 「지도 자료」 출처 표기)를 쌓아 겹치지 않게 한다.
            가리킴 안내가 출처를 덮도록 그보다 먼저 그린다. 국내 경계 출처는 좁은 폰에서 숨긴다(문서 정보에 있음) */}
        {((!route && showLegend) || krDrawn || roadsShown) && (
          <div className={styles.corner}>
            {!route && showLegend && (
              <div className={styles.legend}>
                {LEVEL_FILL.map((fill, i) => (
                  <div key={i} className={styles.legendRow}>
                    <span className={styles.swatch} style={{ background: fill }} />
                    {ranges[i]}
                  </div>
                ))}
              </div>
            )}
            {(krDrawn || roadsShown) && (
              <div className={`${styles.attribution} ${roadsShown ? '' : styles.wideOnly}`}>
                {krDrawn && <span className={styles.wideOnly}>{KOREA_GEO_CREDIT}</span>}
                {roadsShown && <span>{ROADS_CREDIT}</span>}
              </div>
            )}
          </div>
        )}
        {(hoverStop || hover) && (
          <div className={styles.tooltip}>
            {hoverStop
              ? hoverStop.map((r) => `${r.n}. ${r.title}`).join(' / ')
              : route
                ? areaTip(hover!)
                : `${hover!.properties.name} · ${counts[hover!.properties.code] ?? 0}건`}
          </div>
        )}
      </div>
    </div>
  );
}
