import type { CSSProperties } from 'react';
import {
  FONT_SCALE_MAX,
  FONT_SCALE_MIN,
  FONT_SCALE_STEP,
  MAP_APPS,
  MAP_LAYOUTS,
  MAP_ROAD_LEVELS,
  MAP_SPLIT_SIDES,
  MAP_VERTICAL_ORDERS,
  stepScale,
  useSettings,
  type MapApp,
  type MapLegendPref,
  type MapRoadLevel,
  type Settings,
  type Theme,
} from '../services/settings';
import { isDark } from '../services/themeColors';
import { showToast } from '../services/toast';
import { BP } from '../constants/breakpoints';
import styles from './Settings.module.css';

/**
 * 테마 12종 (WebApp Common GUI 체크리스트 필수).
 * 모양·색·아이콘 전용 표시(이름은 title과 읽어 주기로만)는 공유 파일 styles/theme-icon.css를 따른다.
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
 * 모든 화면에서 아이콘만 보이며 이름은 title과 읽어 주기로만 남긴다(theme-icon.css).
 */
export function ThemeIcons({ theme, onTheme, customNote }: { theme: Theme; onTheme: (t: Theme) => void; customNote?: string }) {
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
          <span className="theme-name">{t.label}</span>
        </button>
      ))}
    </div>
  );
}

