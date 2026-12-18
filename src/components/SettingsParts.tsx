import type { CSSProperties } from 'react';
import { MAP_APPS, useSettings, type MapApp, type Settings, type Theme } from '../services/settings';
import { isDark } from '../services/themeColors';
import { showToast } from '../services/toast';
import styles from './Settings.module.css';

/**
 * 테마: 테마 아이콘 여섯 개씩 두 줄(사용자 결정, 2026-12-18 · 2026-12-19).
 * 1줄은 무채색 · 어두운 테마(시스템 · 밝게 · 어둡게 · 스톤 · 네이비 · 고대비), 2줄은 색이 있는 밝은 테마와 사용자 테마.
 * 아이콘의 모양과 색은 WebApp Common GUI 공유 파일 styles/theme-icon.css(theme-icon):
 * 밝은 테마는 흰 테두리, 어두운 테마는 어두운 테두리(지름의 1/8)에 테마색 알맹이, 시스템은 반반.
 */
export const THEMES: { id: Theme; label: string }[] = [
  { id: 'system', label: '시스템' },
  { id: 'light', label: '밝게' },
  { id: 'dark', label: '어둡게' },
  { id: 'gray', label: '스톤' },
  { id: 'navy', label: '네이비' },
  { id: 'contrast', label: '고대비' },
  { id: 'brown', label: '브라운' },
  { id: 'gold', label: '골드' },
  { id: 'purple', label: '퍼플' },
  { id: 'ivory', label: '아이보리' },
  { id: 'pink', label: '핑크' },
  { id: 'custom', label: '사용자' },
];

/** 사용자 테마 아이콘의 테두리: 고른 바탕이 어두우면 어두운 테두리, 밝으면 흰 테두리(theme-icon.css의 두 값) */
const RING_LIGHT = '#ffffff';
const RING_DARK = '#141615';

/**
 * 테마 아이콘 고르기. 현재 화면 설정 판과 설정 페이지가 같이 쓴다.
 * 바꾼 테마는 화면에 글을 남기지 않고 토스트로만 알린다(「테마: 퍼플」). customNote를 주면 사용자 테마일 때 뒤에 붙인다.
 */
export function ThemeIcons({ theme, onTheme, customNote }: { theme: Theme; onTheme: (t: Theme) => void; customNote?: string }) {
  // 사용자 테마 아이콘은 지금 고른 바탕(테두리) · 강조(알맹이)로 그린다(현재 화면 설정 판은 포털이지만 같은 설정 문맥 안)
  const { customTheme } = useSettings();
  const customStyle = {
    '--theme-ring': isDark(customTheme.bg) ? RING_DARK : RING_LIGHT,
    '--theme-core': customTheme.accent,
  } as CSSProperties;
  const pick = (t: (typeof THEMES)[number]) => {
    onTheme(t.id);
    showToast(`테마: ${t.label}${t.id === 'custom' && customNote ? ` · ${customNote}` : ''}`);
  };
  return (
    <div className={styles.discs} role="radiogroup" aria-label="테마">
      {THEMES.map((t) => (
        <button
          key={t.id}
          type="button"
          role="radio"
          aria-checked={theme === t.id}
          className={`theme-choice ${styles.discBtn}`}
          onClick={() => pick(t)}
          title={t.label}
        >
          <span className="theme-icon" data-theme-icon={t.id} style={t.id === 'custom' ? customStyle : undefined} aria-hidden="true" />
          <span className={`theme-name ${styles.discLabel}`}>{t.label}</span>
        </button>
      ))}
    </div>
  );
}

/** 지도 앱 고르기 그림: 앱 로고 대신 이름 첫 글자를 앱 색 동그라미에. 고른 것만 진하게 */
const MAP_APP_INFO: Record<MapApp, { label: string; mark: string }> = {
  naver: { label: '네이버 지도', mark: 'N' },
  kakao: { label: '카카오맵', mark: 'K' },
  google: { label: '구글 지도', mark: 'G' },
};

export function MapAppPicker({ mapApp, onMapApp }: { mapApp: MapApp; onMapApp: (a: MapApp) => void }) {
  return (
    <div className={styles.apps} role="radiogroup" aria-label="위치를 열 지도 앱">
      {MAP_APPS.map((a) => (
        <button
          key={a}
          type="button"
          role="radio"
          aria-checked={mapApp === a}
          className={`${styles.mapApp} ${mapApp === a ? styles.mapAppOn : ''}`}
          onClick={() => onMapApp(a)}
          title={MAP_APP_INFO[a].label}
        >
          <span className={`${styles.mapMark} ${styles[`mark_${a}`]}`} aria-hidden="true">{MAP_APP_INFO[a].mark}</span>
          <span className={styles.mapLabel}>{MAP_APP_INFO[a].label}</span>
        </button>
      ))}
    </div>
  );
}

/** 둘 중 하나 고르기(작은 알약 단추) */
export function Seg<T extends string>({ value, options, onChange, label }: {
  value: T; options: { id: T; label: string }[]; onChange: (v: T) => void; label: string;
}) {
  return (
    <div className={styles.seg} role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.id} type="button" role="radio" aria-checked={value === o.id}
          className={value === o.id ? styles.segOn : ''} onClick={() => onChange(o.id)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** 켜고 끄기 한 줄 */
export function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className={styles.toggle}>
      <span>{label}</span>
      <input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

/** 현재 화면 설정 · 플랜 화면: 지도 기본 보기 · 이동 메모 보이기 · 현재 일정 강조 · 지난 일정 흐리게 */
export function PlanScreenSettings({ settings, onChange }: { settings: Settings; onChange: (p: Partial<Settings>) => void }) {
  return (
    <div className={styles.screenList}>
      <div className={styles.toggle}>
        <span>지도 기본 보기</span>
        <Seg label="지도 기본 보기" value={settings.mapDefault} onChange={(mapDefault) => onChange({ mapDefault })}
          options={[{ id: 'region', label: '행정경계' }, { id: 'street', label: '거리 지도' }]} />
      </div>
      <Toggle label="이동 메모 보이기" checked={settings.showMoves} onChange={(showMoves) => onChange({ showMoves })} />
      <Toggle label="현재 일정 강조" checked={settings.highlightNow} onChange={(highlightNow) => onChange({ highlightNow })} />
      <Toggle label="지난 일정 흐리게" checked={settings.dimPast} onChange={(dimPast) => onChange({ dimPast })} />
    </div>
  );
}
