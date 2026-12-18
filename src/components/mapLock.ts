import { useEffect, useState } from 'react';

/**
 * 지도 고정(리모컨 첫 단추, 자물쇠). Plans Common GUI 「지도」의 리모컨 규칙:
 * - 터치가 주 입력인 기기(폰 · 태블릿)는 고정된 채로, 마우스가 주 입력인 기기(PC)는 풀린 채로 시작한다.
 * - 고정된 지도를 옆으로 밀거나(손가락) 끌면(마우스) 지도 안 알림으로 「지도 움직이기를 켤까요?」를 묻는다(「켜기」 단추).
 *   손가락으로 세로로 쓸면 묻지 않고 화면이 굴러간다.
 * - 고정된 지도에서 확대 · 축소(두 손가락 · Ctrl+휠 · 터치패드 모으기 · 두 번 누르기)를 하면 저절로 풀고 자물쇠 그림과 함께 알린다.
 * 단추와 알림 그림은 MapLockParts.tsx, 거리 지도(Leaflet)의 손짓 보기는 leafletBase.ts의 watchLockedGestures.
 */

/** 터치가 주 입력인 기기인지(폰 · 태블릿). 지도는 이런 기기에서 고정된 채로 시작한다 */
export function touchFirst() {
  return typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches;
}

/** 고정된 지도에서 한 손짓: 'pan'은 옆으로 밀기 · 끌기(켤지 묻는다), 'zoom'은 확대 · 축소(저절로 푼다) */
export type LockedGesture = 'pan' | 'zoom';

/** 누른 자리에서 이만큼(px) 움직이면 손짓으로 본다 */
export const GESTURE_PX = 6;

/** 누른 자리에서 (dx, dy)만큼 움직였을 때 켤지 물을 손짓인지: 마우스는 끌면 모두, 손가락은 옆으로 민 것만(세로로 쓸면 화면이 굴러감) */
export function asksToMove(dx: number, dy: number, mouse: boolean) {
  if (Math.hypot(dx, dy) < GESTURE_PX) return false;
  return mouse || Math.abs(dx) > Math.abs(dy);
}

/** 알림이 떠 있는 시간(ms): 묻는 알림은 「켜기」를 누를 틈을 두고 조금 길게 */
export const LOCK_TOAST_MS: Record<LockedGesture, number> = { pan: 3000, zoom: 2000 };

export type LockToastState = { kind: LockedGesture; n: number } | null;

/** 지도 고정 상태와 알림. locked · onLockedChange를 주면 그 값을 따른다(한 화면의 거리 · 행정경계 지도가 같은 상태를 쓰게) */
export function useMapLock(locked?: boolean, onLockedChange?: (locked: boolean) => void) {
  const [own, setOwn] = useState(touchFirst);
  const isLocked = locked ?? own;
  const setLocked = (v: boolean) => (onLockedChange ? onLockedChange(v) : setOwn(v));
  const [toast, setToast] = useState<LockToastState>(null);
  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), LOCK_TOAST_MS[toast.kind]);
    return () => window.clearTimeout(t);
  }, [toast]);
  return {
    locked: isLocked,
    /** 자물쇠 단추 */
    toggle: () => {
      setLocked(!isLocked);
      setToast(null);
    },
    /** 묻는 알림의 「켜기」 */
    unlock: () => {
      setLocked(false);
      setToast(null);
    },
    /** 고정된 지도에서 손짓이 있었을 때: 확대 · 축소면 풀고 알리고, 밀기 · 끌기면 켤지 묻는다(같은 알림이 떠 있으면 그대로 둔다) */
    onGesture: (g: LockedGesture) => {
      if (g === 'zoom') setLocked(false);
      setToast((t) => (t?.kind === g ? t : { kind: g, n: Date.now() }));
    },
    toast,
  };
}
