/**
 * 플랜 지도에 켜 두는 지하철 노선도(사용자 결정, 2026-12-31).
 * 자료는 iseohyun/transit의 subway(OpenStreetMap 선로 · 공식 색)이며 켰을 때만 받는다.
 */
import { useEffect, useState } from 'react';
import { loadSubwayRegionMap, type SubwayRegionLine } from './transitRecommend';
import { isThroughService } from './subwayNames';

export type SubwayCountry = 'kr' | 'jp' | 'tw' | 'th';

/** 켜 둔 지하철 노선도: 여행한 나라의 모든 노선. 꺼져 있으면 받지 않는다 */
export function useSubwayLines(countries: SubwayCountry[] | undefined): SubwayRegionLine[] {
  const key = countries?.join(',') ?? '';
  const [lines, setLines] = useState<SubwayRegionLine[]>([]);
  useEffect(() => {
    if (!key) {
      setLines([]);
      return;
    }
    let alive = true;
    void Promise.all(key.split(',').map((cc) => loadSubwayRegionMap(cc as SubwayCountry, '').catch(() => null))).then((maps) => {
      if (alive) setLines(maps.flatMap((m) => m?.lines ?? []).filter((l) => !isThroughService(l.name)));
    });
    return () => {
      alive = false;
    };
  }, [key]);
  return lines;
}
