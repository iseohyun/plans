import type { Move, TransitAccessLeg, TransitAccessMode, TransitStep } from '../types/plan';
import { distanceKm } from '../services/nearStation';

/** 지도에 기호(Plan의 글자)와 이름으로 보일 후보지 */
export interface CandidatePin {
  /** 그 후보가 든 일정 id(고른 후보는 지도에서 이 일정의 번호 점을 덮는다) */
  id: string;
  /** -1이면 Plan A, 0부터 alternatives의 차례 */
  altIndex: number;
  /** 지금 검토 중인(경로에 넣은) 후보 */
  active: boolean;
  lat: number;
  lng: number;
  /** A · B · C … */
  badge: string;
  name: string;
  /** 리모컨의 「?」를 켰을 때 이름 아래에 덧붙이는 짧은 설명 */
  note?: string;
}
import {
  buildMoveSteps,
  formatMinutes,
  resolveOfficialSubwayColor,
  snapSubwayStationsToTrack,
  type SubwayRegionMap,
} from '../services/transitRecommend';
import { dayLabel } from './planFocus';

/** 행정구역도 ↔ 거리(위성)지도 전환 시 양방향 동기화하는 뷰포트(중심 좌표 + Leaflet 축척 배율) */
export interface GeoViewport {
  lat: number;
  lng: number;
  leafletZoom: number;
}

/** 일차별 범례 구분 색 (WebApp Common GUI map-day-legend 표준 팔레트) */
export const DAY_COLORS = ['#1e88e5', '#00897b', '#fb8c00', '#8e24aa', '#e53935', '#3949ab', '#00acc1'] as const;

/** 이동 구간(leg)별 서로 다른 구분 색 (표준: 각 이동 간 서로 다른 색 + 환승 세부 구분) */
export const LEG_COLORS = [
  '#1e88e5',
  '#00897b',
  '#fb8c00',
  '#8e24aa',
  '#e53935',
  '#3949ab',
  '#00acc1',
  '#7cb342',
  '#d81b60',
  '#6d4c41',
] as const;

const ACCESS_SHORT: Record<TransitAccessMode, string> = {
  subway: '지하철',
  bus: '시내버스',
  taxi: '택시',
  walk: '도보',
};

export interface RouteDay {
  day: number;
  date: string;
  title: string;
  subtitle: string;
  color: string;
}

/** 경로에 등장하는 날짜 목록으로 1일차, 2일차, … 범례 항목을 만든다 */
export function buildRouteDays(dates: (string | undefined)[]): RouteDay[] {
  const uniq = [...new Set(dates.filter((d): d is string => !!d))].sort();
  return uniq.map((date, idx) => ({
    day: idx + 1,
    date,
    title: `${idx + 1}일차`,
    subtitle: dayLabel(date),
    color: DAY_COLORS[idx % DAY_COLORS.length],
  }));
}

export interface RouteSegmentPart {
  key: string;
  pts: Array<{ lat: number; lng: number }>;
  color: string;
  dash?: string;
  label: string;
  isMain: boolean;
}

function pickAccessOpt(leg?: TransitAccessLeg) {
  if (!leg?.options?.length) return null;
  return leg.options.find((o) => o.mode === leg.selectedMode) ?? leg.options[0];
}

function accessDash(mode: TransitAccessMode): string | undefined {
  if (mode === 'walk') return '2 4';
  if (mode === 'taxi') return '5 3';
  if (mode === 'bus') return '6 3';
  return undefined; // 지하철은 노선색 실선
}

function accessColor(mode: TransitAccessMode, custom?: string): string {
  if (custom) return custom;
  if (mode === 'taxi') return '#d97706';
  if (mode === 'bus') return '#0284c7';
  if (mode === 'walk') return '#64748b';
  return '#0052A4';
}

function shortBadgeText(raw?: string): string {
  const s = (raw ?? '').trim();
  if (!s) return '';
  return s.length > 18 ? `${s.slice(0, 17)}…` : s;
}

function buildArcPoints(a: { lat: number; lng: number }, b: { lat: number; lng: number }, steps = 16) {
  const pts: Array<{ lat: number; lng: number }> = [];
  const dLat = b.lat - a.lat;
  const dLng = b.lng - a.lng;
  const lift = Math.min(2.5, Math.hypot(dLat, dLng) * 0.16);
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const bump = Math.sin(Math.PI * t) * lift;
    pts.push({ lat: a.lat + dLat * t + bump, lng: a.lng + dLng * t });
  }
  return pts;
}

