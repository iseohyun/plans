import { useLayoutEffect, useRef, useState, type MouseEvent } from 'react';
import type { LockToastState } from './mapLock';
import remote from './RegionMap.module.css';

/** 리모컨 첫 단추: 자물쇠. 잠긴 모양 · 눌린 모양이면 지도가 고정되어 있다(규칙은 mapLock.ts) */
export function LockButton({ locked, onToggle }: { locked: boolean; onToggle: () => void }) {
  return (
    <button
      className={`${remote.ctl} ${locked ? remote.ctlOn : ''}`}
      onClick={onToggle}
      aria-pressed={locked}
      aria-label="지도 고정"
      title={locked ? '지도 고정됨 · 누르면 끌기 · 확대' : '지도 고정하기'}
    >
      <svg className="ico" aria-hidden="true"><use href={`/icons.svg#${locked ? 'i-lock' : 'i-unlock'}`} /></svg>
    </button>
  );
}

/** 알림과 지도 아래 가장자리 사이(px) · 알림 높이(넉넉히) */
const TOAST_GAP = 28;
const TOAST_H = 48;

/**
 * 지도 안 아래 가운데 알림: 고정된 지도를 밀면 「켜기」로 묻고, 확대 · 축소로 풀렸으면 풀린 자물쇠와 함께 알린다.
 * 지도 아래쪽이 화면 밖이면(긴 지도 · 화면을 덜 굴렸을 때) 보이는 부분의 아래에 띄운다.
 */
export function LockToast({ toast, onUnlock }: { toast: LockToastState; onUnlock: () => void }) {
  const slotRef = useRef<HTMLDivElement | null>(null);
  const [bottom, setBottom] = useState(TOAST_GAP);
  useLayoutEffect(() => {
    const wrap = slotRef.current?.parentElement;
    if (!toast || !wrap) return;
    const r = wrap.getBoundingClientRect();
    const hidden = Math.max(0, r.bottom - window.innerHeight);
    setBottom(Math.max(TOAST_GAP, Math.min(TOAST_GAP + hidden, r.height - TOAST_GAP - TOAST_H)));
  }, [toast]);
  // 읽어 주기 프로그램이 알림을 읽도록 자리는 늘 두고 안만 바꾼다
  return (
    <div ref={slotRef} className={remote.lockToastSlot} style={{ bottom }} role="status" aria-live="polite">
      {toast && (
        <div key={toast.n} className={remote.lockToast}>
          <svg className="ico" aria-hidden="true"><use href={`/icons.svg#${toast.kind === 'pan' ? 'i-lock' : 'i-unlock'}`} /></svg>
          <span>{toast.kind === 'pan' ? '지도 움직이기를 켤까요?' : '지도 움직이기를 켰습니다'}</span>
          {toast.kind === 'pan' && (
            <button type="button" className={remote.lockToastBtn} onClick={onUnlock}>
              켜기
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * 누른 단추가 곧 사라질 때(전체 보기는 처음 보기로 돌아가면 숨는다) 키보드로 눌렀으면 리모컨 첫 단추로 초점을 옮긴다.
 * 마우스로 눌렀을 때는 옮기지 않는다(그 뒤 스페이스로 화면을 굴리려다 자물쇠를 누르지 않게).
 */
export function refocusRemote(e: MouseEvent<HTMLElement>) {
  if (e.detail !== 0) return;
  const box = e.currentTarget.parentElement;
  requestAnimationFrame(() => box?.querySelector('button')?.focus());
}
