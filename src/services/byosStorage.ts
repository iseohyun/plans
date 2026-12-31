import type { ByosEnvelope, ByosPlanData } from './byos';
import { getDriveAccessToken, setDriveAccessToken } from './firebase';
import {
  SETTINGS_FILENAME,
  buildByosSettingsDoc,
  isByosSettingsDirty,
  loadByosSettingsMeta,
  mergeRemoteByosSettings,
  saveByosSettingsMeta,
  type ByosSettingsEnvelope,
} from './byosSettings';
import { mergePlanDocs, type PlanDoc } from './planMerge';
import { showToast } from './toast';

/**
 * SH BYOS Local-First 저장소 + Google Drive(drive.file) 어댑터 + 자산(assets/) 저장소.
 * - 모든 플랜은 먼저 기기 IndexedDB(sh-byos-plans-v1)에 즉시 저장되어 비로그인 · 오프라인에서도 동작한다.
 * - Google 로그인 + drive.file 토큰이 연결되면 My Drive/iseohyun-data/ 폴더와 양방향 동기화한다.
 *   iseohyun-data/
 *   ├── index.json
 *   ├── plans/{planId}.plan.json
 *   ├── plans/assets/{planId}-{assetId}.jpg
 *   ├── guides/{guideId}.guide.json
 *   └── shared/{shareId}.share.json
 * - 다른 기기 · myLore(구글 캘린더) · LLM이 같은 플랜을 고쳤으면 통째로 고르지 않고 칸마다 합친다(services/planMerge.ts).
 */

const DB_NAME = 'sh-byos-plans-v1';
const DB_VER = 1;
const STORE_DOCS = 'docs';
const STORE_ASSETS = 'assets';
const STORE_KV = 'kv';

export interface StoredDocRow {
  id: string;
  doc: ByosEnvelope<ByosPlanData>;
  dirty: boolean;
  /** 고치기(dirty) 전, Drive와 마지막으로 같았던 문서(합칠 때의 공통 조상). dirty가 아니면 doc이 곧 그 문서라 두지 않는다 */
  base?: ByosEnvelope<ByosPlanData>;
  deleted?: boolean;
  remoteFileId?: string;
  remoteModifiedTime?: string;
  updatedAt: string;
}

export interface StoredAssetRow {
  path: string;
  blob: Blob;
  dirty?: boolean;
  remoteFileId?: string;
}

export type SyncStatus = 'local-only' | 'need-auth' | 'idle' | 'syncing' | 'synced' | 'error';

export interface SyncState {
  status: SyncStatus;
  lastSyncedAt: string | null;
  error: string | null;
  driveConnected: boolean;
  /** 로컬에 저장됐으나 아직 Google Drive에 올라가지 않은 변경(dirty) 문서 수 */
  pendingCount: number;
}

let dbPromise: Promise<IDBDatabase> | null = null;
const docListeners = new Set<() => void>();
const syncListeners = new Set<() => void>();
let syncState: SyncState = {
  status: 'local-only',
  lastSyncedAt: null,
  error: null,
  driveConnected: false,
  pendingCount: 0,
};

function notifyDocs() {
  docListeners.forEach((fn) => fn());
}

function setSyncState(patch: Partial<SyncState>) {
  syncState = { ...syncState, ...patch };
  syncListeners.forEach((fn) => fn());
}

export async function refreshPendingCount(): Promise<number> {
  try {
    const rows = await localListAllRows();
    const count = rows.filter((r) => r.dirty).length + (isByosSettingsDirty() ? 1 : 0);
    if (count !== syncState.pendingCount) setSyncState({ pendingCount: count });
    return count;
  } catch {
    return syncState.pendingCount;
  }
}

export function getSyncState(): SyncState {
  return syncState;
}

export function subscribeDocsChange(cb: () => void) {
  docListeners.add(cb);
  return () => {
    docListeners.delete(cb);
  };
}