/**
 * 한 이동 구간(from → to)을 고유 구간색 + 환승 세부 구간(승차지 연계 · 본선 · 도착지 연계)으로 분해해
 * SVG 행정구역도와 Leaflet 거리 지도 양쪽에서 동일한 색 · 선종 · 이동 수단 배지를 그린다.
 */
export function buildLegSegments(
  from: { lat: number; lng: number },
  to: { lat: number; lng: number },
  viaPath: Array<{ lat: number; lng: number }> | undefined,
  legIdx: number,
  move?: Move,
): RouteSegmentPart[] {
  const legColor = LEG_COLORS[legIdx % LEG_COLORS.length];
  const info = move?.info;
  const mainLabel = shortBadgeText(info?.vehicleLabel || move?.by);
  const mainColor = info?.lineColor || legColor;
  const isShip = move?.mode === 'ship' || /배편|페리|여객선|유람선|도선|크루즈|선박|보트|요트|ferry|ship|boat|cruise/i.test(
    `${move?.by ?? ''} ${info?.serviceKind ?? ''} ${info?.vehicleLabel ?? ''}`,
  );
  const mainDash = move?.mode === 'plane' ? '8 5' : isShip ? '6 5' : move?.mode === 'walk' ? '2 5' : undefined;

  const board =
    info?.board && typeof info.board.lat === 'number' && typeof info.board.lng === 'number'
      ? { lat: info.board.lat, lng: info.board.lng }
      : null;
  const alight =
    info?.alight && typeof info.alight.lat === 'number' && typeof info.alight.lng === 'number'
      ? { lat: info.alight.lat, lng: info.alight.lng }
      : null;

  const hasAccess = !!board && !!info?.accessFrom && distanceKm([from.lat, from.lng], [board.lat, board.lng]) >= 0.15;
  const hasEgress = !!alight && !!info?.accessTo && distanceKm([alight.lat, alight.lng], [to.lat, to.lng]) >= 0.15;

  const effectiveVia = info?.roadPts && info.roadPts.length >= 2 ? info.roadPts : viaPath;

  if (!hasAccess && !hasEgress && !info?.railLegs?.length) {
    const pts =
      move?.mode === 'plane'
        ? buildArcPoints(from, to)
        : isShip
          ? buildArcPoints(from, to, 18)
          : effectiveVia && effectiveVia.length >= 2
            ? [from, ...effectiveVia, to]
            : [from, ...(effectiveVia ?? []), to];
    return [
      {
        key: `leg-${legIdx}-main`,
        pts,
        color: mainColor,
        dash: mainDash,
        label: mainLabel,
        isMain: true,
      },
    ];
  }

  const parts: RouteSegmentPart[] = [];
  const mainStart = hasAccess && board ? board : from;
  const mainEnd = hasEgress && alight ? alight : to;

  if (hasAccess && board && info?.accessFrom) {
    const opt = pickAccessOpt(info.accessFrom);
    if (opt) {
      parts.push({
        key: `leg-${legIdx}-access`,
        pts: [from, board],
        color: accessColor(opt.mode, opt.lineColor),
        dash: accessDash(opt.mode),
        label: shortBadgeText(opt.vehicleLabel || ACCESS_SHORT[opt.mode]),
        isMain: false,
      });
    }
  }

  let mainPts: Array<{ lat: number; lng: number }>;
  if (move?.mode === 'plane') {
    mainPts = buildArcPoints(mainStart, mainEnd);
  } else if (viaPath && viaPath.length > 2) {
    // 기존 큰길 경로 중 본선 양 끝점 근처에 가장 가까운 구간을 잘라 본선으로 연결
    let iStart = 0;
    let dStart = Infinity;
    let iEnd = viaPath.length - 1;
    let dEnd = Infinity;
    for (let i = 0; i < viaPath.length; i++) {
      const ds = distanceKm([mainStart.lat, mainStart.lng], [viaPath[i].lat, viaPath[i].lng]);
      if (ds < dStart) {
        dStart = ds;
        iStart = i;
      }
      const de = distanceKm([mainEnd.lat, mainEnd.lng], [viaPath[i].lat, viaPath[i].lng]);
      if (de < dEnd) {
        dEnd = de;
        iEnd = i;
      }
    }
    const midSlice = iStart < iEnd ? viaPath.slice(iStart, iEnd + 1) : [];
    mainPts = [mainStart, ...midSlice, mainEnd];
  } else {
    mainPts = [mainStart, mainEnd];
  }

  if (info?.railLegs?.length) {
    // 일본 철도 편: 열차마다 받은 선로 좌표로 그린다
    info.railLegs.forEach((rl, ri) => {
      parts.push({
        key: `leg-${legIdx}-rail-${ri}`,
        pts: rl.pts && rl.pts.length >= 2 ? rl.pts : [{ lat: rl.fromLat, lng: rl.fromLng }, { lat: rl.toLat, lng: rl.toLng }],
        color: rl.color || mainColor,
        dash: undefined,
        label: shortBadgeText(rl.name),
        isMain: true,
      });
    });
  } else if (info?.subwayLegs?.length) {
    info.subwayLegs.forEach((sl, si) => {
      const pts = sl.stations && sl.stations.length >= 2
        ? sl.stations.map((s) => ({ lat: s.lat, lng: s.lng }))
        : typeof sl.fromLat === 'number' && typeof sl.fromLng === 'number' && typeof sl.toLat === 'number' && typeof sl.toLng === 'number'
          ? [{ lat: sl.fromLat, lng: sl.fromLng }, { lat: sl.toLat, lng: sl.toLng }]
          : [];
      if (pts.length < 2) return;
      parts.push({
        key: `leg-${legIdx}-sub-${si}`,
        pts,
        color: resolveOfficialSubwayColor(sl.lineId, sl.lineName, sl.color),
        dash: undefined,
        label: shortBadgeText(sl.lineName || mainLabel),
        isMain: true,
      });
    });
  } else {
    parts.push({
      key: `leg-${legIdx}-main`,
      pts: mainPts,
      color: mainColor,
      dash: mainDash,
      label: mainLabel,
      isMain: true,
    });
  }

  if (hasEgress && alight && info?.accessTo) {
    const opt = pickAccessOpt(info.accessTo);
    if (opt) {
      parts.push({
        key: `leg-${legIdx}-egress`,
        pts: [alight, to],
        color: accessColor(opt.mode, opt.lineColor),
        dash: accessDash(opt.mode),
        label: shortBadgeText(opt.vehicleLabel || ACCESS_SHORT[opt.mode]),
        isMain: false,
      });
    }
  }

  return parts;
}

