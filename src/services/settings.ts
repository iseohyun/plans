import { createContext, useContext } from 'react';
/** 설정 기억. 읽기·쓰기에 실패해도 기본값으로 동작하고 경고만 남긴다. */
export type Theme = 'system' | 'light' | 'dark' | 'gray' | 'navy';
/** 위치를 누르면 열 지도 앱 */
export type MapApp = 'naver' | 'kakao' | 'google';
export const MAP_APPS: MapApp[] = ['naver', 'kakao', 'google'];
/** 글자 크기 */
export type TextSize = 'small' | 'normal' | 'large';
export const TEXT_SIZES: TextSize[] = ['small', 'normal', 'large'];
const TEXT_SCALE: Record<TextSize, number> = { small: 0.92, normal: 1, large: 1.12 };
export interface Settings {
  theme: Theme;
  panelOpen: boolean;
  mapApp: MapApp;
  textSize: TextSize;
  /** 타임라인 이동 메모(21분 · 3호선)의 진하기 0.3 ~ 1 */
  memoOpacity: number;
  /** 이동 메모 글자 크기 배율 0.8 ~ 1.2 */
  memoScale: number;
  /** 강조색(고른 일정 · 선 · 단추) */
  accent: Accent;
  /** 타임라인 갈래 선의 색 */
  laneColor: LaneColor;
  /** 본문 글꼴 */
  font: FontId;
  /** 플랜 화면(현재 화면 설정): 지도를 처음 열 때의 보기 */
  mapDefault: 'region' | 'street';
  /** 플랜 화면: 일정 사이 이동 메모(21분 · 3호선) 줄을 보인다 */
  showMoves: boolean;
  /** 플랜 화면: 오늘 이전 일정을 흐리게 */
  dimPast: boolean;
  /** 플랜 화면: 지금 하고 있는 일정(오늘, 시작 시각이 지난 마지막 일정)을 강조 */
  highlightNow: boolean;
  /** 플랜 화면 보기(레일의 계획 · 실제): 계획만 깔끔하게, 또는 실제 동선(위치 기록)으로 본 결과 */
  planView: PlanView;
}

export type PlanView = 'plan' | 'actual';

/** 강조색: theme는 테마마다 정한 기본(초록, 스톤은 검정) */
export type Accent = 'theme' | 'blue' | 'orange' | 'purple' | 'red';
export const ACCENTS: { id: Accent; label: string; color: string }[] = [
  { id: 'theme', label: '기본', color: 'var(--accent-theme)' },
  { id: 'blue', label: '파랑', color: '#2f6fd1' },
  { id: 'orange', label: '주황', color: '#d9731f' },
  { id: 'purple', label: '보라', color: '#7a4fc4' },
  { id: 'red', label: '빨강', color: '#c93a3a' },
];
/** 갈래 색: muted는 흐린 글자색(기본), accent는 강조색 */
export type LaneColor = 'muted' | 'accent' | 'fg';
export const LANE_COLORS: { id: LaneColor; label: string }[] = [
  { id: 'muted', label: '흐리게' },
  { id: 'accent', label: '강조색' },
  { id: 'fg', label: '글자색' },
];
export type FontId = 'plex' | 'system' | 'serif';
export const FONTS: { id: FontId; label: string; stack: string }[] = [
  { id: 'plex', label: '기본(IBM Plex)', stack: "'IBM Plex Sans KR', 'Malgun Gothic', '맑은 고딕', system-ui, sans-serif" },
  { id: 'system', label: '시스템 고딕', stack: "system-ui, 'Malgun Gothic', '맑은 고딕', 'Apple SD Gothic Neo', sans-serif" },
  { id: 'serif', label: '명조', stack: "'Noto Serif KR', 'Nanum Myeongjo', 'Batang', '바탕', serif" },
];