export function subscribeSyncState(cb: () => void) {
  syncListeners.add(cb);
  return () => {
    syncListeners.delete(cb);
  };
}

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB를 사용할 수 없습니다.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VER);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_DOCS)) db.createObjectStore(STORE_DOCS, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(STORE_ASSETS)) db.createObjectStore(STORE_ASSETS, { keyPath: 'path' });
      if (!db.objectStoreNames.contains(STORE_KV)) db.createObjectStore(STORE_KV, { keyPath: 'key' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function idbReq<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

// ── 로컬 IndexedDB CRUD ──────────────────────────────────────────────────────

export async function localListAllRows(): Promise<StoredDocRow[]> {
  const db = await openDb();
  const tx = db.transaction(STORE_DOCS, 'readonly');
  return (await idbReq(tx.objectStore(STORE_DOCS).getAll())) as StoredDocRow[];
}

export async function localListDocs(): Promise<StoredDocRow[]> {
  const rows = await localListAllRows();
  return rows.filter((r) => !r.deleted);
}

export async function localGetDoc(id: string): Promise<StoredDocRow | null> {
  const db = await openDb();
  const tx = db.transaction(STORE_DOCS, 'readonly');
  const row = (await idbReq(tx.objectStore(STORE_DOCS).get(id))) as StoredDocRow | undefined;
  return row && !row.deleted ? row : null;
}

export async function localPutDoc(row: StoredDocRow, silent = false): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(STORE_DOCS, 'readwrite');
  await idbReq(tx.objectStore(STORE_DOCS).put(row));
  if (!silent) {
    notifyDocs();
    void refreshPendingCount();
  }
}

/**
 * 동기화가 읽은 뒤 바뀌지 않은 행만 고친다(한 트랜잭션). 그사이 화면에서 고쳤으면 change가 지금 행을 받아 무엇을 남길지 정한다.
 * change가 null을 돌려주면 그대로 둔다. 고친 행을 돌려준다.
 */
async function localUpdateRow(id: string, change: (current: StoredDocRow | null) => StoredDocRow | null): Promise<StoredDocRow | null> {
  const db = await openDb();
  const store = db.transaction(STORE_DOCS, 'readwrite').objectStore(STORE_DOCS);
  const current = ((await idbReq(store.get(id))) as StoredDocRow | undefined) ?? null;
  const next = change(current);
  if (next) await idbReq(store.put(next));
  return next;
}

/** 고친 행의 공통 조상: 이미 고치던 중이면 그대로, 처음 고치면 고치기 전 문서 */
export function baseForEdit(prev?: StoredDocRow | null): StoredDocRow['base'] {
  if (!prev) return undefined;
  return prev.dirty ? prev.base : prev.remoteFileId ? prev.doc : undefined;
}

export async function localMarkDeleted(id: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(STORE_DOCS, 'readwrite');
  const store = tx.objectStore(STORE_DOCS);
  const existing = (await idbReq(store.get(id))) as StoredDocRow | undefined;
  if (!existing) return;
  if (existing.remoteFileId) {
    await idbReq(store.put({ ...existing, deleted: true, dirty: true, updatedAt: new Date().toISOString() }));
  } else {
    await idbReq(store.delete(id));
  }
  notifyDocs();
  void refreshPendingCount();
}

export async function localHardDelete(id: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(STORE_DOCS, 'readwrite');
  await idbReq(tx.objectStore(STORE_DOCS).delete(id));
  notifyDocs();
  void refreshPendingCount();
}

// ── KV 저장소 (외부 피드 비밀 URL 등 비공개 로컬 메타) ──────────────────────

export async function localGetKv<T = unknown>(key: string): Promise<T | null> {
  const db = await openDb();
  const tx = db.transaction(STORE_KV, 'readonly');
  const row = (await idbReq(tx.objectStore(STORE_KV).get(key))) as { key: string; value: T } | undefined;
  return row ? row.value : null;
}

export async function localPutKv<T = unknown>(key: string, value: T): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(STORE_KV, 'readwrite');
  await idbReq(tx.objectStore(STORE_KV).put({ key, value }));
}

export async function localDeleteKv(key: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(STORE_KV, 'readwrite');
  await idbReq(tx.objectStore(STORE_KV).delete(key));
}

// ── 자산(assets/) 분리 저장 및 Object URL 해석 ──────────────────────────────

const assetUrlCache = new Map<string, string>();

