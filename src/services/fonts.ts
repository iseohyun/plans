/**
 * 일본어 웹 글꼴(Noto Sans JP, Google Fonts). 일본 일정 · 일본 경계 · 일본 경계 출처(문서 정보)를 보일 때만 붙인다(tokens.css의 --font-body 끝에 있음).
 * 글꼴 파일은 글자 범위별 조각이라 화면에 쓴 글자의 조각만 받고, 기기에 일본어 글꼴이 있으면 받지 않는다.
 */
const JAPANESE_FONT_CSS = 'https://fonts.googleapis.com/css2?family=Noto+Sans+JP:wght@400;700&display=swap';

let added = false;

export function loadJapaneseFont() {
  if (added || typeof document === 'undefined') return;
  added = true;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = JAPANESE_FONT_CSS;
  document.head.appendChild(link);
}
