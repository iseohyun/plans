/**
 * 안드로이드 앱(android/)과 주고받는 말. 웹에서는 isNative가 false이고 아무것도 하지 않는다.
 * 앱은 배포된 이 화면을 그대로 열고, 화면이 꺼진 동안의 위치 · 알림 · 파일 저장 · 로그인 넘겨받기만 맡는다.
 * 화면 → 앱 {id, cmd, …}, 앱 → 화면 {id, ok|error} 또는 {ev, data}. 앱 쪽 짝은 Bridge.kt
 */
import { showToast } from './toast';

interface Port {
  postMessage(text: string): void;
  onmessage: ((e: { data: string }) => void) | null;
}
const port = (globalThis as { PlansNative?: Port }).PlansNative ?? null;
export const isNative = port !== null;

let seq = 0;
const waiting = new Map<number, { ok: (v: never) => void; fail: (e: Error) => void }>();
const handlers = new Map<string, Set<(data: never) => void>>();

export function callNative<T = null>(cmd: string, args: object = {}): Promise<T> {
  if (!port) return Promise.reject(new Error('앱이 아닙니다'));
  return new Promise<T>((ok, fail) => {
    const id = ++seq;
    waiting.set(id, { ok, fail });
    port.postMessage(JSON.stringify({ ...args, id, cmd }));
  });
}

export function onNative<T>(ev: string, fn: (data: T) => void): () => void {
  const set = handlers.get(ev) ?? new Set();
  handlers.set(ev, set.add(fn as never));
  return () => {
    set.delete(fn as never);
  };
}

/** 앱 안 화면은 blob을 내려받지 못해 저장할 곳을 묻는 창을 띄운다 */
async function saveBlob(a: HTMLAnchorElement) {
  const blob = await (await fetch(a.href)).blob();
  const saved = await callNative<boolean>('save', {
    name: a.download,
    mime: blob.type.split(';')[0] || 'application/octet-stream',
    text: await blob.text(),
  }).catch(() => false);
  showToast(saved ? '파일을 저장했습니다' : '저장하지 않았습니다');
}

if (port) {
  port.onmessage = (e) => {
    const m = JSON.parse(e.data) as { id?: number; ok?: unknown; error?: string; ev?: string; data?: unknown };
    if (m.id !== undefined) {
      const w = waiting.get(m.id);
      waiting.delete(m.id);
      if (m.error !== undefined) w?.fail(new Error(m.error));
      else w?.ok(m.ok as never);
      return;
    }
    handlers.get(m.ev ?? '')?.forEach((fn) => fn(m.data as never));
  };
  document.addEventListener('click', (e) => {
    const a = (e.target as Element | null)?.closest?.<HTMLAnchorElement>('a[download]');
    if (!a?.href.startsWith('blob:')) return;
    e.preventDefault();
    void saveBlob(a);
  });
}
