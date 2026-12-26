/**
 * 플랜 합치기 시험(services/planMerge.ts · services/byosStorage.ts). 가짜 IndexedDB · 가짜 Drive로 돌며 밖으로 아무것도 보내지 않는다.
 *   node scripts/merge-test.mjs
 */
import { build } from 'esbuild';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = await build({
  stdin: {
    contents: `export * from './src/services/planMerge.ts'; export * from './src/services/byosStorage.ts';
      export { planToByos, hydrateByosPlan, byosToPlan } from './src/services/byosPlan.ts'; export { onToast } from './src/services/toast.ts';`,
    resolveDir: root,
    loader: 'ts',
  },
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node',
  logLevel: 'error',
  plugins: [
    {
      name: 'fake-firebase',
      setup(b) {
        b.onResolve({ filter: /\/firebase$/ }, () => ({ path: 'firebase', namespace: 'fake' }));
        b.onLoad({ filter: /.*/, namespace: 'fake' }, () => ({
          contents: `export const auth = { currentUser: null }; export const getDriveAccessToken = () => 'fake'; export const setDriveAccessToken = () => {};`,
        }));
      },
    },
  ],
});

/* ---------- 가짜 브라우저 ---------- */
const kv = new Map();
globalThis.localStorage = { getItem: (k) => kv.get(k) ?? null, setItem: (k, v) => kv.set(k, String(v)), removeItem: (k) => kv.delete(k) };
const stores = {};
const request = (fn) => {
  const req = {};
  queueMicrotask(() => {
    req.result = fn();
    req.onsuccess?.();
  });
  return req;
};
const storeApi = (name) => {
  const s = (stores[name] ??= { keyPath: 'id', rows: new Map() });
  return {
    get: (k) => request(() => structuredClone(s.rows.get(k))),
    getAll: () => request(() => structuredClone([...s.rows.values()])),
    put: (v) => request(() => void s.rows.set(v[s.keyPath], structuredClone(v))),
    delete: (k) => request(() => void s.rows.delete(k)),
  };
};
globalThis.indexedDB = {
  open() {
    const req = {};
    req.result = {
      objectStoreNames: { contains: (n) => n in stores },
      createObjectStore: (n, o) => (stores[n] = { keyPath: o.keyPath, rows: new Map() }),
      transaction: () => ({ objectStore: storeApi }),
    };
    queueMicrotask(() => {
      req.onupgradeneeded?.();
      req.onsuccess?.();
    });
    return req;
  },
};

/* ---------- 가짜 Drive ---------- */
const drive = new Map();
let clock = 0;
let nextId = 0;
const stampFile = (f) => (f.modifiedTime = new Date(Date.UTC(2031, 0, 1) + ++clock * 1000).toISOString());
const addFile = (name, parent, content, mimeType = 'application/json') => {
  const f = { id: `f${++nextId}`, name, parent, content, mimeType };
  stampFile(f);
  drive.set(f.id, f);
  return f;
};
let onUpload = null;
let brokenReads = new Set();
const json = (v, status = 200) => new Response(JSON.stringify(v), { status });
globalThis.fetch = async (url, init = {}) => {
  const u = new URL(url);
  const method = init.method ?? 'GET';
  const id = u.pathname.match(/\/files\/([^/]+)$/)?.[1];
  if (u.pathname.startsWith('/upload/')) {
    const parts = (await init.body.text()).split(/--byos_\w+(?:--)?\r?\n?/).filter((p) => p.trim());
    const [meta, content] = parts.map((p) => p.slice(p.indexOf('\r\n\r\n') + 4).replace(/\r\n$/, ''));
    let f = id && drive.get(id);
    if (id && !f) return json({}, 404);
    if (!f) f = addFile(JSON.parse(meta).name, JSON.parse(meta).parents?.[0] ?? null, '');
    f.content = content;
    stampFile(f);
    const res = json({ id: f.id, modifiedTime: f.modifiedTime });
    if (f.name.endsWith('.plan.json')) await onUpload?.(f);
    return res;
  }
  if (id) {
    const f = drive.get(id);
    if (!f) return json({}, 404);
    if (method === 'DELETE') {
      drive.delete(id);
      return new Response(null, { status: 204 });
    }
    if (u.searchParams.get('alt') === 'media') return brokenReads.has(id) ? json({}, 500) : new Response(f.content);
    return json({ modifiedTime: f.modifiedTime, trashed: !!f.trashed });
  }
  if (method === 'POST') {
    const m = JSON.parse(init.body);
    return json({ id: addFile(m.name, m.parents?.[0] ?? null, '', m.mimeType).id });
  }
  const q = u.searchParams.get('q');
  const name = q.match(/name = '([^']+)'/)?.[1];
  const parent = q.match(/'([^']+)' in parents/)?.[1];
  const wantFolder = /mimeType = /.test(q);
  const noFolder = /mimeType != /.test(q);
  const isFolder = (f) => f.mimeType.endsWith('.folder');
  const files = [...drive.values()].filter(
    (f) => !f.trashed && (!name || f.name === name) && (!parent || f.parent === parent) && (!wantFolder || isFolder(f)) && (!noFolder || !isFolder(f)),
  );
  return json({ files: files.map(({ id, name, modifiedTime }) => ({ id, name, modifiedTime })) });
};

