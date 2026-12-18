import { useEffect, useState, type ReactNode } from 'react';
import { DEFAULT_CUSTOM_THEME, type CustomTheme } from '../services/settings';
import { AAA_TEXT, AA_TEXT, AA_UI, HEX_RE, autoAccent, autoFg, themeChecks } from '../services/themeColors';
import { LEVEL_FILL } from './levels';
import styles from './Settings.module.css';

const fmt = (r: number) => `${r.toFixed(1)}:1`;

/** 대비 등급: 글자는 AA 4.5 · AAA 7, 강조는 선 · 그림 기준 3 */
function grade(ratio: number, kind: 'text' | 'ui'): string {
  if (ratio >= AAA_TEXT && kind === 'text') return 'AAA';
  if (ratio >= AA_TEXT) return 'AA';
  if (kind === 'ui' && ratio >= AA_UI) return '선 · 그림 AA';
  return '낮음';
}

/** 사용자 테마로 그린 지도 견본: 바다 · 아무도 안 간 땅 · 조금 · 보통 · 많이 */
const MAP_SWATCHES = [
  { label: '바다', fill: 'var(--map-sea)' },
  { label: '땅', fill: LEVEL_FILL[0] },
  { label: '조금', fill: LEVEL_FILL[1] },
  { label: '보통', fill: LEVEL_FILL[2] },
  { label: '많이', fill: LEVEL_FILL[4] },
];

/** 색 한 칸: 색 고르기 단추 + #rrggbb 글자 칸(맞는 값을 다 쓰면 바로 반영). 지도 바다를 직접 고를 때도 쓴다 */
export function ColorField({ label, value, onChange, note }: { label: string; value: string; onChange: (hex: string) => void; note?: ReactNode }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  return (
    <div className={styles.colorRow}>
      <label className={styles.colorPick}>
        <input type="color" value={value} onChange={(e) => onChange(e.target.value.toLowerCase())} />
        <span>{label}</span>
      </label>
      <input
        className={styles.hex}
        value={text}
        maxLength={7}
        spellCheck={false}
        autoComplete="off"
        aria-label={`${label} 색 값(#rrggbb)`}
        onChange={(e) => {
          const v = e.target.value.trim();
          setText(v);
          const hex = v.startsWith('#') ? v : `#${v}`;
          if (HEX_RE.test(hex)) onChange(hex.toLowerCase());
        }}
        onBlur={() => setText(value)}
      />
      {note}
    </div>
  );
}

/**
 * 사용자 테마 고치기(설정 페이지의 테마 아래, 사용자 테마를 골랐을 때만).
 * 바탕 · 글자 · 강조 세 색을 고르면 나머지는 themeColors.deriveTheme이 계산하고, 화면 전체가 바로 바뀐다.
 * 대비가 기준보다 낮으면 경고와 고치는 단추를 띄운다. 글자가 안 보이게 골라도 돌아올 수 있게 경고 상자는 테마와 상관없는 색으로 그린다.
 */
export function ThemeEditor({ value, onChange }: { value: CustomTheme; onChange: (c: CustomTheme) => void }) {
  const set = (patch: Partial<CustomTheme>) => onChange({ ...value, ...patch });
  const { fgBg, accentBg, fgOk, accentOk } = themeChecks(value);
  return (
    <div className={styles.themeEdit}>
      <p className={styles.muted} style={{ margin: 0 }}>세 색을 고르면 표면 · 선 · 흐린 글자 · 요일 · 지도 바다 같은 나머지 색은 저절로 맞춥니다.</p>
      <ColorField label="바탕" value={value.bg} onChange={(bg) => set({ bg })} />
      <ColorField
        label="글자"
        value={value.fg}
        onChange={(fg) => set({ fg })}
        note={<span className={fgOk ? styles.ratio : styles.ratioLow}>바탕과 {fmt(fgBg)} · {grade(fgBg, 'text')}</span>}
      />
      <ColorField
        label="강조"
        value={value.accent}
        onChange={(accent) => set({ accent })}
        note={<span className={accentOk ? styles.ratio : styles.ratioLow}>바탕과 {fmt(accentBg)} · {grade(accentBg, 'ui')}</span>}
      />
      <div role="status" aria-live="polite" className={styles.warnList}>
        {!fgOk && (
          <p className={styles.warn}>
            <span>글자가 바탕과 잘 구별되지 않습니다. 대비 {fmt(fgBg)}, 4.5:1 이상이 좋습니다.</span>
            <button type="button" onClick={() => set({ fg: autoFg(value.bg) })}>글자색 자동</button>
            <button type="button" onClick={() => onChange({ ...DEFAULT_CUSTOM_THEME })}>처음 색으로</button>
          </p>
        )}
        {!accentOk && (
          <p className={styles.warn}>
            <span>강조색이 바탕과 잘 구별되지 않습니다. 대비 {fmt(accentBg)}, 3:1 이상이 좋습니다.</span>
            <button type="button" onClick={() => set({ accent: autoAccent(value.accent, value.bg) })}>강조색 맞추기</button>
          </p>
        )}
      </div>
      <div className={styles.mapPv} aria-hidden="true">
        <span className={styles.mapPvName}>지도</span>
        {MAP_SWATCHES.map((s) => (
          <span key={s.label} className={styles.mapPvItem}>
            <i style={{ background: s.fill }} />
            {s.label}
          </span>
        ))}
      </div>
      <div className={styles.editBtns}>
        <button type="button" onClick={() => set({ bg: value.fg, fg: value.bg })}>바탕 · 글자 맞바꾸기</button>
        <button type="button" onClick={() => onChange({ ...DEFAULT_CUSTOM_THEME })}>처음 색으로</button>
      </div>
    </div>
  );
}
