import {
  addDoc,
  collection,
  deleteDoc,
  deleteField,
  doc,
  onSnapshot,
  runTransaction,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db } from './firebase';
import { deleteSharesOfPlan } from './shareStore';
import type { Feed } from './feed';
import type { MappedFeed } from './feedMap';
import { CHOICE_LABEL, decideEntry, decideStay, entryLabel, mergeFeed, stayLabel, type Choice, type MergeResult, type RegionOf } from './feedMerge';
import {
  compareEntries,
  compareStays,
  type ActualTrack,
  type EntryInput,
  type Plan,
  type PlanEntry,
  type PlanSource,
  type SourceDoc,
  type SourceLog,
  type Stay,
  type StayInput,
} from '../types/plan';

/**
 * 플랜 저장소. 화면은 이 파일의 함수만 부른다.
 * 경로가 사용자 uid로 나뉘어 있고(plans/{uid}/plans/{planId}), 보안 규칙이 본인 uid만 허용한다.
 */
const plansCol = (uid: string) => collection(db, 'plans', uid, 'plans');
const planDoc = (uid: string, planId: string) => doc(db, 'plans', uid, 'plans', planId);
/** 다른 곳에서 가져온 플랜의 확인 위치(비밀 주소) · 가져온 변경 기록. 플랜과 같은 id, 주인만 읽고 쓴다 */
const sourceDoc = (uid: string, planId: string) => doc(db, 'plans', uid, 'sources', planId);

export function subscribePlans(uid: string, onData: (plans: Plan[]) => void, onError: (err: Error) => void) {
  return onSnapshot(
    plansCol(uid),
    (snap) =>
      onData(
        snap.docs.map((d) => {
          const data = d.data() as { title?: string; entries?: PlanEntry[]; stays?: Stay[]; actual?: ActualTrack; source?: PlanSource };
          return {
            id: d.id,
            title: data.title ?? '(제목 없음)',
            entries: [...(data.entries ?? [])].sort(compareEntries),
            stays: [...(data.stays ?? [])].sort(compareStays),
            ...(data.actual ? { actual: data.actual } : {}),
            ...(data.source ? { source: data.source } : {}),
          };
        }),
      ),
    onError,
  );
}

export async function createPlan(uid: string, title: string): Promise<string> {
  const ref = await addDoc(plansCol(uid), {
    title,
    entries: [],
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return ref.id;
}

export function renamePlan(uid: string, planId: string, title: string) {
  return updateDoc(planDoc(uid, planId), { title, updatedAt: serverTimestamp() });
}

/**
 * 플랜을 지운다. 가져온 플랜이면 확인 위치(비밀 주소) 문서도, 공유 링크가 있으면 그 링크도 모두 지운다(끊음).
 * 링크 지우기는 플랜 지우기와 함께 시작한다: 플랜만 지워지고 창이 닫혀 링크(사본)가 기한까지 남는 틈을 줄인다
 */
export async function deletePlan(uid: string, planId: string, hasSource = false) {
  const shares = deleteSharesOfPlan(uid, planId).catch((err) => console.warn('[plans] 공유 링크를 지우지 못했습니다', err));
  await deleteDoc(planDoc(uid, planId));
  if (hasSource) {
    await deleteDoc(sourceDoc(uid, planId)).catch((err) => console.warn('[plans] 출처 문서를 지우지 못했습니다', err));
  }
  await shares;
}

/** 일정 배열은 최신 값을 읽어서 고친 뒤 쓴다(두 기기에서 동시에 고쳐도 서로 덮어쓰지 않게). */
async function mutateEntries(uid: string, planId: string, change: (entries: PlanEntry[]) => PlanEntry[]) {
  const ref = planDoc(uid, planId);
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new Error('플랜을 찾지 못했습니다.');
    const entries = ((snap.data().entries as PlanEntry[] | undefined) ?? []).slice();
    const next = change(entries).sort(compareEntries);
    if (next.length > MAX_ENTRIES) throw new Error(`일정은 한 플랜에 ${MAX_ENTRIES}개까지 넣을 수 있습니다.`);
    checkDocSize({ ...snap.data(), entries: next });
    tx.update(ref, { entries: next, updatedAt: serverTimestamp() });
  });
}

/**
 * Firestore 문서는 1MB까지. 영수증 사진(문서 안에 넣음)이 쌓이면 넘을 수 있어, 쓰기 전에 어림잡아 막는다.
 * (글자 수 ≒ 바이트, 한글은 더 크지만 사진 data URL이 대부분이라 넉넉히 900KB에서 끊는다)
 */
