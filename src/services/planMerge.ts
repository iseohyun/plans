import type { ByosEnvelope, ByosPlanData } from './byos';
import { stableJson } from './feedMap';

/**
 * 플랜 문서 두 판을 git처럼 합치기(사용자 결정, 2026-12-27). 순수 함수.
 * - 공통 조상(base) = 이 기기와 Drive가 마지막으로 같았던 문서.
 * - 한쪽만 고친 칸은 그 값, 같은 칸을 양쪽에서 다르게 고쳤으면 늦게 고친 쪽(meta.updatedAt)의 값.
 *   고친 때는 문서 하나에 하나뿐이라 그 문서에서 마지막으로 고친 때로 견준다.
 * - 일정 · 숙박 · 플랜 B는 id로 짝을 맞춘다. 한쪽에서 지우고 다른 쪽에서 고친 것도 늦게 고친 쪽을 따른다.
 * - base를 모르면(이 기능이 생기기 전에 고친 것) 어느 쪽에만 있는 것은 모두 남긴다.
 * myLore의 `plans_sync/merge.rs`가 플랜 ↔ 구글 캘린더에 같은 규칙을 쓴다.
 */

type Obj = Record<string, unknown>;
export type PlanDoc = ByosEnvelope<ByosPlanData>;

export interface PlanMerge {
  doc: PlanDoc;
  /** 양쪽에서 다르게 고친 칸(어느 값을 남겼는지) */
  clashes: string[];
  /** 합친 내용이 Drive에 있는 것과 같다(올릴 것이 없음) */
  sameAsRemote: boolean;
}

/** 함께 움직여야 뜻이 맞는 칸들: 주소만 새것이고 좌표는 옛것이 되지 않게 한 덩이로 고른다 */
const PLACE_KEYS = ['place', 'address', 'area', 'lat', 'lng', 'scope', 'regionCode', 'sigunguCode', 'country'];
/** 안을 섞지 않고 통째로 고르는 칸(이동 시간과 경로는 서로 맞물림) */
const WHOLE_KEYS = new Set(['move', 'moveAfter', 'partyMoves', 'cancelledMoves', 'plansSource']);
/** 합친 뒤 다시 정하는 칸 */
const STAMP_KEYS = ['rev', 'createdAt', 'updatedAt', 'updatedBy'];

const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
const same = (a: unknown, b: unknown) => stableJson(a) === stableJson(b);
const isIdList = (v: unknown): v is Obj[] =>
  Array.isArray(v) && v.every((x) => isObj(x) && typeof x.id === 'string') && new Set(v.map((x) => (x as Obj).id)).size === v.length;

const time = (doc: PlanDoc) => Date.parse(doc.meta.updatedAt ?? '') || 0;

