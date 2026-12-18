/** 행정경계 자료(public/geo). 지도 그리기와 좌표 → 지역 판정이 함께 쓴다. */
export interface GeoFeature {
  properties: {
    /**
     * 행정 코드. 국내는 통계청 코드(11 서울, 11010 종로구), 일본은 전국지방공공단체 코드 앞에 jp를 붙인 것
     * (jp40 후쿠오카현, jp40133 福岡市中央区). 국내 파일에는 kostatCode로 적혀 있어 읽을 때 옮긴다.
     */
    code: string;
    name: string;
    shortName?: string;
    /** 일본 시정촌: 든 도도부현 코드(jp40) */
    parent?: string;
    center: [number, number];
    bbox: [number, number, number, number];
  };
  geometry: { type: 'Polygon' | 'MultiPolygon'; coordinates: number[][][] | number[][][][] };
}

export const PROVINCES_GEO = '/geo/skorea-provinces-geo.json';
export const SEOUL_GU_GEO = '/geo/seoul-gu-geo.json';
/**
 * 일본 도도부현 47개. 국토수치정보 행정구역 데이터(N03, 2026-01-01, 일본 국토교통성, CC BY 4.0)를 간략화한 가공본을
 * scripts/japan-geo.mjs로 옮긴 것(독도는 없다). 이 자료를 그린 화면에는 JAPAN_GEO_CREDIT를 적는다.
 */
export const JAPAN_PREFS_GEO = '/geo/japan-prefs-geo.json';
/** 일본 도도부현 하나의 시정촌 경계(jp40 → /geo/japan-munis/40.json). 들른 현 것만 받는다 */
export const japanMunisGeo = (prefCode: string) => `/geo/japan-munis/${prefCode.replace(/^jp/, '')}.json`;
/** 일본 경계를 그린 화면에 적는 출처(이용 규약이 정한 꼴: 출처와 가공했음을 함께) */
export const JAPAN_GEO_CREDIT = '出典：「国土数値情報（行政区域データ）」（国土交通省）をもとに加工';

const cache = new Map<string, Promise<GeoFeature[]>>();

export function loadGeo(url: string): Promise<GeoFeature[]> {
  let p = cache.get(url);
  if (!p) {
    p = fetch(url)
      .then((r) => {
        if (!r.ok) throw new Error(`경계 자료를 받지 못했습니다 (${r.status})`);
        return r.json();
      })
      .then((g) => {
        const features = g.features as GeoFeature[];
        for (const f of features) {
          const props = f.properties as GeoFeature['properties'] & { kostatCode?: string };
          if (!props.code && props.kostatCode) props.code = props.kostatCode;
        }
        return features;
      });
    // 실패한 요청은 기억하지 않아 다음에 다시 받는다.
    p.catch(() => cache.delete(url));
    cache.set(url, p);
  }
  return p;
}

/** 다각형 목록(Polygon이면 하나, MultiPolygon이면 여럿). 각 다각형의 첫 고리가 바깥, 나머지는 구멍. */
export function polygonsOf(f: GeoFeature): number[][][][] {
  return (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates) as number[][][][];
}

function inRing(x: number, y: number, ring: number[][]) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** 점(경도 x, 위도 y)이 구역 안에 드는지 */
export function contains(f: GeoFeature, x: number, y: number) {
  const [x0, y0, x1, y1] = f.properties.bbox;
  if (x < x0 || x > x1 || y < y0 || y > y1) return false;
  return polygonsOf(f).some((poly) => inRing(x, y, poly[0]) && !poly.slice(1).some((hole) => inRing(x, y, hole)));
}

/** 점에서 구역 경계의 가장 가까운 꼭짓점까지 거리(도 단위, 경도는 위도에 맞춰 줄임) */
function distanceTo(f: GeoFeature, x: number, y: number) {
  const k = Math.cos((y * Math.PI) / 180);
  let best = Infinity;
  for (const poly of polygonsOf(f)) {
    for (const [px, py] of poly[0]) {
      const d = ((px - x) * k) ** 2 + (py - y) ** 2;
      if (d < best) best = d;
    }
  }
  return Math.sqrt(best);
}

/** 점이 든 구역. 어느 구역에도 들지 않으면(바닷가 · 작은 섬) 가장 가까운 구역과 그 거리(도 단위) */
export function pickFeature(features: GeoFeature[], x: number, y: number): { feature: GeoFeature; code: string; distance: number } | null {
  const hit = features.find((f) => contains(f, x, y));
  if (hit) return { feature: hit, code: hit.properties.code, distance: 0 };
  let best: { feature: GeoFeature; code: string; distance: number } | null = null;
  for (const f of features) {
    const d = distanceTo(f, x, y);
    if (!best || d < best.distance) best = { feature: f, code: f.properties.code, distance: d };
  }
  return best;
}