const DOC_LIMIT = 900_000;
/** 보안 규칙(firestore/plans.rules)의 배열 한도와 같게 */
const MAX_ENTRIES = 500;
const MAX_STAYS = 100;
function checkDocSize(data: unknown) {
  if (JSON.stringify(data).length > DOC_LIMIT) {
    throw new Error('이 플랜에 저장할 자리가 모자랍니다(문서 1MB). 영수증 사진 몇 장을 빼 주세요.');
  }
}

export function newId() {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

/** 상자가 그 칸을 보내지 않으면 지키는 칸(출처 표시 src는 어느 상자도 보내지 않으므로 늘 남는다) */
const KEEP_KEYS = ['move', 'moveAfter', 'meal', 'end', 'memo', 'branch', 'src'] as const;

/** entryId가 있으면 그 일정을 바꾸고, 없으면 새로 넣는다. */
export function saveEntry(uid: string, planId: string, input: EntryInput, entryId?: string) {
  return mutateEntries(uid, planId, (entries) => {
    if (!entryId) return [...entries, { ...input, id: newId() }];
    const i = entries.findIndex((e) => e.id === entryId);
    if (i < 0) throw new Error('고칠 일정을 찾지 못했습니다. 다른 곳에서 지웠을 수 있습니다.');
    // 상자에서 다루지 않는 칸(이동 메모 · 끼니: 교통편 상자에는 없음)은 최신 값 그대로 지킨다
    const keep: Partial<PlanEntry> = {};
    for (const k of KEEP_KEYS) if (!(k in input) && entries[i][k] !== undefined) (keep as Record<string, unknown>)[k] = entries[i][k];
    entries[i] = { ...keep, ...input, id: entryId };
    return entries;
  });
}

/** 일정의 몇 칸만 바꾼다(이동 메모 · 아이콘). undefined인 칸은 지운다 */
export function patchEntry(uid: string, planId: string, entryId: string, patch: Partial<EntryInput>) {
  return mutateEntries(uid, planId, (entries) => {
    const i = entries.findIndex((e) => e.id === entryId);
    if (i < 0) throw new Error('고칠 일정을 찾지 못했습니다. 다른 곳에서 지웠을 수 있습니다.');
    const next: PlanEntry = { ...entries[i], ...patch, id: entryId };
    for (const [k, v] of Object.entries(patch)) if (v === undefined) delete (next as unknown as Record<string, unknown>)[k];
    entries[i] = next;
    return entries;
  });
}

export function removeEntry(uid: string, planId: string, entryId: string) {
  return mutateEntries(uid, planId, (entries) => entries.filter((e) => e.id !== entryId));
}

/** 숙박 배열도 일정처럼 최신 값을 읽어서 고친 뒤 쓴다. */
async function mutateStays(uid: string, planId: string, change: (stays: Stay[]) => Stay[]) {
  const ref = planDoc(uid, planId);
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new Error('플랜을 찾지 못했습니다.');
    const stays = ((snap.data().stays as Stay[] | undefined) ?? []).slice();
    const next = change(stays).sort(compareStays);
    if (next.length > MAX_STAYS) throw new Error(`숙박은 한 플랜에 ${MAX_STAYS}개까지 넣을 수 있습니다.`);
    checkDocSize({ ...snap.data(), stays: next });
    tx.update(ref, { stays: next, updatedAt: serverTimestamp() });
  });
}

/** stayId가 있으면 그 숙박을 바꾸고, 없으면 새로 넣는다. */
export function saveStay(uid: string, planId: string, input: StayInput, stayId?: string) {
  return mutateStays(uid, planId, (stays) => {
    if (!stayId) return [...stays, { ...input, id: newId() }];
    const i = stays.findIndex((s) => s.id === stayId);
    if (i < 0) throw new Error('고칠 숙박을 찾지 못했습니다. 다른 곳에서 지웠을 수 있습니다.');
    // 가져온 숙박의 출처 표시는 상자에 없으므로 그대로 지킨다
    const src = stays[i].src;
    stays[i] = { ...input, id: stayId, ...(src ? { src } : {}) };
    return stays;
  });
}

export function removeStay(uid: string, planId: string, stayId: string) {
  return mutateStays(uid, planId, (stays) => stays.filter((s) => s.id !== stayId));
}

/**
 * 실제 동선을 넣거나(바꾸거나) 뺀다(null). 계획(entries · stays)은 건드리지 않는다.
 * 문서 크기를 넘지 않는지 최신 문서로 확인한 뒤 쓴다.
 */
export async function setActual(uid: string, planId: string, actual: ActualTrack | null) {
  const ref = planDoc(uid, planId);
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new Error('플랜을 찾지 못했습니다.');
    if (actual) {
      checkDocSize({ ...snap.data(), actual });
      tx.update(ref, { actual, updatedAt: serverTimestamp() });
    } else tx.update(ref, { actual: deleteField(), updatedAt: serverTimestamp() });
  });
}

