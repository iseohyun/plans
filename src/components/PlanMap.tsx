import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { awayFromFit, createBaseMap, disposeMap, textTooltip, watchLockedGestures, watchSize } from './leafletBase';
import { useMapLock, type LockedGesture } from './mapLock';
import { LockButton, LockToast, refocusRemote } from './MapLockParts';
import { hasPoint, type ActualTrack, type ActualVisit, type PlanEntry } from '../types/plan';
import { trackPoints } from '../services/actual';
import { entryTitle, inFocus, stopInFocus, stopsOf, type Focus, type Stop } from './planFocus';
import { alongPath, easeInOut, moveDuration } from './RegionMap';
import { dayFramePoints } from './playFrame';
import styles from './MapMarks.module.css';
import remote from './RegionMap.module.css';

export interface LatLng {
  lat: number;
  lng: number;
}

interface Props {
  /**
   * 지도 고정(리모컨의 자물쇠). 고정이면 끌기 · 휠 · 두 손가락 확대를 받지 않고 화면이 굴러간다(규칙은 mapLock.ts).
   * 주지 않으면 이 지도가 따로 정한다(터치 기기는 고정, 마우스면 풀림)
   */
  locked?: boolean;
  onLockedChange?: (locked: boolean) => void;
  /** 지도 리모컨 맨 아래(지도 바꾸기 · 크게 보기)에 더할 단추 */
  remoteBottom?: React.ReactNode;
  /** 날짜 · 시간 순으로 정렬된 일정. 번호는 이 순서 */
  entries: PlanEntry[];
  /** 지금 고르는 위치 */
  pick: LatLng | null;
  /** 값이 바뀔 때마다 지도를 pick으로 옮긴다(검색 결과를 골랐을 때, 일정을 고치기 시작할 때) */
  focusKey: number;
  /** 있으면 지도를 눌러 위치를 고른다(일정 상자가 열려 있을 때만 준다) */
  onPick?: (p: LatLng) => void;
  /** 진하게 보일 일정 · 날짜. 나머지 일정과 경로는 흐리게 */
  focus: Focus;
  /** 고른 일정 · 날짜. 바뀌면 그 자리가 보이게 옮긴다 */
  selected: Focus;
  onHover: (f: Focus) => void;
  onSelect: (f: Focus) => void;
  /** 크게 보기: 감싼 상자(화면 가득)를 다 채운다 */
  large?: boolean;
  /** 감싼 상자를 꽉 채운다(재생 화면) */
  /** 재생 중인 약속(첫 일정 id). 지난 약속 · 지나온 경로는 옅은 붉은색, 지금 약속과 거기로 온 경로는 진한 붉은색 */
  playId?: string | null;
  /** 실제 보기: 줄인 경로(하루마다 선)와 머문 곳(작은 고리). 계획 번호 아래에 그린다 */
  actual?: ActualTrack | null;
  actualStops?: ActualStop[];
  /** 앞뒤 약속이 모두 실제와 맞은 구간은 실제로 지나간 길로(키 「앞 약속 id>뒤 약속 id」). 실제 보기에서는 재생 점만 이 길로 */
  legs?: Map<string, LatLng[]>;
  /** 그 밖의 구간은 찾아 둔 큰길을 따라(키는 legs와 같은 꼴, 양 끝 약속 자리는 뺀 점들) */
  roads?: Map<string, LatLng[]>;
  /** 약속 사이 계획 경로 선을 그릴지(실제 보기에서는 실제 동선이 경로라 뺀다) */
  routeLines?: boolean;
}

/** 실제 보기 지도의 머문 곳 고리 하나 */
export interface ActualStop {
  v: ActualVisit;
  /** 이름(없으면 빈 글) */
  label: string;
  /** 무엇인지(계획에 없던 곳 · 바뀐 일정) */
  note: string;
}

const numberIcon = (n: number) =>
  L.divIcon({ className: styles.num, html: `<span>${n}</span>`, iconSize: [24, 24], iconAnchor: [12, 12] });
