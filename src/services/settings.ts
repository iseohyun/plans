/** 설정 기억. 읽기·쓰기에 실패해도 기본값으로 동작하고 경고만 남긴다. */
export type Theme = 'system' | 'light' | 'dark' | 'gray' | 'navy';
export interface Settings { theme: Theme; panelOpen: boolean; panelView: 'loc' | 'date' }

const KEY = 'plans_settings_v1';
const DEFAULTS: Settings = { theme: 'system', panelOpen: true, panelView: 'loc' };
const THEMES: Theme[] = ['system', 'light', 'dark', 'gray', 'navy'];

export function loadSettings(): Settings {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '{}') as Partial<Settings>;
    return {
      theme: THEMES.includes(raw.theme as Theme) ? (raw.theme as Theme) : DEFAULTS.theme,
      panelOpen: typeof raw.panelOpen === 'boolean' ? raw.panelOpen : DEFAULTS.panelOpen,
      panelView: raw.panelView === 'date' ? 'date' : 'loc',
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
}
