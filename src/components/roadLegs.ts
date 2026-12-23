/**
 * 플랜의 이동 구간을 실제 도로망 따라 잇기.
 * 우선순위 (표준: car-osrm-route-and-byos-cache):
 *  1) BYOS에 이미 저장된 실제 도로 폴리라인(`move.info.roadPts`) — 네트워크 호출 0회, 오프라인 지원
 *  2) OSRM 공개 라우팅(`services/osrmRoute.ts`) — 시내 일반도로 · 이면도로 · 교차로 회전까지 실제 도로망
 *  3) 정적 큰길 그래프 A*(`services/roads.ts`) — 오프라인 · OSRM 실패 시 안전 폴백
 */
import { useEffect, useMemo, useState } from 'react';
import { hasPoint, type PlanEntry } from '../types/plan';
import { roadPath, type Pt } from '../services/roads';
import { fetchOsrmDrivingPath, fetchOsrmWalkingPath } from '../services/osrmRoute';
import { stopsOf } from './planFocus';

/** 이동 수단 글에 이 말이 있으면 길이 아닌 철길 · 하늘길 · 뱃길이라 곧은 선 */
const NOT_ROAD = /KTX|SRT|ITX|JR|기차|열차|철도|무궁화|새마을|지하철|전철|호선|신칸센|新幹線|電車|비행|항공|배편|페리|선박|여객선|유람선|도선|크루즈|보트|요트|train|flight|ferry|ship|boat|cruise/i;
/** 도보 이동 여부 (OSRM foot 프로필 사용) */
const IS_WALK = /도보|걸어|걷기|산책|walk/i;
/** 일정 제목 · 메모에 선박/유람선 이동이 명시된 경우 (섬↔선착장 구간 차도 라우팅 차단) */
const SHIP_HINT = /유람선|선박|배편|페리|여객선|도선|크루즈|선착장|귀항|승선|ferry|cruise/i;

/** 이웃한 약속 쌍(위치 있는 것). 비행기 · 기차로 떠나는 구간과 이동 수단이 철길 · 뱃길인 구간은 뺀다 */
export function roadLegPairs(entries: PlanEntry[]) {
  const placed = stopsOf(entries).filter((s) => hasPoint(s.root));
  const out: { key: string; a: Pt; b: Pt; walk?: boolean; saved?: Pt[] }[] = [];
  placed.slice(1).forEach((sb, i) => {
    const a = placed[i].root;
    const b = sb.root;
    if (a.transport && a.transport.kind !== 'bus') return;
    const by = `${b.move?.by ?? ''} ${a.moveAfter?.by ?? ''}`;
    if (NOT_ROAD.test(by)) return;
    // 이동 메모가 없더라도 출발/도착 제목·메모에 유람선·선박 이동이 명시되면 해상 구간으로 보고 차도 라우팅 제외
    if (!by.trim()) {
      const aTxt = `${a.name} ${a.memo ?? ''}`;
      const bTxt = `${b.name} ${b.memo ?? ''}`;
      if ((SHIP_HINT.test(aTxt) && SHIP_HINT.test(bTxt)) || /유람선.*이동|선박.*이동|유람선.*귀항|배편/.test(bTxt)) {
        return;
      }
    }
    const walk = b.move?.mode === 'walk' || a.moveAfter?.mode === 'walk' || IS_WALK.test(by);
    const saved =
      (b.move?.info?.roadPts && b.move.info.roadPts.length >= 2 ? b.move.info.roadPts : undefined) ??
      (a.moveAfter?.info?.roadPts && a.moveAfter.info.roadPts.length >= 2 ? a.moveAfter.info.roadPts : undefined);
    out.push({ key: `${a.id}>${b.id}`, a: { lat: a.lat!, lng: a.lng! }, b: { lat: b.lat!, lng: b.lng! }, walk, saved });
  });
  return out;
}

/**
 * 플랜의 이웃한 약속 사이를 실제 도로망 따라 잇는 길. 키는 「앞 약속 id>뒤 약속 id」(지도의 legs와 같은 꼴),
 * 값은 양 끝 약속 자리를 뺀 점들. 찾는 대로 조금씩 채운다(화면이 멈추지 않게 구간 사이에 쉰다).
 */
export function useRoadLegs(entries: PlanEntry[], enabled = true): Map<string, Pt[]> {
  const pairs = useMemo(() => roadLegPairs(entries), [entries]);
  const sig = pairs.map((p) => `${p.key}@${p.a.lat},${p.a.lng}>${p.b.lat},${p.b.lng}:${p.walk ? 'w' : 'd'}:${p.saved?.length ?? 0}`).join('|');
  const [legs, setLegs] = useState<Map<string, Pt[]>>(() => new Map());
  useEffect(() => {
    if (!enabled || !pairs.length) {
      setLegs((m) => (m.size ? new Map() : m));
      return;
    }
    let alive = true;
    (async () => {
      const out = new Map<string, Pt[]>();
      // 1) BYOS에 저장된 실제 도로 좌표는 즉시 반영
      for (const p of pairs) {
        if (p.saved && p.saved.length >= 2) {
          out.set(p.key, p.saved.slice(1, -1));
        }
      }
      if (out.size) setLegs(new Map(out));

      let shownAt = performance.now();
      for (const p of pairs) {
        if (out.has(p.key)) continue;
        const osrm = p.walk ? await fetchOsrmWalkingPath(p.a, p.b) : await fetchOsrmDrivingPath(p.a, p.b);
        if (!alive) return;
        const path = osrm ?? (p.walk ? null : await roadPath(p.a, p.b));
        if (!alive) return;
        if (path && path.length >= 2) out.set(p.key, path.slice(1, -1));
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
