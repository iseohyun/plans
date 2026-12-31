import { ShByos } from './byosPlan';
import type { ByosEnvelope } from './byos';
import { listDriveGuides, localGetKv, localPutKv, putDriveGuide, readDriveGuide, trashDriveGuide } from './byosStorage';
import { connectGoogleDrive, getDriveAccessToken } from './firebase';

/**
 * AI 입력 가이드: 밖의 AI(Claude · ChatGPT 등)에게 건네는 글.
 * - 기본 셋(공통 · 국내편 · 일본편)은 앱에 실려 있다(public/guides/*.md).
 * - 고치거나 새로 만들면 사용자의 Drive `iseohyun-data/guides/{id}.guide.json`에 저장한다. 같은 id면 기본 글 대신 그것을 쓴다.
 * - 저장은 Drive에 올라가야 끝난다. 기기에는 읽을 사본만 둔다(통신이 없을 때 보려고).
 */

export interface Guide {
  id: string;
  title: string;
  body: string;
  /** 내 Drive에 있는 파일. 없으면 앱의 기본 글 */
  file?: { id: string; modifiedTime?: string; rev: number };
}

export const DEFAULT_GUIDES = [
  { id: 'common', title: '공통' },
  { id: 'domestic', title: '국내편' },
  { id: 'japan', title: '일본편' },
] as const;
export const COMMON_ID = 'common';
export const isDefaultGuide = (id: string) => DEFAULT_GUIDES.some((g) => g.id === id);
export const newGuideId = () => `guide-${Date.now().toString(36)}`;

const CACHE_KEY = 'guides';
const fileName = (id: string) => `${id}.guide.json`;
const idOf = (name: string) => name.slice(0, -'.guide.json'.length);

/** 내가 연 뒤에 다른 곳(다른 기기 · AI)에서 바뀐 파일 */
export class GuideConflictError extends Error {
  constructor(public remote: Guide) {
    super('다른 곳에서 고친 내용이 있습니다.');
  }
}

/** 글을 읽는다. 가이드 문서가 아니면 null */
export function guideFromDoc(doc: unknown, id: string, file: { id: string; modifiedTime?: string }): Guide | null {
  if (!ShByos.validateEnvelope(doc, 'guide').ok) return null;
  const env = doc as ByosEnvelope<{ body?: unknown }>;
  if (typeof env.data?.body !== 'string') return null;
  return { id, title: env.meta.title?.trim() || id, body: env.data.body, file: { ...file, rev: env.meta.rev ?? 1 } };
}

export const guideToDoc = (g: Guide) =>
  ShByos.createEnvelope({ kind: 'guide', id: g.id, title: g.title, rev: (g.file?.rev ?? 0) + 1, updatedBy: 'plans-web', data: { format: 'markdown', body: g.body } });

/** 기본 글에 내 파일을 덮고, 새로 만든 것은 뒤에 */
export const mergeGuides = (defaults: Guide[], mine: Guide[]): Guide[] => [
  ...defaults.map((d) => mine.find((m) => m.id === d.id) ?? d),
  ...mine.filter((m) => !defaults.some((d) => d.id === m.id)).sort((a, b) => a.title.localeCompare(b.title, 'ko')),
];

/** AI에게 줄 글: 공통을 앞에 붙인다 */
export function guideForAi(guides: Guide[], id: string): string {
  const g = guides.find((x) => x.id === id);
  if (!g) return '';
  const common = id === COMMON_ID ? undefined : guides.find((x) => x.id === COMMON_ID);
  return [common?.body, g.body].filter(Boolean).map((t) => t!.trim()).join('\n\n---\n\n');
}

export async function loadDefaultGuides(): Promise<Guide[]> {
  return Promise.all(
    DEFAULT_GUIDES.map(async (g) => {
      const res = await fetch(`/guides/${g.id}.md`);
      const body = res.ok ? await res.text() : '';
      // 없는 주소에 앱 첫 화면(HTML)을 돌려주는 서버가 있다
      if (!body || /^\s*<!doctype/i.test(body)) throw new Error(`기본 가이드 「${g.title}」을(를) 받지 못했습니다.`);
      return { ...g, body };
    }),
  );
}

