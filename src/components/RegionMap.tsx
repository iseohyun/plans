import { useEffect, useMemo, useState } from 'react';
import { LEVEL_FILL, levelOf, levelRanges } from './levels';
import styles from './RegionMap.module.css';

interface GeoFeature {
  properties: { kostatCode: string; name: string; shortName?: string; center: [number, number]; bbox: [number, number, number, number] };
  geometry: { type: 'Polygon' | 'MultiPolygon'; coordinates: number[][][] | number[][][][] };
}

const W = 480;
const H = 530;
const PAD = 24;
const cache = new Map<string, Promise<GeoFeature[]>>();

function loadGeo(url: string) {
  if (!cache.has(url)) {
    cache.set(
      url,
      fetch(url)
        .then((r) => {
          if (!r.ok) throw new Error(`경계 자료를 받지 못했습니다 (${r.status})`);
          return r.json();
        })
        .then((g) => g.features as GeoFeature[]),
    );
  }
  return cache.get(url)!;
}

interface Props {
  /** public/geo 아래 경계 파일 */
  geoUrl: string;
  /** 행정 코드 → 건수 */
  counts: Record<string, number>;
  selected?: string;
  onPick?: (code: string) => void;
}

/** 행정구역 보기: 경계선만 그려 구역별 건수를 진하기로 보여 준다. 끌기·확대 없음. */
export function RegionMap({ geoUrl, counts, selected, onPick }: Props) {
  const [features, setFeatures] = useState<GeoFeature[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hover, setHover] = useState<GeoFeature | null>(null);
  const [showLegend, setShowLegend] = useState(true);

  useEffect(() => {
    let alive = true;
    setFeatures(null);
    loadGeo(geoUrl)
      .then((f) => alive && setFeatures(f))
      .catch((err: Error) => {
        console.error('[plans] 경계 자료 읽기 실패', err);
        if (alive) setError(err.message);
      });
    return () => {
      alive = false;
    };
  }, [geoUrl]);

  const shapes = useMemo(() => {
    if (!features) return null;
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const f of features) {
      const [a, b, c, d] = f.properties.bbox;
      x0 = Math.min(x0, a); y0 = Math.min(y0, b); x1 = Math.max(x1, c); y1 = Math.max(y1, d);
    }
    const k = Math.cos((((y0 + y1) / 2) * Math.PI) / 180);
    const scale = Math.min((W - PAD * 2) / ((x1 - x0) * k), (H - PAD * 2) / (y1 - y0));
    const ox = (W - (x1 - x0) * k * scale) / 2;
    const oy = (H - (y1 - y0) * scale) / 2;
    const pt = ([lng, lat]: number[]) => [ox + (lng - x0) * k * scale, oy + (y1 - lat) * scale];
    const ring = (r: number[][]) =>
      r.map((c, i) => { const [x, y] = pt(c); return `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`; }).join('') + 'Z';
    return features.map((f) => {
      const polys = (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates) as number[][][][];
      return { f, d: polys.map((p) => p.map(ring).join('')).join(''), c: pt(f.properties.center) };
    });
  }, [features]);

  const max = Math.max(0, ...Object.values(counts));
  const ranges = levelRanges(max);

  if (error) return <div className={styles.card}><p className={styles.msg}>{error}</p></div>;
  if (!shapes) return <div className={styles.card}><p className={styles.msg}>지도를 불러오는 중…</p></div>;

  return (
    <div className={styles.card}>
      <div className={styles.body}>
        <div className={styles.controls}>
          <button
            className={`${styles.ctl} ${showLegend ? styles.ctlOn : ''}`}
            title="범례"
            aria-label="범례"
            aria-pressed={showLegend}
            onClick={() => setShowLegend((v) => !v)}
          >
            <svg className="ico" aria-hidden="true"><use href="/icons.svg#i-layers" /></svg>
          </button>
        </div>
        <svg viewBox={`0 0 ${W} ${H}`} className={styles.svg} role="img" aria-label="행정구역별 일정 수">
          {shapes.map(({ f, d }) => {
            const code = f.properties.kostatCode;
            const n = counts[code] ?? 0;
            const cls = [styles.area, selected === code ? styles.areaOn : '', hover === f ? styles.areaHover : ''].join(' ');
            return (
              <path
                key={code}
                d={d}
                className={cls}
                style={{ fill: LEVEL_FILL[levelOf(n, max)] }}
                onMouseEnter={() => setHover(f)}
                onMouseLeave={() => setHover(null)}
                onClick={() => onPick?.(code)}
              />
            );
          })}
          {shapes.map(({ f, c }) => (
            <text key={`t${f.properties.kostatCode}`} x={c[0]} y={c[1]} className={styles.label}>
              {f.properties.shortName ?? f.properties.name}
              {(counts[f.properties.kostatCode] ?? 0) > 0 && (
                <tspan x={c[0]} dy="11" className={styles.labelCount}>{counts[f.properties.kostatCode]}</tspan>
              )}
            </text>
          ))}
        </svg>
        {hover && (
          <div className={styles.tooltip}>
            {hover.properties.name} · {counts[hover.properties.kostatCode] ?? 0}건
          </div>
        )}
        {showLegend && (
          <div className={styles.legend}>
            {LEVEL_FILL.map((fill, i) => (
              <div key={i} className={styles.legendRow}>
                <span className={styles.swatch} style={{ background: fill }} />
                {ranges[i]}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
