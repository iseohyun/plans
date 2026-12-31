/**
 * 화면 언어(한국어 원문 · 영어). 화면에 그려진 글만 바꾸고 저장하는 값은 건드리지 않는다.
 * - 원문이 곧 열쇠다. 영어를 고르면 en.json만 따로 내려받아(동적 import), 그려지는 글을 그때그때 바꾼다.
 * - 값이 끼는 글은 「일정 {0}개」처럼 자리로 적고, 자리에 든 한국어도 다시 옮긴다.
 * - 사람이 적은 글(일정 이름 · 메모 …)은 translate="no"인 자리에 두면 그대로 보인다.
 * - 옮긴 글이 없으면 한국어 그대로 둔다. 빠진 것은 scripts/ui-strings.mjs로 찾는다.
 */
import { compile, type Translate } from './translate';

export type Lang = 'ko' | 'en';
export const LANGS: { id: Lang; label: string }[] = [
  { id: 'ko', label: '한국어' },
  { id: 'en', label: 'English' },
];
const KEY = 'plans_lang_v1';

/** 고른 적이 없으면 기기 언어를 따른다(한국어가 아니면 영어) */
export function currentLang(): Lang {
  try {
    const v = localStorage.getItem(KEY);
    if (v === 'ko' || v === 'en') return v;
  } catch {
    // 저장소를 못 쓰는 브라우저: 기기 언어로
  }
  return /^ko\b/i.test(navigator.language || 'ko') ? 'ko' : 'en';
}

/** 언어를 바꾸고 다시 연다(이미 바뀐 화면을 되돌리는 것보다 확실하다) */
export function setLang(lang: Lang) {
  localStorage.setItem(KEY, lang);
  location.reload();
}

/** 화면에 그려지지 않는 글(기기 알림 · 입력 칸의 값)을 화면 언어로. 한국어면 그대로 */
let active: Translate = (s) => s;
export const t: Translate = (s) => active(s);

const ATTRS = ['title', 'aria-label', 'placeholder', 'alt', 'aria-valuetext', 'label'];
const SKIP = 'script,style,textarea,[translate="no"],[contenteditable="true"]';

function watch(tr: Translate) {
  const text = (n: Text) => {
    const v = n.nodeValue ?? '';
    if (!v || n.parentElement?.closest(SKIP)) return;
    const out = tr(v);
    if (out !== v) n.nodeValue = out;
  };
  const attrs = (el: Element, only?: string | null) => {
    if (el.closest('[translate="no"]')) return;
    for (const a of only ? [only] : ATTRS) {
      const v = el.getAttribute(a);
      if (!v) continue;
      const out = tr(v);
      if (out !== v) el.setAttribute(a, out);
    }
  };
  const walk = (root: Node) => {
    if (root instanceof Text) return text(root);
    if (!(root instanceof Element)) return;
    attrs(root);
    const it = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    for (let n = it.nextNode(); n; n = it.nextNode()) {
      if (n instanceof Text) text(n);
      else attrs(n as Element);
    }
  };
  // 관찰은 그리기 전에 불려 한국어가 비치지 않는다. 바꾼 글에는 한글이 없어 되돌이가 생기지 않는다
  new MutationObserver((list) => {
    for (const m of list) {
      if (m.type === 'childList') m.addedNodes.forEach(walk);
      else if (m.type === 'characterData') text(m.target as Text);
      else attrs(m.target as Element, m.attributeName);
    }
  }).observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  walk(document.body);
  for (const name of ['confirm', 'alert'] as const) {
    const was = window[name].bind(window) as (m?: string) => boolean;
    (window as unknown as Record<string, unknown>)[name] = (m?: string) => was(m && tr(String(m)));
  }
}

/** 화면을 그리기 전에 부른다. 받지 못하면(오프라인 첫 실행) 한국어로 연다 */
export async function startLang(): Promise<void> {
  const lang = currentLang();
  if (lang === 'ko') return;
  try {
    const loading = import('./en.json').then((m) => {
      document.documentElement.lang = lang;
      active = compile(m.default as Record<string, string>);
      watch(active);
    });
    loading.catch(() => {});
    // 통신이 느려도 빈 화면으로 붙잡지 않는다. 늦게 오면 그때 바뀐다
    await Promise.race([loading, new Promise((r) => setTimeout(r, 3000))]);
  } catch (err) {
    console.warn('[plans] 언어 파일을 받지 못해 한국어로 엽니다', err);
  }
}
