import { useEffect, useState } from 'react';
import { isNative } from './native';

/** 브라우저가 앱 설치(홈 화면에 추가)를 제안할 수 있을 때 주는 이벤트 */
interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let deferred: InstallPromptEvent | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((f) => f());

/** 설치한 앱으로 열렸는지(설치를 마쳤으면 레일의 설치 단추를 숨긴다) */
const standalone = () =>
  window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
let installed = typeof window !== 'undefined' && (isNative || standalone());

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e as InstallPromptEvent;
    notify();
  });
  window.addEventListener('appinstalled', () => {
    installed = true;
    deferred = null;
    notify();
  });
  // 설치 조건(manifest + 서비스 워커)을 채운다. 서비스 워커는 화면 파일을 네트워크 먼저 · 안 되면 저장본으로 돌려준다(public/sw.js)
  if ('serviceWorker' in navigator && location.protocol === 'https:' && !import.meta.env.VITE_PROTO) {
    navigator.serviceWorker.register('/sw.js').catch((err) => console.warn('[plans] 서비스 워커 등록 실패', err));
  }
}

/**
 * 레일의 「앱 설치」 단추 상태.
 * - installed: 설치했거나 설치한 앱으로 열렸으면 true(단추를 숨김)
 * - install(): 브라우저 설치 창을 띄운다. 띄울 수 없으면(아이폰 사파리 등) false를 돌려준다
 */
export function useInstall() {
  const [, tick] = useState(0);
  useEffect(() => {
    const f = () => tick((n) => n + 1);
    listeners.add(f);
    return () => {
      listeners.delete(f);
    };
  }, []);
  const install = async () => {
    if (!deferred) return false;
    const ev = deferred;
    deferred = null;
    await ev.prompt();
    const { outcome } = await ev.userChoice;
    if (outcome === 'accepted') installed = true;
    notify();
    return true;
  };
  return { installed, canPrompt: !!deferred, install };
}
