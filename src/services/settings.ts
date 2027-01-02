import { BP } from '../constants/breakpoints';
import { callNative, isNative } from './native';
import { createContext, useContext } from 'react';
import { CUSTOM_VARS, HEX_RE, SKY, deriveTheme, fitSea, type CustomTheme, type SeaContext } from './themeColors';
import { DEFAULT_CATEGORIES, type PlanCategory } from './categories';
export type { PlanCategory };
/*
 * 설정 기억. 읽기·쓰기에 실패해도 기본값으로 동작하고 경고만 남긴다.
 */
/**
 * 테마(tokens.css의 data-skin). 밝은 바탕: light · gray · brown · gold · purple · ivory · pink,
 * 어두운 바탕: dark · navy · contrast(고대비), custom은 사용자가 고른 세 색으로 계산(themeColors.ts)
 */
export type Theme = 'system' | 'light' | 'dark' | 'gray' | 'navy' | 'contrast' | 'brown' | 'gold' | 'purple' | 'ivory' | 'pink' | 'custom';
export const THEME_IDS: Theme[] = ['system', 'light', 'dark', 'gray', 'navy', 'contrast', 'brown', 'gold', 'purple', 'ivory', 'pink', 'custom'];
export type { CustomTheme };
/** 위치를 누르면 열 지도 앱 */
export type MapApp = 'naver' | 'kakao' | 'google' | 'apple';
export const MAP_APPS: MapApp[] = ['naver', 'kakao', 'google', 'apple'];
/** 글자 크기 배율 (70% ~ 160%, 10%p 단위 중첩) */
export const FONT_SCALE_MIN = 0.7;
export const FONT_SCALE_MAX = 1.6;
export const FONT_SCALE_STEP = 0.1;
export function stepScale(cur: number, delta: number): number {
  const next = Math.round((cur + delta) * 10) / 10;
  return Math.max(FONT_SCALE_MIN, Math.min(FONT_SCALE_MAX, next));
}
/** 레일 위치: Plans 계열 기본값은 오른쪽, 사용자 설정이 우선 */
export type RailSide = 'left' | 'right';
export const RAIL_SIDES: { id: RailSide; label: string }[] = [
  { id: 'left', label: '왼쪽' },
  { id: 'right', label: '오른쪽' },
];
/** 서랍(패널) 폭 범위(px) */
export const PANEL_W_MIN = 180;
export const PANEL_W_MAX = 480;
export const PANEL_W_DEFAULT = 240;
/** 도로 표시 단계: 0 숨김 · 1 고속/국도 · 2 주요 도로까지 */
export type MapRoadLevel = 0 | 1 | 2;
export const MAP_ROAD_LEVELS: { id: MapRoadLevel; label: string; title: string }[] = [
  { id: 0, label: '0', title: '도로 숨김' },
  { id: 1, label: '1', title: '도로 1단계 (고속·국도)' },
  { id: 2, label: '2', title: '도로 2단계 (주요 도로)' },
];
/** 범례 표시: auto(600px 이하 꺼짐 · 그 밖 켜짐) · true · false */
export type MapLegendPref = 'auto' | 'true' | 'false';