/** 지도 서랍 왼쪽 「지도이동」 버튼이 화면 중심으로 맞출 이동 구간의 모든 좌표 수집 */
export function collectMoveFocusPoints(
  from?: { lat?: number; lng?: number } | null,
  to?: { lat?: number; lng?: number } | null,
  move?: Move | null,
  viaPath?: Array<{ lat: number; lng: number }>,
): Array<{ lat: number; lng: number }> {
  const pts: Array<{ lat: number; lng: number }> = [];
  const push = (p?: { lat?: number; lng?: number } | null) => {
    if (p && typeof p.lat === 'number' && typeof p.lng === 'number') pts.push({ lat: p.lat, lng: p.lng });
  };
  push(from);
  push(move?.info?.board);
  const effectiveVia = move?.info?.roadPts && move.info.roadPts.length >= 2 ? move.info.roadPts : viaPath;
  if (effectiveVia?.length) {
    const step = Math.max(1, Math.floor(effectiveVia.length / 12));
    for (let i = 0; i < effectiveVia.length; i += step) push(effectiveVia[i]);
  }
  // 휘어 가는 선로(산을 돌아가는 구간)도 화면에 들게 한다
  for (const rl of move?.info?.railLegs ?? []) rl.pts?.forEach(push);
  push(move?.info?.alight);
  push(to);
  return pts;
}

/* ---------- 이동 집중 모드 · 버스 전체 노선 점선 / 실제 실선 · 지하철 노선도 음영 · 실시간 HUD ---------- */

export interface FocusedMoveSpec {
  from: { id?: string; name: string; lat: number; lng: number };
  to: { id?: string; name: string; lat: number; lng: number };
  move: Move;
  viaPath?: Array<{ lat: number; lng: number }>;
  cc?: 'kr' | 'jp' | 'tw' | 'th';
}

