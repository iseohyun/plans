import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/** 전체 화면 지도가 방문 기록에 넣는 칸의 표시(뒤로 가기로 지도만 닫게) */
const HISTORY_MARK = 'planMapFull';

const isOurEntry = () => !!(history.state as Record<string, unknown> | null)?.[HISTORY_MARK];

/**
 * 지도 「크게 보기」 = 화면 가득(사용자 결정, 2026-12-21). 중간 크기는 두지 않는다.
 * - 지도 상자(ref)가 앱 화면 전체를 덮고(CSS는 부르는 쪽, 상자는 MapFullscreenHost로 감싼다), 되면 브라우저 전체 화면도 켜서 주소창 · 탭까지 숨긴다.
 *   아이폰 사파리처럼 요소 전체 화면이 없으면 앱 화면 전체만 덮는다.
 * - 닫기: 리모컨의 「원래 크기로」, Esc, 휴대폰 뒤로 가기(열 때 방문 기록에 한 칸을 넣어 그 칸만 빼낸다),
 *   브라우저가 전체 화면을 스스로 끝낼 때(PC에서 Esc는 브라우저가 먼저 받아 전체 화면만 끝낸다).
 */
export function useMapFullscreen<T extends HTMLElement>() {
  const ref = useRef<T | null>(null);
  const [full, setFull] = useState(false);
  /** 뒤로 가기를 이미 불러 popstate를 기다리는 중(두 번 물러나 플랜 화면을 떠나지 않게) */
  const leaving = useRef(false);
  /** 브라우저 전체 화면을 켜 달라고 할지(열 때 한 번) */
  const wantFs = useRef(false);

  const finish = useCallback(() => {
    leaving.current = false;
    setFull(false);
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  }, []);

  const close = useCallback(() => {
    if (leaving.current) return;
    if (isOurEntry()) {
      leaving.current = true;
      history.back(); // popstate에서 finish
    } else finish();
  }, [finish]);

  const open = useCallback(() => {
    leaving.current = false;
    setFull(true);
    wantFs.current = true;
    if (!isOurEntry()) history.pushState({ ...(history.state as object | null), [HISTORY_MARK]: true }, '');
  }, []);

  // 브라우저 전체 화면은 상자를 body로 옮긴 뒤에 켠다(전체 화면인 요소를 옮기면 브라우저가 전체 화면을 끝낸다).
  // MapFullscreenHost가 옮기는 일은 이 효과보다 먼저 끝나고, 누른 뒤 곧바로라 브라우저가 들어준다.
  // 안 되는 브라우저(아이폰 사파리 등)는 앱 화면 전체만 덮은 채로 둔다
  useLayoutEffect(() => {
    if (!full || !wantFs.current) return;
    wantFs.current = false;
    const el = ref.current;
    if (el?.requestFullscreen && document.fullscreenEnabled) el.requestFullscreen({ navigationUI: 'hide' }).catch(() => {});
  }, [full]);

  useEffect(() => {
    if (!full) return;
    const onPop = () => {
      if (!isOurEntry()) finish();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    const onFs = () => {
      if (!document.fullscreenElement) close();
    };
    window.addEventListener('popstate', onPop);
    window.addEventListener('keydown', onKey);
    document.addEventListener('fullscreenchange', onFs);
    // 덮은 동안 아래 화면이 굴러가지 않게
    const root = document.documentElement;
    const prevOverflow = root.style.overflow;
    root.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('popstate', onPop);
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('fullscreenchange', onFs);
      root.style.overflow = prevOverflow;
    };
  }, [full, close, finish]);

  // 전체 화면인 채로 플랜 화면을 떠나면 브라우저 전체 화면도 끝낸다
  useEffect(() => () => {
    if (document.fullscreenElement && document.fullscreenElement === ref.current) document.exitFullscreen().catch(() => {});
  }, []);

  return { ref, full, open, close };
}

/**
 * 화면 가득일 때 지도 상자를 body 바로 아래로 옮긴다. 본문 상자(App .main의 isolation, .content의 container)가
 * 안에 든 position: fixed를 가둬 머리줄 · 서랍 아래에 깔리기 때문이다.
 * 옮기는 것은 DOM 노드 하나(host)라 React는 다시 그리지 않고 지도(Leaflet · 행정경계)도 새로 만들지 않는다.
 * 평소에는 이 자리(slot)에 붙어 있어 화면 순서(타임라인 → 지도)는 그대로다.
 */
export function MapFullscreenHost({ full, children }: { full: boolean; children: ReactNode }) {
  const [host] = useState(() => {
    const el = document.createElement('div');
    el.style.display = 'contents';
    return el;
  });
  const slot = useRef<HTMLDivElement | null>(null);
  // 붙이는 곳: 평소에는 slot, 화면 가득이면 body. slot의 ref는 지도(portal 안)의 효과보다 먼저 붙으므로
  // 지도는 처음부터 문서 안에서 크기를 잰다
  const place = useCallback(
    (el: HTMLDivElement | null) => {
      slot.current = el;
      const target = full ? document.body : el;
      if (target && host.parentNode !== target) target.appendChild(host);
    },
    [full, host],
  );
  // 개발 모드(StrictMode)는 효과를 한 번 걷었다 다시 거는데, ref는 다시 불리지 않으므로 여기서 도로 붙인다
  useEffect(() => {
    const target = full ? document.body : slot.current;
    if (target && host.parentNode !== target) target.appendChild(host);
    return () => host.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 붙이는 자리 바꾸기는 place가 맡음, 여기는 다시 걸 때만
  }, [host]);
  return (
    <>
      <div ref={place} style={{ display: 'contents' }} />
      {createPortal(children, host)}
    </>
  );
}
