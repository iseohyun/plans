import { basicsOf } from './planBasics';
import { withAnswer, type Companion } from './companions';
import type { PlanSurvey } from './planSurvey';
import { changePartyMove, peopleOf, withoutPerson } from './party';
import type { Feed } from './feed';
import { addFollowUp, swapWithMain } from './planCandidates';
import { cancelEntry, restoreEntry } from './entryCancel';
import { dragRow, moveVisits, type DropSlot } from './entryDrag';
import { addVisit, entryToStay } from './entryToStay';
import { keepVisits, refitMoves } from './stayOrder';
import { hashOf, stableJson, type MappedFeed } from './feedMap';
import {
  CHOICE_LABEL,
  decideEntry,
  decideStay,
  entryLabel,
  mergeFeed,
  stayLabel,
  type Choice,
  type MergeResult,
  type RegionOf,
} from './feedMerge';
import {
  compareEntries,
  compareStays,
  type ActualTrack,
  type EntryInput,
  type Plan,
  type PlanBasics,
  type PlanByosShare,
  type PlanEntry,
  type PlanImportedFrom,
  type PlanSource,
  type SourceDoc,
  type SourceLog,
  type Stay,
  type StayInput,
  type StayVisit,
  type Traveler,
} from '../types/plan';
import {
  buildByosShareCopy,
  byosToPlan,
  hydrateByosPlan,
  planToByos,
  sanitizeByosId,
} from './byosPlan';
import {
  baseForEdit,
  createDriveShareFile,
  deleteDriveShareFile,
  getSyncState,
  localDeleteKv,
  localGetDoc,
  localGetKv,
  localListDocs,
  localMarkDeleted,
  localPutDoc,
  localPutKv,
  saveAssetDataUrl,
  setNeedAuthSyncState,
  subscribeDocsChange,
  syncWithGoogleDrive,
  updateDriveShareFile,
  type StoredDocRow,
} from './byosStorage';
import { auth, connectGoogleDrive, getDriveAccessToken } from './firebase';
import { onByosSettingsDirty } from './byosSettings';
import { refreshPendingCount } from './byosStorage';
import { showToast } from './toast';
import { loadTaste } from './taste';
import type { ByosEnvelope, ByosPlanData, ByosShareScope } from './byos';

/**
 * BYOS 주 저장소(Local-First IndexedDB + Google Drive drive.file 자동 동기화).
 * - 비로그인 상태에서도 로컬 IndexedDB(sh-byos-plans-v1)로 즉시 읽기/쓰기가 동작한다.
 * - Google 로그인 + Drive 연결 시 변경 사항을 My Drive/iseohyun-data/plans/{id}.plan.json으로 동기화한다.
 * - 영수증 · 숙박 캡처 Base64 이미지는 저장 시 자동으로 plans/assets/로 분리해 JSON Base64 금지 규칙을 지킨다.
 */

const MAX_ENTRIES = 500;
const MAX_STAYS = 100;

const sourceListeners = new Map<string, Set<(d: SourceDoc | null) => void>>();
const sourceKey = (planId: string) => `source:${planId}`;

function notifySource(planId: string, doc: SourceDoc | null) {
  sourceListeners.get(planId)?.forEach((fn) => fn(doc));
}

function isDataUrl(v?: string) {
  return !!v && /^data:[^;,]+;base64,/i.test(v);
}

/** 플랜 안의 Base64 영수증 · 숙박 캡처를 assets/ 파일로 분리 저장하고 상대 경로로 치환 */
async function externalizeAssets(planId: string, entries: PlanEntry[], stays: Stay[]): Promise<{ entries: PlanEntry[]; stays: Stay[] }> {
  const nextEntries = await Promise.all(
    entries.map(async (e) => {
      if (e.transport?.receipt && isDataUrl(e.transport.receipt)) {
        const assetPath = await saveAssetDataUrl(planId, `r-${e.id}`, e.transport.receipt);
        return { ...e, transport: { ...e.transport, receipt: assetPath } };
      }
      return e;
    }),
  );
  const nextStays = await Promise.all(
    stays.map(async (s) => {
      if (s.capture && isDataUrl(s.capture)) {
        const assetPath = await saveAssetDataUrl(planId, `c-${s.id}`, s.capture);
        return { ...s, capture: assetPath };
      }
      return s;
    }),
  );
  return { entries: nextEntries, stays: nextStays };
}

async function hydrateRemoteDoc(doc: ByosEnvelope<ByosPlanData>): Promise<ByosEnvelope<ByosPlanData>> {
  const { plan } = await hydrateByosPlan(doc);
  return planToByos(plan, { rev: doc.meta.rev, updatedBy: doc.meta.updatedBy }).doc;
}