const KEY = 'plans_settings_v1';
export const DEFAULTS: Settings = { theme: 'system', panelOpen: true, mapApp: 'naver', textSize: 'normal', memoOpacity: 0.75, memoScale: 1, accent: 'theme', laneColor: 'muted', font: 'plex', mapDefault: 'region', showMoves: true, dimPast: false, highlightNow: true, planView: 'plan' };
const clamp = (v: unknown, lo: number, hi: number, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const THEMES: Theme[] = ['system', 'light', 'dark', 'gray', 'navy'];

export function loadSettings(): Settings {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '{}') as Partial<Settings>;
    return {
      theme: THEMES.includes(raw.theme as Theme) ? (raw.theme as Theme) : DEFAULTS.theme,
      panelOpen: typeof raw.panelOpen === 'boolean' ? raw.panelOpen : DEFAULTS.panelOpen,
      mapApp: MAP_APPS.includes(raw.mapApp as MapApp) ? (raw.mapApp as MapApp) : DEFAULTS.mapApp,
      textSize: TEXT_SIZES.includes(raw.textSize as TextSize) ? (raw.textSize as TextSize) : DEFAULTS.textSize,
      memoOpacity: clamp(raw.memoOpacity, 0.3, 1, DEFAULTS.memoOpacity),
      memoScale: clamp(raw.memoScale, 0.8, 1.2, DEFAULTS.memoScale),
      accent: ACCENTS.some((a) => a.id === raw.accent) ? (raw.accent as Accent) : DEFAULTS.accent,
      laneColor: LANE_COLORS.some((a) => a.id === raw.laneColor) ? (raw.laneColor as LaneColor) : DEFAULTS.laneColor,
      font: FONTS.some((a) => a.id === raw.font) ? (raw.font as FontId) : DEFAULTS.font,
      mapDefault: raw.mapDefault === 'street' ? 'street' : 'region',
      showMoves: typeof raw.showMoves === 'boolean' ? raw.showMoves : DEFAULTS.showMoves,
      dimPast: typeof raw.dimPast === 'boolean' ? raw.dimPast : DEFAULTS.dimPast,
      highlightNow: typeof raw.highlightNow === 'boolean' ? raw.highlightNow : DEFAULTS.highlightNow,
      planView: raw.planView === 'actual' ? 'actual' : 'plan',
    };
  } catch (err) {
    console.warn('[plans] 설정 읽기 실패, 기본값을 씁니다', err);
    return { ...DEFAULTS };
  }
}

export function saveSettings(s: Settings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch (err) {
    console.warn('[plans] 설정 저장 실패', err);
  }
}

export function applyTheme(theme: Theme) {
  const root = document.documentElement;
  if (theme === 'system') root.removeAttribute('data-skin');
  else root.setAttribute('data-skin', theme);
  syncSystemBars();
}

/**
 * 폰의 위 막대(시계 · 배터리)와 아래 막대(홈 · 뒤로)를 본문과 이어지는 색으로 둔다(WebApp Common GUI 「폰 시스템 막대」).
 * Android: theme-color를 헤더 바탕(--sunken)으로. 테마를 바꿀 때마다 다시 맞춘다.
 * iOS 홈 화면 앱: 위 막대는 투명(black-translucent)이라 헤더가 그 밑까지 깔리고, 여백은 CSS의 safe-area가 맡는다.
 */
export function syncSystemBars() {
  const color = getComputedStyle(document.documentElement).getPropertyValue('--sunken').trim();
  if (!color) return;
  const metas = document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]');
  metas.forEach((m, i) => {
    if (i === 0) {
      m.removeAttribute('media');
      m.content = color;
    } else m.remove();
  });
}

/** 글자 크기 · 메모 진하기 · 메모 크기를 화면 전체의 CSS 변수로 */
export function applyLook(s: Pick<Settings, 'textSize' | 'memoOpacity' | 'memoScale' | 'accent' | 'laneColor' | 'font'>) {
  const st = document.documentElement.style;
  const acc = ACCENTS.find((a) => a.id === s.accent);
  if (acc && acc.id !== 'theme') st.setProperty('--accent', acc.color);
  else st.removeProperty('--accent');
  st.setProperty('--lane', s.laneColor === 'muted' ? 'var(--muted)' : `var(--${s.laneColor})`);
  st.setProperty('--lane-opacity', s.laneColor === 'muted' ? '0.35' : '0.7');
  st.setProperty('--font-body', FONTS.find((f) => f.id === s.font)?.stack ?? FONTS[0].stack);
  st.setProperty('--text-scale', String(TEXT_SCALE[s.textSize]));
  st.setProperty('--memo-opacity', String(s.memoOpacity));
  st.setProperty('--memo-scale', String(s.memoScale));
}

/** 화면 어디서나 설정을 읽는다(App이 넣어 준다) */
export const SettingsContext = createContext<Settings>(DEFAULTS);
export const useSettings = () => useContext(SettingsContext);