export function dataUrlToBlob(dataUrl: string): Blob {
  const [header, b64] = dataUrl.split(',');
  const mime = header.match(/data:([^;]+)/)?.[1] || 'image/jpeg';
  const bin = atob(b64 || '');
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

export async function saveAssetBlob(assetPath: string, blob: Blob): Promise<string> {
  const db = await openDb();
  const tx = db.transaction(STORE_ASSETS, 'readwrite');
  await idbReq(tx.objectStore(STORE_ASSETS).put({ path: assetPath, blob, dirty: true } satisfies StoredAssetRow));
  const prev = assetUrlCache.get(assetPath);
  if (prev) URL.revokeObjectURL(prev);
  assetUrlCache.set(assetPath, URL.createObjectURL(blob));
  return assetPath;
}

export async function saveAssetDataUrl(planId: string, assetId: string, dataUrl: string): Promise<string> {
  const blob = dataUrlToBlob(dataUrl);
  const ext = blob.type.includes('png') ? 'png' : blob.type.includes('webp') ? 'webp' : 'jpg';
  const safePlan = planId.replace(/[^A-Za-z0-9._-]+/g, '-');
  const safeAsset = assetId.replace(/[^A-Za-z0-9._-]+/g, '-');
  const path = `plans/assets/${safePlan}-${safeAsset}.${ext}`;
  return saveAssetBlob(path, blob);
}

export async function resolveAssetUrl(ref?: string): Promise<string | null> {
  if (!ref) return null;
  if (ref.startsWith('data:') || ref.startsWith('blob:') || /^https?:\/\//i.test(ref)) return ref;
  const cached = assetUrlCache.get(ref);
  if (cached) return cached;
  try {
    const db = await openDb();
    const tx = db.transaction(STORE_ASSETS, 'readonly');
    const row = (await idbReq(tx.objectStore(STORE_ASSETS).get(ref))) as StoredAssetRow | undefined;
    if (row?.blob) {
      const url = URL.createObjectURL(row.blob);
      assetUrlCache.set(ref, url);
      return url;
    }
    // 로컬에 없고 Google Drive가 연결되어 있으면 원격 assets/에서 내려받기
    const token = getDriveAccessToken();
    if (token) {
      const name = ref.split('/').pop();
      if (name) {
        const folders = await ensureDriveFolders(token);
        const found = await findDriveFile(token, folders.assetsId, name);
        if (found) {
          const blob = await downloadDriveBlob(token, found.id);
          await saveAssetBlob(ref, blob);
          return assetUrlCache.get(ref) ?? null;
        }
      }
    }
  } catch (err) {
    console.warn('[plans] BYOS 자산 로드 실패', ref, err);
  }
  return null;
}

// ── Google Drive API v3 (drive.file) 어댑터 ─────────────────────────────────

const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
const FOLDER_MIME = 'application/vnd.google-apps.folder';

interface DriveFolders {
  rootId: string;
  plansId: string;
  assetsId: string;
  sharedId: string;
  settingsId: string;
}

let cachedFolders: { token: string; folders: DriveFolders } | null = null;

async function driveFetch(token: string, url: string, init?: RequestInit): Promise<Response> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init?.headers ?? {}),
    },
  });
  if (res.status === 401) {
    setDriveAccessToken(null);
    cachedFolders = null;
    throw new Error('Google Drive 인증이 만료되었습니다. 다시 연결해 주세요.');
  }
  return res;
}

async function findDriveFile(
  token: string,
  parentId: string | null,
  name: string,
  mimeType?: string,
): Promise<{ id: string; name: string; modifiedTime?: string } | null> {
  const safeName = name.replace(/'/g, "\\'");
  const clauses = [`name = '${safeName}'`, 'trashed = false'];
  if (parentId) clauses.push(`'${parentId}' in parents`);
  if (mimeType) clauses.push(`mimeType = '${mimeType}'`);
  const q = encodeURIComponent(clauses.join(' and '));
  const res = await driveFetch(token, `${DRIVE_API}/files?q=${q}&fields=files(id,name,modifiedTime)&pageSize=5`);
  if (!res.ok) throw new Error(`Google Drive 조회 실패 (HTTP ${res.status})`);
  const data = (await res.json()) as { files?: Array<{ id: string; name: string; modifiedTime?: string }> };
  return data.files?.[0] ?? null;
}

async function ensureFolder(token: string, parentId: string | null, name: string): Promise<string> {
  const found = await findDriveFile(token, parentId, name, FOLDER_MIME);
  if (found) return found.id;
  const meta: Record<string, unknown> = { name, mimeType: FOLDER_MIME };
  if (parentId) meta.parents = [parentId];
  const res = await driveFetch(token, `${DRIVE_API}/files?fields=id`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(meta),
  });
  if (!res.ok) throw new Error(`Google Drive 폴더 생성 실패 (HTTP ${res.status})`);
  const created = (await res.json()) as { id: string };
  return created.id;
}

