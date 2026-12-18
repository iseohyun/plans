/**
 * 토스트(WebApp Common GUI 「화면」 「토스트」): 누른 결과를 잠깐 알리는 한 줄.
 * 헤더(HeaderBar의 Toast)가 하나만 그리고, 어느 화면에서나 showToast로 글을 보낸다.
 * - 1.6초 뒤 사라진다. 사라지기 전에 새 글이 오면 글만 바꾸고 시간을 다시 잰다(쌓지 않음).
 * - 읽고 무엇을 해야 하는 경고 · 오류는 토스트로 띄우지 않고 그 자리에 둔다.
 */
export const TOAST_MS = 1600;

type Listener = (message: string) => void;
const listeners = new Set<Listener>();

/** 토스트에 한 줄을 띄운다(「테마: 퍼플」, 「주소를 복사했습니다」) */
export function showToast(message: string) {
  if (!message) return;
  listeners.forEach((l) => l(message));
}

/** 토스트를 그리는 쪽이 받는다. 돌려준 함수로 끊는다 */
export function onToast(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