const dir = mkdtempSync(join(tmpdir(), 'plans-merge-test-'));
const file = join(dir, 'm.mjs');
writeFileSync(file, out.outputFiles[0].text);
const M = await import(pathToFileURL(file).href);
rmSync(dir, { recursive: true, force: true });
console.info = () => {};
console.warn = () => {};

let pass = 0;
let fail = 0;
const eq = (got, want, name) => {
  if (JSON.stringify(got) === JSON.stringify(want)) pass++;
  else {
    fail++;
    console.error(`✗ ${name}\n  나온 것 ${JSON.stringify(got)}\n  바란 것 ${JSON.stringify(want)}`);
  }
};

/* ---------- 순수 합치기 ---------- */
const T1 = '2030-01-01T01:00:00.000Z';
const T2 = '2030-01-01T02:00:00.000Z';
const entry = (id, more = {}) => ({ id, date: '2030-03-01', name: `가상 ${id}`, time: '10:00', end: '11:00', place: '옛 곳', address: '옛 주소', lat: 37, lng: 127, ...more });
const docOf = (entries, more = {}, at = T1, rev = 3) => ({
  spec: 'sh-byos/1.0',
  kind: 'plan',
  id: 'P1',
  meta: { title: '가상 여행', rev, createdAt: T1, updatedAt: at, updatedBy: 'plans-web', ...(more.meta ?? {}) },
  data: { entries, ...(more.stays ? { stays: more.stays } : {}) },
});
const ids = (d) => d.data.entries.map((e) => e.id);
{
  const base = docOf([entry('a'), entry('b')]);
  const local = docOf([entry('a', { memo: '내 메모' }), entry('b'), entry('n1')], {}, T1, 4);
  const remote = docOf([entry('a', { time: '12:00', end: '13:00' }), entry('b'), entry('n2')], { meta: { title: '새 이름' } }, T2, 9);
  for (const [l, r] of [[T1, T2], [T2, T1]]) {
    local.meta.updatedAt = l;
    remote.meta.updatedAt = r;
    const m = M.mergePlanDocs(base, local, remote);
    const a = m.doc.data.entries[0];
    eq([a.memo, a.time, a.end, m.doc.meta.title, ids(m.doc), m.clashes.length], ['내 메모', '12:00', '13:00', '새 이름', ['a', 'b', 'n1', 'n2'].sort(), 0].map((x) => x), '다른 칸 · 새 일정은 어느 쪽이 늦든 모두 남음');
    eq([m.doc.meta.rev, m.doc.meta.updatedAt], [10, T2], 'rev는 큰 쪽+1, 고친 때는 늦은 쪽');
  }
}
{
  const base = docOf([entry('a')]);
  const local = docOf([entry('a', { name: '이 기기 이름' })], {}, T2);
  const remote = docOf([entry('a', { name: 'Drive 이름' })], {}, T1);
  let m = M.mergePlanDocs(base, local, remote);
  eq([m.doc.data.entries[0].name, m.clashes.length], ['이 기기 이름', 1], '같은 칸은 늦게 고친 이 기기 값');
  local.meta.updatedAt = T1;
  remote.meta.updatedAt = T2;
  m = M.mergePlanDocs(base, local, remote);
  eq([m.doc.data.entries[0].name, m.sameAsRemote], ['Drive 이름', true], '같은 칸은 늦게 고친 Drive 값, 올릴 것 없음');
}
{
  const base = docOf([entry('a'), entry('b'), entry('c')]);
  const local = docOf([entry('a'), entry('c', { memo: '고침' })], {}, T2);
  const remote = docOf([entry('b'), entry('a')], {}, T1);
  eq(ids(M.mergePlanDocs(base, local, remote).doc), ['a', 'c'], '한쪽에서 지운 것은 지우고, 늦게 고친 것은 지운 쪽보다 앞섬');
  eq(ids(M.mergePlanDocs(null, local, remote).doc).sort(), ['a', 'b', 'c'], '공통 조상을 모르면 아무것도 지우지 않음');
  const moved = docOf([entry('c'), entry('a'), entry('b')], {}, T1);
  eq(ids(M.mergePlanDocs(base, docOf([entry('a'), entry('b'), entry('c'), entry('n')], {}, T2), moved).doc), ['c', 'n', 'a', 'b'], '차례만 바꾼 것도 남음');
}
{
  const base = docOf([entry('a')]);
  const local = docOf([entry('a', { lat: 38, lng: 128 })], {}, T1);
  const remote = docOf([entry('a', { place: '새 곳', address: undefined, lat: undefined, lng: undefined })], {}, T2);
  const a = M.mergePlanDocs(base, local, remote).doc.data.entries[0];
  eq([a.place, a.address, a.lat], ['새 곳', undefined, undefined], '새 장소에 옛 주소 · 좌표가 섞이지 않음');
  const late = M.mergePlanDocs(base, docOf([entry('a', { time: '15:00', end: '16:00' })], {}, T1), docOf([entry('a', { end: '10:30' })], {}, T2)).doc.data.entries[0];
  eq([late.time, late.end], ['10:00', '10:30'], '합쳐서 끝이 시작보다 앞서면 늦게 고친 쪽 시각으로');
}
{
  const stay = (more) => ({ id: 's', name: '가상 숙소', checkIn: '2030-03-01', checkOut: '2030-03-03', private: { pin: '0' }, ...more });
  const base = docOf([], { stays: [stay()] });
  const m = M.mergePlanDocs(base, docOf([], { stays: [stay({ private: { pin: '1' } })] }), docOf([], { stays: [stay({ private: { pin: '0', phone: '없음' } })] }));
  eq(m.doc.data.stays[0].private, { pin: '1', phone: '없음' }, '안쪽 칸도 칸마다');
  eq(M.mergePlanDocs(base, docOf([]), docOf([], { stays: [stay()] }, T2)).doc.data.stays, undefined, '숙박을 모두 지운 것도 지워짐');
}

