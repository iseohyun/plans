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

/**
 * SH BYOS Local-First 저장소 + Google Drive(drive.file) 어댑터 + 자산(assets/) 저장소.
 * - 모든 플랜은 먼저 기기 IndexedDB(sh-byos-plans-v1)에 즉시 저장되어 비로그인 · 오프라인에서도 동작한다.
 * - Google 로그인 + drive.file 토큰이 연결되면 My Drive/iseohyun-data/ 폴더와 양방향 동기화한다.
 *   iseohyun-data/
 *   ├── index.json
 *   ├── plans/{planId}.plan.json
 *   ├── plans/assets/{planId}-{assetId}.jpg
 *   └── shared/{shareId}.share.json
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

// ── Local-First ↔ Google Drive 양방향 동기화 ─────────────────────────────────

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
    const llmUpdated: string[] = [];

    try {
      const folders = await ensureDriveFolders(token);
      const remoteFiles = await listDriveFilesIn(token, folders.plansId);
      const remoteByName = new Map(remoteFiles.map((f) => [f.name, f]));
      const localRows = await localListAllRows();
      const localById = new Map(localRows.map((r) => [r.id, r]));

      // 1) 로컬 삭제 표시된 문서 → Drive에서도 삭제 후 로컬 제거
      for (const row of localRows) {
        if (!row.deleted) continue;
        if (row.remoteFileId) {
          await deleteDriveFile(token, row.remoteFileId);
        }
        await localHardDelete(row.id);
      }

      // 2) 원격 *.plan.json 확인 (LLM이 직접 만든 파일 · 다른 기기 수정분 자동 발견)
      for (const rf of remoteFiles) {
        if (!rf.name.endsWith('.plan.json')) continue;
        const planId = rf.name.slice(0, -'.plan.json'.length);
        const local = localById.get(planId);
        if (local?.deleted) continue;
        // 수정 시각이 같고 로컬에 이미 있으면 다운로드 생략
        if (local && local.remoteFileId === rf.id && local.remoteModifiedTime === rf.modifiedTime && !local.dirty) {
          continue;
        }
        try {
          let remoteDoc = await downloadDriveJson<ByosEnvelope<ByosPlanData>>(token, rf.id);
          if (!remoteDoc || remoteDoc.spec !== 'sh-byos/1.0' || remoteDoc.kind !== 'plan') continue;
          const remoteRev = remoteDoc.meta?.rev ?? 1;
          const localRev = local?.doc.meta?.rev ?? 0;

          if (!local || (!local.dirty && remoteRev >= localRev) || (local.dirty && remoteRev > localRev)) {
            if (opts?.onHydrate) remoteDoc = await opts.onHydrate(remoteDoc);
            if (local && remoteRev > localRev && remoteDoc.meta?.updatedBy?.startsWith('llm')) {
              llmUpdated.push(remoteDoc.meta.title || planId);
            }
            const nextRow: StoredDocRow = {
              id: planId,
              doc: remoteDoc,
              dirty: false,
              remoteFileId: rf.id,
              remoteModifiedTime: rf.modifiedTime,
              updatedAt: remoteDoc.meta.updatedAt || new Date().toISOString(),
            };
            await localPutDoc(nextRow, true);
            localById.set(planId, nextRow);
            pulled++;
          }
        } catch (err) {
          console.warn('[plans] Drive 플랜 읽기 건너뜀', rf.name, err);
        }
      }

      // 3) 로컬 dirty 문서 → Drive 업로드 (+ 만료된 공유 사본 정리)
      for (const row of localById.values()) {
        if (row.deleted || !row.dirty) continue;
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
        const filename = `${row.id}.plan.json`;
        const existingId = row.remoteFileId || remoteByName.get(filename)?.id;
        const uploaded = await uploadDriveMultipart(
          token,
          existingId ? {} : { name: filename, parents: [folders.plansId] },
          JSON.stringify(row.doc, null, 2),
          'application/json',
          existingId,
        );
        await localPutDoc(
          {
            ...row,
            dirty: false,
            remoteFileId: uploaded.id,
            remoteModifiedTime: uploaded.modifiedTime,
          },
          true,
        );
        pushed++;
      }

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

      await refreshPendingCount();
      setSyncState({
        status: 'synced',
        lastSyncedAt: new Date().toISOString(),
        error: null,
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
