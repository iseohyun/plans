/**
 * 지도 자료 받기 — WebApp Common GUI 「지도」의 「자료 나눠 받기와 미리 받기」를 따르는 견본 모듈(브라우저 ES 모듈, 의존성 없음).
 * 앱은 원본(geoBoundaries · Geofabrik 등)이 아니라 지도 자료 저장소의 catalog.json과 거기 적힌 파일만 받는다.
 * 이 파일을 앱에 복사해 쓰거나, 같은 규칙으로 만든다.
 *
 *   import { createGeoStore } from './geo-store.js';
 *   const geo = createGeoStore({
 *     base: GEO_BASE,                         // 자료 저장소 주소(catalog.json이 있는 곳, GitHub Pages)
 *     getMode: () => settings.mapPrefetch,    // 'wifi' | 'always' | 'never' | null(아직 묻지 않음)
 *   });
 *   const world = await geo.world('lite');                          // 지금 필요한 것: 메모리 · 저장한 것, 없으면 바로 받는다
 *   const thailand = await geo.admin('th', { level: 1 });
 *   const bangkok = await geo.admin('th', { level: 2, parent: 'th10' });
 *   const tiles = await geo.roads([100, 13, 101, 14]);               // 경계 상자에 걸친 큰길 칸: [{ cell, data } | { cell, error }]
 *   geo.want([{ world: true }, { country: 'th', levels: [1, 2] }, { roads: [100, 13, 101, 14] }]); // 미리 받을 것
 *   const s = await geo.prefetchState(); // { auto, reason, ask, offer, pending: { files, bytes, gz } }
 *   await geo.downloadNow();             // 「지금 받기」: 연결 종류와 상관없이 바로, 4개씩 받는다
 *   await geo.usage(); await geo.remove('th');
 *
 * 저장: Cache Storage(geo-v1). 파일마다 받은 판(hash)을 응답 머리에 함께 적고, 쓸 때 목록의 hash와 맞춘다.
 * 받은 파일은 SHA-256 앞 16자리가 목록과 같을 때만 저장한다(중간에 끊긴 파일 · 다른 판이 섞이지 않게).
 * 읽은 자료는 메모리에 두고 여러 곳이 함께 쓰므로, 돌려받은 자료를 고치지 않는다.
 */

export const CACHE_NAME = 'geo-v1';
const H_HASH = 'x-geo-hash';
const H_BYTES = 'x-geo-bytes';
const H_SAVED = 'x-geo-saved';
const HOUR = 3600 * 1000;

/**
 * 미리 받기를 지금 해도 되는지. 지금 필요한 파일(화면에 그릴 것)은 이 판단과 상관없이 받는다.
 * mode: 설정 「지도 미리 받기」 — 'wifi'(Wi-Fi에서만) · 'always'(항상) · 'never'(미리 받지 않음) · null(아직 묻지 않음)
 * connection: navigator.connection(Network Information API). type은 Android Chrome에만 있다
 * pc: PC인지(detectPC)
 * 돌려주는 값: auto(지금 저절로 받음) · reason · ask(한 번 물어볼 때) · offer(「지금 받기」 단추를 보일 때)
 */
export function prefetchPolicy({ mode = null, connection, pc = false } = {}) {
  const type = connection?.type;
  if (connection?.saveData) return { auto: false, reason: 'save-data', offer: true };
  if (mode === 'never') return { auto: false, reason: 'never', offer: true };
  if (type === 'none') return { auto: false, reason: 'offline' };
  if (mode === 'always') return { auto: true, reason: 'always' };
  if (type === 'wifi' || type === 'ethernet') return { auto: true, reason: 'wifi' };
  if (type === 'cellular' || type === 'bluetooth' || type === 'wimax') return { auto: false, reason: 'metered', offer: true };
  // 연결 종류를 모름(type이 없거나 unknown · other)
  if (pc) return { auto: true, reason: 'pc' };
  if (mode === 'wifi') return { auto: false, reason: 'unknown-wifi', offer: true };
  return { auto: false, reason: 'unknown', ask: true, offer: true };
}

/** PC인지: userAgentData가 있으면 그 mobile 값, 없으면(Safari · Firefox) 주 입력이 마우스인지. iPad는 터치라 PC가 아니다 */
export function detectPC(nav = globalThis.navigator, mm = globalThis.matchMedia) {
  if (typeof nav?.userAgentData?.mobile === 'boolean') return !nav.userAgentData.mobile;
  return mm ? !mm('(pointer: coarse)').matches : false;
}