const pickIcon = L.divIcon({ className: styles.pick, html: '<span></span>', iconSize: [22, 22], iconAnchor: [11, 11] });

/** 번호는 약속(이어진 일정은 앞 일정과 한 약속) 단위. 경로 b의 차례 = 위치 있는 약속 중 b의 차례 */
type Drawn = { markers: { s: Stop; m: L.Marker; k: number }[]; segs: { a: Stop; b: Stop; pts: L.LatLngTuple[]; line: L.Polyline | null; k: number }[] };

/** 전체 보기(위치 있는 일정이 모두 들어오게)의 가장자리(px) · 가장 큰 배율, 위치가 하나도 없을 때의 자리 */
const FIT_PAD = 30;
const FIT_MAX = 15;
const EMPTY_VIEW = { center: [36.5, 127.8] as L.LatLngTuple, zoom: 7 };

/** 재생에서 그날 경로로 지도를 옮기는 시간(초) · 가장자리(px) · 가장 큰 배율. 다 옮긴 뒤 점이 움직인다 */
const PLAY_FLY_S = 0.8;
const PLAY_PAD = 40;
const PLAY_MAX_ZOOM = 15;

/** 플랜 한 개의 지도: 일정 번호와 이동 경로, 그리고 일정의 위치를 고르는 핀. */
export function PlanMap({ entries, pick, focusKey, onPick, focus, selected, onHover, onSelect, large, playId, locked, onLockedChange, remoteBottom, actual, actualStops, legs, roads, routeLines = true }: Props) {
  const lock = useMapLock(locked, onLockedChange);
  /** 고정이 풀려 있어 끌기 · 휠 · 두 손가락 확대를 받는지 */
  const interactive = !lock.locked;
  /** 고정된 지도의 손짓을 알린다(한 번 붙인 처리기라 늘 최신 것을 부르게) */
  const lockGestureRef = useRef<(g: LockedGesture) => void>(lock.onGesture);
  lockGestureRef.current = lock.onGesture;
  /** 지도가 전체 보기 자리에서 옮겨졌는지(전체 보기 단추는 그때만 보인다) */
  const [moved, setMoved] = useState(false);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const actualRef = useRef<L.LayerGroup | null>(null);
  const pickRef = useRef<L.Marker | null>(null);
  const drawnRef = useRef<Drawn>({ markers: [], segs: [] });
  const prevPlayRef = useRef<string | null>(null);
  const cb = useRef({ onPick, onHover, onSelect });
  cb.current = { onPick, onHover, onSelect };
  const entriesRef = useRef(entries);
  entriesRef.current = entries;

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const map = createBaseMap(el);
    // 확대 · 축소는 아래 리모컨에서(Leaflet 기본 단추는 뺀다)
    map.zoomControl?.remove();
    // 실제 동선을 먼저 얹어 계획 번호 · 경로가 그 위에 오게
    actualRef.current = L.layerGroup().addTo(map);
    layerRef.current = L.layerGroup().addTo(map);
    map.on('click', (e: L.LeafletMouseEvent) => cb.current.onPick?.({ lat: e.latlng.lat, lng: e.latlng.lng }));
    mapRef.current = map;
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
      unwatch();
      disposeMap(map);
      mapRef.current = null;
      layerRef.current = null;
      actualRef.current = null;
      pickRef.current = null;
    };
  }, []);

  // 크게 보기 · 위치 고르기 표시는 classList로만 바꾼다. className을 React가 다시 쓰면 Leaflet이 붙인
  // leaflet-container 등이 지워져 지도 조각이 상자 밖으로 넘친다
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    el.classList.toggle(styles.boxLarge, !!large);
    el.classList.toggle(styles.picking, !!onPick);
  }, [large, onPick]);

  // 일정 번호와 이동 경로. 강조는 아래에서 클래스만 바꾼다(다시 만들면 올려 둔 마우스가 떨어져 깜빡인다).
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
      // 앞뒤가 실제와 맞은 구간은 실제로 지나간 길을, 아니면 찾아 둔 큰길을 따라.
      // 실제 보기에서는 선을 그리지 않고(실제 동선 점선이 경로) 재생 점만 이 길로 간다
      const key = `${a.root.id}>${b.root.id}`;
      const via = legs?.get(key) ?? roads?.get(key) ?? [];
      const pts: L.LatLngTuple[] = [[a.root.lat!, a.root.lng!], ...via.map((p) => [p.lat, p.lng] as L.LatLngTuple), [b.root.lat!, b.root.lng!]];
      const line = routeLines ? L.polyline(pts, { className: styles.route, weight: 3, opacity: 1, interactive: false }).addTo(layer) : null;
      drawn.segs.push({ a, b, pts, line, k: i + 1 });
    });
    placed.forEach(({ s, n }, k) => {
      const e = s.root;
      const when = s.members.map((m) => `${m.date}${m.time ? ` ${m.time}` : ''}`).join(', ');
      const m = L.marker([e.lat!, e.lng!], { icon: numberIcon(n), keyboard: false })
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
  }, [entries, legs, roads, routeLines]);

  // 실제 동선: 하루마다 점선 경로(30분 넘게 끊긴 곳에서는 선을 끊는다)와 계획에 없던 머문 곳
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

  // 강조: 진하게 할 일정 · 경로에만 on 클래스. 재생 중이면 지난 것(played) · 지금 것(now)을 붉게.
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

  // 재생: 고른 약속이 든 날의 이동 경로가 다 들어오게 지도를 옮기고(같은 날이면 그대로), 다 옮긴 뒤
  // 바로 앞 약속에서 왔으면 그 길(실제로 지나간 길 → 큰길 → 곧은 선 차례)을 따라 점이 움직인다. 실제 보기에서도 같다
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
      if (zoom === map.getZoom() && off < 8) move();
      else if (still) map.fitBounds(bounds, { padding: [PLAY_PAD, PLAY_PAD], maxZoom: PLAY_MAX_ZOOM, animate: false });
      else {
        // 다 옮기면(moveend) 점을 움직인다. 옮기다 끊겨 moveend가 오지 않아도 잠시 뒤 움직인다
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

  // 지도 고정: 풀려 있을 때만 끌기 · 휠 · 두 손가락 확대 · 두 번 눌러 확대.
  // 고정된 동안은 손짓을 보고 켤지 묻거나(옆으로 밀기 · 끌기) 저절로 푼다(확대 · 축소)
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
    return watchLockedGestures(map, el, remote.lockedBox, (g) => lockGestureRef.current(g));
  }, [interactive]);

  /** 전체 보기: 위치 있는 일정이 모두 들어오게(없으면 처음 자리) */
  const fitAll = () => {
    const map = mapRef.current;
    if (!map) return;
    const pts = entriesRef.current.filter(hasPoint).map((e) => [e.lat!, e.lng!] as L.LatLngTuple);
    if (pts.length) map.flyToBounds(L.latLngBounds(pts), { padding: [FIT_PAD, FIT_PAD], maxZoom: FIT_MAX, duration: 0.5 });
    else map.setView(EMPTY_VIEW.center, EMPTY_VIEW.zoom);
  };

  // 처음 그릴 때 · 위치 있는 일정이 늘거나 줄 때만 전체가 들어오게 맞춘다.
  // 일정 하나를 고쳐 위치만 옮겼을 때는 전체로 물러나지 않고 그 자리로 간다(고친 뒤 지도가 전체로 바뀌던 문제).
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
    const toLL = (v: string) => v.split(',').map(Number) as L.LatLngTuple;
    const sameIds = !!prev && prev.size === now.size && [...now.keys()].every((id) => prev.has(id));
    if (sameIds) {
      const moved = [...now].filter(([id, v]) => prev!.get(id) !== v);
      if (moved.length === 1) map.flyTo(toLL(moved[0][1]), Math.max(map.getZoom(), 14), { duration: 0.5 });
      return;
    }
    map.fitBounds(L.latLngBounds([...now.values()].map(toLL)), { padding: [FIT_PAD, FIT_PAD], maxZoom: FIT_MAX });
  }, [pointsKey]);

  // 전체 보기 단추는 지도가 그 자리(fitAll)에서 옮겨졌을 때만 보인다(손으로 · ◀ ▶ · 일정 고르기 모두)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const check = () => setMoved(awayFromFit(map, entriesRef.current.filter(hasPoint).map((e) => [e.lat!, e.lng!] as L.LatLngTuple), FIT_PAD, FIT_MAX, EMPTY_VIEW));
    // 끌면 바로(관성으로 멈출 때까지 기다리지 않고) 단추를 보인다
    const dragged = () => setMoved(true);
    map.on('moveend resize', check);
    map.on('dragstart', dragged);
    check();
    return () => {
      map.off('moveend resize', check);
      map.off('dragstart', dragged);
    };
  }, [pointsKey]);

  // 타임라인에서 일정 · 날짜를 고르면 그 자리가 보이게 옮긴다.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !selected) return;
    // ◀ ▶ 로 고른 약속이면 재생 쪽이 그날 이동 경로에 맞춰 옮긴다
    if (playId && selected.kind === 'entry' && selected.id === playId) return;
    const pts = entriesRef.current.filter((e) => hasPoint(e) && inFocus(e, selected)).map((e) => [e.lat!, e.lng!] as L.LatLngTuple);
    if (pts.length === 1) {
      // 확대 단계가 바뀌면 그 단계의 지도 조각을 새로 그려야 해서 빈칸이 생긴다. 그래서 지금 단계 그대로이고
      // 가까운 곳(지금 화면을 사방 반 폭씩 넓힌 범위 안)이면 옆으로 밀기만 하고, 먼 곳만 날아간다.
      // 재생 중에는 옮겨 가는 길이 보이게 천천히.
      const target = L.latLng(pts[0]);
      const zoom = Math.max(map.getZoom(), 13);
      if (zoom === map.getZoom() && map.getBounds().pad(0.5).contains(target)) {
        map.panTo(target, { animate: true, duration: playId ? 0.9 : 0.4 });
      } else {
        map.flyTo(target, zoom, { duration: playId ? 1.2 : 0.5 });
      }
    }
    else if (pts.length > 1) map.flyToBounds(L.latLngBounds(pts), { padding: [40, 40], maxZoom: 14, duration: 0.5 });
  }, [selected]);

  // 고르는 위치의 핀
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

  // 검색 결과를 고르면 핀이 잘 보이게 확대해서 옮긴다.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focusKey || !pick) return;
    map.flyTo([pick.lat, pick.lng], Math.max(map.getZoom(), 16), { duration: 0.6 });
  }, [focusKey]);

  return (
    <div className={remote.mapWrap}>
      <div
        ref={boxRef}
        className={styles.box}
        role="application"
        aria-label={onPick ? '플랜 지도. 누르면 그 자리를 위치로 고릅니다.' : '플랜 지도'}
      />
      {/* 지도 리모컨: 지도 고정 · 전체 보기(옮겨졌을 때만) (+ 지도 바꾸기 · 크게 보기) */}
      <div className={remote.controls}>
        <LockButton locked={lock.locked} onToggle={lock.toggle} />
        {moved && (
          <button
            className={remote.ctl}
            title="전체 보기"
            aria-label="전체 보기"
            onClick={(e) => {
              fitAll();
              refocusRemote(e);
            }}
          >
            <svg className="ico" aria-hidden="true"><use href="/icons.svg#i-reset" /></svg>
          </button>
        )}
        {remoteBottom}
      </div>
      <LockToast toast={lock.toast} onUnlock={lock.unlock} />
    </div>
  );
}
