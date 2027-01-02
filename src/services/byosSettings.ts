import { loadSettings, saveSettings, type Settings } from './settings';
import { loadFavoriteStays, saveFavoriteStays } from './stayHistory';
import { surveyOf, type PlanSurvey } from './planSurvey';
import { loadTaste, storeTaste } from './taste';

/**
 * SH BYOS 앱별 설정 · 개인 프리셋(즐겨찾기 숙소) 동기화 메타 관리.
 * - 클라우드 경로: iseohyun-data/settings/{appId}.settings.json (현재 앱: plans.settings.json)
 * - 설정 변경 시각(settingsUpdatedAt)과 즐겨찾기 변경 시각(favoriteStaysUpdatedAt)을 각각 기록해
 *   다중 기기 간 최신 시각 기준으로 스마트 병합한다.
 */

export const BYOS_APP_ID = 'plans';
export const SETTINGS_FILENAME = `${BYOS_APP_ID}.settings.json`;
const META_KEY = 'plans_byos_settings_meta_v1';

export interface ByosSettingsMeta {
  rev: number;
  createdAt?: string;
  updatedAt: string;
  settingsUpdatedAt: string;
  favoriteStaysUpdatedAt: string;
  /** 내 성향을 고친 때. 한 번도 안 적었으면 빈 글 */
  tasteUpdatedAt: string;
  dirty: boolean;
  remoteFileId?: string;
  remoteModifiedTime?: string;
}

export interface ByosSettingsEnvelope {
  spec: 'sh-byos/1.0';
  kind: 'settings';
  id: string;
  meta: {
    title: string;
    rev: number;
    createdAt: string;
    updatedAt: string;
    updatedBy: string;
  };
  data: {
    appId: string;
    settings: Settings;
    settingsUpdatedAt: string;
    favoriteStays: string[];
    favoriteStaysUpdatedAt: string;
    /** 내 성향(문진표와 같은 꼴). null이면 모두 지운 것. 옛 판이 올린 파일에는 없다 */
    taste?: PlanSurvey | null;
    tasteUpdatedAt?: string;
  };
}

const settingsSyncListeners = new Set<(s: Settings) => void>();
const favsSyncListeners = new Set<(favs: Set<string>) => void>();
const tasteSyncListeners = new Set<(t: PlanSurvey | undefined) => void>();
const dirtyListeners = new Set<() => void>();

export function onByosSettingsSynced(cb: (s: Settings) => void) {
  settingsSyncListeners.add(cb);
  return () => { settingsSyncListeners.delete(cb); };
}

export function onByosFavoritesSynced(cb: (favs: Set<string>) => void) {
  favsSyncListeners.add(cb);
  return () => { favsSyncListeners.delete(cb); };
}

export function onByosTasteSynced(cb: (t: PlanSurvey | undefined) => void) {
  tasteSyncListeners.add(cb);
  return () => { tasteSyncListeners.delete(cb); };
}

export function onByosSettingsDirty(cb: () => void) {
  dirtyListeners.add(cb);
  return () => { dirtyListeners.delete(cb); };
}

export function loadByosSettingsMeta(): ByosSettingsMeta {
  try {
    const raw = localStorage.getItem(META_KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<ByosSettingsMeta>;
      return {
        rev: typeof p.rev === 'number' && p.rev >= 0 ? p.rev : 0,
        createdAt: typeof p.createdAt === 'string' ? p.createdAt : undefined,
        updatedAt: typeof p.updatedAt === 'string' ? p.updatedAt : '',
        settingsUpdatedAt: typeof p.settingsUpdatedAt === 'string' ? p.settingsUpdatedAt : '',
        favoriteStaysUpdatedAt: typeof p.favoriteStaysUpdatedAt === 'string' ? p.favoriteStaysUpdatedAt : '',
        tasteUpdatedAt: typeof p.tasteUpdatedAt === 'string' ? p.tasteUpdatedAt : '',
        dirty: !!p.dirty,
        remoteFileId: typeof p.remoteFileId === 'string' ? p.remoteFileId : undefined,
        remoteModifiedTime: typeof p.remoteModifiedTime === 'string' ? p.remoteModifiedTime : undefined,
      };
    }
  } catch {
    // 무시
  }
  return { rev: 0, updatedAt: '', settingsUpdatedAt: '', favoriteStaysUpdatedAt: '', tasteUpdatedAt: '', dirty: false };
}