export interface Settings {
  theme: Theme;
  /** 사용자 테마의 세 색(바탕 · 글자 · 강조). 테마가 custom일 때만 쓴다 */
  customTheme: CustomTheme;
  panelOpen: boolean;
  /** 서랍(패널) 드래그 조절 폭(px) */
  panelWidth: number;
  /** 레일 · 패널 위치(왼쪽 · 오른쪽). Plans 계열 기본값은 오른쪽 */
  railSide: RailSide;
  mapApp: MapApp;
  /** 본문 글자 크기 배율 (0.7 ~ 1.6) */
  textScale: number;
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
  /** 지도 도로 표시 단계 (0 · 1 · 2) */
  mapRoadLevel: MapRoadLevel;
  /** 지도 범례 표시 여부 */
  mapShowLegend: MapLegendPref;
  /** 지도 타이틀바(현재 일정 + 앞/뒤로 가기) 표시 여부 (기본 켜기) */
  mapShowTitlebar: boolean;
  /** 플랜 지도에 그 나라 지하철 노선을 그린다(상단 단추) */
  mapSubway: boolean;
  /** 지도 레이블 · 번호 글자 크기 배율 (0.7 ~ 1.6) */
  mapFontScale: number;
  /** 지도+일정 화면 배치(Common GUI map-layout-modes) */
  mapLayout: MapLayout;
  mapVerticalOrder: MapVerticalOrder;
  mapSplitSide: MapSplitSide;
  /** 2단 보기 지도 폭 비율(30 ~ 75%, null이면 기본 52%) */
  mapSplitW: number | null;
  /** 2단 보기 지도 높이(300 ~ 900px, null이면 기본 550px) */
  mapSplitH: number | null;
  /** 플랜 화면: 일정 사이 이동 메모(21분 · 3호선) 줄을 보인다 */
  showMoves: boolean;
  /** 플랜 화면: 후보(일정 · 교통편의 Plan B ~ Z)를 타임라인에 펼쳐 보인다. 끄면 Plan A와 배지만 */
  showPlanB: boolean;
  /** 플랜마다 고른 이동 기준(후보까지 안내: 자가용은 주차장까지 거리, 대중교통은 시간). 없으면 플랜 기본정보를 따른다 */
  travelBy: Record<string, 'car' | 'transit'>;
  /** 플랜 화면: 오늘 이전 일정을 흐리게 */
  dimPast: boolean;
  /** 플랜 화면: 지금 하고 있는 일정(오늘, 시작 시각이 지난 마지막 일정)을 강조 */
  highlightNow: boolean;
  /** 플랜 화면 보기(레일의 계획 · 실제): 계획만 깔끔하게, 또는 실제 동선(위치 기록)으로 본 결과 */
  planView: PlanView;
  /** 행정경계 지도의 바다 색(거리 지도의 바다는 지도 그림이라 못 바꿈) */
  sea: Sea;
  /** 바다를 직접 고를 때의 두 색(밝은 테마 · 어두운 테마). sea가 custom일 때만 쓴다 */
  customSea: SeaPair;
  /**
   * home: 지도와 플랜 목록이 위아래로 쌓였을 때 지도를 헤더 아래에 붙여 두고 목록만 상자 안에서 넘긴다
   * (헤더의 지도 단추 「지도 붙이기」, WebApp 「지도」 「지도 고정」). 처음은 꺼짐
   */
  mapPinned: boolean;
  /** 모바일 플랜 화면: 편집 아이콘을 헤더에서 빼고 「…」 메뉴에 둔다 */
  hideEditIcon: boolean;
  /**
   * 지도 미리 받기(WebApp 「지도」 「미리 받기」): Wi-Fi에서만 · 항상 · 미리 받지 않음, null은 아직 정하지 않음
   * (연결 종류를 모르는 휴대폰은 미리 받을 것이 처음 생길 때 한 번 묻는다. PC · Wi-Fi를 아는 기기는 정하지 않아도 Wi-Fi에서만처럼 받는다)
   */
  mapPrefetch: MapPrefetch;
  /** 잔디(1년 보기): 왼쪽 요일 라벨 표시 */
  yearShowWeekday: boolean;
  /** 잔디(1년 보기): 월 표시(체크 시 「6월」, 해제 시 「6」) */
  yearShowMonthUnit: boolean;
  /** 잔디(1년 보기): 공휴일 표시 */
  yearShowHoliday: boolean;
  /** 일정 카테고리 목록(기본: 관광 · 식사 · 업무 · 활동 + 사용자 추가/편집, BYOS 동기화) */
  categories: PlanCategory[];
}