/** 실제 동선의 메모(머문 곳 이름 · 바뀐 일정 · 취소)만 최신 값에서 고친다. 계획은 건드리지 않는다 */
export async function patchActual(uid: string, planId: string, change: (a: ActualTrack) => ActualTrack) {
  const ref = planDoc(uid, planId);
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    const cur = snap.data()?.actual as ActualTrack | undefined;
    if (!snap.exists() || !cur) throw new Error('실제 동선을 찾지 못했습니다.');
    const next = change(structuredClone(cur));
    checkDocSize({ ...snap.data(), actual: next });
    tx.update(ref, { actual: next, updatedAt: serverTimestamp() });
  });
}

/* ---------- 다른 곳에서 가져온 플랜(출처) ---------- */

/** 가져온 변경 기록: 새것을 앞에, 100개까지. 한 번에 60줄까지 */
function withLog(log: SourceLog[] | undefined, at: string, v: number, lines: string[]): SourceLog[] {
  const prev = log ?? [];
  return lines.length ? [{ at, v, lines: lines.slice(0, 60) }, ...prev].slice(0, 100) : prev;
}

function checkLimits(entries: PlanEntry[], stays: Stay[]) {
  if (entries.length > MAX_ENTRIES) throw new Error(`일정은 한 플랜에 ${MAX_ENTRIES}개까지 넣을 수 있습니다.`);
  if (stays.length > MAX_STAYS) throw new Error(`숙박은 한 플랜에 ${MAX_STAYS}개까지 넣을 수 있습니다.`);
}

/** 가져온 일정으로 새 플랜을 만든다. 플랜 문서와 출처 문서(확인 위치 · 기록)를 한 번에 쓴다 */
export async function createPlanFromFeed(uid: string, title: string, url: string, merged: MergeResult): Promise<string> {
  const entries = merged.entries.slice().sort(compareEntries);
  const stays = merged.stays.slice().sort(compareStays);
  checkLimits(entries, stays);
  const ref = doc(plansCol(uid));
  const data = { title, entries, stays, source: merged.source, createdAt: serverTimestamp(), updatedAt: serverTimestamp() };
  checkDocSize(data);
  const batch = writeBatch(db);
  batch.set(ref, data);
  const at = merged.source.importedAt;
  const sdoc: SourceDoc = { url, checkedAt: at, reach: 'ok', log: withLog([], at, merged.source.version, merged.lines) };
  batch.set(sourceDoc(uid, ref.id), { ...sdoc, updatedAt: serverTimestamp() });
  await batch.commit();
  return ref.id;
}

/**
 * 원본의 판을 이 플랜에 합친다(처음 가져오기 · 업데이트 모두). 트랜잭션 안의 최신 값으로 견준다.
 * url을 주면 확인 위치를 그것으로 둔다(있는 플랜에 처음 가져올 때). 다른 기기가 이미 이 판을 합쳤으면 null.
 */
export async function applyFeed(
  uid: string,
  planId: string,
  feed: Feed,
  mapped: MappedFeed,
  regionOf: RegionOf,
  opts: { url?: string; force?: boolean } = {},
): Promise<MergeResult | null> {
  const ref = planDoc(uid, planId);
  const sref = sourceDoc(uid, planId);
  return runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    const ssnap = await tx.get(sref);
    if (!snap.exists()) throw new Error('플랜을 찾지 못했습니다.');
    const data = snap.data();
    const prev = data.source as PlanSource | undefined;
    if (prev && !opts.force && prev.planId === feed.id && prev.version >= feed.version) return null;
    if (prev && prev.planId !== feed.id) throw new Error('이 플랜은 다른 원본 플랜에 이어져 있습니다. 「연결 끊기」 뒤에 가져와 주세요.');
    const merged = mergeFeed({
      entries: (data.entries as PlanEntry[] | undefined) ?? [],
      stays: (data.stays as Stay[] | undefined) ?? [],
      source: prev,
      feed,
      mapped,
      regionOf,
      newId,
      now: new Date().toISOString(),
    });
    const entries = merged.entries.slice().sort(compareEntries);
    const stays = merged.stays.slice().sort(compareStays);
    checkLimits(entries, stays);
    checkDocSize({ ...data, entries, stays, source: merged.source });
    tx.update(ref, { entries, stays, source: merged.source, updatedAt: serverTimestamp() });
    const old = ssnap.exists() ? (ssnap.data() as SourceDoc) : null;
    const at = merged.source.importedAt;
    const sdoc: SourceDoc = { url: opts.url ?? old?.url ?? '', checkedAt: at, reach: 'ok', log: withLog(old?.log, at, feed.version, merged.lines) };
    tx.set(sref, { ...sdoc, updatedAt: serverTimestamp() });
    return merged;
  });
}