/** 토큰 만료 안내 토스트 쿨다운(연속 편집 시 중복 알림 방지) */
let lastExpiredNoticeAt = 0;
function notifyDriveTokenExpired() {
  setNeedAuthSyncState();
  const now = Date.now();
  if (now - lastExpiredNoticeAt < 60_000) return;
  lastExpiredNoticeAt = now;
  showToast('이 기기에 저장됨 · Drive 연결이 만료되어 목록의 새로고침으로 동기화해 주세요');
}

/** Google Drive 연결 시 백그라운드 동기화 예약(디바운스). 로그인 상태에서 토큰이 만료됐으면 안내한다. */
let syncTimer: number | null = null;
function scheduleDriveSync() {
  if (!getDriveAccessToken()) {
    if (auth.currentUser) notifyDriveTokenExpired();
    return;
  }
  if (syncTimer !== null) window.clearTimeout(syncTimer);
  syncTimer = window.setTimeout(() => {
    syncTimer = null;
    void syncWithGoogleDrive({ onHydrate: hydrateRemoteDoc }).then(() => {
      if (auth.currentUser && getSyncState().status === 'need-auth') {
        notifyDriveTokenExpired();
      }
    });
  }, 450);
}

// 앱 설정 · 즐겨찾기 숙소 변경 시에도 BYOS Google Drive 동기화를 예약한다
onByosSettingsDirty(() => {
  void refreshPendingCount();
  scheduleDriveSync();
});

/**
 * 목록 새로고침(수동 동기화):
 * - Drive 토큰이 만료·미연결이면 재인증(connectGoogleDrive) 후 즉시 양방향 동기화한다.
 * - 토큰이 유효하면 바로 Google Drive에서 최신 플랜을 받고 로컬 미동기화분을 올린다.
 */