/** 지도 배치 모드: auto(모바일·반쪽 세로, 전체 2단) · vertical(세로) · split(2단, 모바일은 세로 고정) */
export type MapLayout = 'auto' | 'vertical' | 'split';
export type MapVerticalOrder = 'map-first' | 'plan-first';
export type MapSplitSide = 'left' | 'right';

export const MAP_LAYOUTS: { id: MapLayout; label: string }[] = [
  { id: 'auto', label: '자동' },
  { id: 'vertical', label: '세로보기' },
  { id: 'split', label: '2단 보기' },
];
export const MAP_VERTICAL_ORDERS: { id: MapVerticalOrder; label: string }[] = [
  { id: 'map-first', label: '지도 우선' },
  { id: 'plan-first', label: '일정 우선' },
];
export const MAP_SPLIT_SIDES: { id: MapSplitSide; label: string }[] = [
  { id: 'left', label: '왼쪽' },
  { id: 'right', label: '오른쪽' },
];

export type MapPrefetch = 'wifi' | 'always' | 'never' | null;
export const MAP_PREFETCH_OPTIONS: { id: Exclude<MapPrefetch, null>; label: string }[] = [
  { id: 'wifi', label: 'Wi-Fi에서만' },
  { id: 'always', label: '항상' },
  { id: 'never', label: '미리 받지 않음' },
];

export type PlanView = 'plan' | 'actual';

/** 강조색: theme는 테마마다 정한 기본(밝게 · 어둡게 · 네이비는 초록, 스톤은 검정, 고대비는 노랑, 색 테마는 그 테마의 색, 사용자 테마는 고른 강조색) */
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
/**
 * 지도 바다: theme는 테마마다 정한 하늘색(tokens.css의 --map-sea-theme).
 * 파랑 · 청록 · 회색은 빛깔만 정하고 밝기는 지금 테마의 땅 · 경고 · 강조에 맞춘다(themeColors.fitSea).
 * custom은 밝은 테마 · 어두운 테마에 따로 고른 두 색을 그대로 쓴다(땅과 잘 구분되지 않으면 설정 화면이 알려 준다).
 */
export type Sea = 'theme' | 'blue' | 'teal' | 'gray' | 'custom';
export const SEA_IDS: Sea[] = ['theme', 'blue', 'teal', 'gray', 'custom'];
/** 밝은 테마 · 어두운 테마에 쓰는 바다 색 한 쌍(#rrggbb) */
export interface SeaPair {
  light: string;
  dark: string;
}
export const SEA_PRESETS: { id: Exclude<Sea, 'theme' | 'custom'>; label: string; base: SeaPair }[] = [
  { id: 'blue', label: '파랑', base: { light: '#a3c0f0', dark: '#2a4f8a' } },
  { id: 'teal', label: '청록', base: { light: '#a3d9d6', dark: '#24605f' } },
  { id: 'gray', label: '회색', base: { light: '#c3c8cc', dark: '#4a5054' } },
];
/** 바다를 처음 직접 고를 때의 색: 밝게 · 어둡게 테마의 하늘색 */
export const DEFAULT_CUSTOM_SEA: SeaPair = { ...SKY };
export type FontId = 'plex' | 'system' | 'serif';
export const FONTS: { id: FontId; label: string; stack: string }[] = [
  { id: 'plex', label: '기본', stack: "'IBM Plex Sans KR', 'Malgun Gothic', '맑은 고딕', system-ui, sans-serif" },
  { id: 'system', label: '고딕', stack: "system-ui, 'Malgun Gothic', '맑은 고딕', 'Apple SD Gothic Neo', sans-serif" },
  { id: 'serif', label: '명조', stack: "'Noto Serif KR', 'Nanum Myeongjo', 'Batang', '바탕', serif" },
];