/** 출처 문서(확인 위치 · 마지막 확인 · 기록)를 지켜본다. 없으면 null */
export function subscribeSourceDoc(uid: string, planId: string, onData: (d: SourceDoc | null) => void, onError: (err: Error) => void) {
  return onSnapshot(sourceDoc(uid, planId), (s) => onData(s.exists() ? (s.data() as SourceDoc) : null), onError);
}

/** 확인만 하고 바뀐 것이 없을 때(그대로 · 원본에 닿지 않음): 마지막 확인 때와 결과만 적는다 */
export function markSourceChecked(uid: string, planId: string, reach: 'ok' | 'gone') {
  return updateDoc(sourceDoc(uid, planId), { checkedAt: new Date().toISOString(), reach, updatedAt: serverTimestamp() });
}

/** 출처 연결 끊기: 출처 정보와 일정 · 숙박의 출처 표시만 지우고 일정은 남긴다. 확인 위치 문서도 지운다 */
export async function detachSource(uid: string, planId: string) {
  const ref = planDoc(uid, planId);
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new Error('플랜을 찾지 못했습니다.');
    const strip = <T extends { src?: unknown }>(x: T): T => {
      const y = { ...x };
      delete y.src;
      return y;
    };
    const data = snap.data();
    tx.update(ref, {
      entries: ((data.entries as PlanEntry[] | undefined) ?? []).map(strip),
      stays: ((data.stays as Stay[] | undefined) ?? []).map(strip),
      source: deleteField(),
      updatedAt: serverTimestamp(),
    });
    tx.delete(sourceDoc(uid, planId));
  });
}

/**
 * 고르기: 원본도 바뀌고 내가 고친 일정(원본 값으로 · 내 값 그대로), 원본에서 빠진 일정(지우기 · 남겨 두기).
 * kind는 일정(entry) · 숙박(stay), id는 plans 쪽 id. 고른 것도 가져온 변경 기록에 남긴다.
 */
export async function decideSourced(uid: string, planId: string, kind: 'entry' | 'stay', id: string, choice: Choice, regionOf: RegionOf) {
  const ref = planDoc(uid, planId);
  const sref = sourceDoc(uid, planId);
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    const ssnap = await tx.get(sref);
    if (!snap.exists()) throw new Error('플랜을 찾지 못했습니다.');
    const data = snap.data();
    let label = '';
    const at = new Date().toISOString();
    if (kind === 'entry') {
      const entries = ((data.entries as PlanEntry[] | undefined) ?? []).slice();
      const i = entries.findIndex((e) => e.id === id);
      if (i < 0) throw new Error('그 일정을 찾지 못했습니다. 다른 곳에서 지웠을 수 있습니다.');
      label = entryLabel(entries[i]);
      const next = decideEntry(entries[i], choice, regionOf);
      if (next) entries[i] = next;
      else entries.splice(i, 1);
      const sorted = entries.sort(compareEntries);
      checkDocSize({ ...data, entries: sorted });
      tx.update(ref, { entries: sorted, updatedAt: serverTimestamp() });
    } else {
      const stays = ((data.stays as Stay[] | undefined) ?? []).slice();
      const i = stays.findIndex((s) => s.id === id);
      if (i < 0) throw new Error('그 숙박을 찾지 못했습니다. 다른 곳에서 지웠을 수 있습니다.');
      label = stayLabel(stays[i]);
      const next = decideStay(stays[i], choice);
      if (next) stays[i] = next;
      else stays.splice(i, 1);
      const sorted = stays.sort(compareStays);
      checkDocSize({ ...data, stays: sorted });
      tx.update(ref, { stays: sorted, updatedAt: serverTimestamp() });
    }
    if (ssnap.exists()) {
      const old = ssnap.data() as SourceDoc;
      const v = (data.source as PlanSource | undefined)?.version ?? 0;
      tx.update(sref, { log: withLog(old.log, at, v, [`고름 · ${label}: ${CHOICE_LABEL[choice]}`]), updatedAt: serverTimestamp() });
    }
  });
}

/** 저장 · 읽기 오류를 사람이 읽을 말로. 보안 규칙에 막혔을 때 까닭을 짐작할 수 있게 한다. */
export function describeError(err: unknown): string {
  const code = (err as { code?: string }).code ?? '';
  if (code === 'permission-denied' || code === 'firestore/permission-denied') {
    return '권한이 없습니다. 보안 규칙(firestore/plans.rules)이 배포되었는지, 이 계정이 관리자 명부(admins)에 있는지 확인해 주세요.';
  }
  if (code === 'unavailable' || code === 'firestore/unavailable') {
    return '서버에 닿지 않습니다. 인터넷 연결을 확인하고 다시 시도해 주세요.';
  }
  return (err as Error)?.message || String(err);
}
