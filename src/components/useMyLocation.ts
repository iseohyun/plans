import { useCallback, useEffect, useRef, useState } from 'react';
import { showToast } from '../services/toast';

export interface MyLocation {
  lat: number;
  lng: number;
  accuracy: number;
}

/**
 * 지도 리모컨 「내 위치 (i-locate)」 공통 훅 (WebApp Common GUI map-remote-my-location).
 * 누르면 navigator.geolocation.watchPosition으로 실시간 위치를 연속 추적하며,
 * 켜진 상태에서 다시 누르거나 화면을 벗어나면 clearWatch로 깔끔하게 종료한다.
 */
export function useMyLocation(onFound?: (loc: MyLocation) => void) {
  const [loc, setLoc] = useState<MyLocation | null>(null);
  const [locating, setLocating] = useState(false);
  const aliveRef = useRef(true);
  const watchIdRef = useRef<number | null>(null);
  const onFoundRef = useRef(onFound);
  onFoundRef.current = onFound;

  const stopWatch = useCallback(() => {
    if (watchIdRef.current !== null && 'geolocation' in navigator && typeof navigator.geolocation.clearWatch === 'function') {
      try {
        navigator.geolocation.clearWatch(watchIdRef.current);
      } catch {
        // ignore
      }
    }
    watchIdRef.current = null;
  }, []);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      stopWatch();
    };
  }, [stopWatch]);

  const toggle = useCallback(() => {
    if (locating && watchIdRef.current === null) return;
    if (loc || watchIdRef.current !== null) {
      stopWatch();
      setLocating(false);
      setLoc(null);
      showToast('실시간 위치 추적을 껐습니다');
      return;
    }
    if (!('geolocation' in navigator)) {
      showToast('이 브라우저는 위치 정보를 지원하지 않습니다');
      return;
    }
    setLocating(true);
    let firstFix = true;

    const onPos = (pos: GeolocationPosition) => {
      if (!aliveRef.current) return;
      setLocating(false);
      const next: MyLocation = {
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        accuracy: pos.coords.accuracy || 0,
      };
      setLoc(next);
      onFoundRef.current?.(next);
      if (firstFix) {
        firstFix = false;
        showToast('실시간 위치 추적을 시작했습니다');
      }
    };

    const onErr = (err: GeolocationPositionError) => {
      if (!aliveRef.current) return;
      stopWatch();
      setLocating(false);
      showToast(
        err.code === err.PERMISSION_DENIED
          ? '위치 권한이 거부되었습니다. 브라우저 설정에서 허용해 주세요.'
          : '현재 위치를 가져오지 못했습니다.',
      );
    };

    const opts: PositionOptions = { enableHighAccuracy: true, timeout: 10000, maximumAge: 5000 };
    if (typeof navigator.geolocation.watchPosition === 'function') {
      watchIdRef.current = navigator.geolocation.watchPosition(onPos, onErr, opts);
    } else {
      navigator.geolocation.getCurrentPosition(onPos, onErr, opts);
    }
  }, [loc, locating, stopWatch]);

  return { loc, locating, located: !!loc, toggle };
}