export interface FocusedStepPart {
  idx: number;
  step: TransitStep;
  pts: Array<{ lat: number; lng: number }>;
  stopMarkers?: Array<{ name?: string; lat: number; lng: number }>;
  stopProgressFracs?: number[];
  fullRoutePts?: Array<{ lat: number; lng: number }>;
  fullRouteStops?: Array<{ name?: string; lat: number; lng: number }>;
  color: string;
  dash?: string;
  label: string;
  weightMin: number;
  simSec: number;
  frac0: number;
  frac1: number;
  simFrac0: number;
  simFrac1: number;
}

export interface LiveTransitOverlay {
  source: 'sim' | 'gps';
  stepPart: FocusedStepPart;
  stepFrac: number;
  pt: { lat: number; lng: number };
  enhanced: 'bus' | 'subway' | 'other' | null;
  hideRoads: boolean;
  activeSubwayLineId: string | null;
  activeSubwayLineIds: string[];
  activeSubwayRegion: string | null;
  isTransferStop: boolean;
  passingStopIdx: number;
  currentStopName: string;
  liveLabel: string;
}

function stepSimSeconds(kind: TransitStep['kind'], min: number): number {
  const m = Math.max(1, min || 3);
  if (kind === 'transfer') return 2.8;
  if (kind === 'walk') return Math.max(3.2, Math.min(4.5, m * 0.85));
  if (kind === 'bus') return Math.max(4.8, Math.min(7.0, m * 0.55));
  if (kind === 'subway') return Math.max(5.4, Math.min(8.0, m * 0.14));
  return Math.max(3.8, Math.min(6.5, m * 0.25));
}

export function totalFocusedSimSeconds(parts: FocusedStepPart[]): number {
  const sum = parts.reduce((acc, p) => acc + (p.simSec || 3), 0);
  return Math.max(4, sum);
}

function shortTransport(t: string): string {
  return t.split('/')[0].trim();
}

function sliceViaBetween(
  via: Array<{ lat: number; lng: number }> | undefined,
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
): Array<{ lat: number; lng: number }> {
  if (!via || via.length <= 2) return [a, b];
  let iA = 0;
  let dA = Infinity;
  let iB = via.length - 1;
  let dB = Infinity;
  for (let i = 0; i < via.length; i++) {
    const da = distanceKm([a.lat, a.lng], [via[i].lat, via[i].lng]);
    if (da < dA) {
      dA = da;
      iA = i;
    }
    const db = distanceKm([b.lat, b.lng], [via[i].lat, via[i].lng]);
    if (db < dB) {
      dB = db;
      iB = i;
    }
  }
  if (iA < iB && dA < 4 && dB < 4) return [a, ...via.slice(iA, iB + 1), b];
  return [a, b];
}

/**
 * 선택·편집 중인 이동 하나를 시작(출발) → 끝(도착)의 세부 구간(각기 다른 색 · 선종 · 레이블 · 버스 전체 노선 점선)으로 전개한다.
 */