/** 지도 앱 고르기 그림: 40px 둥근 사각 브랜드 마크. 선택된 앱만 컬러 · 진하게 + 바깥 고리, 나머지는 흑백 · 흐리게 */
const MAP_APP_INFO: Record<MapApp, { label: string; mark: string }> = {
  naver: { label: '네이버 지도', mark: 'N' },
  kakao: { label: '카카오맵', mark: 'K' },
  google: { label: '구글 지도', mark: 'G' },
  apple: { label: '애플 지도', mark: 'A' },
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

/** 알약형 세그먼트 단추 */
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

/** 중첩 글자 크기 조절: 더 작게 · 기본크기 · 더 크게 + 현재 수치 (70% ~ 160%) */
export function ScaleControl({
  value,
  onChange,
  label,
}: {
  value: number;
  onChange: (v: number) => void;
  label: string;
}) {
  const pct = Math.round(value * 100);
  return (
    <div className={styles.scaleRow} role="group" aria-label={label}>
      <button
        type="button"
        className={styles.pillBtn}
        disabled={value <= FONT_SCALE_MIN}
        onClick={() => onChange(stepScale(value, -FONT_SCALE_STEP))}
      >
        더 작게
      </button>
      <button
        type="button"
        className={`${styles.pillBtn} ${pct === 100 ? styles.pillOn : ''}`}
        onClick={() => onChange(1)}
      >
        기본크기
      </button>
      <button
        type="button"
        className={styles.pillBtn}
        disabled={value >= FONT_SCALE_MAX}
        onClick={() => onChange(stepScale(value, FONT_SCALE_STEP))}
      >
        더 크게
      </button>
      <span className={styles.scaleVal} aria-live="polite">{pct}%</span>
    </div>
  );
}

/** 도로 표시 원형 버튼(0 · 1 · 2, 텍스트 미표시 표준) */
export function RoadLevelButtons({
  value,
  onChange,
}: {
  value: MapRoadLevel;
  onChange: (v: MapRoadLevel) => void;
}) {
  return (
    <div className={styles.inlineBtns} role="group" aria-label="도로 표시 단계">
      {MAP_ROAD_LEVELS.map((o) => (
        <button
          key={o.id}
          type="button"
          className="cg-map-pop-circle"
          aria-pressed={value === o.id}
          title={o.title}
          aria-label={o.title}
          onClick={() => onChange(o.id)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** 범례 현재 켜짐 여부 계산 (auto면 모바일 꺼짐 · 그 밖 켜짐) */
export function isLegendShown(pref: MapLegendPref): boolean {
  if (pref === 'true') return true;
  if (pref === 'false') return false;
  return typeof window === 'undefined' ? true : window.innerWidth > BP.phone;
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

/** 체크 칩 줄(범례 · 타이틀바 · 잔디 설정 등) */
export function CheckChip({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className={styles.checkChip}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}</span>
    </label>
  );
}

/** 잔디(1년 보기) 설정 3종: 요일표시 · 월 표시 · 휴일표시 (상단 설정 · 상세설정 공용) */
export function YearSettingsChips({ settings, onChange }: { settings: Settings; onChange: (p: Partial<Settings>) => void }) {
  return (
    <div className={styles.chipLine}>
      <CheckChip label="요일표시" checked={settings.yearShowWeekday} onChange={(yearShowWeekday) => onChange({ yearShowWeekday })} />
      <CheckChip label="월 표시" checked={settings.yearShowMonthUnit} onChange={(yearShowMonthUnit) => onChange({ yearShowMonthUnit })} />
      <CheckChip label="휴일표시" checked={settings.yearShowHoliday} onChange={(yearShowHoliday) => onChange({ yearShowHoliday })} />
    </div>
  );
}

/** 현재 화면 설정 · home 화면: 잔디 표시 + 지도(도로 · 범례 · 글자 크기) */
export function HomeScreenSettings({ settings, onChange }: { settings: Settings; onChange: (p: Partial<Settings>) => void }) {
  return (
    <div className={styles.screenList}>
      <div className={styles.screenRow}>
        <span className={styles.screenLabel}>잔디</span>
        <YearSettingsChips settings={settings} onChange={onChange} />
      </div>
      <div className={styles.screenRow}>
        <span className={styles.screenLabel}>도로 표시</span>
        <RoadLevelButtons value={settings.mapRoadLevel} onChange={(mapRoadLevel) => onChange({ mapRoadLevel })} />
      </div>
      <div className={styles.screenRow}>
        <span className={styles.screenLabel}>지도 표시</span>
        <div className={styles.chipLine}>
          <CheckChip
            label="범례"
            checked={isLegendShown(settings.mapShowLegend)}
            onChange={(on) => onChange({ mapShowLegend: on ? 'true' : 'false' })}
          />
        </div>
      </div>
      <div className={styles.screenRow}>
        <span className={styles.screenLabel}>지도 글자</span>
        <ScaleControl label="지도 글자 크기" value={settings.mapFontScale} onChange={(mapFontScale) => onChange({ mapFontScale })} />
      </div>
      <div className={styles.screenRow}>
        <span className={styles.screenLabel}>지도 배치</span>
        <Seg label="지도 배치" value={settings.mapLayout} onChange={(mapLayout) => onChange({ mapLayout })} options={MAP_LAYOUTS} />
      </div>
      <div className={styles.screenRow}>
        <span className={styles.screenLabel}>세로 순서</span>
        <Seg label="세로 순서" value={settings.mapVerticalOrder} onChange={(mapVerticalOrder) => onChange({ mapVerticalOrder })} options={MAP_VERTICAL_ORDERS} />
      </div>
      <div className={styles.screenRow}>
        <span className={styles.screenLabel}>2단 지도 위치</span>
        <Seg label="2단 지도 위치" value={settings.mapSplitSide} onChange={(mapSplitSide) => onChange({ mapSplitSide })} options={MAP_SPLIT_SIDES} />
      </div>
    </div>
  );
}

/** 현재 화면 설정 · 플랜 화면: 지도(레이어 · 도로 · 범례 · 타이틀바 · 글자 크기) + 타임라인 표시 (전체 설정과 100% 동기화) */
export function PlanScreenSettings({ settings, onChange }: { settings: Settings; onChange: (p: Partial<Settings>) => void }) {
  return (
    <div className={styles.screenList}>
      <div className={styles.screenRow}>
        <span className={styles.screenLabel}>지도 기본</span>
        <Seg
          label="지도 기본 보기"
          value={settings.mapDefault}
          onChange={(mapDefault) => onChange({ mapDefault })}
          options={[{ id: 'region', label: '행정구역도' }, { id: 'street', label: '거리 지도' }]}
        />
      </div>
      <div className={styles.screenRow}>
        <span className={styles.screenLabel}>도로 표시</span>
        <RoadLevelButtons value={settings.mapRoadLevel} onChange={(mapRoadLevel) => onChange({ mapRoadLevel })} />
      </div>
      <div className={styles.screenRow}>
        <span className={styles.screenLabel}>지도 표시</span>
        <div className={styles.chipLine}>
          <CheckChip
            label="범례"
            checked={isLegendShown(settings.mapShowLegend)}
            onChange={(on) => onChange({ mapShowLegend: on ? 'true' : 'false' })}
          />
          <CheckChip
            label="지도 타이틀바"
            checked={settings.mapShowTitlebar}
            onChange={(mapShowTitlebar) => onChange({ mapShowTitlebar })}
          />
        </div>
      </div>
      <div className={styles.screenRow}>
        <span className={styles.screenLabel}>지도 글자</span>
        <ScaleControl label="지도 글자 크기" value={settings.mapFontScale} onChange={(mapFontScale) => onChange({ mapFontScale })} />
      </div>
      <div className={styles.screenRow}>
        <span className={styles.screenLabel}>지도 배치</span>
        <Seg label="지도 배치" value={settings.mapLayout} onChange={(mapLayout) => onChange({ mapLayout })} options={MAP_LAYOUTS} />
      </div>
      <div className={styles.screenRow}>
        <span className={styles.screenLabel}>세로 순서</span>
        <Seg label="세로 순서" value={settings.mapVerticalOrder} onChange={(mapVerticalOrder) => onChange({ mapVerticalOrder })} options={MAP_VERTICAL_ORDERS} />
      </div>
      <div className={styles.screenRow}>
        <span className={styles.screenLabel}>2단 지도 위치</span>
        <Seg label="2단 지도 위치" value={settings.mapSplitSide} onChange={(mapSplitSide) => onChange({ mapSplitSide })} options={MAP_SPLIT_SIDES} />
      </div>
      <Toggle label="이동 메모 보이기" checked={settings.showMoves} onChange={(showMoves) => onChange({ showMoves })} />
      <Toggle label="Plan B 보이기" checked={settings.showPlanB} onChange={(showPlanB) => onChange({ showPlanB })} />
      <Toggle label="현재 일정 강조" checked={settings.highlightNow} onChange={(highlightNow) => onChange({ highlightNow })} />
      <Toggle label="지난 일정 흐리게" checked={settings.dimPast} onChange={(dimPast) => onChange({ dimPast })} />
    </div>
  );
}