export async function refreshPlansFromDrive(): Promise<{
  pulled: number;
  pushed: number;
  llmUpdated: string[];
  cancelled?: boolean;
  error?: string;
}> {
  if (!getDriveAccessToken()) {
    try {
      const token = await connectGoogleDrive();
      if (!token) return { pulled: 0, pushed: 0, llmUpdated: [], cancelled: true };
    } catch (err) {
      const code = (err as { code?: string }).code ?? '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        return { pulled: 0, pushed: 0, llmUpdated: [], cancelled: true };
      }
      return {
        pulled: 0,
        pushed: 0,
        llmUpdated: [],
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }
  const res = await syncWithGoogleDrive({ onHydrate: hydrateRemoteDoc });
  const st = getSyncState();
  if (st.status === 'error' && st.error) {
    return { ...res, error: st.error };
  }
  return res;
}

/** 원본이 바뀌었을 때 연결된 BYOS Google Drive 공유 사본(shared/*.share.json)을 자동 최신화 */
async function refreshDriveShares(plan: Plan, doc: ByosEnvelope<ByosPlanData>): Promise<PlanByosShare[] | undefined> {
  if (!plan.byosShares?.length || !getDriveAccessToken()) return plan.byosShares;
  const now = Date.now();
  const next: PlanByosShare[] = [];
  for (const sh of plan.byosShares) {
    if (sh.provider !== 'gdrive') {
      next.push(sh);
      continue;
    }
    if (sh.expiresAt && Date.parse(sh.expiresAt) <= now) {
      await deleteDriveShareFile(sh.fileId).catch(() => {});
      continue;
    }
    const copy = buildByosShareCopy(doc, sh.scope ?? {});
    const h = hashOf(stableJson(copy.data));
    if (h !== sh.sourceHash) {
      try {
        await updateDriveShareFile(sh.fileId, copy);
        next.push({ ...sh, sourceHash: h });
      } catch (err) {
        console.warn('[plans] BYOS 공유 사본 자동 갱신 실패', sh.fileId, err);
        next.push(sh);
      }
    } else {
      next.push(sh);
    }
  }
  return next.length ? next : undefined;
}

async function readPlanRow(planId: string): Promise<{ row: StoredDocRow; plan: Plan }> {
  const row = await localGetDoc(planId);
  if (!row) throw new Error('플랜을 찾지 못했습니다.');
  return { row, plan: byosToPlan(row.doc, row.id) };
}

async function writePlanRow(plan: Plan, prevRow?: StoredDocRow | null, opts?: { bumpRev?: boolean }): Promise<Plan> {
  const { entries, stays } = await externalizeAssets(plan.id, plan.entries, plan.stays);
  const nextRev = opts?.bumpRev === false ? plan.rev ?? 1 : (plan.rev ?? prevRow?.doc.meta.rev ?? 0) + 1;
  const now = new Date().toISOString();
  const autoOwner =
    !plan.owner && !plan.importedFrom && auth.currentUser && (auth.currentUser.displayName || auth.currentUser.email)
      ? {
          ...(auth.currentUser.displayName ? { name: auth.currentUser.displayName } : {}),
          ...(auth.currentUser.email ? { email: auth.currentUser.email } : {}),
        }
      : plan.owner;
  const cleaned: Plan = {
    ...plan,
    entries: [...entries].sort(compareEntries),
    stays: [...stays].sort(compareStays),
    rev: nextRev,
    updatedAt: now,
    ...(autoOwner ? { owner: autoOwner } : {}),
  };
  const { doc } = planToByos(cleaned, { rev: nextRev, updatedBy: 'plans-web' });
  const updatedShares = await refreshDriveShares(cleaned, doc);
  if (updatedShares !== cleaned.byosShares) {
    cleaned.byosShares = updatedShares;
    doc.meta.shares = updatedShares?.map((sh) => ({
      id: sh.id,
      provider: sh.provider,
      fileId: sh.fileId,
      audience: sh.audience,
      ...(sh.emails?.length ? { emails: sh.emails } : {}),
      ...(sh.expiresAt ? { expiresAt: sh.expiresAt } : {}),
      ...(sh.scope ? { scope: sh.scope } : {}),
      ...(sh.sourceHash ? { sourceHash: sh.sourceHash } : {}),
    }));
  }
  doc.meta.updatedAt = now;
  if (prevRow?.doc.meta.createdAt) doc.meta.createdAt = prevRow.doc.meta.createdAt;

  await localPutDoc({
    id: cleaned.id,
    doc,
    dirty: true,
    base: baseForEdit(prevRow),
    remoteFileId: prevRow?.remoteFileId,
    remoteModifiedTime: prevRow?.remoteModifiedTime,
    updatedAt: now,
  });
  scheduleDriveSync();
  return cleaned;
}

export function newId() {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

function checkLimits(entries: PlanEntry[], stays: Stay[]) {
  if (entries.length > MAX_ENTRIES) throw new Error(`일정은 한 플랜에 ${MAX_ENTRIES}개까지 넣을 수 있습니다.`);
  if (stays.length > MAX_STAYS) throw new Error(`숙박은 한 플랜에 ${MAX_STAYS}개까지 넣을 수 있습니다.`);
}

export function subscribePlans(_uid: string | null, onData: (plans: Plan[]) => void, onError: (err: Error) => void) {
  let alive = true;
  const emit = async () => {
    try {
      const rows = await localListDocs();
      if (!alive) return;
      const list = rows
        .map((r) => {
          try {
            return byosToPlan(r.doc, r.id);
          } catch (err) {
            console.warn('[plans] 손상된 로컬 플랜 건너뜀', r.id, err);
            return null;
          }
        })
        .filter((p): p is Plan => !!p);
      onData(list);
    } catch (err) {
      if (alive) onError(err instanceof Error ? err : new Error(String(err)));
    }
  };
  void emit();
  const unsub = subscribeDocsChange(() => {
    void emit();
  });
  return () => {
    alive = false;
    unsub();
  };
}

export async function createPlan(_uid: string, title: string): Promise<string> {
  const id = sanitizeByosId(`plan-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`);
  // 내 성향을 문진표로 물려받는다
  const basics = basicsOf('', loadTaste());
  await writePlanRow({ id, title: title.trim() || '(제목 없음)', entries: [], stays: [], rev: 1, ...(basics ? { basics } : {}) }, null, { bumpRev: false });
  return id;
}

/**
 * BYOS JSON 가져오기 · 공유받은 플랜 복사 · Firestore 이전용 새 플랜 생성.
 * Base64 이미지는 자동으로 assets/로 분리된다.
 */
export async function createPlanFromData(
  _uid: string,
  data: {
    id?: string;
    title: string;
    entries: PlanEntry[];
    stays?: Stay[];
    actual?: ActualTrack;
    basics?: PlanBasics;
    travelers?: Traveler[];
    source?: PlanSource;
    importedFrom?: PlanImportedFrom;
    owner?: { name?: string; email?: string };
    rev?: number;
  },
): Promise<string> {
  const entries = [...data.entries].sort(compareEntries);
  const stays = [...(data.stays ?? [])].sort(compareStays);
  checkLimits(entries, stays);
  const id = data.id
    ? sanitizeByosId(data.id)
    : sanitizeByosId(`plan-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`);
  await writePlanRow(
    {
      id,
      title: data.title.trim() || '(제목 없음)',
      entries,
      stays,
      rev: data.rev ?? 1,
      ...(data.actual ? { actual: data.actual } : {}),
      ...(data.basics ? { basics: data.basics } : {}),
      ...(data.travelers ? { travelers: data.travelers } : {}),
      ...(data.source ? { source: data.source } : {}),
      ...(data.importedFrom ? { importedFrom: data.importedFrom } : {}),
      ...(data.owner ? { owner: data.owner } : {}),
    },
    null,
    { bumpRev: false },
  );
  return id;
}

export async function renamePlan(_uid: string, planId: string, title: string) {
  const { row, plan } = await readPlanRow(planId);
  await writePlanRow({ ...plan, title: title.trim() || '(제목 없음)' }, row);
}

/** 일정 숨기기 / 다시 보이기 토글 */
export async function setPlanHidden(_uid: string, planId: string, hidden: boolean) {
  const { row, plan } = await readPlanRow(planId);
  const next = { ...plan };
  if (hidden) next.hidden = true;
  else delete next.hidden;
  await writePlanRow(next, row);
}

/** 플랜 삭제: 연결된 BYOS Google Drive 공유 사본과 외부 출처 메타도 함께 정리한다 */
export async function deletePlan(_uid: string, planId: string, hasSource = false) {
  const existing = await localGetDoc(planId);
  if (existing) {
    const plan = byosToPlan(existing.doc, existing.id);
    if (plan.byosShares?.length && getDriveAccessToken()) {
      await Promise.allSettled(
        plan.byosShares.filter((s) => s.provider === 'gdrive').map((s) => deleteDriveShareFile(s.fileId)),
      );
    }
  }
  await localMarkDeleted(planId);
  if (hasSource) {
    await localDeleteKv(sourceKey(planId));
    notifySource(planId, null);
  }
  scheduleDriveSync();
}

async function mutateEntries(_uid: string, planId: string, change: (entries: PlanEntry[], stays: Stay[], people?: Traveler[]) => PlanEntry[]) {
  const { row, plan } = await readPlanRow(planId);
  const next = change(plan.entries.slice(), plan.stays, peopleOf(plan)).sort(compareEntries);
  checkLimits(next, plan.stays);
  await writePlanRow({ ...plan, entries: next, stays: keepVisits(plan.entries, next, plan.stays, peopleOf(plan)) }, row);
}

const KEEP_KEYS = ['move', 'moveAfter', 'cancelled', 'cancelledMoves', 'meal', 'category', 'end', 'memo', 'branch', 'who', 'turn', 'partyMoves', 'src', 'details', 'alternatives', 'links'] as const;

export function saveEntry(uid: string, planId: string, input: EntryInput, entryId?: string) {
  return mutateEntries(uid, planId, (entries) => {
    if (!entryId) return [...entries, { ...input, id: newId() }];
    const i = entries.findIndex((e) => e.id === entryId);
    if (i < 0) throw new Error('고칠 일정을 찾지 못했습니다. 다른 곳에서 지웠을 수 있습니다.');
    const keep: Partial<PlanEntry> = {};
    for (const k of KEEP_KEYS) {
      if (!(k in input) && entries[i][k] !== undefined) (keep as Record<string, unknown>)[k] = entries[i][k];
    }
    entries[i] = { ...keep, ...input, id: entryId };
    return entries;
  });
}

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

/** 이동(채택한 것과 그 안의 후보)만 고친다. people이 있으면 다른 데서 오는 그 사람들의 이동(partyMoves). 저장된 최신 값에서 고치므로 잇따라 눌러도 앞의 고침이 사라지지 않는다 */
let moveQueue: Promise<unknown> = Promise.resolve();
export function changeMove(uid: string, planId: string, entryId: string, field: 'move' | 'moveAfter', change: (cur: PlanEntry['move']) => PlanEntry['move'], people?: string[]) {
  const run = moveQueue.then(() =>
    mutateEntries(uid, planId, (entries) => {
      const i = entries.findIndex((e) => e.id === entryId);
      if (i < 0) throw new Error('고칠 일정을 찾지 못했습니다. 다른 곳에서 지웠을 수 있습니다.');
      const next: PlanEntry = { ...entries[i] };
      if (people) {
        const moves = changePartyMove(next.partyMoves, people, change);
        if (moves) next.partyMoves = moves;
        else delete next.partyMoves;
        entries[i] = next;
        return entries;
      }
      const move = change(next[field]);
      if (move) next[field] = move;
      else delete next[field];
      entries[i] = next;
      return entries;
    }),
  );
  moveQueue = run.catch(() => undefined);
  return run;
}

/** 후보 하나를 그 일정 바로 뒤의 새 일정으로. 남은 후보는 새 일정으로 옮긴다. 새 일정을 돌려준다 */
export async function insertFollowUp(uid: string, planId: string, entryId: string, altId: string): Promise<PlanEntry> {
  const id = newId();
  let added: PlanEntry | undefined;
  await mutateEntries(uid, planId, (entries) => {
    const next = addFollowUp(entries, entryId, altId, id);
    added = next.find((e) => e.id === id);
    return next;
  });
  return added!;
}

/** 후보 하나를 Plan A와 맞바꾼다. 저장된 최신 값에서 바꾼다 */
export function swapAlternative(uid: string, planId: string, entryId: string, altId: string) {
  const id = newId();
  return mutateEntries(uid, planId, (entries) => swapWithMain(entries, entryId, altId, id));
}

/** 참여 취소(on) · 다시 참여. 맞닿은 이동도 함께 고친다 */
export function setEntryCancelled(uid: string, planId: string, entryId: string, on: boolean) {
  return mutateEntries(uid, planId, (entries, stays, people) => (on ? cancelEntry : restoreEntry)(entries, stays, entryId, people));
}

/** 일정과 숙소를 한 번에 고친다 */
async function mutateRows(planId: string, change: (entries: PlanEntry[], stays: Stay[], people?: Traveler[]) => { entries: PlanEntry[]; stays: Stay[] }) {
  const { row, plan } = await readPlanRow(planId);
  const next = change(plan.entries, plan.stays, peopleOf(plan));
  if (next.entries === plan.entries && next.stays === plan.stays) return;
  const [entries, stays] = [next.entries.slice().sort(compareEntries), next.stays.slice().sort(compareStays)];
  checkLimits(entries, stays);
  await writePlanRow({ ...plan, entries, stays }, row);
}

export interface RowsBefore {
  entries: PlanEntry[];
  stays: Stay[];
}
/** 일정 · 숙소를 끌어서 옮기기. 바뀐 것들의 옮기기 전 모습과 옮긴 날짜 · 시각을 돌려준다(제자리면 null) */
export async function dropRow(planId: string, rowId: string, slot: DropSlot): Promise<{ before: RowsBefore; to: { date: string; time: string } } | null> {
  let done: { before: RowsBefore; to: { date: string; time: string } } | null = null;
  await mutateRows(planId, (entries, stays, people) => {
    const next = dragRow(entries, stays, rowId, slot, people);
    if (next.to) done = { to: next.to, before: { entries: entries.filter((e) => !next.entries.includes(e)), stays: stays.filter((s) => !next.stays.includes(s)) } };
    return next;
  });
  return done;
}

/** 옮기기 되돌리기: 일정 · 숙소들을 받은 모습으로 */
export function putBackRows(planId: string, before: RowsBefore) {
  const back = <T extends { id: string }>(l: T[], old: T[]) => l.map((e) => old.find((b) => b.id === e.id) ?? e);
  return mutateRows(planId, (entries, stays) => ({ entries: back(entries, before.entries), stays: back(stays, before.stays) }));
}

/** 이미 있는 숙소에 들르기를 더한다. replaces를 주면 그 일정 대신 */
export function visitStay(planId: string, stayId: string, visit: StayVisit, replaces?: string) {
  return mutateRows(planId, (entries, stays, people) => {
    const st = stays.find((s) => s.id === stayId);
    if (!st) throw new Error('고칠 숙박을 찾지 못했습니다. 다른 곳에서 지웠을 수 있습니다.');
    if (replaces) return entryToStay(entries, stays, replaces, st, people);
    const next = addVisit(entries, stays, stayId, visit, people);
    return { entries: refitMoves(entries, stays, entries, next, people), stays: next };
  });
}

/** 시각을 정하지 않은 숙소 줄들에 시각을 정한다 */
export function pinVisits(planId: string, pins: { id: string; time: string }[]) {
  return mutateRows(planId, (entries, stays, people) => ({ entries, stays: moveVisits(entries, stays, pins, people) }));
}

export function removeEntry(uid: string, planId: string, entryId: string) {
  return mutateEntries(uid, planId, (entries) => entries.filter((e) => e.id !== entryId));
}

export function saveStay(_uid: string, planId: string, input: StayInput, stayId?: string) {
  return mutateRows(planId, (entries, stays, people) => {
    if (!stayId) return { entries, stays: [...stays, { ...input, id: newId() }] };
    const old = stays.find((s) => s.id === stayId);
    if (!old) throw new Error('고칠 숙박을 찾지 못했습니다. 다른 곳에서 지웠을 수 있습니다.');
    // 상자에 없는 좌표는 주소가 그대로일 때만 지킨다
    const point = old.address === input.address && input.lat === undefined && old.lat !== undefined && old.lng !== undefined ? { lat: old.lat, lng: old.lng } : {};
    const next = stays.map((s) => (s === old ? { ...(!('who' in input) && old.who ? { who: old.who } : {}), ...input, ...point, id: stayId, ...(old.src ? { src: old.src } : {}) } : s));
    return { entries: refitMoves(entries, stays, entries, next, people), stays: next };
  });
}

/** 일정을 숙박으로 바꾼다(한 번에 저장) */
export function changeEntryToStay(planId: string, entryId: string, input: StayInput) {
  return mutateRows(planId, (entries, stays, people) => entryToStay(entries, stays, entryId, { ...input, id: newId() }, people));
}

export function removeStay(_uid: string, planId: string, stayId: string) {
  return mutateRows(planId, (entries, stays, people) => {
    const next = stays.filter((s) => s.id !== stayId);
    return { entries: refitMoves(entries, stays, entries, next, people), stays: next };
  });
}

/** 플랜 기본정보 글을 저장한다. 빈 글이면 글만 지우고 문진표는 둔다 */
export async function setBasics(_uid: string, planId: string, text: string) {
  const { row, plan } = await readPlanRow(planId);
  await writePlanRow({ ...plan, basics: basicsOf(text, plan.basics?.survey, plan.basics?.companions) }, row);
}

/** 여행 문진표를 저장한다. 글은 그대로 둔다 */
export async function setSurvey(_uid: string, planId: string, survey: PlanSurvey | undefined) {
  const { row, plan } = await readPlanRow(planId);
  await writePlanRow({ ...plan, basics: basicsOf(plan.basics?.text, survey, plan.basics?.companions) }, row);
}

async function writeCompanions(planId: string, change: (list: Companion[]) => Companion[]) {
  const { row, plan: cur } = await readPlanRow(planId);
  const before = cur.basics?.companions ?? [];
  const next = change(before);
  // 빠진 사람은 일정 · 숙소의 「누구」에서도 뺀다
  const plan = before.filter((c) => !next.some((x) => x.id === c.id)).reduce((p, c) => withoutPerson(p, c.id, c.name), cur);
  if (next !== before) await writePlanRow({ ...plan, basics: basicsOf(plan.basics?.text, plan.basics?.survey, next) }, row);
}

/** 일행을 넣거나 고친다. null이면 뺀다 */
export function setCompanion(planId: string, id: string, c: Companion | null) {
  return writeCompanions(planId, (list) => (!c ? list.filter((x) => x.id !== id) : list.some((x) => x.id === id) ? list.map((x) => (x.id === id ? c : x)) : [...list, c]));
}

/** 뺄 수 있는 일행인지 본다. 그 사람 혼자의 일정이 있으면 까닭을 던진다 */
export async function checkCompanionDrop(planId: string, c: Companion) {
  withoutPerson((await readPlanRow(planId)).plan, c.id, c.name);
}

/** 수집함에 온 답을 그 일행에 적는다 */
export function saveCompanionAnswer(planId: string, id: string, survey: unknown, answeredAt: string) {
  return writeCompanions(planId, (list) => withAnswer(list, id, survey, answeredAt));
}

export async function setActual(_uid: string, planId: string, actual: ActualTrack | null) {
  const { row, plan } = await readPlanRow(planId);
  const next = { ...plan };
  if (actual) next.actual = actual;
  else delete next.actual;
  await writePlanRow(next, row);
}

export async function patchActual(_uid: string, planId: string, change: (a: ActualTrack) => ActualTrack) {
  const { row, plan } = await readPlanRow(planId);
  if (!plan.actual) throw new Error('실제 동선을 찾지 못했습니다.');
  const nextActual = change(structuredClone(plan.actual));
  await writePlanRow({ ...plan, actual: nextActual }, row);
}

/* ---------- BYOS 실시간 공유 사본 생성 · 끊기 (Google Drive shared/*.share.json) ---------- */

export async function createByosDriveShare(
  planId: string,
  opts: { scope: ByosShareScope; audience: 'anyone' | 'emails'; emails: string[]; expiresAtMs: number },
): Promise<PlanByosShare> {
  const { row, plan } = await readPlanRow(planId);
  const { doc } = planToByos(plan);
  const shareDoc = buildByosShareCopy(doc, opts.scope);
  const shareId = `sh-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const { fileId } = await createDriveShareFile(shareId, shareDoc, opts.audience, opts.emails);
  const entry: PlanByosShare = {
    id: shareId,
    provider: 'gdrive',
    fileId,
    audience: opts.audience,
    ...(opts.audience === 'emails' ? { emails: opts.emails } : {}),
    expiresAt: new Date(opts.expiresAtMs).toISOString(),
    scope: {
      memo: !!opts.scope.memo,
      seats: !!opts.scope.seats,
      booking: !!opts.scope.booking,
      actual: !!opts.scope.actual,
      ...(opts.scope.from ? { from: opts.scope.from } : {}),
      ...(opts.scope.to ? { to: opts.scope.to } : {}),
    },
    sourceHash: hashOf(stableJson(shareDoc.data)),
  };
  await writePlanRow({ ...plan, byosShares: [entry, ...(plan.byosShares ?? [])] }, row, { bumpRev: false });
  return entry;
}

export async function deleteByosDriveShare(planId: string, shareId: string): Promise<void> {
  const { row, plan } = await readPlanRow(planId);
  const target = (plan.byosShares ?? []).find((s) => s.id === shareId || s.fileId === shareId);
  if (target && target.provider === 'gdrive') {
    await deleteDriveShareFile(target.fileId);
  }
  const rest = (plan.byosShares ?? []).filter((s) => s.id !== shareId && s.fileId !== shareId);
  await writePlanRow({ ...plan, byosShares: rest.length ? rest : undefined }, row, { bumpRev: false });
}

/* ---------- BYOS 링크 연동 플랜 상태 갱신 · 업데이트 반영 · 연결 해제 ---------- */

export async function updateImportedFromMeta(planId: string, importedFrom: PlanImportedFrom | undefined): Promise<void> {
  const { row, plan } = await readPlanRow(planId);
  const next = { ...plan };
  if (importedFrom) next.importedFrom = importedFrom;
  else delete next.importedFrom;
  await writePlanRow(next, row, { bumpRev: false });
}

/**
 * SH BYOS 표준(sharing.md): 실시간 공유 링크(#s/gd/ · #s/od/ · #s/gh/ · #s/url/)로 접속 시
 * 비로그인 포함 본인 저장소(IndexedDB / 연결된 클라우드)에 자동으로 연동 저장하고,
 * 이미 같은 업링크로 저장된 플랜이 있으면 최신 원격 변경분을 자동 반영한다.
 */
export async function upsertLinkedPlanFromShare(
  uid: string,
  refString: string,
  remoteDoc: ByosEnvelope<ByosPlanData>,
  hydrated: Plan,
): Promise<{ planId: string; created: boolean; updated: boolean }> {
  const rows = await localListDocs();
  const existing = rows.find((r) => r.doc.meta?.importedFrom?.ref === refString);
  const remoteRev = remoteDoc.meta?.rev ?? hydrated.rev ?? 1;
  const nowIso = new Date().toISOString();

  if (existing) {
    const localRev = existing.doc.meta?.importedFrom?.rev ?? existing.doc.meta?.rev ?? 0;
    const remoteUpdated = remoteDoc.meta?.updatedAt || '';
    const localUpdated = existing.doc.meta?.updatedAt || '';
    if (remoteRev > localRev || (remoteUpdated && remoteUpdated !== localUpdated)) {
      await applyLinkedRemoteUpdate(existing.id, remoteDoc);
      return { planId: existing.id, created: false, updated: true };
    }
    return { planId: existing.id, created: false, updated: false };
  }

  const planId = await createPlanFromData(uid, {
    title: hydrated.title,
    travelers: hydrated.travelers,
    entries: hydrated.entries,
    stays: hydrated.stays,
    actual: hydrated.actual,
    owner: hydrated.owner,
    rev: remoteRev,
    importedFrom: {
      ref: refString,
      title: hydrated.title,
      rev: remoteRev,
      remoteRev,
      importedAt: nowIso,
      lastCheckedAt: nowIso,
      status: 'linked',
    },
  });
  return { planId, created: true, updated: false };
}

export async function applyLinkedRemoteUpdate(planId: string, remoteDoc: ByosEnvelope<ByosPlanData>): Promise<number> {
  const { row, plan } = await readPlanRow(planId);
  const { plan: hydrated, hydratedCount } = await hydrateByosPlan(remoteDoc);
  const nextImported: PlanImportedFrom | undefined = plan.importedFrom
    ? {
        ...plan.importedFrom,
        title: hydrated.title,
        rev: remoteDoc.meta.rev ?? plan.importedFrom.rev + 1,
        remoteRev: remoteDoc.meta.rev ?? plan.importedFrom.rev + 1,
        lastCheckedAt: new Date().toISOString(),
        status: 'linked',
      }
    : undefined;
  await writePlanRow(
    {
      ...plan,
      title: hydrated.title,
      travelers: hydrated.travelers,
      entries: hydrated.entries,
      stays: hydrated.stays,
      ...(hydrated.actual ? { actual: hydrated.actual } : {}),
      importedFrom: nextImported,
    },
    row,
  );
  return hydratedCount;
}

/* ---------- 다른 곳에서 가져온 플랜(외부 피드 출처) ---------- */

function withLog(log: SourceLog[] | undefined, at: string, v: number, lines: string[]): SourceLog[] {
  const prev = log ?? [];
  return lines.length ? [{ at, v, lines: lines.slice(0, 60) }, ...prev].slice(0, 100) : prev;
}

export async function createPlanFromFeed(_uid: string, title: string, url: string, merged: MergeResult): Promise<string> {
  const entries = merged.entries.slice().sort(compareEntries);
  const stays = merged.stays.slice().sort(compareStays);
  checkLimits(entries, stays);
  const id = await createPlanFromData(_uid, { title, entries, stays, basics: basicsOf('', loadTaste()), source: merged.source });
  const at = merged.source.importedAt;
  const sdoc: SourceDoc = { url, checkedAt: at, reach: 'ok', log: withLog([], at, merged.source.version, merged.lines) };
  await localPutKv(sourceKey(id), sdoc);
  notifySource(id, sdoc);
  return id;
}

export async function applyFeed(
  _uid: string,
  planId: string,
  feed: Feed,
  mapped: MappedFeed,
  regionOf: RegionOf,
  opts: { url?: string; force?: boolean } = {},
): Promise<MergeResult | null> {
  const { row, plan } = await readPlanRow(planId);
  const prev = plan.source;
  if (prev && !opts.force && prev.planId === feed.id && prev.version >= feed.version) return null;
  if (prev && prev.planId !== feed.id) throw new Error('이 플랜은 다른 원본 플랜에 이어져 있습니다. 「연결 끊기」 뒤에 가져와 주세요.');
  const merged = mergeFeed({
    entries: plan.entries,
    stays: plan.stays,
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
  await writePlanRow({ ...plan, entries, stays, source: merged.source }, row);
  const old = await localGetKv<SourceDoc>(sourceKey(planId));
  const at = merged.source.importedAt;
  const sdoc: SourceDoc = { url: opts.url ?? old?.url ?? '', checkedAt: at, reach: 'ok', log: withLog(old?.log, at, feed.version, merged.lines) };
  await localPutKv(sourceKey(planId), sdoc);
  notifySource(planId, sdoc);
  return merged;
}

export function subscribeSourceDoc(_uid: string, planId: string, onData: (d: SourceDoc | null) => void, onError: (err: Error) => void) {
  let set = sourceListeners.get(planId);
  if (!set) {
    set = new Set();
    sourceListeners.set(planId, set);
  }
  set.add(onData);
  void localGetKv<SourceDoc>(sourceKey(planId))
    .then(onData)
    .catch((err) => onError(err instanceof Error ? err : new Error(String(err))));
  return () => {
    sourceListeners.get(planId)?.delete(onData);
  };
}

export async function markSourceChecked(_uid: string, planId: string, reach: 'ok' | 'gone') {
  const old = await localGetKv<SourceDoc>(sourceKey(planId));
  if (!old) return;
  const next: SourceDoc = { ...old, checkedAt: new Date().toISOString(), reach };
  await localPutKv(sourceKey(planId), next);
  notifySource(planId, next);
}

export async function detachSource(_uid: string, planId: string) {
  const { row, plan } = await readPlanRow(planId);
  const strip = <T extends { src?: unknown }>(x: T): T => {
    const y = { ...x };
    delete y.src;
    return y;
  };
  const next = { ...plan, entries: plan.entries.map(strip), stays: plan.stays.map(strip) };
  delete next.source;
  await writePlanRow(next, row);
  await localDeleteKv(sourceKey(planId));
  notifySource(planId, null);
}

export async function decideSourced(
  _uid: string,
  planId: string,
  kind: 'entry' | 'stay',
  id: string,
  choice: Choice,
  regionOf: RegionOf,
) {
  const { row, plan } = await readPlanRow(planId);
  let label = '';
  const at = new Date().toISOString();
  if (kind === 'entry') {
    const entries = plan.entries.slice();
    const i = entries.findIndex((e) => e.id === id);
    if (i < 0) throw new Error('그 일정을 찾지 못했습니다. 다른 곳에서 지웠을 수 있습니다.');
    label = entryLabel(entries[i]);
    const next = decideEntry(entries[i], choice, regionOf);
    if (next) entries[i] = next;
    else entries.splice(i, 1);
    await writePlanRow({ ...plan, entries: entries.sort(compareEntries) }, row);
  } else {
    const stays = plan.stays.slice();
    const i = stays.findIndex((s) => s.id === id);
    if (i < 0) throw new Error('그 숙박을 찾지 못했습니다. 다른 곳에서 지웠을 수 있습니다.');
    label = stayLabel(stays[i]);
    const next = decideStay(stays[i], choice);
    if (next) stays[i] = next;
    else stays.splice(i, 1);
    await writePlanRow({ ...plan, stays: stays.sort(compareStays) }, row);
  }
  const old = await localGetKv<SourceDoc>(sourceKey(planId));
  if (old) {
    const v = plan.source?.version ?? 0;
    const nextDoc: SourceDoc = { ...old, log: withLog(old.log, at, v, [`고름 · ${label}: ${CHOICE_LABEL[choice]}`]) };
    await localPutKv(sourceKey(planId), nextDoc);
    notifySource(planId, nextDoc);
  }
}

export function describeError(err: unknown): string {
  const code = (err as { code?: string }).code ?? '';
  if (code === 'permission-denied' || code === 'firestore/permission-denied') {
    return '권한이 없습니다. 로그인 상태와 접근 권한을 확인해 주세요.';
  }
  if (code === 'unavailable' || code === 'firestore/unavailable') {
    return '서버에 닿지 않습니다. 인터넷 연결을 확인하고 다시 시도해 주세요.';
  }
  return (err as Error)?.message || String(err);
}
