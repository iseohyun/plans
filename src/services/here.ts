import { useEffect, useState } from 'react';
import { distanceKm } from './nearStation';

export interface Here {
  lat: number;
  lng: number;
}
type MaybePoint = { lat?: number; lng?: number } | null | undefined;

const REFRESH_MS = 60_000;

/** 두 지점의 직선 거리 글(「850m」 · 「3.2km」 · 「312km」). 좌표를 모르면 null */
export function distanceText(a: MaybePoint, b: MaybePoint): string | null {
  if (typeof a?.lat !== 'number' || typeof a?.lng !== 'number' || typeof b?.lat !== 'number' || typeof b?.lng !== 'number') return null;
  const km = distanceKm([a.lat, a.lng], [b.lat, b.lng]);
  const m = Math.round(km * 1000);
  if (m < 1000) return `${m}m`;
  return km < 99.95 ? `${km.toFixed(1)}km` : `${Math.round(km).toLocaleString('ko-KR')}km`;
}

/**
 * 후보(Plan B ~)의 거리를 잴 현재 위치. enabled인 동안만 묻고, 화면이 보일 때 1분마다 · 다시 돌아왔을 때 고친다.
 * 기기 안에서 거리만 재며 저장하거나 내보내지 않는다. 권한이 없거나 찾지 못하면 null(거리를 적지 않는다).
 */
export function useHere(enabled: boolean): Here | null {
  const [here, setHere] = useState<Here | null>(null);
  useEffect(() => {
    if (!enabled || !('geolocation' in navigator)) {
      setHere(null);
      return;
    }
    let live = true;
    let denied = false;
    let asking = false;
    const ask = () => {
      if (denied || asking || document.visibilityState !== 'visible') return;
      asking = true;
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          asking = false;
          if (live) setHere({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        },
        (err) => {
          asking = false;
          // 옛 위치로 잰 거리를 지금 것처럼 보이지 않게 지운다
          if (live) setHere(null);
          if (err.code === err.PERMISSION_DENIED) denied = true;
        },
        { enableHighAccuracy: true, timeout: 15_000, maximumAge: 30_000 },
      );
    };
    ask();
    const timer = window.setInterval(ask, REFRESH_MS);
    document.addEventListener('visibilitychange', ask);
    return () => {
      live = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', ask);
    };
  }, [enabled]);
  return here;
}
