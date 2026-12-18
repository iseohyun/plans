/**
 * 플랜의 이동 구간을 큰길 따라 잇기(services/roads.ts의 길 찾기를 플랜에 쓰는 쪽).
 * 지도(PlanMap · RegionMap)는 legs(실제로 지나간 길)가 없는 구간에 이 길을 그린다.
 */
import { useEffect, useMemo, useState } from 'react';
import { hasPoint, type PlanEntry } from '../types/plan';
import { roadPath, type Pt } from '../services/roads';
import { stopsOf } from './planFocus';

/** 이동 수단 글에 이 말이 있으면 길이 아닌 철길 · 하늘길 · 뱃길이라 곧은 선 */
const NOT_ROAD = /KTX|SRT|ITX|JR|기차|열차|철도|무궁화|새마을|지하철|전철|호선|신칸센|新幹線|電車|비행|항공|배편|페리|선박|여객선|도보|걸어|train|flight|ferry|walk/i;

/** 이웃한 약속 쌍(위치 있는 것). 비행기 · 기차로 떠나는 구간과 이동 수단이 철길 · 뱃길 · 도보인 구간은 뺀다 */
export function roadLegPairs(entries: PlanEntry[]) {
  const placed = stopsOf(entries).filter((s) => hasPoint(s.root));
  const out: { key: string; a: Pt; b: Pt }[] = [];
  placed.slice(1).forEach((sb, i) => {
    const a = placed[i].root;
    const b = sb.root;
    if (a.transport && a.transport.kind !== 'bus') return;
    const by = `${b.move?.by ?? ''} ${a.moveAfter?.by ?? ''}`;
    if (NOT_ROAD.test(by)) return;
    out.push({ key: `${a.id}>${b.id}`, a: { lat: a.lat!, lng: a.lng! }, b: { lat: b.lat!, lng: b.lng! } });
  });
  return out;
}

/**
 * 플랜의 이웃한 약속 사이를 큰길 따라 잇는 길. 키는 「앞 약속 id>뒤 약속 id」(지도의 legs와 같은 꼴),
 * 값은 양 끝 약속 자리를 뺀 점들. 찾는 대로 조금씩 채운다(화면이 멈추지 않게 구간 사이에 쉰다).
 */
export function useRoadLegs(entries: PlanEntry[], enabled = true): Map<string, Pt[]> {
  const pairs = useMemo(() => roadLegPairs(entries), [entries]);
  const sig = pairs.map((p) => `${p.key}@${p.a.lat},${p.a.lng}>${p.b.lat},${p.b.lng}`).join('|');
  const [legs, setLegs] = useState<Map<string, Pt[]>>(() => new Map());
  useEffect(() => {
    if (!enabled || !pairs.length) {
      setLegs((m) => (m.size ? new Map() : m));
      return;
    }
    let alive = true;
    (async () => {
      const out = new Map<string, Pt[]>();
      let shownAt = performance.now();
      for (const p of pairs) {
        const path = await roadPath(p.a, p.b);
        if (!alive) return;
        if (path) out.set(p.key, path.slice(1, -1));
        if (performance.now() - shownAt > 300) {
          setLegs(new Map(out));
          shownAt = performance.now();
        }
        await new Promise((r) => setTimeout(r, 0));
      }
      if (alive) setLegs(out);
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig, enabled]);
  return legs;
}
