import { fetchFeed, normalizeFeedUrl, type Feed } from './feed';
import { mapFeed, type MappedFeed } from './feedMap';
import { mergeFeed, type Choice, type MergeCounts, type RegionOf } from './feedMerge';
import { applyFeed, createPlanFromFeed, decideSourced, markSourceChecked, newId } from './planStore';
import { lookupRegion, type RegionInfo } from './regionLookup';
import type { EntryInput, Plan, SourceDoc } from '../types/plan';

/**
 * 가져오기 · 업데이트 확인의 차례(화면이 부른다). 합치는 규칙은 feedMerge.ts, 저장은 planStore.ts.
 * 읽기 주소(비밀 토큰이 듦)는 콘솔 · 오류 글에 남기지 않는다.
 */

/** 좌표 → 지역(국내 시도 · 서울 자치구 / 국외). 같은 좌표는 한 번만 잰다 */
export async function regionMapFor(points: { lat?: number; lng?: number }[]): Promise<RegionOf> {
  const map = new Map<string, RegionInfo>();
  const key = (lat: number, lng: number) => `${lat},${lng}`;
  for (const p of points) {
    if (typeof p.lat !== 'number' || typeof p.lng !== 'number') continue;
    const k = key(p.lat, p.lng);
    if (map.has(k)) continue;
    try {
      map.set(k, await lookupRegion(p.lat, p.lng));
    } catch (err) {
      console.warn('[plans] 지역 판정 실패', err);
    }
  }
  return (lat, lng) => map.get(key(lat, lng));
}

export interface FeedPreview {
  url: string;
  feed: Feed;
  mapped: MappedFeed;
}

/** 붙여 넣은 읽기 주소에서 일정을 받아 가져오기 전에 보인다 */
export async function previewFeed(raw: string): Promise<FeedPreview> {
  const url = normalizeFeedUrl(raw);
  const res = await fetchFeed(url);
  if (res.kind === 'gone') throw new Error('원본에 닿지 않습니다. 주소가 끊겼거나, 배정에서 빠졌거나, 플랜이 지워졌을 수 있습니다.');
  if (res.kind !== 'full') throw new Error('원본의 응답 모양이 다릅니다.');
  return { url, feed: res.feed, mapped: mapFeed(res.feed) };
}

/** 미리 본 일정으로 새 플랜을 만든다 */
export async function importAsNewPlan(uid: string, title: string, p: FeedPreview): Promise<string> {
  const regionOf = await regionMapFor(p.mapped.entries.map((m) => m.v));
  const merged = mergeFeed({ entries: [], stays: [], source: null, feed: p.feed, mapped: p.mapped, regionOf, newId, now: new Date().toISOString() });
  return createPlanFromFeed(uid, title, p.url, merged);
}

/** 미리 본 일정을 있는 플랜에 더한다(그 플랜의 출처가 된다) */
export async function importIntoPlan(uid: string, planId: string, p: FeedPreview): Promise<MergeCounts | null> {
  const regionOf = await regionMapFor(p.mapped.entries.map((m) => m.v));
  const merged = await applyFeed(uid, planId, p.feed, p.mapped, regionOf, { url: p.url, force: true });
  return merged?.counts ?? null;
}

export type CheckResult =
  | { status: 'unchanged' }
  | { status: 'gone' }
  | { status: 'nourl' }
  | { status: 'applied'; counts: MergeCounts | null; version: number };

/**
 * 업데이트 확인: 가진 판을 함께 보내 그대로면 끝, 바뀌었으면 합친다(손대지 않은 것은 자동, 고를 것은 표시).
 * force면 가진 판을 보내지 않고 전체를 받아 다시 견준다(제목 · 상태처럼 판으로 알 수 없는 것도 새로).
 */
export async function checkSource(uid: string, plan: Plan, sdoc: SourceDoc | null, force = false): Promise<CheckResult> {
  if (!plan.source) return { status: 'nourl' };
  if (!sdoc?.url) return { status: 'nourl' };
  const res = await fetchFeed(sdoc.url, force ? undefined : plan.source.version);
  if (res.kind === 'unchanged') {
    await markSourceChecked(uid, plan.id, 'ok');
    return { status: 'unchanged' };
  }
  if (res.kind === 'gone') {
    await markSourceChecked(uid, plan.id, 'gone');
    return { status: 'gone' };
  }
  const mapped = mapFeed(res.feed);
  const pendPoints = [...plan.entries].flatMap((e) => (e.src?.pend ? [e.src.pend.v as Partial<EntryInput>] : []));
  const regionOf = await regionMapFor([...mapped.entries.map((m) => m.v), ...pendPoints]);
  const merged = await applyFeed(uid, plan.id, res.feed, mapped, regionOf, { force });
  if (!merged) await markSourceChecked(uid, plan.id, 'ok');
  return { status: 'applied', counts: merged?.counts ?? null, version: res.feed.version };
}

/** 고르기 하나를 반영한다(원본 값으로 고르면 그 위치의 지역도 다시 정한다) */
export async function decide(uid: string, plan: Plan, kind: 'entry' | 'stay', id: string, choice: Choice) {
  const pend = kind === 'entry' ? plan.entries.find((e) => e.id === id)?.src?.pend : undefined;
  const regionOf = await regionMapFor(pend ? [pend.v as Partial<EntryInput>] : []);
  await decideSourced(uid, plan.id, kind, id, choice, regionOf);
}