async function ensureDriveFolders(token: string): Promise<DriveFolders> {
  if (cachedFolders && cachedFolders.token === token) return cachedFolders.folders;
  const rootId = await ensureFolder(token, null, 'iseohyun-data');
  const [plansId, sharedId, settingsId] = await Promise.all([
    ensureFolder(token, rootId, 'plans'),
    ensureFolder(token, rootId, 'shared'),
    ensureFolder(token, rootId, 'settings'),
  ]);
  const assetsId = await ensureFolder(token, plansId, 'assets');
  const folders: DriveFolders = { rootId, plansId, assetsId, sharedId, settingsId };
  cachedFolders = { token, folders };
  return folders;
}

async function listDriveFilesIn(token: string, parentId: string): Promise<Array<{ id: string; name: string; modifiedTime?: string }>> {
  const q = encodeURIComponent(`'${parentId}' in parents and trashed = false and mimeType != '${FOLDER_MIME}'`);
  const res = await driveFetch(token, `${DRIVE_API}/files?q=${q}&fields=files(id,name,modifiedTime)&pageSize=200`);
  if (!res.ok) throw new Error(`Google Drive 목록 조회 실패 (HTTP ${res.status})`);
  const data = (await res.json()) as { files?: Array<{ id: string; name: string; modifiedTime?: string }> };
  return data.files ?? [];
}

/** 지금 Drive에 있는 파일의 판. 지웠거나 휴지통에 있으면 null */
async function driveFileVersion(token: string, fileId: string): Promise<string | null> {
  const res = await driveFetch(token, `${DRIVE_API}/files/${encodeURIComponent(fileId)}?fields=modifiedTime,trashed`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Google Drive 조회 실패 (HTTP ${res.status})`);
  const meta = (await res.json()) as { modifiedTime?: string; trashed?: boolean };
  return meta.trashed ? null : (meta.modifiedTime ?? '');
}

async function downloadDriveJson<T = unknown>(token: string, fileId: string): Promise<T> {
  const res = await driveFetch(token, `${DRIVE_API}/files/${encodeURIComponent(fileId)}?alt=media`);
  if (!res.ok) throw new Error(`Google Drive 파일 읽기 실패 (HTTP ${res.status})`);
  return (await res.json()) as T;
}

async function downloadDriveBlob(token: string, fileId: string): Promise<Blob> {
  const res = await driveFetch(token, `${DRIVE_API}/files/${encodeURIComponent(fileId)}?alt=media`);
  if (!res.ok) throw new Error(`Google Drive 자산 읽기 실패 (HTTP ${res.status})`);
  return res.blob();
}

async function uploadDriveMultipart(
  token: string,
  meta: Record<string, unknown>,
  content: Blob | string,
  mimeType: string,
  existingFileId?: string,
): Promise<{ id: string; modifiedTime?: string }> {
  const boundary = `byos_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const bodyBlob = new Blob([
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n`,
    `--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`,
    content,
    `\r\n--${boundary}--`,
  ]);
  const url = existingFileId
    ? `${DRIVE_UPLOAD}/files/${encodeURIComponent(existingFileId)}?uploadType=multipart&fields=id,modifiedTime`
    : `${DRIVE_UPLOAD}/files?uploadType=multipart&fields=id,modifiedTime`;
  const res = await driveFetch(token, url, {
    method: existingFileId ? 'PATCH' : 'POST',
    headers: { 'content-type': `multipart/related; boundary=${boundary}` },
    body: bodyBlob,
  });
  if (!res.ok) throw new Error(`Google Drive 저장 실패 (HTTP ${res.status})`);
  return (await res.json()) as { id: string; modifiedTime?: string };
}

async function deleteDriveFile(token: string, fileId: string): Promise<void> {
  const res = await driveFetch(token, `${DRIVE_API}/files/${encodeURIComponent(fileId)}`, { method: 'DELETE' });
  if (!res.ok && res.status !== 404) throw new Error(`Google Drive 삭제 실패 (HTTP ${res.status})`);
}

// ── Google Drive 공유 사본(shared/{shareId}.share.json) 생성 · 갱신 · 삭제 ──

export async function createDriveShareFile(
  shareId: string,
  shareDoc: ByosEnvelope<ByosPlanData>,
  audience: 'anyone' | 'emails',
  emails: string[] = [],
): Promise<{ fileId: string }> {
  const token = getDriveAccessToken();
  if (!token) throw new Error('Google Drive에 먼저 연결해 주세요.');
  const folders = await ensureDriveFolders(token);
  const uploaded = await uploadDriveMultipart(
    token,
    { name: `${shareId}.share.json`, parents: [folders.sharedId] },
    JSON.stringify(shareDoc, null, 2),
    'application/json',
  );
  if (audience === 'anyone') {
    const perm = await driveFetch(token, `${DRIVE_API}/files/${encodeURIComponent(uploaded.id)}/permissions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ role: 'reader', type: 'anyone' }),
    });
    if (!perm.ok) throw new Error(`공유 권한 설정 실패 (HTTP ${perm.status})`);
  } else {
    for (const email of emails) {
      const perm = await driveFetch(
        token,
        `${DRIVE_API}/files/${encodeURIComponent(uploaded.id)}/permissions?sendNotificationEmail=false`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ role: 'reader', type: 'user', emailAddress: email }),
        },
      );
      if (!perm.ok) throw new Error(`지정 계정(${email}) 공유 권한 설정 실패 (HTTP ${perm.status})`);
    }
  }
  return { fileId: uploaded.id };
}

