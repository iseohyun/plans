import { useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import { LEVEL_FILL, levelOf, levelRanges } from './levels';
import { loadGeo, pickFeature, polygonsOf, type GeoFeature } from '../services/geo';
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

/** (px, py) 자리를 그대로 둔 채 factor배 확대한다 */
function zoomAt(v: View, factor: number, px: number, py: number, maxZoom: number): View {
  const w = Math.min(W, Math.max(W / maxZoom, v.w / factor));
  const r = w / v.w;
  return clampView({ w, x: px - (px - v.x) * r, y: py - (py - v.y) * r }, maxZoom);
}

interface Props {
  /** 끌기 · 휠 · 두 손가락 확대를 받을지(지도 리모컨의 손바닥). 끄면 화면이 그대로 굴러간다 */
  interactive?: boolean;
  /** 지도 리모컨 맨 위(손바닥) · 맨 아래(지도 바꾸기 · 크게 보기)에 더할 단추 */
  remoteTop?: React.ReactNode;
  remoteBottom?: React.ReactNode;
  /** public/geo 아래 경계 파일. 여럿이면 한 지도에 함께 그린다(국내 시도 + 일본 도도부현) */
  geoUrl: string | string[];
  /**
   * 그 위에 가는 선으로 더 그릴 자세한 경계(일본 시정촌, 들른 현 것만). 경로 약속이 든 구역을 칠하고,
   * 이 경계를 받은 큰 구역(parent)은 바탕만 둔다. 못 받으면 빼고 그린다.
   */
  detailUrls?: string[];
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
  /** 앞 약속에서 여기까지 실제로 지나간 길(계획 보기에서 앞뒤가 실제와 맞은 구간). 없으면 곧은 선 */
  via?: { lat: number; lng: number }[];
}

/** 날짜 글 한 줄 높이 · 점 반지름 · 점과 글 사이(화면 px) */
const LINE_PX = 14;
const DOT_R = 11;
const GAP_PX = 4;

/** 글 너비 어림(화면 px): 한글은 넓게, 숫자 · 기호는 좁게 */
const textWidth = (t: string) => [...t].reduce((w, c) => w + (c.charCodeAt(0) > 0x1100 ? 11.5 : 6.5), 0);

type Box = { x0: number; y0: number; x1: number; y1: number };
const overlaps = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

/**
 * 날짜 글 자리 정하기(화면 px 기준, 확대할 때마다 다시): 점의 오른쪽 → 위아래로 한 줄씩 → 왼쪽 순으로
 * 다른 점 · 글과 겹치지 않는 첫 자리를 고른다. 다 겹치면 오른쪽 제자리.
 */
function placeLabels(spots: { x: number; y: number; lines: string[] }[], zoom: number) {
  const dots: Box[] = spots.map(({ x, y }) => ({ x0: x * zoom - DOT_R, y0: y * zoom - DOT_R, x1: x * zoom + DOT_R, y1: y * zoom + DOT_R }));
  const placed: Box[] = [];
  const shifts = [0, -1, 1, -2, 2, -3, 3].map((k) => k * LINE_PX);
  return spots.map(({ x, y, lines }, i) => {
    const sx = x * zoom;
    const sy = y * zoom;
    const w = Math.max(...lines.map(textWidth));
    const h = lines.length * LINE_PX;
    const boxAt = (side: 1 | -1, dy: number): Box => {
      const top = sy - h / 2 + dy;
      const x0 = side > 0 ? sx + DOT_R + GAP_PX : sx - DOT_R - GAP_PX - w;
      return { x0, y0: top, x1: x0 + w, y1: top + h };
    };
    const free = (b: Box) => !placed.some((p) => overlaps(p, b)) && !dots.some((d, j) => j !== i && overlaps(d, b));
    for (const side of [1, -1] as const) {
      for (const dy of shifts) {
        const b = boxAt(side, dy);
        if (free(b)) {
          placed.push(b);
          return { side, dy };
        }
      }
    }
    placed.push(boxAt(1, 0));
    return { side: 1 as const, dy: 0 };
  });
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
export function RegionMap({ geoUrl, detailUrls, counts, selected, marked, onPick, route, focused, onRouteHover, onRouteSelect, playId, interactive = true, remoteTop, remoteBottom, actualPaths, routeLines = true }: Props) {
  const interactiveRef = useRef(interactive);
  interactiveRef.current = interactive;
  const [geo, setGeo] = useState<{ main: GeoFeature[]; detail: GeoFeature[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hover, setHover] = useState<GeoFeature | null>(null);
  const [hoverStop, setHoverStop] = useState<RouteStop[] | null>(null);
  const [showLegend, setShowLegend] = useState(true);
  const [view, setView] = useState<View>(HOME);
  /** 처음 보기(전체 보기 버튼이 돌아갈 곳): 경로가 있으면 경로에 맞춘 범위 */
  const [home, setHome] = useState<View>(HOME);
  const [dragging, setDragging] = useState(false);
  const svgRef = useRef<SVGSVGElement | null>(null);
  /** 눌린 손가락 · 마우스: 시작 자리와 마지막 자리(화면 px) */
  const ptrs = useRef(new Map<number, { sx: number; sy: number; x: number; y: number }>());
  const moved = useRef(false);

  const mainKey = (typeof geoUrl === 'string' ? [geoUrl] : geoUrl).join('|');
  const detailKey = (detailUrls ?? []).join('|');
  useEffect(() => {
    let alive = true;
    setGeo(null);
    setHover(null);
    setView(HOME);
    setHome(HOME);
    const detail = detailKey
      ? detailKey.split('|').map((u) =>
          loadGeo(u).catch((err: Error) => {
            // 자세한 경계를 못 받아도 지도는 그린다(그 현은 통째로 칠한다)
            console.error('[plans] 자세한 경계 자료 읽기 실패', err);
            return [] as GeoFeature[];
          }))
      : [];
    Promise.all([Promise.all(mainKey.split('|').map((u) => loadGeo(u))), Promise.all(detail)])
      .then(([main, sub]) => alive && setGeo({ main: main.flat(), detail: sub.flat() }))
      .catch((err: Error) => {
        console.error('[plans] 경계 자료 읽기 실패', err);
        if (alive) setError(err.message);
      });
    return () => {
      alive = false;
    };
  }, [mainKey, detailKey]);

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
    // 가장 크게 볼 배율: 한국 지도는 MAX_ZOOM, 일본이 들어간 넓은 지도는 화면 폭이 경도 MIN_VIEW_DEG쯤 될 때까지.
    // 크게 볼수록 좌표를 더 자세히 적는다(소수 한 자리면 40배에서 4px씩 어긋난다)
    const maxZoom = Math.max(MAX_ZOOM, W / (k * scale) / MIN_VIEW_DEG);
    const digits = maxZoom > MAX_ZOOM ? 2 : 1;
    const ring = (r: number[][]) =>
      r.map((c, i) => { const [x, y] = pt(c); return `${i ? 'L' : 'M'}${x.toFixed(digits)},${y.toFixed(digits)}`; }).join('') + 'Z';
    const draw = (f: GeoFeature) => ({ f, d: polygonsOf(f).map((p) => p.map(ring).join('')).join(''), c: pt(f.properties.center) });
    /** 자세한 경계를 받은 큰 구역(일본 도도부현 코드) */
    const detailed = new Set(detail.flatMap((f) => (f.properties.parent ? [f.properties.parent] : [])));
    return { list: main.map(draw), details: detail.map(draw), detailed, pt, maxZoom, digits };
  }, [geo]);
  const zoomCap = shapes?.maxZoom ?? MAX_ZOOM;
  const zoomCapRef = useRef(zoomCap);
  zoomCapRef.current = zoomCap;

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
    let fit = HOME;
    if (spots.length) {
      const xs = spots.map((o) => o.x);
      const ys = spots.map((o) => o.y);
      const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      const w = Math.min(W, Math.max(W / shapes.maxZoom, (x1 - x0) / (1 - FIT_MARGIN * 2), ((y1 - y0) * W) / H / (1 - FIT_MARGIN * 2)));
      const h = (w * H) / W;
      fit = clampView({ w, x: (x0 + x1) / 2 - w / 2, y: (y0 + y1) / 2 - h / 2 }, shapes.maxZoom);
    }
    setHome(fit);
    setView(fit);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shapes, routeKey]);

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
      if (!interactiveRef.current) return;
      e.preventDefault();
      const u = toUser(e.clientX, e.clientY);
      if (!u) return;
      const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      setView((v) => zoomAt(v, Math.exp(-dy * 0.002), u.x, u.y, zoomCapRef.current));
    };
    svg.addEventListener('wheel', onWheel, { passive: false });
    return () => svg.removeEventListener('wheel', onWheel);
  }, [hasShapes]);

  const onPointerDown = (e: RPointerEvent<SVGSVGElement>) => {
    // 손바닥이 꺼져 있으면 끌기 · 확대를 받지 않는다(누르기는 그대로)
    if (!interactive) {
      moved.current = false;
      return;
    }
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
    ptrs.current.delete(e.pointerId);
    if (ptrs.current.size === 0) setDragging(false);
  };

  /** 버튼 확대 · 축소: 보이는 범위의 가운데를 기준으로 */
  const zoomBy = (factor: number) => setView((v) => zoomAt(v, factor, v.x + v.w / 2, v.y + (v.w * H) / W / 2, zoomCap));

  const max = Math.max(0, ...Object.values(counts));
  const ranges = levelRanges(max);
  /** 지금 배율. 이름 크기를 나눠 화면에서 늘 같은 크기로 */
  const zoom = W / view.w;
  const labelLines = spots.map(({ stops }) => stops.map((r) => (stops.length > 1 ? `${r.n} ${r.label}` : r.label)));
  const layout = placeLabels(spots.map((o, i) => ({ x: o.x, y: o.y, lines: labelLines[i] })), zoom);
  /** 재생 중인 약속의 경로 차례(없으면 -1) */
  const cur = playId && route ? route.findIndex((r) => r.id === playId) : -1;
  const visited = new Set([...(route?.map((r) => r.regionCode).filter(Boolean) ?? []), ...stopDetail.values()]);
  /** 강조한 약속이 든 자세한 구역(일본 시정촌). 그 큰 구역(현)은 테두리 대신 이것을 굵게 */
  const markedDetail = new Set(route?.filter((r) => r.on).flatMap((r) => stopDetail.get(r.id) ?? []));

  /** 올린 구역의 이름. 자세한 구역(시정촌)은 큰 구역 이름을 앞에: 「후쿠오카 · 福岡市博多区」 */
  const areaTip = (f: GeoFeature) => {
    const parent = f.properties.parent ? shapes?.list.find((x) => x.f.properties.code === f.properties.parent)?.f : undefined;
    return parent ? `${parent.properties.shortName ?? parent.properties.name} · ${f.properties.name}` : f.properties.name;
  };

  if (error) return <div className={styles.card}><p className={styles.msg}>{error}</p></div>;
  if (!shapes) return <div className={styles.card}><p className={styles.msg}>지도를 불러오는 중…</p></div>;

  return (
    <div className={styles.card}>
      <div className={styles.body}>
        <div className={styles.controls}>
          {remoteTop}
          <button className={styles.ctl} title="확대" aria-label="확대" onClick={() => zoomBy(1.6)} disabled={view.w <= W / zoomCap + 0.01}>
            <svg className="ico" aria-hidden="true"><use href="/icons.svg#i-plus" /></svg>
          </button>
          <button className={styles.ctl} title="축소" aria-label="축소" onClick={() => zoomBy(1 / 1.6)} disabled={view.w >= W}>
            <svg className="ico" aria-hidden="true"><use href="/icons.svg#i-minus" /></svg>
          </button>
          <button className={styles.ctl} title="전체 보기" aria-label="전체 보기" onClick={() => setView(home)} disabled={view === home}>
            <svg className="ico" aria-hidden="true"><use href="/icons.svg#i-reset" /></svg>
          </button>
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
        <svg
          ref={svgRef}
          viewBox={`${view.x} ${view.y} ${view.w} ${(view.w * H) / W}`}
          className={`${styles.svg} ${dragging ? styles.dragging : ''} ${interactive ? '' : styles.still}`}
          role="img"
          aria-label={`${route ? '행정구역 위 이동 경로' : '행정구역별 일정 수'}. 휠이나 두 손가락으로 확대하고 끌어서 옮깁니다.`}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onClickCapture={(e) => {
            // 끌고 난 뒤의 누르기는 구역 고르기가 아니다.
            if (moved.current) e.stopPropagation();
          }}
          onDoubleClick={(e) => {
            if (!interactiveRef.current) return;
            const u = toUser(e.clientX, e.clientY);
            if (u) setView((v) => zoomAt(v, e.shiftKey ? 1 / 2 : 2, u.x, u.y, zoomCap));
          }}
        >
          {shapes.list.map(({ f, d }) => {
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
          {shapes.details.map(({ f, d }) => (
            <path
              key={f.properties.code}
              d={d}
              className={`${styles.area} ${styles.areaSub}`}
              style={{ fill: visited.has(f.properties.code) ? VISITED_FILL : LEVEL_FILL[0] }}
              onMouseEnter={() => setHover(f)}
              onMouseLeave={() => setHover(null)}
            />
          ))}
          {/*
            고른 권역 · 마우스를 올린 권역의 테두리는 모든 권역 위에 한 번 더 그린다.
            권역 path 안에서 굵게 하면 뒤에 그려진 이웃 권역이 맞닿은 경계를 덮어 테두리가 잘려 보인다.
          */}
          {shapes.list
            .filter(({ f }) => selected === f.properties.code || (marked?.includes(f.properties.code) && !shapes.detailed.has(f.properties.code)))
            .map(({ f, d }) => <path key={`on${f.properties.code}`} d={d} className={`${styles.outline} ${styles.areaOn}`} />)}
          {shapes.details
            .filter(({ f }) => markedDetail.has(f.properties.code))
            .map(({ f, d }) => <path key={`on${f.properties.code}`} d={d} className={`${styles.outline} ${styles.areaOn}`} />)}
          {hover && [...shapes.list, ...shapes.details]
            .filter(({ f }) => f === hover)
            .map(({ f, d }) => <path key={`hv${f.properties.code}`} d={d} className={`${styles.outline} ${styles.areaHover}`} />)}
          {shapes.list.map(({ f, c }) => (
            <text
              key={`t${f.properties.code}`}
              x={c[0]}
              y={c[1]}
              className={`${styles.label} ${route ? styles.labelQuiet : ''}`}
              style={{ fontSize: 10.5 / zoom, strokeWidth: 3 / zoom }}
            >
              {f.properties.shortName ?? f.properties.name}
              {!route && (counts[f.properties.code] ?? 0) > 0 && (
                <tspan x={c[0]} dy={11 / zoom} className={styles.labelCount} style={{ fontSize: 9 / zoom }}>{counts[f.properties.code]}</tspan>
              )}
            </text>
          ))}
          {shapes && actualPaths?.map((pts, i) => (
            <path key={`act${i}`} className={styles.actualPath}
              d={pts.map((p, j) => { const [x, y] = shapes.pt([p.lng, p.lat]); return `${j ? 'L' : 'M'}${x.toFixed(shapes.digits)},${y.toFixed(shapes.digits)}`; }).join('')} />
          ))}
          {routeLines && route?.slice(1).map((b, i) => {
            const a = route[i];
            const k = i + 1;
            const [x1, y1] = shapes.pt([a.lng, a.lat]);
            const [x2, y2] = shapes.pt([b.lng, b.lat]);
            const on = !focused || a.on || b.on;
            const play = cur < 0 ? '' : k === cur ? styles.now : k < cur ? styles.played : '';
            const cls = `${styles.seg} ${on ? '' : styles.dim} ${play}`;
            // 앞뒤가 실제와 맞은 구간: 실제로 지나간 길을 따라 꺾은선
            if (b.via?.length) {
              const mid = b.via.map((p) => { const [x, y] = shapes.pt([p.lng, p.lat]); return `L${x.toFixed(shapes.digits)},${y.toFixed(shapes.digits)}`; }).join('');
              return <path key={`s${b.id}`} d={`M${x1},${y1}${mid}L${x2},${y2}`} className={`${cls} ${styles.segVia}`} />;
            }
            return <line key={`s${b.id}`} x1={x1} y1={y1} x2={x2} y2={y2} className={cls} />;
          })}
          {spots.map(({ x, y, stops }, si) => {
            const on = !focused || stops.some((r) => r.on);
            const many = stops.length > 1;
            const { side, dy } = layout[si];
            const ks = stops.map((r) => route!.indexOf(r));
            const play = cur < 0 ? '' : ks.includes(cur) ? styles.now : Math.min(...ks) < cur ? styles.played : '';
            const lines = labelLines[si];
            const top = dy - (lines.length * LINE_PX) / 2;
            const lx = side * (DOT_R + GAP_PX);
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
                <circle r={11} className={styles.stopDot} />
                <text className={styles.stopNum} dy={4}>{many ? `${stops[0].n}+` : stops[0].n}</text>
                {Math.abs(dy) >= LINE_PX && <line className={styles.leader} x1={side * DOT_R} y1={0} x2={lx} y2={dy} />}
                <text className={styles.stopLabel} x={lx} y={top + 10.5} textAnchor={side > 0 ? 'start' : 'end'}>
                  {lines.map((t, i) => (
                    <tspan key={stops[i].id} x={lx} dy={i ? LINE_PX : 0}>{t}</tspan>
                  ))}
                </text>
              </g>
            );
          })}
        </svg>
        {(hoverStop || hover) && (
          <div className={styles.tooltip}>
            {hoverStop
              ? hoverStop.map((r) => `${r.n}. ${r.title}`).join(' / ')
              : route
                ? areaTip(hover!)
                : `${hover!.properties.name} · ${counts[hover!.properties.code] ?? 0}건`}
          </div>
        )}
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
      </div>
    </div>
  );
}
