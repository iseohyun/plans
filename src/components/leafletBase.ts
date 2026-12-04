import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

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
  const map = L.map(el, { worldCopyJump: true, fadeAnimation: false }).setView(center, zoom);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    keepBuffer: 4,
    updateWhenZooming: false,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> 기여자',
  }).addTo(map);
  return map;
}

/** 지도 위 안내 글. 사용자가 적은 글자를 HTML로 해석하지 않도록 글자 노드로 만든다. */
export function textTooltip(text: string) {
  const el = document.createElement('span');
  el.textContent = text;
  return el;
}

/** 지도 상자의 크기가 바뀌면(사이드바 여닫기 등) 지도에 다시 재라고 알린다. */
export function watchSize(map: L.Map, el: HTMLElement) {
  const ro = new ResizeObserver(() => map.invalidateSize());
  ro.observe(el);
  return () => ro.disconnect();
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
