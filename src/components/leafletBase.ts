import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { asksToMove, type LockedGesture } from './mapLock';

/** 남한 전체가 들어오는 처음 위치(Common GUI 지도 규칙) */
export const KOREA_CENTER: L.LatLngTuple = [36.35, 127.85];

/**
 * OpenStreetMap 바탕 지도. 출처 표시는 지도 오른쪽 아래에 늘 남는다.
 * 지도가 옮겨 가는 동안 빈칸이 덜 생기게:
 * - fadeAnimation: false  조각이 0.2초 동안 서서히 나타나지 않고 바로 보인다(캐시에 있는 조각은 곧바로 채워짐)
 * - keepBuffer: 4         화면 밖 조각을 4줄까지 남겨 두어 되돌아올 때 다시 그리지 않는다(기본 2)
 * - updateWhenZooming: false  날아가는 도중 확대 단계마다 조각을 받지 않고 도착한 단계의 것만 받는다
 *   (도중에는 이미 그린 조각을 늘리고 줄여 보여 준다. OSM 서버에 보내는 요청도 줄어든다)
 */
export function createBaseMap(el: HTMLElement, center: L.LatLngTuple = KOREA_CENTER, zoom = 7) {
  // zoomSnap: 0 — 행정구역도(SVG) ↔ 거리 지도 전환 시 소수 배율까지 오차 없이 일치(Common GUI map-layer-view-sync)
  // 지도 출처 · 라이선스는 정보 서랍 › 사용된 오픈소스 페이지에 모아 노출(Common GUI map-display-standard)
  const map = L.map(el, {
    worldCopyJump: true,
    fadeAnimation: false,
    zoomControl: false,
    attributionControl: false,
    zoomSnap: 0,
    zoomDelta: 0.5,
  }).setView(center, zoom);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    keepBuffer: 4,
    updateWhenZooming: false,
  }).addTo(map);
  return map;
}

/** 지도 위 안내 글. 사용자가 적은 글자를 HTML로 해석하지 않도록 글자 노드로 만든다. */
export function textTooltip(text: string) {
  const el = document.createElement('span');
  el.textContent = text;
  return el;
}

/**
 * 지도 상자의 크기가 바뀌면(사이드바 여닫기 · 크게 보기 등) 지도에 다시 재라고 알린다.
 * fit을 주면, 바뀌기 전에 「전체 보기」 자리였던 지도는 새 크기에서도 전체가 들어오게 다시 맞춘다
 * (크게 보기로 상자만 커지고 배율은 그대로라 빈 땅만 더 보이던 문제). 사용자가 옮겨 둔 지도는 그대로 둔다.
 */
export function watchSize(map: L.Map, el: HTMLElement, fit?: { at: () => boolean; refit: () => void }) {
  const ro = new ResizeObserver(() => {
    // getSize()는 invalidateSize 전까지 예전 크기라, 예전 크기로 「전체 보기」 자리였는지 본다
    const wasFit = !!fit?.at();
    map.invalidateSize({ animate: false });
    if (wasFit) fit?.refit();
  });
  ro.observe(el);
  return () => ro.disconnect();
}

/**
 * 고정된 거리 지도(끌기 · 확대가 꺼진 Leaflet)에서 손짓을 본다. 규칙은 mapLock.ts.
 * - 옆으로 밀기(손가락) · 끌기(마우스) · 옆으로 굴리기(휠) → 'pan'(켤지 묻는다)
 * - 두 손가락 · Ctrl+휠(터치패드 모으기) · 두 번 누르기 → 'zoom'(저절로 푼다). Ctrl+휠 · 두 번 누르기는 그 한 단계 확대 · 축소도 바로 한다
 * 고정된 동안 상자에 lockedClass(touch-action: pan-y)를 붙여 손가락으로 세로로 쓸면 화면이 굴러가게 둔다. 돌려주는 함수로 뗀다.
 */