export function buildFocusedStepParts(
  spec: FocusedMoveSpec,
  subwayRegionMap?: SubwayRegionMap | null,
): FocusedStepPart[] {
  const steps = buildMoveSteps(spec.from, spec.to, spec.move);
  const out: FocusedStepPart[] = [];
  let totalWeight = 0;
  let totalSim = 0;

  steps.forEach((step, idx) => {
    let pts: Array<{ lat: number; lng: number }>;
    let stopMarkers: Array<{ name?: string; lat: number; lng: number }> | undefined;
    let color = step.color || LEG_COLORS[idx % LEG_COLORS.length];

    if (step.kind === 'subway') {
      const ln = subwayRegionMap?.lines.find((l) => l.id === step.lineId);
      color = ln?.color || resolveOfficialSubwayColor(step.lineId, step.transport, color);
      const rawStations =
        step.pts && step.pts.length >= 2
          ? step.pts
          : [
              { name: step.fromName, lat: step.fromLat ?? spec.from.lat, lng: step.fromLng ?? spec.from.lng },
              { name: step.destName, lat: step.destLat ?? spec.to.lat, lng: step.destLng ?? spec.to.lng },
            ];
      stopMarkers = rawStations;
      pts =
        ln && ln.trackPolylines.length
          ? snapSubwayStationsToTrack(rawStations, ln.trackPolylines)
          : rawStations.map((p) => ({ lat: p.lat, lng: p.lng }));
    } else if (step.kind === 'train' && step.pts && step.pts.length >= 2) {
      pts = step.pts.map((p) => ({ lat: p.lat, lng: p.lng }));
    } else if (step.kind === 'bus' && step.pts && step.pts.length >= 2) {
      pts = step.pts.map((p) => ({ lat: p.lat, lng: p.lng }));
      stopMarkers = step.rideStops && step.rideStops.length >= 2 ? step.rideStops : step.pts;
    } else {
      const a =
        typeof step.fromLat === 'number' && typeof step.fromLng === 'number'
          ? { lat: step.fromLat, lng: step.fromLng }
          : { lat: spec.from.lat, lng: spec.from.lng };
      const b =
        typeof step.destLat === 'number' && typeof step.destLng === 'number'
          ? { lat: step.destLat, lng: step.destLng }
          : { lat: spec.to.lat, lng: spec.to.lng };
      const effectiveVia =
        spec.move.info?.roadPts && spec.move.info.roadPts.length >= 2
          ? spec.move.info.roadPts
          : spec.viaPath;
      if (step.kind === 'plane') pts = buildArcPoints(a, b, 24);
      else if (step.kind === 'ship') pts = buildArcPoints(a, b, 18);
      else if (step.kind === 'bus' || step.kind === 'taxi' || step.kind === 'car' || step.kind === 'walk') pts = sliceViaBetween(effectiveVia, a, b);
      else pts = [a, b];
      if (step.kind === 'bus') stopMarkers = step.rideStops ?? pts;
    }

    const stopProgressFracs =
      stopMarkers && stopMarkers.length >= 2
        ? (() => {
            const cum = [0];
            for (let i = 1; i < pts.length; i++) {
              cum.push(cum[i - 1] + Math.hypot(pts[i].lat - pts[i - 1].lat, pts[i].lng - pts[i - 1].lng));
            }
            const tot = cum[cum.length - 1] || 1;
            return stopMarkers.map((sp, si) => {
              if (si === 0) return 0;
              if (si === stopMarkers!.length - 1) return 1;
              let bestD = Infinity;
              let bestAlong = (si / Math.max(1, stopMarkers!.length - 1)) * tot;
              for (let i = 1; i < pts.length; i++) {
                const a = pts[i - 1];
                const b = pts[i];
                const dx = b.lat - a.lat;
                const dy = b.lng - a.lng;
                const l2 = dx * dx + dy * dy;
                const t = l2 > 1e-12 ? Math.max(0, Math.min(1, ((sp.lat - a.lat) * dx + (sp.lng - a.lng) * dy) / l2)) : 0;
                const d = Math.hypot(sp.lat - (a.lat + dx * t), sp.lng - (a.lng + dy * t));
                if (d < bestD) {
                  bestD = d;
                  bestAlong = cum[i - 1] + Math.sqrt(l2) * t;
                }
              }
              return Math.max(0, Math.min(1, bestAlong / tot));
            });
          })()
        : undefined;

    const fullRoutePts =
      step.kind === 'bus'
        ? step.fullRoutePts && step.fullRoutePts.length >= 2
          ? step.fullRoutePts
          : pts
        : undefined;
    const fullRouteStops = step.kind === 'bus' ? step.fullRouteStops ?? step.fullRoutePts : undefined;
    const weightMin = Math.max(1, step.min || 3);
    const simSec = stepSimSeconds(step.kind, weightMin);
    const shortMode = shortTransport(step.transport);
    const label =
      step.kind === 'transfer'
        ? `환승 · ${step.destName || '환승역'}`
        : step.kind === 'walk'
          ? `도보 ${formatMinutes(weightMin)}`
          : step.min
            ? `${shortMode} · ${formatMinutes(weightMin)}`
            : shortMode;
    const dash = step.kind === 'walk' ? '2 5' : step.kind === 'taxi' ? '8 4' : step.kind === 'plane' ? '8 6' : step.kind === 'ship' ? '6 5' : undefined;

    out.push({
      idx,
      step,
      pts,
      stopMarkers,
      stopProgressFracs,
      fullRoutePts,
      fullRouteStops,
      color,
      dash,
      label,
      weightMin,
      simSec,
      frac0: totalWeight,
      frac1: totalWeight + weightMin,
      simFrac0: totalSim,
      simFrac1: totalSim + simSec,
    });
    totalWeight += weightMin;
    totalSim += simSec;
  });

  const denom = totalWeight || 1;
  const simDenom = totalSim || 1;
  for (const item of out) {
    item.frac0 /= denom;
    item.frac1 /= denom;
    item.simFrac0 /= simDenom;
    item.simFrac1 /= simDenom;
  }
  return out;
}