/* ---------- 동기화 ---------- */
const hydrate = async (doc) => {
  const { plan } = await M.hydrateByosPlan(doc, async () => ({ scope: 'domestic', regionCode: '26' }));
  return M.planToByos(plan, { rev: doc.meta.rev, updatedBy: doc.meta.updatedBy }).doc;
};
const sync = () => M.syncWithGoogleDrive({ onHydrate: hydrate });
const planFile = (id = 'P1') => [...drive.values()].find((f) => f.name === `${id}.plan.json`);
const remoteDoc = (f = planFile()) => JSON.parse(f.content);
const editRemote = (change, f = planFile()) => {
  const d = remoteDoc(f);
  change(d);
  d.meta.rev++;
  d.meta.updatedAt = new Date().toISOString();
  f.content = JSON.stringify(d);
  stampFile(f);
};
/** planStore.writePlanRow와 같은 방식 */
const editLocal = async (change, id = 'P1') => {
  await new Promise((r) => setTimeout(r, 3));
  const prev = await M.localGetDoc(id);
  const doc = structuredClone(prev.doc);
  change(doc);
  const now = new Date().toISOString();
  doc.meta.rev++;
  doc.meta.updatedAt = now;
  await M.localPutDoc({ id, doc, dirty: true, base: M.baseForEdit(prev), remoteFileId: prev.remoteFileId, remoteModifiedTime: prev.remoteModifiedTime, updatedAt: now });
};
const row = (id = 'P1') => M.localGetDoc(id);

await M.localPutDoc({ id: 'P1', doc: docOf([entry('a'), entry('b')]), dirty: true, updatedAt: T1 });
await sync();
eq([ids(remoteDoc()), (await row()).dirty, 'base' in (await row()) && (await row()).base !== undefined], [['a', 'b'], false, false], '새 플랜을 올림');

