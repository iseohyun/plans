/**
 * 위치를 지도 앱으로 연다. 어느 앱으로 열지는 설정(헤더 톱니 → 지도 앱)에서 고른다.
 * 갤럭시(안드로이드)를 먼저 본다: 네이버 지도는 intent 주소(앱이 없으면 플레이 스토어),
 * 카카오맵 · 구글 지도는 웹 주소(앱이 있으면 앱이, 없으면 웹이 열린다).
 * 해외 위치는 고른 앱과 상관없이 구글 지도로 연다(네이버 · 카카오는 해외 지도 · 검색이 거의 없다).
 */
import { inSouthKorea } from './geo';
import { loadSettings, type MapApp } from './settings';

export interface MapTarget {
  name: string;
  lat?: number;
  lng?: number;
  /** 좌표가 없을 때 찾을 말(주소 또는 상호) */
  address?: string;
  /** 이름으로 찾지 말고 좌표 자리를 연다(이름이 없거나 사람이 붙인 이름일 때) */
  byPoint?: boolean;
  /** 해외 위치인지. 비우면 좌표로 정하고, 좌표도 없으면 국내로 본다 */
  overseas?: boolean;
}

/** 해외 위치인지: 적어 준 값 → 좌표(남한 영역 밖) → 모르면 국내 */
export function isOverseasTarget(t: MapTarget) {
  if (t.overseas !== undefined) return t.overseas;
  if (typeof t.lat === 'number' && typeof t.lng === 'number') return !inSouthKorea(t.lat, t.lng);
  return false;
}

/** 실제로 열 앱: 해외 위치는 네이버 · 카카오를 골랐어도 구글 지도(애플 · 구글 지도는 해외도 그대로) */
export const appFor = (app: MapApp, t: MapTarget): MapApp =>
  app !== 'google' && app !== 'apple' && isOverseasTarget(t) ? 'google' : app;

const APP_NAME = 'com.iseohyun.plans';
const enc = encodeURIComponent;

export function mapUrl(app: MapApp, t: MapTarget, android = /Android/i.test(navigator.userAgent)): string {
  const hasPt = typeof t.lat === 'number' && typeof t.lng === 'number';
  const query = (t.address || t.name).trim();
  switch (app) {
    case 'kakao':
      return hasPt
        ? `https://map.kakao.com/link/map/${enc(t.name || '위치')},${t.lat},${t.lng}`
        : `https://map.kakao.com/link/search/${enc(query)}`;
    case 'google':
      return `https://www.google.com/maps/search/?api=1&query=${hasPt ? `${t.lat},${t.lng}` : enc(query)}`;
    case 'apple':
      return hasPt
        ? `https://maps.apple.com/?ll=${t.lat},${t.lng}&q=${enc(t.name || '위치')}`
        : `https://maps.apple.com/?q=${enc(query)}`;
    case 'naver':
    default:
      if (android) {
        const path = hasPt
          ? `place?lat=${t.lat}&lng=${t.lng}&name=${enc(t.name || '위치')}`
          : `search?query=${enc(query)}`;
        return `intent://${path}&appname=${APP_NAME}#Intent;scheme=nmap;package=com.nhn.android.nmap;end`;
      }
      // 컴퓨터 · 아이폰: 이름 없는 자리(실제 머문 곳 등)는 그 좌표를 가운데로, 아니면 네이버 지도 웹에서 찾기
      if (hasPt && t.byPoint) return `https://map.naver.com/p?c=${t.lng},${t.lat},17,0,0,0,dh`;
      return `https://map.naver.com/p/search/${enc(query)}`;
  }
}

/** 지도 앱으로 연다. app을 주지 않으면 설정에서 고른 앱(해외 위치는 구글 지도) */
export function openInMap(t: MapTarget, app: MapApp = loadSettings().mapApp) {
  const url = mapUrl(appFor(app, t), t);
  if (url.startsWith('intent:')) window.location.href = url;
  else window.open(url, '_blank', 'noopener');
}

/** 일정 · 후보의 자리 */
export const mapTargetOf = (p: { name: string; place?: string; address?: string; lat?: number; lng?: number; details?: Record<string, unknown> }): MapTarget => {
  const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  return { name: str(p.details?.shopName) || p.place || p.name, lat: p.lat, lng: p.lng, address: p.address || str(p.details?.address) || undefined };
};