export function interpolateLatLngs(pts: Array<{ lat: number; lng: number }>, frac: number): { lat: number; lng: number } {
  if (!pts.length) return { lat: 0, lng: 0 };
  if (pts.length === 1) return pts[0];
  const cum = [0];
  for (let i = 1; i < pts.length; i++) {
    cum.push(cum[i - 1] + Math.hypot(pts[i].lat - pts[i - 1].lat, pts[i].lng - pts[i - 1].lng));
  }
  const total = cum[cum.length - 1];
  if (!total) return pts[0];
  const target = Math.max(0, Math.min(1, frac)) * total;
  let i = 1;
  while (i < cum.length - 1 && cum[i] < target) i++;
  const seg = cum[i] - cum[i - 1];
  const t = seg > 0 ? (target - cum[i - 1]) / seg : 0;
  return {
    lat: pts[i - 1].lat + (pts[i].lat - pts[i - 1].lat) * t,
    lng: pts[i - 1].lng + (pts[i].lng - pts[i - 1].lng) * t,
  };
}

function buildOverlayForStep(
  source: 'sim' | 'gps',
  stepPart: FocusedStepPart,
  stepFrac: number,
  pt: { lat: number; lng: number },
): LiveTransitOverlay {
  const kind = stepPart.step.kind;
  const findPassing = () => {
    const markers = stepPart.stopMarkers ?? [];
    const fracs = stepPart.stopProgressFracs ?? [];
    if (markers.length < 2 || fracs.length !== markers.length) return { passingStopIdx: -1, currentStopName: '' };
    let bestIdx = 0;
    let bestDiff = Infinity;
    for (let i = 0; i < fracs.length; i++) {
      const d = Math.abs(fracs[i] - stepFrac);
      if (d < bestDiff) {
        bestDiff = d;
        bestIdx = i;
      }
    }
    const passingStopIdx = bestDiff <= 0.14 ? bestIdx : -1;
    const nameIdx = passingStopIdx >= 0 ? passingStopIdx : Math.min(markers.length - 1, Math.max(0, fracs.findIndex((f) => f >= stepFrac - 0.01)));
    const currentStopName = (markers[nameIdx]?.name || '').replace(/\(\d+\)$/, '').trim();
    return { passingStopIdx, currentStopName };
  };
  // 걷기는 확장이 없습니다 (표준: 지도 확대 + 보행 애니메이션만)
  if (kind === 'walk') {
    return {
      source,
      stepPart,
      stepFrac,
      pt,
      enhanced: null,
      hideRoads: false,
      activeSubwayLineId: null,
      activeSubwayLineIds: [],
      activeSubwayRegion: null,
      isTransferStop: false,
      passingStopIdx: -1,
      currentStopName: '',
      liveLabel: '',
    };
  }
  // 지하철 환승 스탑: 환승역에서 정차/강조 + 전체 노선도 유지
  if (kind === 'transfer') {
    const region =
      stepPart.step.region ||
      (stepPart.step.toLineId?.includes('-') ? stepPart.step.toLineId.split('-')[0] : '') ||
      (stepPart.step.fromLineId?.includes('-') ? stepPart.step.fromLineId.split('-')[0] : '');
    const ids = [stepPart.step.fromLineId, stepPart.step.toLineId].filter((x): x is string => Boolean(x));
    const xLabel =
      stepPart.step.fromLineName && stepPart.step.toLineName
        ? `환승 · ${stepPart.step.destName || '환승역'} (${stepPart.step.fromLineName} → ${stepPart.step.toLineName})`
        : `환승 · ${stepPart.step.destName || '환승역'}`;
    return {
      source,
      stepPart,
      stepFrac,
      pt,
      enhanced: 'subway',
      hideRoads: true,
      activeSubwayLineId: stepPart.step.toLineId ?? stepPart.step.fromLineId ?? null,
      activeSubwayLineIds: ids,
      activeSubwayRegion: region || null,
      isTransferStop: true,
      passingStopIdx: -1,
      currentStopName: stepPart.step.destName || '',
      liveLabel: xLabel,
    };
  }
  const remMin = Math.max(1, Math.ceil(stepPart.weightMin * Math.max(0.01, 1 - stepFrac)));
  const shortMode = shortTransport(stepPart.step.transport);
  if (kind === 'bus') {
    const totalStops = stepPart.step.stopsCount || 0;
    const remStops = totalStops ? Math.max(1, Math.ceil(totalStops * Math.max(0.01, 1 - stepFrac))) : 0;
    const { passingStopIdx, currentStopName } = findPassing();
    const stopTag = currentStopName ? ` · ${currentStopName}` : '';
    return {
      source,
      stepPart,
      stepFrac,
      pt,
      enhanced: 'bus',
      hideRoads: false,
      activeSubwayLineId: null,
      activeSubwayLineIds: [],
      activeSubwayRegion: null,
      isTransferStop: false,
      passingStopIdx,
      currentStopName,
      liveLabel: remStops ? `${shortMode}${stopTag} · ${remStops}정거장 · ${formatMinutes(remMin)}` : `${shortMode}${stopTag} · ${formatMinutes(remMin)}`,
    };
  }
  if (kind === 'subway') {
    const totalStops = stepPart.step.stopsCount || Math.max(1, (stepPart.stopMarkers ?? stepPart.pts).length - 1);
    const remStops = Math.max(1, Math.ceil(totalStops * Math.max(0.01, 1 - stepFrac)));
    const { passingStopIdx, currentStopName } = findPassing();
    const stopTag = currentStopName ? ` · ${currentStopName}` : '';
    const region = stepPart.step.region || (stepPart.step.lineId?.includes('-') ? stepPart.step.lineId.split('-')[0] : '');
    return {
      source,
      stepPart,
      stepFrac,
      pt,
      enhanced: 'subway',
      hideRoads: true,
      activeSubwayLineId: stepPart.step.lineId ?? null,
      activeSubwayLineIds: stepPart.step.lineId ? [stepPart.step.lineId] : [],
      activeSubwayRegion: region || null,
      isTransferStop: false,
      passingStopIdx,
      currentStopName,
      liveLabel: `${shortMode}${stopTag} · ${remStops}정거장 · ${formatMinutes(remMin)}`,
    };
  }
  return {
    source,
    stepPart,
    stepFrac,
    pt,
    enhanced: 'other',
    hideRoads: false,
    activeSubwayLineId: null,
    activeSubwayLineIds: [],
    activeSubwayRegion: null,
    isTransferStop: false,
    passingStopIdx: -1,
    currentStopName: '',
    liveLabel: `${shortMode} · ${formatMinutes(remMin)}`,
  };
}

