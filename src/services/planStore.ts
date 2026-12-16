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
} from 'firebase/firestore';
import { db } from './firebase';
import { compareEntries, compareStays, type ActualTrack, type EntryInput, type Plan, type PlanEntry, type Stay, type StayInput } from '../types/plan';

/**
 * 플랜 저장소. 화면은 이 파일의 함수만 부른다.
 * 경로가 사용자 uid로 나뉘어 있고(plans/{uid}/plans/{planId}), 보안 규칙이 본인 uid만 허용한다.
 */
const plansCol = (uid: string) => collection(db, 'plans', uid, 'plans');
const planDoc = (uid: string, planId: string) => doc(db, 'plans', uid, 'plans', planId);

export function subscribePlans(uid: string, onData: (plans: Plan[]) => void, onError: (err: Error) => void) {
  return onSnapshot(
    plansCol(uid),
    (snap) =>
      onData(
        snap.docs.map((d) => {
          const data = d.data() as { title?: string; entries?: PlanEntry[]; stays?: Stay[]; actual?: ActualTrack };
          return {
            id: d.id,
            title: data.title ?? '(제목 없음)',
            entries: [...(data.entries ?? [])].sort(compareEntries),
            stays: [...(data.stays ?? [])].sort(compareStays),
            ...(data.actual ? { actual: data.actual } : {}),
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

export function deletePlan(uid: string, planId: string) {
  return deleteDoc(planDoc(uid, planId));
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

function newId() {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

/** 상자가 그 칸을 보내지 않으면 지키는 칸 */
const KEEP_KEYS = ['move', 'moveAfter', 'meal'] as const;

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
    stays[i] = { ...input, id: stayId };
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