export function watchLockedGestures(map: L.Map, el: HTMLElement, lockedClass: string, on: (g: LockedGesture) => void) {
  const ptrs = new Map<number, { sx: number; sy: number; mouse: boolean; asked: boolean }>();
  let zoomed = false;
  const zoomTo = (e: MouseEvent, step: number) => {
    if (zoomed) return;
    zoomed = true;
    on('zoom');
    map.setZoomAround(map.mouseEventToContainerPoint(e), map.getZoom() + step);
  };
  const down = (e: PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    // 첫 손가락(또는 마우스)이면 새 손짓: 지도 밖에서 떼어 남은 것을 버린다
    if (e.isPrimary) ptrs.clear();
    ptrs.set(e.pointerId, { sx: e.clientX, sy: e.clientY, mouse: e.pointerType === 'mouse', asked: false });
    if (ptrs.size >= 2 && !zoomed) {
      zoomed = true;
      on('zoom');
    }
  };
  const move = (e: PointerEvent) => {
    const p = ptrs.get(e.pointerId);
    if (!p || p.asked || ptrs.size > 1) return;
    if (asksToMove(e.clientX - p.sx, e.clientY - p.sy, p.mouse)) {
      p.asked = true;
      on('pan');
    }
  };
  const up = (e: PointerEvent) => {
    ptrs.delete(e.pointerId);
  };
  const wheel = (e: WheelEvent) => {
    if (e.ctrlKey) {
      // 화면(브라우저) 확대가 아니라 지도를 확대하려는 것: 고정을 풀고 한 단계 확대 · 축소
      e.preventDefault();
      zoomTo(e, e.deltaY < 0 ? 1 : -1);
    } else if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) on('pan');
  };
  const dbl = (e: MouseEvent) => zoomTo(e, e.shiftKey ? -1 : 1);
  el.classList.add(lockedClass);
  el.addEventListener('pointerdown', down);
  el.addEventListener('pointermove', move);
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
  el.addEventListener('wheel', wheel, { passive: false });
  el.addEventListener('dblclick', dbl);
  return () => {
    el.classList.remove(lockedClass);
    el.removeEventListener('pointerdown', down);
    el.removeEventListener('pointermove', move);
    el.removeEventListener('pointerup', up);
    el.removeEventListener('pointercancel', up);
    el.removeEventListener('wheel', wheel);
    el.removeEventListener('dblclick', dbl);
  };
}

/**
 * 지금 보기가 「전체 보기」 자리(점들이 다 들어오게 fitBounds로 맞춘 곳, 점이 없으면 empty)와 다른지.
 * 리모컨의 전체 보기 단추는 지도가 옮겨졌을 때만 보인다. fitBounds와 같은 셈(가장자리 padding px, maxZoom)으로 그 자리를 구해 견준다.
 */
export function awayFromFit(map: L.Map, pts: L.LatLngTuple[], padding: number, maxZoom: number, empty: { center: L.LatLngTuple; zoom: number }) {
  let center = L.latLng(empty.center);
  let zoom = empty.zoom;
  if (pts.length) {
    const b = L.latLngBounds(pts);
    zoom = Math.min(maxZoom, map.getBoundsZoom(b, false, L.point(padding * 2, padding * 2)));
    center = map.unproject(map.project(b.getSouthWest(), zoom).add(map.project(b.getNorthEast(), zoom)).divideBy(2), zoom);
  }
  if (Math.abs(map.getZoom() - zoom) > 0.01) return true;
  return map.latLngToContainerPoint(center).distanceTo(map.getSize().divideBy(2)) > 4;
}

/**
 * 지도를 치운다. 확대 · 이동 애니메이션 중에 치우면 Leaflet 1.9가 걸어 둔 0.25초 타이머가 뒤늦게 돌아
 * 「_leaflet_pos」 오류를 낸다(remove가 그 타이머를 지우지 않음). 애니메이션을 멈추고 그 처리를 비운 뒤 치운다.
 */
export function disposeMap(map: L.Map) {
  map.stop();
  (map as unknown as { _onZoomTransitionEnd: () => void })._onZoomTransitionEnd = () => {};
  map.remove();
}
