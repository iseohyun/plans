import { useEffect, useState } from 'react';
import { DEFAULT_CUSTOM_SEA, SEA_PRESETS, readSeaContext, type Sea, type Settings } from '../services/settings';
import { SEA_LAND, contrast, fitSea, type SeaContext } from '../services/themeColors';
import { ColorField } from './ThemeEditor';
import styles from './Settings.module.css';

const fmt = (r: number) => `${r.toFixed(1)}:1`;
const TONE_LABEL = { light: '밝은', dark: '어두운' } as const;

/**
 * 지금 테마의 색(땅 · 경고 · 강조 · 밝기)을 화면에서 읽는다.
 * 테마 · 강조색이 바뀌면 App이 :root를 고친 뒤(같은 차례의 effect가 끝난 뒤)에 다시 읽고, 기기의 밝기가 바뀌어도 다시 읽는다.
 */
function useSeaContext(key: string): SeaContext | null {
  const [ctx, setCtx] = useState<SeaContext | null>(null);
  useEffect(() => {
    const t = window.setTimeout(() => setCtx(readSeaContext()), 0);
    return () => window.clearTimeout(t);
  }, [key]);
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => setCtx(readSeaContext());
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return ctx;
}

/**
 * 설정 페이지의 「지도 바다」: 하늘(테마 기본) · 파랑 · 청록 · 회색 · 직접.
 * 파랑 · 청록 · 회색은 지금 테마에 맞춘 밝기로 보여 준다. 직접은 밝은 테마 · 어두운 테마 두 색을 따로 고르고,
 * 지금 테마 쪽 색이 땅과 잘 구분되지 않으면 경고와 「땅과 구분되게 맞추기」를 띄운다(막지는 않는다).
 */
export function SeaPicker({ settings, onChange }: { settings: Settings; onChange: (patch: Partial<Settings>) => void }) {
  const { sea, customSea, theme, customTheme, accent } = settings;
  const ctx = useSeaContext([theme, customTheme.bg, customTheme.fg, customTheme.accent, accent].join('|'));
  const tone = ctx?.dark ? 'dark' : 'light';
  const options: { id: Sea; label: string; color: string }[] = [
    { id: 'theme', label: '하늘(기본)', color: 'var(--map-sea-theme)' },
    ...SEA_PRESETS.map((p) => ({ id: p.id, label: p.label, color: ctx ? fitSea(p.base[tone], ctx) : p.base[tone] })),
    { id: 'custom', label: '직접', color: customSea[tone] },
  ];
  const land = ctx ? contrast(customSea[tone], ctx.land) : 0;
  const landOk = !ctx || land >= SEA_LAND[tone];
  return (
    <>
      <div className={styles.swatches} role="radiogroup" aria-label="지도 바다 색">
        {options.map((o) => (
          <button key={o.id} type="button" role="radio" aria-checked={sea === o.id}
            className={`${styles.swatch} ${sea === o.id ? styles.swatchOn : ''}`} onClick={() => onChange({ sea: o.id })}>
            <i style={{ background: o.color }} aria-hidden="true" />
            <span>{o.label}</span>
          </button>
        ))}
      </div>
      {sea === 'custom' && (
        <div className={styles.themeEdit}>
          <p className={styles.muted} style={{ margin: 0 }}>밝은 테마와 어두운 테마에 따로 고릅니다. 지금은 {TONE_LABEL[tone]} 테마입니다.</p>
          {(['light', 'dark'] as const).map((t) => (
            <ColorField
              key={t}
              label={`${TONE_LABEL[t]} 테마`}
              value={customSea[t]}
              onChange={(hex) => onChange({ customSea: { ...customSea, [t]: hex } })}
              note={t === tone && ctx
                ? <span className={landOk ? styles.ratio : styles.ratioLow}>땅과 {fmt(land)}</span>
                : <span className={styles.ratio}>{TONE_LABEL[t]} 테마에서 씁니다</span>}
            />
          ))}
          <div role="status" aria-live="polite" className={styles.warnList}>
            {ctx && !landOk && (
              <p className={styles.warn}>
                <span>바다가 땅과 잘 구분되지 않습니다. 대비 {fmt(land)}, {SEA_LAND[tone]}:1 이상이 좋습니다.</span>
                <button type="button" onClick={() => onChange({ customSea: { ...customSea, [tone]: fitSea(customSea[tone], ctx) } })}>
                  땅과 구분되게 맞추기
                </button>
              </p>
            )}
          </div>
          <div className={styles.editBtns}>
            <button type="button" onClick={() => onChange({ customSea: { ...DEFAULT_CUSTOM_SEA } })}>하늘색으로</button>
          </div>
        </div>
      )}
      <SeaPreview />
    </>
  );
}

/** 미리 보기: 지도와 같은 색으로 바다 · 땅 · 들른 곳 · 섬, 바다를 건너는 경로와 재생 점 */
function SeaPreview() {
  const land = { fill: 'var(--sunken)', stroke: 'var(--map-edge)', strokeWidth: 1.2 };
  return (
    <svg className={styles.seaPv} viewBox="0 0 240 80" aria-hidden="true">
      <rect width="240" height="80" style={{ fill: 'var(--map-sea)' }} />
      <path d="M0 0 H104 C96 14 110 24 94 38 C82 48 88 62 72 80 H0 Z" style={land} />
      <path d="M0 0 H58 C54 14 64 24 50 34 L0 40 Z" style={{ ...land, fill: 'color-mix(in srgb, var(--accent) 22%, var(--surface))' }} />
      <path d="M178 46 C190 36 212 40 216 52 C220 64 198 72 184 67 C172 63 170 54 178 46 Z" style={land} />
      <path d="M34 20 L80 34 L196 56" style={{ fill: 'none', stroke: 'var(--surface)', strokeWidth: 6, strokeLinecap: 'round', strokeLinejoin: 'round' }} />
      <path d="M34 20 L80 34 L196 56" style={{ fill: 'none', stroke: 'var(--accent)', strokeWidth: 3, strokeLinecap: 'round', strokeLinejoin: 'round' }} />
      <circle cx="34" cy="20" r="4.5" style={{ fill: 'var(--accent)', stroke: 'var(--surface)', strokeWidth: 1.5 }} />
      <circle cx="196" cy="56" r="4.5" style={{ fill: 'var(--accent)', stroke: 'var(--surface)', strokeWidth: 1.5 }} />
      <circle cx="140" cy="45" r="5.5" style={{ fill: 'var(--alert)', stroke: 'var(--surface)', strokeWidth: 2 }} />
    </svg>
  );
}