const KEY = 'plans_settings_v1';
/** 사용자 테마를 처음 고를 때의 색: 옅은 민트 바탕 · 짙은 청록 글자 · 청록 강조 */
export const DEFAULT_CUSTOM_THEME: CustomTheme = { bg: '#edf5f2', fg: '#14302a', accent: '#0d7a6b' };
export const DEFAULTS: Settings = {
  theme: 'system',
  customTheme: DEFAULT_CUSTOM_THEME,
  panelOpen: true,
  panelWidth: PANEL_W_DEFAULT,
  railSide: 'right',
  mapApp: 'naver',
  textScale: 1,
  memoOpacity: 0.75,
  memoScale: 1,
  accent: 'theme',
  laneColor: 'muted',
  font: 'plex',
  mapDefault: 'region',
  mapRoadLevel: 1,
  mapShowLegend: 'auto',
  mapShowTitlebar: true,
  mapSubway: false,
  mapFontScale: 1,
  mapLayout: 'auto',
  mapVerticalOrder: 'map-first',
  mapSplitSide: 'left',
  mapSplitW: null,
  mapSplitH: null,
  showMoves: true,
  showPlanB: false,
  travelBy: {},
  dimPast: false,
  highlightNow: true,
  planView: 'plan',
  sea: 'theme',
  customSea: DEFAULT_CUSTOM_SEA,
  mapPinned: false,
  hideEditIcon: false,
  mapPrefetch: null,
  yearShowWeekday: true,
  yearShowMonthUnit: true,
  yearShowHoliday: true,
  categories: DEFAULT_CATEGORIES.map((c) => ({ ...c })),
};
const clamp = (v: unknown, lo: number, hi: number, d: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d;
const round10 = (v: number) => Math.round(v * 10) / 10;

/** 사용자 테마 색 읽기: 세 색 모두 #rrggbb여야 하고, 하나라도 어긋나면 처음 색으로 */
function readCustomTheme(v: unknown): CustomTheme {
  const c = v as Partial<CustomTheme> | null;
  if (c && typeof c === 'object' && [c.bg, c.fg, c.accent].every((x) => typeof x === 'string' && HEX_RE.test(x))) {
    return { bg: c.bg!.toLowerCase(), fg: c.fg!.toLowerCase(), accent: c.accent!.toLowerCase() };
  }
  return { ...DEFAULT_CUSTOM_THEME };
}
/** 직접 고른 바다 두 색 읽기: 둘 다 #rrggbb여야 하고, 하나라도 어긋나면 처음 색(하늘색)으로 */
function readSeaPair(v: unknown): SeaPair {
  const c = v as Partial<SeaPair> | null;
  if (c && typeof c === 'object' && [c.light, c.dark].every((x) => typeof x === 'string' && HEX_RE.test(x))) {
    return { light: c.light!.toLowerCase(), dark: c.dark!.toLowerCase() };
  }
  return { ...DEFAULT_CUSTOM_SEA };
}

/** 예전 textSize('small'|'normal'|'large')에서 textScale(숫자)로 호환 변환 */
function readTextScale(raw: Record<string, unknown>): number {
  if (typeof raw.textScale === 'number' && Number.isFinite(raw.textScale)) {
    return round10(clamp(raw.textScale, FONT_SCALE_MIN, FONT_SCALE_MAX, DEFAULTS.textScale));
  }
  if (raw.textSize === 'small') return 0.9;
  if (raw.textSize === 'large') return 1.1;
  return DEFAULTS.textScale;
}

function readCategories(v: unknown): PlanCategory[] {
  if (!Array.isArray(v) || v.length === 0) return DEFAULT_CATEGORIES.map((c) => ({ ...c }));
  const out: PlanCategory[] = [];
  for (const raw of v) {
    if (!raw || typeof raw !== 'object') continue;
    const c = raw as Partial<PlanCategory>;
    if (typeof c.id === 'string' && c.id.trim() && typeof c.name === 'string' && c.name.trim() && typeof c.color === 'string' && HEX_RE.test(c.color)) {
      out.push({ id: c.id.trim(), name: c.name.trim(), color: c.color.toUpperCase() });
    }
  }
  return out.length ? out : DEFAULT_CATEGORIES.map((c) => ({ ...c }));
}

export function loadSettings(): Settings {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '{}') as Partial<Settings> & Record<string, unknown>;
    const roadLv = raw.mapRoadLevel === 0 || raw.mapRoadLevel === 1 || raw.mapRoadLevel === 2 ? raw.mapRoadLevel : DEFAULTS.mapRoadLevel;
    const legendPref: MapLegendPref =
      raw.mapShowLegend === 'true' || raw.mapShowLegend === 'false' || raw.mapShowLegend === 'auto'
        ? raw.mapShowLegend
        : DEFAULTS.mapShowLegend;
    return {
      theme: THEME_IDS.includes(raw.theme as Theme) ? (raw.theme as Theme) : DEFAULTS.theme,
      customTheme: readCustomTheme(raw.customTheme),
      panelOpen: typeof raw.panelOpen === 'boolean' ? raw.panelOpen : DEFAULTS.panelOpen,
      panelWidth: Math.round(clamp(raw.panelWidth, PANEL_W_MIN, PANEL_W_MAX, DEFAULTS.panelWidth)),
      railSide: raw.railSide === 'left' || raw.railSide === 'right' ? raw.railSide : DEFAULTS.railSide,
      mapApp: MAP_APPS.includes(raw.mapApp as MapApp) ? (raw.mapApp as MapApp) : DEFAULTS.mapApp,
      textScale: readTextScale(raw),
      memoOpacity: clamp(raw.memoOpacity, 0.3, 1, DEFAULTS.memoOpacity),
      memoScale: clamp(raw.memoScale, 0.8, 1.2, DEFAULTS.memoScale),
      accent: ACCENTS.some((a) => a.id === raw.accent) ? (raw.accent as Accent) : DEFAULTS.accent,
      laneColor: LANE_COLORS.some((a) => a.id === raw.laneColor) ? (raw.laneColor as LaneColor) : DEFAULTS.laneColor,
      font: FONTS.some((a) => a.id === raw.font) ? (raw.font as FontId) : DEFAULTS.font,
      mapDefault: raw.mapDefault === 'street' ? 'street' : 'region',
      mapRoadLevel: roadLv,
      mapShowLegend: legendPref,
      mapShowTitlebar: typeof raw.mapShowTitlebar === 'boolean' ? raw.mapShowTitlebar : DEFAULTS.mapShowTitlebar,
      mapSubway: raw.mapSubway === true,
      mapFontScale: round10(clamp(raw.mapFontScale, FONT_SCALE_MIN, FONT_SCALE_MAX, DEFAULTS.mapFontScale)),
      mapLayout: raw.mapLayout === 'vertical' || raw.mapLayout === 'split' || raw.mapLayout === 'auto' ? raw.mapLayout : DEFAULTS.mapLayout,
      mapVerticalOrder: raw.mapVerticalOrder === 'plan-first' ? 'plan-first' : 'map-first',
      mapSplitSide: raw.mapSplitSide === 'right' ? 'right' : 'left',
      mapSplitW: typeof raw.mapSplitW === 'number' && Number.isFinite(raw.mapSplitW) ? Math.round(clamp(raw.mapSplitW, 30, 75, 52)) : null,
      mapSplitH: typeof raw.mapSplitH === 'number' && Number.isFinite(raw.mapSplitH) ? Math.round(clamp(raw.mapSplitH, 300, 900, 550)) : null,
      showMoves: typeof raw.showMoves === 'boolean' ? raw.showMoves : DEFAULTS.showMoves,
      showPlanB: typeof raw.showPlanB === 'boolean' ? raw.showPlanB : DEFAULTS.showPlanB,
      travelBy: Object.fromEntries(Object.entries(raw.travelBy && typeof raw.travelBy === 'object' ? raw.travelBy : {}).filter(([, v]) => v === 'car' || v === 'transit')),
      dimPast: typeof raw.dimPast === 'boolean' ? raw.dimPast : DEFAULTS.dimPast,
      highlightNow: typeof raw.highlightNow === 'boolean' ? raw.highlightNow : DEFAULTS.highlightNow,
      planView: raw.planView === 'actual' ? 'actual' : 'plan',
      sea: SEA_IDS.includes(raw.sea as Sea) ? (raw.sea as Sea) : DEFAULTS.sea,
      customSea: readSeaPair(raw.customSea),
      mapPinned: raw.mapPinned === true,
      hideEditIcon: raw.hideEditIcon === true,
      mapPrefetch: MAP_PREFETCH_OPTIONS.some((o) => o.id === raw.mapPrefetch) ? (raw.mapPrefetch as MapPrefetch) : null,
      yearShowWeekday: typeof raw.yearShowWeekday === 'boolean' ? raw.yearShowWeekday : DEFAULTS.yearShowWeekday,
      yearShowMonthUnit: typeof raw.yearShowMonthUnit === 'boolean' ? raw.yearShowMonthUnit : DEFAULTS.yearShowMonthUnit,
      yearShowHoliday: typeof raw.yearShowHoliday === 'boolean' ? raw.yearShowHoliday : DEFAULTS.yearShowHoliday,
      categories: readCategories(raw.categories),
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
  // 사용자 테마의 색은 applyLook이 넣는다(세 색이 바뀔 때도 다시 넣어야 하므로). 다른 테마로 가면 여기서 바로 지운다
  if (theme !== 'custom') applyCustomTheme(null);
  syncSystemBars();
}

/** 지금 :root의 style에 넣어 둔 사용자 테마(같은 값을 다시 넣지 않으려고 기억) */
let appliedCustom = '';

/** 사용자 테마의 계산한 토큰을 :root의 style에 넣거나(c), 지운다(null). 바뀌었으면 폰 막대 색도 다시 맞춘다 */
function applyCustomTheme(c: CustomTheme | null) {
  const key = c ? `${c.bg}${c.fg}${c.accent}` : '';
  if (key === appliedCustom) return;
  appliedCustom = key;
  const st = document.documentElement.style;
  if (!c) {
    for (const v of CUSTOM_VARS) st.removeProperty(v);
    st.removeProperty('color-scheme');
  } else {
    for (const [k, v] of Object.entries(deriveTheme(c))) st.setProperty(k, v);
  }
  syncSystemBars();
}

/**
 * 폰의 위 막대(시계 · 배터리)와 아래 막대(홈 · 뒤로)를 본문과 이어지는 색으로 둔다(WebApp Common GUI 「폰 시스템 막대」).
 * Android: theme-color를 헤더 바탕(--sunken)으로. 테마를 바꿀 때마다 다시 맞춘다.
 * iOS 홈 화면 앱: 위 막대는 투명(black-translucent)이라 헤더가 그 밑까지 깔리고, 여백은 CSS의 safe-area가 맡는다.
 */
export function syncSystemBars() {
  const color = getComputedStyle(document.documentElement).getPropertyValue(window.matchMedia(`(max-width: ${BP.phone}px)`).matches ? '--bg' : '--sunken').trim();
  if (!color) return;
  if (isNative && /^#[0-9a-f]{6}$/i.test(color)) void callNative('bars', { color }).catch(() => {});
  const metas = document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]');
  metas.forEach((m, i) => {
    if (i === 0) {
      m.removeAttribute('media');
      m.content = color;
    } else m.remove();
  });
}

/** 지금 :root의 색에서 바다 맞추기에 쓸 값(땅 · 경고 · 강조 · 흐린 글자 · 표면과 밝기)을 읽는다 */
export function readSeaContext(): SeaContext {
  const cs = getComputedStyle(document.documentElement);
  const v = (name: string) => cs.getPropertyValue(name).trim().toLowerCase();
  return { dark: cs.colorScheme.includes('dark'), land: v('--sunken'), marks: [v('--alert'), v('--accent')], muted: v('--muted'), surface: v('--surface') };
}

/** 고른 바다 색이 지금 테마에서 쓸 값. 테마 기본이면 null(tokens.css의 --map-sea-theme) */
export function seaColor(s: Pick<Settings, 'sea' | 'customSea'>, ctx: SeaContext): string | null {
  const tone = ctx.dark ? 'dark' : 'light';
  if (s.sea === 'custom') return s.customSea[tone];
  const p = SEA_PRESETS.find((x) => x.id === s.sea);
  return p ? fitSea(p.base[tone], ctx) : null;
}

/** 마지막으로 넣은 바다 설정(기기의 밝기가 바뀌면 다시 맞추려고 기억) */
let lastSea: Pick<Settings, 'sea' | 'customSea'> | null = null;

/** 지도 바다: 테마 기본이 아니면 지금 테마에 맞는 값을 --map-sea로 :root의 style에 넣는다. 테마 · 강조색을 넣은 뒤에 불러야 한다 */
function applySea(s: Pick<Settings, 'sea' | 'customSea'>) {
  lastSea = s;
  const st = document.documentElement.style;
  const c = s.sea === 'theme' ? null : seaColor(s, readSeaContext());
  if (c) st.setProperty('--map-sea', c);
  else st.removeProperty('--map-sea');
}
// 「시스템」 테마는 기기의 밝기를 따르므로, 기기가 밝음 ↔ 어두움으로 바뀌면 바다도 그쪽 색으로 다시 맞춘다
if (typeof window !== 'undefined' && window.matchMedia) {
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (lastSea) applySea(lastSea);
  });
}