/** 위치 추적: 이미 맞춘 구간 · 자리의 표시 */
export const overlayAt = (part: FocusedStepPart, frac: number, pt: { lat: number; lng: number }) => buildOverlayForStep('gps', part, frac, pt);

/** 환승 · 구간 경계 정확 진입용 진행률(0~1) */
export function checkpointFracForStep(parts: FocusedStepPart[], idx: number): number {
  const clamped = Math.max(0, Math.min(parts.length - 1, idx));
  const fp = parts[clamped];
  if (!fp) return 0;
  const EPS = 0.0005;
  return clamped === 0 ? EPS : Math.min(0.999, fp.simFrac0 + EPS);
}

export function prevStepIndexForFocus(parts: FocusedStepPart[], live: LiveTransitOverlay | null): number {
  if (!parts.length || !live) return 0;
  if (live.stepFrac > 0.20) return live.stepPart.idx;
  return Math.max(0, live.stepPart.idx - 1);
}

export function nextStepIndexForFocus(parts: FocusedStepPart[], live: LiveTransitOverlay | null): number {
  if (!parts.length) return 0;
  if (!live) return 0;
  return Math.min(parts.length - 1, live.stepPart.idx + 1);
}

export function resolveLiveTransitFromProgress(parts: FocusedStepPart[], frac: number): LiveTransitOverlay | null {
  if (!parts.length) return null;
  const p = Math.max(0, Math.min(1, frac));
  let idx = parts.findIndex((s) => p <= s.simFrac1 + 1e-6);
  if (idx < 0) idx = parts.length - 1;
  const part = parts[idx];
  const span = Math.max(1e-6, part.simFrac1 - part.simFrac0);
  const stepFrac = Math.max(0, Math.min(1, (p - part.simFrac0) / span));
  const pt = interpolateLatLngs(part.pts, stepFrac);
  return buildOverlayForStep('sim', part, stepFrac, pt);
}

