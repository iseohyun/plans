/** 행정경계 자료(public/geo). 지도 그리기와 좌표 → 지역 판정이 함께 쓴다. */
export interface GeoFeature {
  properties: {
    kostatCode: string;
    name: string;
    shortName?: string;
    center: [number, number];
    bbox: [number, number, number, number];
  };
  geometry: { type: 'Polygon' | 'MultiPolygon'; coordinates: number[][][] | number[][][][] };
}

export const PROVINCES_GEO = '/geo/skorea-provinces-geo.json';
export const SEOUL_GU_GEO = '/geo/seoul-gu-geo.json';

const cache = new Map<string, Promise<GeoFeature[]>>();

export function loadGeo(url: string): Promise<GeoFeature[]> {
  let p = cache.get(url);
  if (!p) {
    p = fetch(url)
      .then((r) => {
        if (!r.ok) throw new Error(`경계 자료를 받지 못했습니다 (${r.status})`);
        return r.json();
      })
      .then((g) => g.features as GeoFeature[]);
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