export function saveByosSettingsMeta(meta: ByosSettingsMeta): void {
  try {
    localStorage.setItem(META_KEY, JSON.stringify(meta));
  } catch {
    // 무시
  }
}

export function isByosSettingsDirty(): boolean {
  return loadByosSettingsMeta().dirty;
}

/** 사용자가 앱 설정을 변경했을 때 호출: 설정 시각을 기록하고 동기화 대기(dirty) 표시 */
export function markByosSettingsChanged(): void {
  const prev = loadByosSettingsMeta();
  const now = new Date().toISOString();
  saveByosSettingsMeta({
    ...prev,
    rev: prev.rev + 1,
    createdAt: prev.createdAt || now,
    updatedAt: now,
    settingsUpdatedAt: now,
    dirty: true,
  });
  dirtyListeners.forEach((fn) => fn());
}

/** 사용자가 즐겨찾기 숙소를 변경했을 때 호출: 즐겨찾기 시각을 기록하고 동기화 대기(dirty) 표시 */
export function markByosFavoritesChanged(): void {
  const prev = loadByosSettingsMeta();
  const now = new Date().toISOString();
  saveByosSettingsMeta({
    ...prev,
    rev: prev.rev + 1,
    createdAt: prev.createdAt || now,
    updatedAt: now,
    favoriteStaysUpdatedAt: now,
    dirty: true,
  });
  dirtyListeners.forEach((fn) => fn());
}

/** 사용자가 내 성향을 고쳤을 때 호출 */
export function markByosTasteChanged(): void {
  const prev = loadByosSettingsMeta();
  const now = new Date().toISOString();
  saveByosSettingsMeta({ ...prev, rev: prev.rev + 1, createdAt: prev.createdAt || now, updatedAt: now, tasteUpdatedAt: now, dirty: true });
  dirtyListeners.forEach((fn) => fn());
}

/** 현재 로컬 설정 · 즐겨찾기 숙소를 BYOS 표준 봉투로 직렬화 */
export function buildByosSettingsDoc(metaOverride?: Partial<ByosSettingsMeta>): ByosSettingsEnvelope {
  const meta = { ...loadByosSettingsMeta(), ...metaOverride };
  const now = meta.updatedAt || new Date().toISOString();
  return {
    spec: 'sh-byos/1.0',
    kind: 'settings',
    id: BYOS_APP_ID,
    meta: {
      title: `${BYOS_APP_ID} 설정 및 즐겨찾기`,
      rev: Math.max(1, meta.rev || 1),
      createdAt: meta.createdAt || now,
      updatedAt: now,
      updatedBy: 'plans-web',
    },
    data: {
      appId: BYOS_APP_ID,
      settings: loadSettings(),
      settingsUpdatedAt: meta.settingsUpdatedAt || now,
      favoriteStays: [...loadFavoriteStays()],
      favoriteStaysUpdatedAt: meta.favoriteStaysUpdatedAt || now,
      ...(meta.tasteUpdatedAt ? { taste: loadTaste() ?? null, tasteUpdatedAt: meta.tasteUpdatedAt } : {}),
    },
  };
}

/** ISO 시각 비교(a가 b보다 더 최신이면 양수) */
function compareIso(a?: string, b?: string): number {
  const ta = a ? Date.parse(a) : 0;
  const tb = b ? Date.parse(b) : 0;
  return (Number.isNaN(ta) ? 0 : ta) - (Number.isNaN(tb) ? 0 : tb);
}

