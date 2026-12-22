import { useLayoutEffect, useRef, useState, type MouseEvent } from 'react';
import type { LockToastState } from './mapLock';

/** 리모컨 첫 단추: 자물쇠(Common GUI map.css .cg-map-ctl) */
export function LockButton({ locked, onToggle }: { locked: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      className={`cg-map-ctl ${locked ? 'is-on' : ''}`}
      onClick={onToggle}
      aria-pressed={locked}
      aria-label="현재 지도 잠금"
      title={locked ? '지도가 잠겨 있습니다 · 누르면 조작 켜기' : '현재 지도 잠금'}
    >
      <svg className="ico" aria-hidden="true"><use href={`/icons.svg#${locked ? 'i-lock' : 'i-unlock'}`} /></svg>
    </button>
  );
}

/** 알림과 지도 아래 가장자리 사이(px) · 알림 높이(넉넉히) */
const TOAST_GAP = 24;
const TOAST_H = 48;

/**
 * 지도 안 아래 가운데 잠금 알림(Common GUI map.css .cg-map-toast-slot, z-index 30 < --z-header 60):
 * 고정된 지도를 밀면 「지도가 잠겨 있습니다 · 켜기」로 묻고, 확대 · 축소로 풀렸으면 알린다.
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
  return (
    <div ref={slotRef} className="cg-map-toast-slot" style={{ bottom }} role="status" aria-live="polite">
      {toast && (
        <div key={toast.n} className="cg-map-toast">
          <svg className="ico" aria-hidden="true"><use href={`/icons.svg#${toast.kind === 'pan' ? 'i-lock' : 'i-unlock'}`} /></svg>
          <span>{toast.kind === 'pan' ? '지도가 잠겨 있습니다' : '지도 잠금이 해제되었습니다'}</span>
          {toast.kind === 'pan' && (
            <button type="button" className="cg-map-toast-btn" onClick={onUnlock}>
              켜기
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * 누른 단추가 곧 사라질 때 키보드로 눌렀으면 리모컨 첫 단추로 초점을 옮긴다.
 */
export function refocusRemote(e: MouseEvent<HTMLElement>) {
  if (e.detail !== 0) return;
  const box = e.currentTarget.parentElement;
  requestAnimationFrame(() => box?.querySelector('button')?.focus());
}