/** SHA-256 앞 16자리(자료 저장소 tools/catalog.mjs와 같은 셈) */
export async function sha16(data) {
  const buf = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  const d = await crypto.subtle.digest('SHA-256', buf);
  return [...new Uint8Array(d)].slice(0, 8).map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** 묶음 hash: manifest의 「파일 이름:hash」를 줄로 이은 글의 sha16. catalog의 hash와 같아야 한다 */
export const packHash = (m) => sha16(m.files.map((f) => `${f.file}:${f.hash}`).join('\n'));

export class GeoNotReady extends Error {
  constructor(cc) {
    super(`${cc}: 준비 안 됨`);
    this.code = 'not-ready';
    this.country = cc;
  }
}

export function createGeoStore({
  base,
  getMode = () => null,
  cacheName = CACHE_NAME,
  fetchImpl = (...a) => fetch(...a),
  cachesImpl = globalThis.caches,
  connection = globalThis.navigator?.connection,
  pc = detectPC(),
  catalogMaxAgeMs = 12 * HOUR,
  retryAfterMs = 30 * 1000, // 받지 못한 파일을 다시 묻기까지(연결이 돌아오면 바로)
  memoryMaxBytes = 16 * 1024 * 1024, // 읽은 자료를 메모리에 둘 크기(파일 크기 합). 이보다 1/4 넘게 큰 파일은 두지 않는다
  onlineTarget = globalThis, // 'online' 이벤트를 받을 곳(브라우저는 window)
  onChange = () => {},
} = {}) {
  if (!base) throw new Error('base(자료 저장소 주소)가 없습니다');
  const root = new URL(base, globalThis.location?.href).href.replace(/\/?$/, '/');
  const urlOf = (p) => new URL(p, root).href;
  const pathOf = (url) => url.slice(root.length).replace(/\?.*$/, '');
  let catalog = null;
  let catalogAt = 0;
  let catalogLoading = null;
  const manifests = new Map(); // manifest 경로 → { hash, m }
  const mem = new Map(); // 파일 경로 → { hash, data, bytes }: 읽은 자료(오래 안 쓴 것부터 지운다)
  let memBytes = 0;
  const loading = new Map(); // 「경로?v=hash」 → 받는 중(같은 파일은 한 번만 받는다)
  const failed = new Map(); // 경로 → { at, err }: 받지 못한 때
  let wants = [];
  let running = null;
  let forced = false;
  let abort = null;
  let boost = null;
  let timer = null;
  let persisted = false;
  const progress = { done: 0, total: 0, bytes: 0, errors: [] };

  const open = () => cachesImpl.open(cacheName);
  const policy = () => prefetchPolicy({ mode: getMode(), connection, pc });
  const dec = (buf) => new TextDecoder().decode(buf);
  const stored = (buf, head = {}) =>
    new Response(buf, { headers: { 'content-type': 'application/json', [H_SAVED]: new Date().toISOString(), [H_BYTES]: String(buf.byteLength), ...head } });

  /** 자료 목록: 앱을 열 때와 12시간마다 서버에 묻고(바뀌지 않았으면 304), 연결이 없으면 저장한 목록을 쓴다 */
  function getCatalog({ force = false } = {}) {
    if (catalog && !force && Date.now() - catalogAt < catalogMaxAgeMs) return Promise.resolve(catalog);
    catalogLoading ??= (async () => {
      const c = await open();
      try {
        const res = await fetchImpl(urlOf('catalog.json'), { cache: 'no-cache' });
        if (!res.ok) throw new Error(`catalog.json: HTTP ${res.status}`);
        const buf = await res.arrayBuffer();
        catalog = JSON.parse(dec(buf));
        catalogAt = Date.now();
        await c.put(urlOf('catalog.json'), stored(buf));
      } catch (err) {
        const hit = await c.match(urlOf('catalog.json'));
        if (!hit) throw err; // 처음이고 연결이 없음
        catalog = await hit.json();
        catalogAt = Date.now() - catalogMaxAgeMs + 60 * 1000; // 1분 뒤 다시 묻는다
      }
      return catalog;
    })().finally(() => { catalogLoading = null; });
    return catalogLoading;
  }

  /** 판(hash)을 붙여 받는다 */
  async function get(path, hash, init) {
    const res = await fetchImpl(`${urlOf(path)}?v=${hash}`, init);
    if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
    return res.arrayBuffer();
  }
  async function sameHash(path, hash, buf) {
    const got = await sha16(buf);
    if (got !== hash) throw new Error(`${path}: 받은 파일이 목록과 다릅니다(${got} ≠ ${hash})`);
  }

  /**
   * 지금 필요한 파일 하나: 저장한 같은 판 → 받아서 맞춰 보고(check) 저장 → 받지 못하면 저장한 옛 판.
   * 같은 것을 받는 중이면 함께 기다리고, 받지 못한 것은 retryAfterMs 동안 다시 묻지 않는다.
   * 그렇지 않으면 연결이 없을 때 받기 → 다시 그리기를 끝없이 되풀이한다. use는 새 판을 자료로 바꾼다(한 번만)
   */
  function obtain(path, hash, check, use) {
    const key = `${path}?v=${hash}`;
    if (!loading.has(key)) {
      const p = (async () => {
        const c = await open();
        const url = urlOf(path);
        const hit = await c.match(url);
        if (hit && hit.headers.get(H_HASH) === hash) return use(await hit.arrayBuffer());
        const f = failed.get(path);
        if (f && Date.now() - f.at < retryAfterMs) {
          if (!hit) throw f.err;
        } else {
          try {
            const buf = await get(path, hash);
            await check(buf);
            await c.put(url, stored(buf, { [H_HASH]: hash }));
            failed.delete(path);
            onChange({ type: 'saved', path });
            return use(buf);
          } catch (err) {
            failed.set(path, { at: Date.now(), err });
            if (!hit) throw err;
          }
        }
        return hit.json(); // 받지 못하면 저장한 옛 판으로
      })().finally(() => loading.delete(key));
      loading.set(key, p);
    }
    return loading.get(key);
  }

  function forget(path) {
    const old = mem.get(path);
    if (old) {
      mem.delete(path);
      memBytes -= old.bytes;
    }
  }
  /** 읽은 자료를 메모리에 둔다. 넘치면 오래 안 쓴 것부터 지운다 */
  function keep(path, hash, buf) {
    const data = JSON.parse(dec(buf));
    forget(path);
    if (buf.byteLength <= memoryMaxBytes / 4) {
      mem.set(path, { hash, data, bytes: buf.byteLength });
      memBytes += buf.byteLength;
      for (const [k, v] of mem) {
        if (memBytes <= memoryMaxBytes) break;
        mem.delete(k);
        memBytes -= v.bytes;
      }
    }
    return data;
  }
  /** 자료 파일: 메모리 → obtain */
  function load(path, hash) {
    const m = mem.get(path);
    if (m?.hash === hash) {
      mem.delete(path);
      mem.set(path, m); // 최근에 쓴 것을 뒤로
      return Promise.resolve(m.data);
    }
    return obtain(path, hash, (buf) => sameHash(path, hash, buf), (buf) => keep(path, hash, buf));
  }

  /** 묶음 manifest: catalog의 묶음 hash와 맞는 것만 쓴다 */
  function manifestOf(entry) {
    const known = manifests.get(entry.manifest);
    if (known?.hash === entry.hash) return Promise.resolve(known.m);
    return obtain(
      entry.manifest,
      entry.hash,
      async (buf) => {
        if ((await packHash(JSON.parse(dec(buf)))) !== entry.hash) throw new Error(`${entry.manifest}: 자료 목록(catalog.json)과 맞지 않습니다`);
      },
      (buf) => {
        const m = JSON.parse(dec(buf));
        manifests.set(entry.manifest, { hash: entry.hash, m });
        return m;
      },
    );
  }

  const dirOf = (entry) => entry.manifest.replace(/manifest\.json$/, '');
  const pickFile = (files, { level, parent, lod, maxDetailGz }) => {
    let same = files.filter((f) => f.level === level && (level < 2 || parent === undefined || f.parent === parent));
    if (!same.length && level === 1 && parent === undefined) same = files.filter((f) => f.level === 0);
    const detail = same.find((f) => f.lod === 'detail');
    const lite = same.find((f) => f.lod === 'lite');
    if (maxDetailGz && lod === 'detail' && detail && lite && (detail.gz ?? detail.bytes ?? 0) > maxDetailGz) return lite;
    return same.find((f) => f.lod === lod) ?? detail ?? same[0] ?? null;
  };
  const cellsIn = (m, [x0, y0, x1, y1]) => {
    const t = m.tile || 1;
    return m.files.filter((f) => {
      if (!f.cell) return false;
      const [lat, lng] = f.cell.split('_').map(Number);
      return lng + t > x0 && lng < x1 && lat + t > y0 && lat < y1;
    });
  };

  async function adminEntry(cc) {
    const cat = await getCatalog();
    const e = cat.countries[cc]?.admin;
    if (!e || e.status !== 'ready') throw new GeoNotReady(cc);
    return e;
  }

  // ── 지금 필요한 것 ──
  async function world(lod = 'lite') {
    const cat = await getCatalog();
    const f = cat.world.files.find((x) => x.lod === lod) ?? cat.world.files[0];
    return load(f.path, f.hash);
  }
  async function admin(cc, { level = 1, parent, lod = 'detail', maxDetailGz } = {}) {
    const e = await adminEntry(cc);
    const m = await manifestOf(e);
    const f = pickFile(m.files, { level, parent, lod, maxDetailGz });
    return f ? load(dirOf(e) + f.file, f.hash) : null;
  }
  /** 주변국 1단계(없으면 0단계) 행정경계: 준비되지 않은 나라는 예외 없이 null, 대용량 나라는 maxDetailGz 기준으로 lite 자동 선택 */
  async function neighborAdmin(cc, { maxDetailGz = 900 * 1024 } = {}) {
    const cat = await getCatalog();
    const e = cat.countries[cc]?.admin;
    if (!e || e.status !== 'ready') return null;
    const m = await manifestOf(e);
    const f = pickFile(m.files, { level: 1, lod: 'detail', maxDetailGz });
    return f ? load(dirOf(e) + f.file, f.hash) : null;
  }
  /** 경계 상자에 걸친 큰길 칸. 받지 못한 칸은 { cell, error }로 알려 앱이 나머지로 그리게 한다 */
  async function roads(bbox) {
    const cat = await getCatalog();
    if (!cat.roads) return [];
    const m = await manifestOf(cat.roads);
    const cells = cellsIn(m, bbox);
    const got = await Promise.allSettled(cells.map((f) => load(dirOf(cat.roads) + f.file, f.hash)));
    return got.map((r, i) => (r.status === 'fulfilled' ? { cell: cells[i].cell, data: r.value } : { cell: cells[i].cell, error: r.reason?.message ?? String(r.reason) }));
  }

  // ── 미리 받기 ──
  /** 미리 받을 것을 알린다(바꿀 때마다 통째로). 예: 앞으로 30일 안의 여행지 */
  function want(list) {
    wants = Array.isArray(list) ? list : [list];
    schedule();
  }

  /** 미리 받을 파일 가운데 아직 저장하지 않았거나 판이 바뀐 것 */
  async function plan() {
    const cat = await getCatalog();
    const c = await open();
    const todo = new Map();
    const add = async (path, f) => {
      if (todo.has(path)) return;
      const hit = await c.match(urlOf(path));
      if (!hit || hit.headers.get(H_HASH) !== f.hash) todo.set(path, { path, hash: f.hash, bytes: f.bytes, gz: f.gz });
    };
    for (const w of wants) {
      if (w.world) for (const f of cat.world.files) await add(f.path, f);
      if (w.country) {
        const e = cat.countries[w.country]?.admin;
        if (e?.status === 'ready') {
          const m = await manifestOf(e);
          for (const f of m.files) {
            if (w.levels && !w.levels.includes(f.level)) continue;
            if (w.parents && f.level >= 2 && !w.parents.includes(f.parent)) continue;
            await add(dirOf(e) + f.file, f);
          }
        }
      }
      if (w.roads && cat.roads) {
        const m = await manifestOf(cat.roads);
        for (const f of cellsIn(m, w.roads)) await add(dirOf(cat.roads) + f.file, f);
      }
    }
    return [...todo.values()];
  }

  async function prefetchState() {
    const p = policy();
    const todo = await plan();
    return { ...p, running: Boolean(running), forced, progress: { ...progress }, pending: { files: todo.length, bytes: todo.reduce((s, t) => s + t.bytes, 0), gz: todo.reduce((s, t) => s + (t.gz ?? t.bytes), 0) } };
  }

  /** 미리 받기: 받아서 hash를 맞춘 뒤 저장만 한다(읽지 않는다) */
  async function save(path, hash, init) {
    const c = await open();
    const url = urlOf(path);
    const hit = await c.match(url);
    if (hit && hit.headers.get(H_HASH) === hash) return;
    const buf = await get(path, hash, init);
    await sameHash(path, hash, buf);
    await c.put(url, stored(buf, { [H_HASH]: hash }));
    failed.delete(path);
    onChange({ type: 'saved', path });
  }

  /** 미리 받기 한 차례. force면 「지금 받기」 */
  function run({ force = false } = {}) {
    if (running) {
      if (force && !forced) {
        forced = true;
        boost?.(); // 저절로 받던 중이면 4개씩으로 늘린다
      }
      return running;
    }
    forced = force;
    running = (async () => {
      if (!forced && !policy().auto) return { done: 0, left: null, reason: policy().reason };
      if (!persisted) {
        persisted = true;
        await globalThis.navigator?.storage?.persist?.().catch(() => {}); // 브라우저가 공간이 모자랄 때 지우지 않게
      }
      const todo = await plan();
      abort = new AbortController();
      Object.assign(progress, { done: 0, total: todo.length, bytes: 0, errors: [] });
      onChange({ type: 'start', total: todo.length });
      // 저절로 받을 때는 하나씩 낮은 우선순위로, 「지금 받기」는 4개씩. 하나가 실패해도 나머지는 계속 받는다
      let next = 0;
      const worker = async (priority) => {
        while (next < todo.length) {
          if (abort.signal.aborted || (!forced && !policy().auto)) return; // 데이터 요금이 드는 연결로 바뀌면 멈춘다
          const t = todo[next++];
          try {
            await save(t.path, t.hash, { signal: abort.signal, priority });
            progress.done++;
            progress.bytes += t.bytes;
            onChange({ type: 'progress', ...progress });
          } catch (err) {
            if (abort.signal.aborted) return;
            progress.errors.push(`${t.path}: ${err.message}`);
          }
        }
      };
      const workers = [];
      const add = (n, priority) => {
        for (let i = 0; i < n; i++) workers.push(worker(priority));
      };
      add(forced ? 4 : 1, forced ? 'auto' : 'low');
      boost = () => add(3, 'auto');
      for (let i = 0; i < workers.length; i++) await workers[i]; // 중간에 늘어난 것까지 기다린다
      return { done: progress.done, left: todo.length - progress.done, errors: progress.errors };
    })().finally(() => {
      running = null;
      abort = null;
      boost = null;
      forced = false;
      onChange({ type: 'end', ...progress });
    });
    return running;
  }

  /** 「지금 받기」 */
  const downloadNow = () => run({ force: true });
  /** 받기를 멈춘다(받던 파일은 저장하지 않는다) */
  const stop = () => abort?.abort();

  function schedule() {
    clearTimeout(timer);
    // 화면을 그린 뒤 한가할 때 시작한다
    timer = setTimeout(() => (globalThis.requestIdleCallback ?? ((f) => f()))(() => run().catch(() => {})), 1500);
  }
  connection?.addEventListener?.('change', () => {
    if (running && !forced && !policy().auto) abort?.abort();
    else if (!running) schedule();
  });
  onlineTarget?.addEventListener?.('online', () => {
    failed.clear(); // 받지 못한 것을 바로 다시 묻는다
    if (!running) schedule();
  });

  // ── 저장한 자료 ──
  const groupOf = (path) => (path.startsWith('countries/') ? path.split('/')[1] : path.split('/')[0].replace(/\.json$/, ''));
  async function usage() {
    const c = await open();
    const groups = new Map();
    for (const req of await c.keys()) {
      const key = groupOf(pathOf(req.url));
      const res = await c.match(req);
      const g = groups.get(key) ?? { key, files: 0, bytes: 0 };
      g.files++;
      g.bytes += Number(res?.headers.get(H_BYTES)) || (res ? (await res.clone().arrayBuffer()).byteLength : 0);
      groups.set(key, g);
    }
    const label = { world: '세계지도', roads: '큰길', catalog: '자료 목록' };
    return [...groups.values()].map((g) => ({ ...g, name: label[g.key] ?? catalog?.countries?.[g.key]?.name ?? g.key })).sort((a, b) => b.bytes - a.bytes);
  }
  /** 묶음 하나를 지운다(나라 코드 · world · roads). 자료 목록은 지우지 않는다 */
  async function remove(key) {
    if (key === 'catalog') return 0;
    const c = await open();
    let n = 0;
    for (const req of await c.keys()) if (groupOf(pathOf(req.url)) === key) n += (await c.delete(req)) ? 1 : 0;
    for (const p of [...mem.keys()]) if (groupOf(p) === key) forget(p);
    onChange({ type: 'removed', key, files: n });
    return n;
  }
  async function clear() {
    const ok = await cachesImpl.delete(cacheName);
    manifests.clear();
    mem.clear();
    memBytes = 0;
    failed.clear();
    catalogAt = 0; // 다음에 목록을 다시 받아 저장한다(연결 없이도 쓰게)
    onChange({ type: 'cleared' });
    return ok;
  }

  return { catalog: getCatalog, world, admin, neighborAdmin, roads, want, plan, prefetchState, downloadNow, run, stop, usage, remove, clear, policy };
}