/** 글자 크기 · 메모 진하기 · 메모 크기 · 강조색 · 사용자 테마의 색 · 지도 바다 · 패널 폭을 화면 전체의 CSS 변수로 */
export function applyLook(
  s: Pick<Settings, 'theme' | 'customTheme' | 'textScale' | 'memoOpacity' | 'memoScale' | 'accent' | 'laneColor' | 'font' | 'sea' | 'customSea' | 'panelWidth'>,
) {
  applyCustomTheme(s.theme === 'custom' ? s.customTheme : null);
  const st = document.documentElement.style;
  const acc = ACCENTS.find((a) => a.id === s.accent);
  if (acc && acc.id !== 'theme') st.setProperty('--accent', acc.color);
  else st.removeProperty('--accent');
  st.setProperty('--lane', s.laneColor === 'muted' ? 'var(--muted)' : `var(--${s.laneColor})`);
  st.setProperty('--lane-opacity', s.laneColor === 'muted' ? '0.35' : '0.7');
  // 모바일 시제품: 글꼴을 따로 고르지 않았으면 폰의 기본 글꼴(ios.css)
  if (s.font === DEFAULTS.font && window.matchMedia(`(max-width: ${BP.phone}px)`).matches) st.removeProperty('--font-body');
  else st.setProperty('--font-body', FONTS.find((f) => f.id === s.font)?.stack ?? FONTS[0].stack);
  st.setProperty('--text-scale', String(s.textScale));
  st.setProperty('--memo-opacity', String(s.memoOpacity));
  st.setProperty('--memo-scale', String(s.memoScale));
  st.setProperty('--panel-w', `${s.panelWidth}px`);
  // 바다는 땅 · 강조색을 보고 맞추므로 맨 끝에
  applySea(s);
}

/** 화면 어디서나 설정을 읽는다(App이 넣어 준다) */
export const SettingsContext = createContext<Settings>(DEFAULTS);
export const useSettings = () => useContext(SettingsContext);
export const SettingsPatchContext = createContext<(patch: Partial<Settings>) => void>(() => {});
export const usePatchSettings = () => useContext(SettingsPatchContext);