export async function updateDriveShareFile(fileId: string, shareDoc: ByosEnvelope<ByosPlanData>): Promise<void> {
  const token = getDriveAccessToken();
  if (!token) return;
  await uploadDriveMultipart(token, {}, JSON.stringify(shareDoc, null, 2), 'application/json', fileId);
}

export async function deleteDriveShareFile(fileId: string): Promise<void> {
  const token = getDriveAccessToken();
  if (!token) throw new Error('Google Drive에 먼저 연결해 주세요.');
  await deleteDriveFile(token, fileId);
}

// ── AI 입력 가이드(guides/{id}.guide.json). 규칙은 services/guides.ts ──

export interface DriveGuideFile {
  id: string;
  name: string;
  modifiedTime?: string;
}

const guideFolder = async (token: string) => ensureFolder(token, (await ensureDriveFolders(token)).rootId, 'guides');

export const listDriveGuides = async (token: string): Promise<DriveGuideFile[]> =>
  (await listDriveFilesIn(token, await guideFolder(token))).filter((f) => f.name.endsWith('.guide.json'));

export const readDriveGuide = (token: string, fileId: string) => downloadDriveJson(token, fileId);

export async function putDriveGuide(token: string, name: string, doc: unknown, fileId?: string): Promise<{ id: string; modifiedTime?: string }> {
  const meta = fileId ? {} : { name, parents: [await guideFolder(token)] };
  return uploadDriveMultipart(token, meta, JSON.stringify(doc, null, 2), 'application/json', fileId);
}

