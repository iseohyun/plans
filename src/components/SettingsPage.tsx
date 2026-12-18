import { ACCENTS, DEFAULTS, FONTS, LANE_COLORS, TEXT_SIZES, type Settings, type TextSize } from '../services/settings';
import { Icon } from './Icon';
import { SeaPicker } from './SeaPicker';
import { MapAppPicker, Seg, ThemeIcons } from './SettingsParts';
import { ThemeEditor } from './ThemeEditor';
import { PrefetchModeSetting, SavedMapData } from './MapPrefetch';
import { usePrefetch } from '../services/mapPrefetch';
import styles from './Settings.module.css';

const TEXT_LABEL: Record<TextSize, string> = { small: '작게', normal: '보통', large: '크게' };

/**
 * 설정 페이지(오른쪽 레일의 설정): 테마 · 지도 바다 · 지도 미리 받기 · 저장한 지도 자료 · 지도 앱 · 글자 크기 · 이동 메모의 진하기와 크기.
 * 바꾸면 바로 적용되고 이 기기에 기억한다.
 */
export function SettingsPage({ settings, onChange, onBack }: { settings: Settings; onChange: (patch: Partial<Settings>) => void; onBack: () => void }) {
  const { state: prefetch, progress } = usePrefetch();
  return (
    <div className={styles.page}>
      {/* 제목 오른쪽 끝에 되돌아가기(사용자 결정, 2026-12-11) */}
      <div className={styles.titleRow}>
        <h2>설정</h2>
        <button type="button" className={styles.back} onClick={onBack} title="되돌아가기" aria-label="되돌아가기">
          <Icon name="back" />
        </button>
      </div>
      <section className={styles.section}>
        <h3>테마</h3>
        <ThemeIcons theme={settings.theme} onTheme={(theme) => onChange({ theme })} />
        {/* 사용자 테마를 고르면 바로 아래에서 세 색을 고친다 */}
        {settings.theme === 'custom' && (
          <ThemeEditor value={settings.customTheme} onChange={(customTheme) => onChange({ customTheme })} />
        )}
      </section>
      <section className={styles.section}>
        <h3>지도 바다</h3>
        <p className={styles.muted} style={{ margin: 0 }}>행정경계 지도의 바다 색입니다. 거리 지도의 바다는 지도 그림에 들어 있어 바뀌지 않습니다.</p>
        <SeaPicker settings={settings} onChange={onChange} />
      </section>
      {/* 지도 자료를 받는 앱은 「지도 바다」 아래에 두 줄(WebApp 「설정」 · 「지도」 「미리 받기」) */}
      <section className={styles.section}>
        <h3>지도 미리 받기</h3>
        <p className={styles.muted} style={{ margin: 0 }}>
          앞으로 30일 안의 여행 지도(나라 · 지역 경계, 큰길)를 미리 받아 두면 통신이 약한 곳에서도 지도가 보입니다. 거리 지도 그림은 받지 않습니다.
        </p>
        <PrefetchModeSetting value={settings.mapPrefetch} onChange={(mapPrefetch) => onChange({ mapPrefetch })} state={prefetch} />
      </section>
      <section className={styles.section}>
        <h3>저장한 지도 자료</h3>
        <SavedMapData state={prefetch} progress={progress} />
      </section>
      <section className={styles.section}>
        <h3>지도 앱</h3>
        <p className={styles.muted} style={{ margin: 0 }}>위치를 누르면 이 앱으로 엽니다. 해외 위치는 고른 앱과 상관없이 구글 지도로 엽니다(네이버 · 카카오는 해외 지도가 거의 없습니다).</p>
        <MapAppPicker mapApp={settings.mapApp} onMapApp={(mapApp) => onChange({ mapApp })} />
      </section>
      <section className={styles.section}>
        <h3>글자 크기</h3>
        <Seg label="글자 크기" value={settings.textSize} onChange={(textSize) => onChange({ textSize })}
          options={TEXT_SIZES.map((t) => ({ id: t, label: TEXT_LABEL[t] }))} />
      </section>
      <section className={styles.section}>
        <h3>글꼴</h3>
        <Seg label="글꼴" value={settings.font} onChange={(font) => onChange({ font })} options={FONTS} />
      </section>
      <section className={styles.section}>
        <h3>강조색</h3>
        <p className={styles.muted} style={{ margin: 0 }}>고른 일정 · 지금 구간 선 · 단추에 쓰는 색입니다.</p>
        <div className={styles.swatches} role="radiogroup" aria-label="강조색">
          {ACCENTS.map((a) => (
            <button key={a.id} type="button" role="radio" aria-checked={settings.accent === a.id}
              className={`${styles.swatch} ${settings.accent === a.id ? styles.swatchOn : ''}`} onClick={() => onChange({ accent: a.id })}>
              <i style={{ background: a.color }} aria-hidden="true" />
              <span>{a.label}</span>
            </button>
          ))}
        </div>
      </section>
      <section className={styles.section}>
        <h3>타임라인 갈래 색</h3>
        <Seg label="타임라인 갈래 색" value={settings.laneColor} onChange={(laneColor) => onChange({ laneColor })} options={LANE_COLORS} />
      </section>
      <section className={styles.section}>
        <h3>이동 메모</h3>
        <p className={styles.muted} style={{ margin: 0 }}>타임라인에서 일정 사이에 보이는 「21분 · 3호선」 줄입니다.</p>
        <label className={styles.slider}>
          진하기
          <input type="range" min={0.3} max={1} step={0.05} value={settings.memoOpacity}
            onChange={(e) => onChange({ memoOpacity: Number(e.target.value) })} />
          <span className={styles.value}>{Math.round(settings.memoOpacity * 100)}%</span>
        </label>
        <label className={styles.slider}>
          크기
          <input type="range" min={0.8} max={1.2} step={0.05} value={settings.memoScale}
            onChange={(e) => onChange({ memoScale: Number(e.target.value) })} />
          <span className={styles.value}>{Math.round(settings.memoScale * 100)}%</span>
        </label>
        {/* 미리 보기: 일정 두 줄 사이의 이동 메모 */}
        <div className={styles.preview} aria-hidden="true">
          <div className={styles.pvEntry}><span className={styles.pvTime}>09:00</span>서울 → 부산</div>
          <div className={styles.pvMove}><span className={styles.pvTime}>21분</span><span className={styles.pvBy}>3호선</span></div>
          <div className={styles.pvEntry}><span className={styles.pvTime}>17:30</span>저녁 약속</div>
        </div>
        <button type="button" className={`${styles.seg} ${styles.reset}`} style={{ padding: '6px 14px' }}
          onClick={() => onChange({ memoOpacity: DEFAULTS.memoOpacity, memoScale: DEFAULTS.memoScale })}>
          메모 기본값으로
        </button>
      </section>
    </div>
  );
}