// 아직 안 올린 이 기기의 고침 + myLore의 고침
await editLocal((d) => (d.data.entries[0].memo = '내 메모'));
editRemote((d) => (d.data.entries[1].time = '14:00'));
editRemote((d) => (d.data.entries[1].end = '15:00'));
await sync();
for (const [d, where] of [[remoteDoc(), 'Drive'], [(await row()).doc, '이 기기']]) {
  eq([d.data.entries[0].memo, d.data.entries[1].time, d.data.entries[1].end], ['내 메모', '14:00', '15:00'], `둘 다 남음(${where})`);
}
eq([(await row()).dirty, M.getSyncState().status], [false, 'synced'], '다 올림');

// 올리는 바로 그 사이에 화면에서 또 고침
await editLocal((d) => (d.meta.title = '첫 이름'));
onUpload = async () => {
  onUpload = null;
  await editLocal((d) => (d.data.entries[0].name = '올리는 사이 고침'));
};
await sync();
eq([remoteDoc().meta.title, remoteDoc().data.entries[0].name, (await row()).dirty], ['첫 이름', '올리는 사이 고침', false], '올리는 사이 고친 것도 잃지 않음');

// 받은 다음 올리기 직전에 Drive가 바뀜
await editLocal((d) => (d.data.entries[0].memo = '두 번째 메모'));
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  const res = await realFetch(url, init);
  if (String(url).includes('?q=') && decodeURIComponent(String(url)).includes('mimeType !=')) {
    globalThis.fetch = realFetch;
    editRemote((d) => d.data.entries.push(entry('m', { name: '캘린더에서 만든 일정' })));
  }
  return res;
};
await sync();
eq([ids(remoteDoc()).sort(), remoteDoc().data.entries.find((e) => e.id === 'a').memo], [['a', 'b', 'm'], '두 번째 메모'], '올리기 직전에 바뀐 Drive 문서를 덮지 않음');

// 지우기는 되살아나지 않음
await editLocal((d) => (d.data.entries = d.data.entries.filter((e) => e.id !== 'm')));
editRemote((d) => (d.data.entries.find((e) => e.id === 'b').memo = '캘린더'));
await sync();
eq([ids(remoteDoc()).sort(), remoteDoc().data.entries.find((e) => e.id === 'b').memo], [['a', 'b'], '캘린더'], '지운 일정은 지워진 채');

// 읽지 못한 Drive 문서 위에 쓰지 않음
await editLocal((d) => (d.meta.title = '안 올라갈 이름'));
editRemote((d) => (d.data.entries[0].memo = 'Drive 메모'));
brokenReads.add(planFile().id);
await sync();
eq([remoteDoc().meta.title, (await row()).dirty, M.getSyncState().status], ['첫 이름', true, 'error'], '읽지 못하면 올리지 않고 알림');
brokenReads.clear();
await sync();
eq([remoteDoc().meta.title, remoteDoc().data.entries.some((e) => e.memo === 'Drive 메모'), M.getSyncState().status], ['안 올라갈 이름', true, 'synced'], '다시 읽히면 합쳐 올림');

// 같은 이름의 옛 사본이 있어도 되돌아가지 않음
const used = planFile();
const old = addFile('P1.plan.json', used.parent, JSON.stringify({ ...docOf([entry('a')]), meta: { ...docOf([]).meta, rev: 1 } }));
await editLocal((d) => (d.data.entries[0].memo = '사본이 있을 때'));
await sync();
eq([ids(remoteDoc(used)).length, remoteDoc(used).data.entries[0].memo, remoteDoc(old).meta.rev, (await row()).remoteFileId === used.id], [2, '사본이 있을 때', 1, true], '옛 사본은 무시');
drive.delete(old.id);

// 이 기능 전에 고쳐 둔 행(공통 조상 없음)
await editLocal((d) => d.data.entries.push(entry('L')));
await M.localPutDoc({ ...(await row()), base: undefined });
editRemote((d) => d.data.entries.push(entry('R')));
await sync();
eq(ids(remoteDoc()).sort(), ['L', 'R', 'a', 'b'], '공통 조상이 없어도 양쪽 일정이 남음');

// 다른 기기에서 지운 플랜을 이 기기에서 고침 → 새 파일로
drive.delete(planFile().id);
await editLocal((d) => (d.meta.title = '되살림'));
await sync();
eq([remoteDoc().meta.title, M.getSyncState().status], ['되살림', 'synced'], '사라진 파일이면 새로 만듦');
const uploads = clock;
await sync();
eq(clock, uploads, '고친 것이 없으면 아무것도 쓰지 않음');

console.log(`합치기: 통과 ${pass}, 실패 ${fail}`);
if (fail) process.exit(1);