/**
 * 원격 plans.settings.json과 로컬 상태를 항목별 타임스탬프(settingsUpdatedAt · favoriteStaysUpdatedAt)로 병합.
 * - 원격이 더 최신인 항목은 로컬에 반영하고 UI 구독자에게 알린다.
 * - 로컬이 더 최신인 항목이 있으면 needsPush: true를 반환해 클라우드에 업로드하게 한다.
 */
export function mergeRemoteByosSettings(
  remote: ByosSettingsEnvelope,
  remoteFileId: string,
  remoteModifiedTime?: string,
): { pulled: boolean; needsPush: boolean } {
  const localMeta = loadByosSettingsMeta();
  const remoteSettingsAt = remote.data?.settingsUpdatedAt || remote.meta?.updatedAt || '';
  const remoteFavsAt = remote.data?.favoriteStaysUpdatedAt || remote.meta?.updatedAt || '';

  let pulled = false;
  let needsPush = false;

  // 1) 앱 설정 비교
  const sCmp = compareIso(remoteSettingsAt, localMeta.settingsUpdatedAt);
  let nextSettingsAt = localMeta.settingsUpdatedAt;
  if (remote.data?.settings && (sCmp > 0 || (!localMeta.settingsUpdatedAt && !localMeta.dirty))) {
    saveSettings({ ...loadSettings(), ...remote.data.settings });
    const reloaded = loadSettings();
    nextSettingsAt = remoteSettingsAt;
    pulled = true;
    settingsSyncListeners.forEach((fn) => fn(reloaded));
  } else if (sCmp < 0 && localMeta.settingsUpdatedAt) {
    needsPush = true;
  }

  // 2) 즐겨찾기 숙소 비교
  const fCmp = compareIso(remoteFavsAt, localMeta.favoriteStaysUpdatedAt);
  let nextFavsAt = localMeta.favoriteStaysUpdatedAt;
  if (Array.isArray(remote.data?.favoriteStays) && (fCmp > 0 || (!localMeta.favoriteStaysUpdatedAt && !localMeta.dirty))) {
    const nextFavs = new Set(
      remote.data.favoriteStays.filter((x): x is string => typeof x === 'string' && !!x.trim()),
    );
    saveFavoriteStays(nextFavs);
    nextFavsAt = remoteFavsAt;
    pulled = true;
    favsSyncListeners.forEach((fn) => fn(nextFavs));
  } else if (fCmp < 0 && localMeta.favoriteStaysUpdatedAt) {
    needsPush = true;
  }

  // 3) 내 성향 비교. 옛 판이 올려 성향이 빠진 파일이면 이 기기의 것을 다시 올린다
  const tCmp = compareIso(remote.data?.tasteUpdatedAt, localMeta.tasteUpdatedAt);
  let nextTasteAt = localMeta.tasteUpdatedAt;
  if (tCmp > 0) {
    const taste = surveyOf(remote.data.taste);
    storeTaste(taste);
    nextTasteAt = remote.data.tasteUpdatedAt!;
    pulled = true;
    tasteSyncListeners.forEach((fn) => fn(taste));
  } else if (tCmp < 0) {
    needsPush = true;
  }

  const maxRev = Math.max(localMeta.rev, remote.meta?.rev ?? 1);
  const latestAt =
    compareIso(nextSettingsAt, nextFavsAt) >= 0
      ? nextSettingsAt || remote.meta?.updatedAt || new Date().toISOString()
      : nextFavsAt || remote.meta?.updatedAt || new Date().toISOString();

  saveByosSettingsMeta({
    rev: needsPush ? maxRev + 1 : maxRev,
    createdAt: localMeta.createdAt || remote.meta?.createdAt,
    updatedAt: latestAt,
    settingsUpdatedAt: nextSettingsAt,
    favoriteStaysUpdatedAt: nextFavsAt,
    tasteUpdatedAt: nextTasteAt,
    dirty: needsPush,
    remoteFileId,
    remoteModifiedTime,
  });

  return { pulled, needsPush };
}