export const cachedGuides = async () => (await localGetKv<Guide[]>(CACHE_KEY)) ?? [];

/** Drive에서 내 가이드를 읽는다. 연결되어 있지 않으면 null */
export async function pullGuides(): Promise<Guide[] | null> {
  const token = getDriveAccessToken();
  if (!token) return null;
  const [files, cached] = await Promise.all([listDriveGuides(token), cachedGuides()]);
  const read = await Promise.all(
    files.map(async (f) => {
      const old = cached.find((g) => g.file?.id === f.id && g.file.modifiedTime === f.modifiedTime);
      return old ?? guideFromDoc(await readDriveGuide(token, f.id), idOf(f.name), f);
    }),
  );
  // 같은 이름의 파일이 둘이면 판이 큰 것
  const byId = new Map<string, Guide>();
  for (const g of read) if (g && (byId.get(g.id)?.file?.rev ?? 0) < g.file!.rev) byId.set(g.id, g);
  const mine = [...byId.values()];
  await localPutKv(CACHE_KEY, mine);
  return mine;
}

/** 계정 연결. 이미 되어 있으면 묻지 않는다 */
async function requireDrive(): Promise<string> {
  const token = getDriveAccessToken() ?? (await connectGoogleDrive());
  if (!token) throw new Error('저장하려면 Google 계정과 Drive 연결이 필요합니다.');
  return token;
}

/** Drive에 저장한다. 연 뒤에 바뀌었으면 GuideConflictError(force면 덮는다) */
export async function saveGuide(g: Guide, force = false): Promise<Guide> {
  const token = await requireDrive();
  const same = (await listDriveGuides(token)).filter((f) => f.name === fileName(g.id));
  const remote = same.find((f) => f.id === g.file?.id) ?? same[0];
  let { file } = g;
  if (remote && (remote.id !== file?.id || remote.modifiedTime !== file.modifiedTime)) {
    const other = guideFromDoc(await readDriveGuide(token, remote.id), g.id, remote);
    if (other && !force) throw new GuideConflictError(other);
    file = { id: remote.id, modifiedTime: remote.modifiedTime, rev: Math.max(other?.file?.rev ?? 0, file?.rev ?? 0) };
  } else if (!remote) file = undefined;
  const doc = guideToDoc({ ...g, file: file ?? g.file });
  const up = await putDriveGuide(token, fileName(g.id), doc, file?.id);
  const saved: Guide = { ...g, file: { id: up.id, modifiedTime: up.modifiedTime, rev: doc.meta.rev ?? 1 } };
  await localPutKv(CACHE_KEY, [...(await cachedGuides()).filter((x) => x.id !== g.id), saved]);
  return saved;
}

/** 내 파일을 Drive 휴지통으로. 기본 가이드면 앱의 글로 돌아간다 */
export async function removeGuide(g: Guide): Promise<void> {
  if (g.file) await trashDriveGuide(await requireDrive(), g.file.id);
  await localPutKv(CACHE_KEY, (await cachedGuides()).filter((x) => x.id !== g.id));
}

/* ---------- 저장 전의 글(로그인하느라 화면이 바뀌어도 남게) ---------- */

const DRAFT_KEY = 'plans-guide-draft';
export function loadGuideDraft(): Guide | null {
  try {
    const g = JSON.parse(localStorage.getItem(DRAFT_KEY) ?? 'null') as Guide | null;
    return g && typeof g.id === 'string' && typeof g.title === 'string' && typeof g.body === 'string' ? g : null;
  } catch {
    return null;
  }
}
export function keepGuideDraft(g: Guide | null) {
  try {
    if (g) localStorage.setItem(DRAFT_KEY, JSON.stringify(g));
    else localStorage.removeItem(DRAFT_KEY);
  } catch {
    // 저장 공간이 없으면 화면의 글만 남는다
  }
}