/** 완전히 지우지 않고 Drive 휴지통으로 */
export async function trashDriveGuide(token: string, fileId: string): Promise<void> {
  const res = await driveFetch(token, `${DRIVE_API}/files/${encodeURIComponent(fileId)}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ trashed: true }),
  });
  if (!res.ok && res.status !== 404) throw new Error(`Google Drive 삭제 실패 (HTTP ${res.status})`);
}

// ── Local-First ↔ Google Drive 양방향 동기화 ─────────────────────────────────

/** 한 번의 동기화에서 다시 합쳐 볼 횟수 */
const SYNC_ROUNDS = 3;

/**
 * Drive의 플랜 문서를 판(modifiedTime)과 함께 읽는다. 같은 이름의 파일이 둘 이상이면 rev가 큰 것(같으면 쓰던 파일).
 * 플랜 문서가 아니면 null.
 */
async function readRemotePlan(
  token: string,
  files: Array<{ id: string }>,
  usedFileId?: string,
): Promise<{ fileId: string; version: string; doc: PlanDoc } | null> {
  let best: { fileId: string; version: string; doc: PlanDoc } | null = null;
  for (const f of files) {
    // 판을 먼저 읽는다. 그 뒤에 바뀌면 올리기 전 확인에서 걸린다
    const version = await driveFileVersion(token, f.id);
    if (version === null) continue;
    const doc = await downloadDriveJson<PlanDoc>(token, f.id);
    if (!doc || doc.spec !== 'sh-byos/1.0' || doc.kind !== 'plan') continue;
    const [rev, bestRev] = [doc.meta?.rev ?? 1, best?.doc.meta?.rev ?? 0];
    if (!best || rev > bestRev || (rev === bestRev && f.id === usedFileId)) best = { fileId: f.id, version, doc };
  }
  return best;
}

let syncInFlight: Promise<{ pulled: number; pushed: number; llmUpdated: string[] }> | null = null;

export async function syncWithGoogleDrive(opts?: {
  onHydrate?: (doc: ByosEnvelope<ByosPlanData>) => Promise<ByosEnvelope<ByosPlanData>>;
}): Promise<{ pulled: number; pushed: number; llmUpdated: string[] }> {
  const token = getDriveAccessToken();
  if (!token) {
    await refreshPendingCount();
    setSyncState({ status: 'need-auth', driveConnected: false });
    return { pulled: 0, pushed: 0, llmUpdated: [] };
  }
  if (syncInFlight) return syncInFlight;

  syncInFlight = (async () => {
    setSyncState({ status: 'syncing', error: null, driveConnected: true });
    let pulled = 0;
    let pushed = 0;
    let clashes = 0;
    const llmUpdated: string[] = [];

    try {
      const folders = await ensureDriveFolders(token);
      const normalize = async (raw: PlanDoc): Promise<PlanDoc> => {
        if (!opts?.onHydrate) return raw;
        const doc = await opts.onHydrate(raw);
        // 지역 정보를 채운 것은 고친 것이 아니다. 고친 때 · 만든 때는 원래대로 둔다
        return { ...doc, meta: { ...doc.meta, createdAt: raw.meta.createdAt, updatedAt: raw.meta.updatedAt } };
      };

      // 올리는 사이 Drive나 화면에서 또 고쳤으면 다시 합쳐 올린다
      const unread = new Set<string>();
      for (let round = 0; round < SYNC_ROUNDS; round++) {
        let again = false;
        const remoteFiles = await listDriveFilesIn(token, folders.plansId);
        const localById = new Map((await localListAllRows()).map((r) => [r.id, r]));
        unread.clear();

        // 1) 로컬 삭제 표시된 문서 → Drive에서도 삭제 후 로컬 제거
        for (const row of localById.values()) {
          if (!row.deleted) continue;
          if (row.remoteFileId) {
            await deleteDriveFile(token, row.remoteFileId);
          }
          await localHardDelete(row.id);
        }

        // 2) 원격 *.plan.json 확인 (LLM이 직접 만든 파일 · 다른 기기 수정분 자동 발견)
        const remoteById = new Map<string, typeof remoteFiles>();
        for (const rf of remoteFiles) {
          if (!rf.name.endsWith('.plan.json')) continue;
          const planId = rf.name.slice(0, -'.plan.json'.length);
          remoteById.set(planId, [...(remoteById.get(planId) ?? []), rf]);
        }
        for (const [planId, files] of remoteById) {
          const local = localById.get(planId);
          if (local?.deleted) continue;
          // 받은 뒤로 Drive에서 바뀌지 않았으면 다운로드 생략(이 기기에서 고친 것은 3에서 그대로 올린다)
          if (local && files.length === 1 && local.remoteFileId === files[0].id && local.remoteModifiedTime === files[0].modifiedTime) {
            continue;
          }
          try {
            const found = await readRemotePlan(token, files, local?.remoteFileId);
            if (!found) continue;
            const { fileId, version } = found;
            // 같은 이름의 파일이 둘이라 받아 보았을 뿐, 쓰던 파일은 그대로
            if (local && local.remoteFileId === fileId && local.remoteModifiedTime === version) continue;
            const remoteDoc = await normalize(found.doc);
            const remoteRev = remoteDoc.meta.rev ?? 1;
            const localRev = local?.doc.meta.rev ?? 0;
            if (local && !local.dirty && remoteRev < localRev) continue;

            const remoteRow: StoredDocRow = {
              id: planId,
              doc: remoteDoc,
              dirty: false,
              remoteFileId: fileId,
              remoteModifiedTime: version,
              updatedAt: remoteDoc.meta.updatedAt || new Date().toISOString(),
            };
            let nextRow = remoteRow;
            if (local?.dirty) {
              const base = local.base ? await normalize(local.base) : null;
              const merged = mergePlanDocs(base, await normalize(local.doc), remoteDoc);
              if (!merged.sameAsRemote) {
                nextRow = { ...remoteRow, doc: merged.doc, dirty: true, base: remoteDoc, updatedAt: new Date().toISOString() };
              }
              if (merged.clashes.length) {
                console.info('[plans] 양쪽에서 고친 칸을 합침', planId, merged.clashes);
                clashes += merged.clashes.length;
              }
            }
            const saved = await localUpdateRow(planId, (cur) => ((cur?.updatedAt ?? null) === (local?.updatedAt ?? null) ? nextRow : null));
            if (!saved) {
              // 합치는 사이 화면에서 또 고침. 그 행을 다음 차례에 다시 합친다
              again = true;
              unread.add(planId);
              continue;
            }
            if (local && remoteRev > localRev && remoteDoc.meta.updatedBy?.startsWith('llm')) {
              llmUpdated.push(remoteDoc.meta.title || planId);
            }
            localById.set(planId, saved);
            pulled++;
          } catch (err) {
            console.warn('[plans] Drive 플랜 읽기 건너뜀', planId, err);
            unread.add(planId);
          }
        }

        // 3) 로컬 dirty 문서 → Drive 업로드 (+ 만료된 공유 사본 정리). 읽지 못한 Drive 문서 위에는 쓰지 않는다
        for (const row of localById.values()) {
          if (row.deleted || !row.dirty || unread.has(row.id)) continue;
          let existingId = row.remoteFileId;
          if (existingId) {
            const version = await driveFileVersion(token, existingId);
            if (version === null) {
              existingId = undefined;
            } else if (version !== row.remoteModifiedTime) {
              again = true;
              continue;
            }
          }
          // 만료된 BYOS 공유 사본 자동 회수
          if (row.doc.meta.shares?.length) {
            const now = Date.now();
            const aliveShares = [];
            for (const sh of row.doc.meta.shares) {
              if (sh.provider === 'gdrive' && sh.expiresAt && Date.parse(sh.expiresAt) <= now) {
                await deleteDriveFile(token, sh.fileId).catch(() => {});
              } else {
                aliveShares.push(sh);
              }
            }
            row.doc.meta.shares = aliveShares.length ? aliveShares : undefined;
          }
          const uploaded = await uploadDriveMultipart(
            token,
            existingId ? {} : { name: `${row.id}.plan.json`, parents: [folders.plansId] },
            JSON.stringify(row.doc, null, 2),
            'application/json',
            existingId,
          );
          const remote = { remoteFileId: uploaded.id, remoteModifiedTime: uploaded.modifiedTime };
          await localUpdateRow(row.id, (cur) => {
            if (!cur) return null;
            if (cur.updatedAt === row.updatedAt && !cur.deleted) return { ...row, ...remote, dirty: false, base: undefined };
            // 올리는 사이 화면에서 또 고침: 그 내용을 두고, 방금 올린 문서를 공통 조상으로
            again = true;
            return { ...cur, ...remote, dirty: true, base: row.doc };
          });
          pushed++;
        }
        if (!again) break;
      }
      if (clashes > 0) showToast(`다른 곳에서 고친 내용과 합침 · 겹친 ${clashes}곳은 늦게 고친 값`);

      // 4) 로컬 dirty 자산(assets/) → Drive plans/assets/ 업로드
      const db = await openDb();
      const assets = (await idbReq(db.transaction(STORE_ASSETS, 'readonly').objectStore(STORE_ASSETS).getAll())) as StoredAssetRow[];
      for (const a of assets) {
        if (!a.dirty) continue;
        const name = a.path.split('/').pop() || 'asset.jpg';
        const existing = a.remoteFileId ? { id: a.remoteFileId } : await findDriveFile(token, folders.assetsId, name);
        const uploaded = await uploadDriveMultipart(
          token,
          existing ? {} : { name, parents: [folders.assetsId] },
          a.blob,
          a.blob.type || 'image/jpeg',
          existing?.id,
        );
        const tx = db.transaction(STORE_ASSETS, 'readwrite');
        await idbReq(tx.objectStore(STORE_ASSETS).put({ ...a, dirty: false, remoteFileId: uploaded.id } satisfies StoredAssetRow));
      }

      // 4-2) 앱별 설정 · 즐겨찾기 숙소(settings/plans.settings.json) 양방향 동기화
      try {
        const localSettingsMeta = loadByosSettingsMeta();
        const remoteSettingsFile = await findDriveFile(token, folders.settingsId, SETTINGS_FILENAME);
        let shouldPushSettings = localSettingsMeta.dirty;
        let settingsFileId = remoteSettingsFile?.id || localSettingsMeta.remoteFileId;

        if (remoteSettingsFile) {
          const sameRemote =
            localSettingsMeta.remoteFileId === remoteSettingsFile.id &&
            localSettingsMeta.remoteModifiedTime === remoteSettingsFile.modifiedTime &&
            !localSettingsMeta.dirty;
          if (!sameRemote) {
            const remoteDoc = await downloadDriveJson<ByosSettingsEnvelope>(token, remoteSettingsFile.id);
            if (remoteDoc && remoteDoc.spec === 'sh-byos/1.0' && remoteDoc.kind === 'settings') {
              const merged = mergeRemoteByosSettings(remoteDoc, remoteSettingsFile.id, remoteSettingsFile.modifiedTime);
              if (merged.pulled) pulled++;
              shouldPushSettings = merged.needsPush;
            }
          }
        } else if (!localSettingsMeta.updatedAt) {
          // 원격에 아직 설정 파일이 없고 로컬에도 저장된 설정이 있으면 최초 1회 업로드
          shouldPushSettings = true;
        }

        if (shouldPushSettings) {
          const docToUpload = buildByosSettingsDoc();
          const uploaded = await uploadDriveMultipart(
            token,
            settingsFileId ? {} : { name: SETTINGS_FILENAME, parents: [folders.settingsId] },
            JSON.stringify(docToUpload, null, 2),
            'application/json',
            settingsFileId,
          );
          const curMeta = loadByosSettingsMeta();
          saveByosSettingsMeta({
            ...curMeta,
            rev: docToUpload.meta.rev,
            createdAt: docToUpload.meta.createdAt,
            updatedAt: docToUpload.meta.updatedAt,
            settingsUpdatedAt: docToUpload.data.settingsUpdatedAt,
            favoriteStaysUpdatedAt: docToUpload.data.favoriteStaysUpdatedAt,
            dirty: false,
            remoteFileId: uploaded.id,
            remoteModifiedTime: uploaded.modifiedTime,
          });
          pushed++;
        }
      } catch (err) {
        console.warn('[plans] BYOS 설정 · 즐겨찾기 동기화 건너뜀', err);
      }

      // 5) index.json 경량 색인 갱신
      if (pulled > 0 || pushed > 0) {
        const latestRows = await localListDocs();
        const indexDoc = {
          spec: 'sh-byos/1.0',
          kind: 'index',
          updatedAt: new Date().toISOString(),
          items: latestRows.map((r) => ({
            kind: 'plan',
            id: r.id,
            title: r.doc.meta.title,
            path: `plans/${r.id}.plan.json`,
            fileId: r.remoteFileId,
            rev: r.doc.meta.rev,
            updatedAt: r.doc.meta.updatedAt,
            visibility: r.doc.meta.visibility || 'private',
          })),
        };
        const existingIdx = await findDriveFile(token, folders.rootId, 'index.json');
        await uploadDriveMultipart(
          token,
          existingIdx ? {} : { name: 'index.json', parents: [folders.rootId] },
          JSON.stringify(indexDoc, null, 2),
          'application/json',
          existingIdx?.id,
        );
        notifyDocs();
      }

      const pending = await refreshPendingCount();
      const stuck = pending > 0 && unread.size > 0;
      setSyncState({
        status: stuck ? 'error' : 'synced',
        lastSyncedAt: new Date().toISOString(),
        error: stuck ? 'Drive의 플랜을 읽지 못해 이 기기에서 고친 것을 아직 올리지 않았습니다. 다시 동기화해 주세요.' : null,
        driveConnected: true,
      });
      return { pulled, pushed, llmUpdated };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.warn('[plans] Google Drive 동기화 실패', err);
      await refreshPendingCount();
      setSyncState({
        status: getDriveAccessToken() ? 'error' : 'need-auth',
        error: message,
        driveConnected: !!getDriveAccessToken(),
      });
      return { pulled, pushed, llmUpdated };
    } finally {
      syncInFlight = null;
    }
  })();

  return syncInFlight;
}

export function setLocalOnlySyncState() {
  setSyncState({ status: 'local-only', driveConnected: false, error: null });
}

export function setNeedAuthSyncState() {
  void refreshPendingCount();
  setSyncState({ status: 'need-auth', driveConnected: false });
}