export function mergePlanDocs(base: PlanDoc | null, local: PlanDoc, remote: PlanDoc): PlanMerge {
  const localLater = time(local) >= time(remote);
  const clashes: string[] = [];

  const pick = (b: unknown, l: unknown, r: unknown, path: string): unknown => {
    if (same(l, r) || same(r, b)) return l;
    if (same(l, b)) return r;
    clashes.push(`${path}: ${localLater ? '이 기기' : 'Drive'} 값을 남김`);
    return localLater ? l : r;
  };

  const mergeValue = (key: string, b: unknown, l: unknown, r: unknown, path: string): unknown => {
    if (same(l, r) || same(r, b)) return l;
    if (same(l, b)) return r;
    if (!WHOLE_KEYS.has(key)) {
      if (isObj(l) && isObj(r)) return mergeObj(isObj(b) ? b : {}, l, r, path);
      if (isIdList(l) && isIdList(r)) return mergeList(isIdList(b) ? b : [], l, r, path);
      // 한쪽에서 목록을 다 비웠으면 하나씩 지운 것과 같게
      if (isIdList(b) && (l === undefined || isIdList(l)) && (r === undefined || isIdList(r))) {
        const list = mergeList(b, l ?? [], r ?? [], path);
        return list.length ? list : undefined;
      }
    }
    return pick(b, l, r, path);
  };

  function mergeObj(b: Obj, l: Obj, r: Obj, path: string): Obj {
    const out: Obj = {};
    const place = (o: Obj) => Object.fromEntries(PLACE_KEYS.filter((k) => o[k] !== undefined && o[k] !== '').map((k) => [k, o[k]]));
    const placed = pick(place(b), place(l), place(r), `${path} › 장소`) as Obj;
    for (const k of new Set([...Object.keys(l), ...Object.keys(r)])) {
      const v = PLACE_KEYS.includes(k) ? placed[k] : mergeValue(k, b[k], l[k], r[k], path ? `${path} › ${k}` : k);
      if (v !== undefined) out[k] = v;
    }
    return keepInOrder(out, b, l, r, path);
  }

  /** 한쪽의 시작과 다른 쪽의 끝이 섞여 앞뒤가 뒤집히면, 날짜 · 시각은 늦게 고친 쪽 것으로 함께 */
  function keepInOrder(out: Obj, b: Obj, l: Obj, r: Obj, path: string): Obj {
    const reversed = (o: Obj) => {
      const t = isObj(o.transport) ? o.transport : {};
      const str = (v: unknown) => (typeof v === 'string' ? v : '');
      const from = `${str(o.date)} ${str(o.time)}`;
      const arrive = `${str(t.arriveDate) || str(o.date)} ${str(t.arriveTime)}`;
      return (
        (!!o.time && !!o.end && str(o.end) < str(o.time)) ||
        (!!o.time && !!t.arriveTime && arrive < from) ||
        (!!o.checkIn && !!o.checkOut && str(o.checkOut) < str(o.checkIn))
      );
    };
    if (!reversed(out) || reversed(l) || reversed(r) || reversed(b)) return out;
    const later = localLater ? l : r;
    const next: Obj = { ...out };
    const copy = (to: Obj, src: Obj, keys: string[]) => {
      for (const k of keys) {
        if (src[k] === undefined) delete to[k];
        else to[k] = src[k];
      }
    };
    copy(next, later, ['date', 'time', 'end', 'checkIn', 'checkOut']);
    if (isObj(next.transport) && isObj(later.transport)) {
      next.transport = { ...next.transport };
      copy(next.transport as Obj, later.transport, ['arriveDate', 'arriveTime']);
    }
    clashes.push(`${path} › 날짜 · 시각: 합치면 앞뒤가 뒤집혀 ${localLater ? '이 기기' : 'Drive'} 값으로`);
    return next;
  }

  function mergeList(b: Obj[], l: Obj[], r: Obj[], path: string): Obj[] {
    const byId = (list: Obj[]) => new Map(list.map((x) => [x.id as string, x]));
    const [bm, lm, rm] = [byId(b), byId(l), byId(r)];
    // 차례: 이 기기에서 옮기지 않았으면 Drive의 차례를 따른다
    const order = (list: Obj[]) => list.map((x) => x.id as string).filter((id) => bm.has(id) && lm.has(id) && rm.has(id));
    const [first, second] = same(order(l), order(b)) ? [r, l] : [l, r];
    const ids = first.map((x) => x.id as string);
    second.forEach((x, i) => {
      const id = x.id as string;
      if (ids.includes(id)) return;
      const prev = i > 0 ? ids.indexOf(second[i - 1].id as string) : -1;
      ids.splice(prev + 1, 0, id);
    });
    return ids.flatMap((id) => {
      const [x, y, z] = [bm.get(id), lm.get(id), rm.get(id)];
      const label = `${path} › ${String((y ?? z)?.name ?? id)}`;
      const v = y && z ? mergeValue('', x, y, z, label) : pick(x, y, z, label);
      return v ? [v as Obj] : [];
    });
  }

  const content = (doc: PlanDoc | null): Obj => {
    if (!doc) return {};
    const meta: Obj = { ...(doc.meta as unknown as Obj) };
    for (const k of STAMP_KEYS) delete meta[k];
    const { entries, stays, ...rest } = doc.data as unknown as Obj;
    return { meta, data: { ...rest, entries: entries ?? [], stays: stays ?? [] }, extensions: doc.extensions ?? {} };
  };
  const remoteContent = content(remote);
  const merged = mergeObj(content(base), content(local), remoteContent, '') as { meta: Obj; data: Obj; extensions?: Obj };
  const sameAsRemote = same(merged, remoteContent);
  const later = localLater ? local : remote;
  const { stays, ...data } = merged.data;
  const doc = {
    ...local,
    meta: {
      ...merged.meta,
      rev: Math.max(local.meta.rev ?? 1, remote.meta.rev ?? 1) + 1,
      createdAt: remote.meta.createdAt ?? local.meta.createdAt,
      updatedAt: later.meta.updatedAt,
      updatedBy: local.meta.updatedBy,
    },
    data: { ...data, ...((stays as unknown[]).length ? { stays } : {}) },
  } as unknown as PlanDoc;
  if (merged.extensions && Object.keys(merged.extensions).length) doc.extensions = merged.extensions;
  else delete doc.extensions;
  return { doc: sameAsRemote ? remote : doc, clashes, sameAsRemote };
}