/** Common GUI 이동 수단별 통일 선형 아이콘 ID (map-titlebar-play-hud-and-mode-mover 표준) */
export type MoverIconId = 'i-steps' | 'i-bike' | 'i-bus' | 'i-train' | 'i-plane' | 'i-car' | 'i-ship';

export function moverIconFor(kind?: TransitStep['kind'], move?: Move | null, fallbackText?: string): MoverIconId {
  if (kind === 'walk') return 'i-steps';
  if (kind === 'plane') return 'i-plane';
  if (kind === 'ship') return 'i-ship';
  if (kind === 'train' || kind === 'subway' || kind === 'transfer') return 'i-train';
  if (kind === 'bus') return 'i-bus';
  if (kind === 'car' || kind === 'taxi') return 'i-car';
  const txt = `${move?.by ?? ''} ${move?.info?.serviceKind ?? ''} ${move?.info?.lineName ?? ''} ${fallbackText ?? ''}`;
  if (/자전거|따릉이|bike|cycle/i.test(txt)) return 'i-bike';
  if (/도보|걷기|산책|walk/i.test(txt)) return 'i-steps';
  if (/배|페리|여객선|유람선|도선|크루즈|선박|보트|요트|ferry|ship|boat|cruise/i.test(txt)) return 'i-ship';
  if (move?.mode === 'plane' || /비행기|항공|공항|flight|air/i.test(txt)) return 'i-plane';
  if (move?.mode === 'train' || /KTX|SRT|ITX|무궁화|기차|열차|지하철|호선|전철|신칸센|철도|train|subway/i.test(txt)) return 'i-train';
  if (move?.mode === 'bus' || /버스|bus/i.test(txt)) return 'i-bus';
  if (move?.mode === 'car' || /자차|승용차|택시|렌터카|자동차|드라이브|car|taxi/i.test(txt)) return 'i-car';
  return 'i-steps';
}

export function resolveLiveTransitFromGps(
  parts: FocusedStepPart[],
  gps: { lat: number; lng: number },
  maxKm = 2.2,
): LiveTransitOverlay | null {
  if (!parts.length) return null;
  let best: { distKm: number; part: FocusedStepPart; frac: number } | null = null;
  for (const part of parts) {
    const pts = part.pts;
    if (pts.length < 2) continue;
    const limitKm = part.step.kind === 'walk' ? 0.28 : part.step.kind === 'bus' ? 0.8 : maxKm;
    const cum = [0];
    for (let i = 1; i < pts.length; i++) {
      cum.push(cum[i - 1] + Math.hypot(pts[i].lat - pts[i - 1].lat, pts[i].lng - pts[i - 1].lng));
    }
    const total = cum[cum.length - 1] || 1;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1];
      const b = pts[i];
      const dLat = b.lat - a.lat;
      const dLng = b.lng - a.lng;
      const len2 = dLat * dLat + dLng * dLng;
      const t = len2 > 1e-12 ? Math.max(0, Math.min(1, ((gps.lat - a.lat) * dLat + (gps.lng - a.lng) * dLng) / len2)) : 0;
      const projLat = a.lat + dLat * t;
      const projLng = a.lng + dLng * t;
      const dKm = distanceKm([gps.lat, gps.lng], [projLat, projLng]);
      if (dKm <= limitKm && (!best || dKm < best.distKm)) {
        const along = cum[i - 1] + Math.sqrt(len2) * t;
        best = { distKm: dKm, part, frac: Math.max(0, Math.min(1, along / total)) };
      }
    }
  }
  if (!best) return null;
  return buildOverlayForStep('gps', best.part, best.frac, gps);
}
