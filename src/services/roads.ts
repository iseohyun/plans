/**
 * 큰길 따라 잇기(브라우저 안에서 길 찾기).
 * scripts/roads/build.mjs가 만든 칸 파일(public/roads, 1°×1°)을 플랜이 지나는 곳만 받아 교차로 그래프로 잇고,
 * 이웃한 두 약속 사이를 큰길(고속 · 국도 · 주요 도로)을 따라 잇는 꺾은선을 찾는다(A*).
 * 플랜 좌표는 바깥 서버로 보내지 않는다. 받는 것은 공개 도로 자료뿐이다.
 * 길을 못 찾거나(자료가 없는 나라 · 바다 건너 · 너무 가까움 · 너무 돌아감) 받지 못하면 null → 그리는 쪽이 곧은 선으로 잇는다.
 * 자료: © OpenStreetMap contributors(ODbL). 큰길을 그린 행정구역 지도에는 ROADS_CREDIT를 적는다.
 */
export interface Pt {
  lat: number;
  lng: number;
}

/** 큰길을 그린 지도에 적는 출처 */
export const ROADS_CREDIT = '도로 © OpenStreetMap 기여자(ODbL)';

const BASE = '/roads';
/** 칸 파일 좌표 단위(1e-5°) */
const Q = 1e5;
/** 이보다 가까운 두 약속은 곧은 선(걸어서 가는 거리 · 큰길이 오히려 돌아감) */
const MIN_ROUTE_M = 1500;
/** 약속 자리에서 큰길까지 이보다 멀면 큰길로 잇지 않는다 */
const MAX_SNAP_M = 5000;
/** 큰길로 이은 길이가 곧은 거리의 이 배를 넘으면 엉뚱한 길로 보고 곧은 선 */
const MAX_DETOUR = 4;
/** 종류별 비용 배수: 큰 길일수록 싸게(고속 · 국도 · 주요 도로 · 그 연결로 · 보조 간선(제주 · 울릉 같은 섬) · 그 연결로) */
const FACTOR = [0.55, 0.75, 1, 0.8, 0.9, 1.1, 1.15, 1.2];
const MIN_FACTOR = 0.55;
const RAD = Math.PI / 180;
const EARTH_M = 6371008.8;

interface RoadIndex {
  v: number;
  tile: number;
  cells: Record<string, number>;
}

/** 두 점 사이 거리(m). 짧은 거리라 평면 근사 */
function meters(aLat: number, aLng: number, bLat: number, bLng: number) {
  const k = Math.cos(((aLat + bLat) / 2) * RAD);
  return Math.hypot((bLng - aLng) * RAD * k, (bLat - aLat) * RAD) * EARTH_M;
}

/* ---------- 받기 ---------- */

let indexP: Promise<RoadIndex | null> | null = null;
let indexFailAt = 0;
/** 칸 목록. 못 받았으면 30초 동안은 다시 묻지 않고 null(곧은 선) */
function loadIndex(): Promise<RoadIndex | null> {
  if (indexP) return indexP;
  if (Date.now() - indexFailAt < 30_000) return Promise.resolve(null);
  const p: Promise<RoadIndex | null> = fetch(`${BASE}/index.json`)
    .then((r) => {
      if (!r.ok) throw new Error(`도로 목록 ${r.status}`);
      return r.json() as Promise<RoadIndex>;
    })
    .catch((err) => {
      console.warn('[plans] 도로 목록을 받지 못했습니다', err);
      indexFailAt = Date.now();
      if (indexP === p) indexP = null;
      return null;
    });
  indexP = p;
  return p;
}

/** 받아 둔 그래프. 여러 칸이 같은 교차로를 좌표로 공유한다 */
const g = {
  key: new Map<number, number>(),
  x: [] as number[],
  y: [] as number[],
  adj: [] as number[][],
  eu: [] as number[],
  ev: [] as number[],
  ec: [] as number[],
  elen: [] as number[],
  /** 줄기 중간 점(절대 좌표, 1e-5° 정수 x, y …) */
  egeo: [] as Int32Array[],
};
let graphVer = 0;
const nodeKey = (x: number, y: number) => (x + 20_000_000) * 20_000_000 + (y + 10_000_000);

function addTile(t: { n: number[]; e: number[] }) {
  const ids: number[] = new Array(t.n.length / 2);
  for (let i = 0; i < t.n.length; i += 2) {
    const x = t.n[i];
    const y = t.n[i + 1];
    const k = nodeKey(x, y);
    let id = g.key.get(k);
    if (id === undefined) {
      id = g.x.length;
      g.key.set(k, id);
      g.x.push(x);
      g.y.push(y);
      g.adj.push([]);
    }
    ids[i / 2] = id;
  }
  const e = t.e;
  for (let i = 0; i < e.length; ) {
    const u = ids[e[i]];
    const v = ids[e[i + 1]];
    const k = e[i + 4];
    const geo = new Int32Array(k * 2);
    let px = g.x[u];
    let py = g.y[u];
    for (let j = 0; j < k; j++) {
      px += e[i + 5 + j * 2];
      py += e[i + 6 + j * 2];
      geo[j * 2] = px;
      geo[j * 2 + 1] = py;
    }
    const id = g.eu.length;
    g.eu.push(u);
    g.ev.push(v);
    g.ec.push(e[i + 2]);
    g.elen.push(e[i + 3]);
    g.egeo.push(geo);
    g.adj[u].push(id);
    if (v !== u) g.adj[v].push(id);
    i += 5 + k * 2;
  }
  graphVer++;
}

const tileLoads = new Map<string, Promise<void>>();
/** 범위의 칸을 받는다. 자료가 있는 칸이 하나도 없으면 false, 받다가 끊기면 오류(다음에 다시) */
async function loadCells(s: number, w: number, n: number, e: number) {
  const ix = await loadIndex();
  if (!ix) throw new Error('도로 목록 없음');
  const keys: string[] = [];
  for (let y = Math.floor(s); y < n; y++) for (let x = Math.floor(w); x < e; x++) if (ix.cells[`${y}_${x}`]) keys.push(`${y}_${x}`);
  await Promise.all(
    keys.map((k) => {
      let p = tileLoads.get(k);
      if (!p) {
        p = fetch(`${BASE}/${k}.json`)
          .then((r) => {
            if (!r.ok) throw new Error(`도로 칸 ${k} ${r.status}`);
            return r.json();
          })
          .then(addTile);
        p.catch(() => tileLoads.delete(k));
        tileLoads.set(k, p);
      }
      return p;
    }),
  );
  return keys.length > 0;
}

/* ---------- 행정구역 지도의 큰길 배경 ---------- */

/** 범위의 칸을 받는다(확대한 행정구역 지도에 큰길을 그릴 때). 새로 받은 칸이 있으면 true, 못 받으면 false(그리지 않을 뿐) */
export async function loadRoadArea(s: number, w: number, n: number, e: number): Promise<boolean> {
  const before = graphVer;
  try {
    await loadCells(s, w, n, e);
  } catch (err) {
    console.warn('[plans] 큰길 칸을 받지 못했습니다', err);
    return false;
  }
  return graphVer !== before;
}

/** 받아 둔 큰길 중 범위에 점이 하나라도 든 줄기(keep(종류)가 참인 것만). 점은 [경도, 위도] */
export function roadLinesIn(s: number, w: number, n: number, e: number, keep: (c: number) => boolean) {
  const [S, W, N, E] = [s * Q, w * Q, n * Q, e * Q];
  const inBox = (x: number, y: number) => x >= W && x <= E && y >= S && y <= N;
  const out: { c: number; pts: [number, number][] }[] = [];
  for (let id = 0; id < g.eu.length; id++) {
    if (!keep(g.ec[id])) continue;
    const u = g.eu[id];
    const v = g.ev[id];
    const geo = g.egeo[id];
    let inside = inBox(g.x[u], g.y[u]) || inBox(g.x[v], g.y[v]);
    for (let j = 0; !inside && j < geo.length; j += 2) inside = inBox(geo[j], geo[j + 1]);
    if (!inside) continue;
    const pts: [number, number][] = [[g.x[u] / Q, g.y[u] / Q]];
    for (let j = 0; j < geo.length; j += 2) pts.push([geo[j] / Q, geo[j + 1] / Q]);
    pts.push([g.x[v] / Q, g.y[v] / Q]);
    out.push({ c: g.ec[id], pts });
  }
  return out;
}

/* ---------- 길 찾기 ---------- */

let compVer = -1;
let comp = new Int32Array(0);
/** 이어진 덩어리 번호(그래프가 늘면 다시 센다) */
function components() {
  if (compVer === graphVer) return comp;
  const N = g.x.length;
  comp = new Int32Array(N).fill(-1);
  let c = 0;
  const st: number[] = [];
  for (let s = 0; s < N; s++) {
    if (comp[s] >= 0) continue;
    comp[s] = c;
    st.push(s);
    while (st.length) {
      const u = st.pop()!;
      for (const id of g.adj[u]) {
        const v = g.eu[id] === u ? g.ev[id] : g.eu[id];
        if (comp[v] < 0) {
          comp[v] = c;
          st.push(v);
        }
      }
    }
    c++;
  }
  compVer = graphVer;
  return comp;
}

/** 점에서 가까운 교차로들(가까운 차례, 최대 limit개) */
function nearestNodes(p: Pt, maxM: number, limit = 16) {
  const dLat = maxM / 111_000;
  const dLng = dLat / Math.max(0.2, Math.cos(p.lat * RAD));
  const y0 = (p.lat - dLat) * Q, y1 = (p.lat + dLat) * Q, x0 = (p.lng - dLng) * Q, x1 = (p.lng + dLng) * Q;
  const out: { id: number; d: number }[] = [];
  for (let i = 0; i < g.x.length; i++) {
    const x = g.x[i];
    const y = g.y[i];
    if (x < x0 || x > x1 || y < y0 || y > y1) continue;
    const d = meters(p.lat, p.lng, y / Q, x / Q);
    if (d <= maxM) out.push({ id: i, d });
  }
  return out.sort((a, b) => a.d - b.d).slice(0, limit);
}

/** A*: s → t 최소 비용 경로의 줄기 번호들(차례대로). 못 가면 null */
function astar(s: number, t: number): number[] | null {
  const N = g.x.length;
  const dist = new Float64Array(N).fill(Infinity);
  const via = new Int32Array(N).fill(-1);
  const done = new Uint8Array(N);
  const tLat = g.y[t] / Q;
  const tLng = g.x[t] / Q;
  const h = (n: number) => meters(g.y[n] / Q, g.x[n] / Q, tLat, tLng) * MIN_FACTOR;
  // 이진 힙 [f, 마디]
  const hf: number[] = [];
  const hn: number[] = [];
  const push = (f: number, n: number) => {
    let i = hf.length;
    hf.push(f);
    hn.push(n);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (hf[p] <= hf[i]) break;
      [hf[p], hf[i]] = [hf[i], hf[p]];
      [hn[p], hn[i]] = [hn[i], hn[p]];
      i = p;
    }
  };
  const pop = () => {
    const n = hn[0];
    const lf = hf.pop()!;
    const ln = hn.pop()!;
    if (hf.length) {
      hf[0] = lf;
      hn[0] = ln;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let m = i;
        if (l < hf.length && hf[l] < hf[m]) m = l;
        if (r < hf.length && hf[r] < hf[m]) m = r;
        if (m === i) break;
        [hf[m], hf[i]] = [hf[i], hf[m]];
        [hn[m], hn[i]] = [hn[i], hn[m]];
        i = m;
      }
    }
    return n;
  };
  dist[s] = 0;
  push(h(s), s);
  while (hf.length) {
    const u = pop();
    if (done[u]) continue;
    done[u] = 1;
    if (u === t) break;
    for (const id of g.adj[u]) {
      const v = g.eu[id] === u ? g.ev[id] : g.eu[id];
      if (done[v]) continue;
      const nd = dist[u] + g.elen[id] * FACTOR[g.ec[id]];
      if (nd < dist[v]) {
        dist[v] = nd;
        via[v] = id;
        push(nd + h(v), v);
      }
    }
  }
  if (!done[t]) return null;
  const out: number[] = [];
  for (let n = t; n !== s; ) {
    const id = via[n];
    out.push(id);
    n = g.eu[id] === n ? g.ev[id] : g.eu[id];
  }
  return out.reverse();
}

/** a → b를 큰길 따라 잇는 꺾은선(양 끝 a · b 포함). 큰길로 잇지 않는 경우 null. 받다가 끊기면 오류 */
async function findRoadPath(a: Pt, b: Pt): Promise<Pt[] | null> {
  const direct = meters(a.lat, a.lng, b.lat, b.lng);
  if (direct < MIN_ROUTE_M) return null;
  const span = Math.max(Math.abs(a.lat - b.lat), Math.abs(a.lng - b.lng));
  const m = Math.max(0.15, span * 0.25);
  const has = await loadCells(Math.min(a.lat, b.lat) - m, Math.min(a.lng, b.lng) - m, Math.max(a.lat, b.lat) + m, Math.max(a.lng, b.lng) + m);
  if (!has) return null;
  const maxSnap = Math.min(MAX_SNAP_M, direct * 0.4);
  const na = nearestNodes(a, maxSnap);
  const nb = nearestNodes(b, maxSnap);
  if (!na.length || !nb.length) return null;
  const cp = components();
  let best: { s: number; t: number; d: number } | null = null;
  for (const x of na) for (const y of nb) if (cp[x.id] === cp[y.id] && (!best || x.d + y.d < best.d)) best = { s: x.id, t: y.id, d: x.d + y.d };
  if (!best || best.d >= direct) return null;
  const ids = best.s === best.t ? [] : astar(best.s, best.t);
  if (!ids) return null;
  const pts: Pt[] = [a];
  const node = (n: number) => pts.push({ lat: g.y[n] / Q, lng: g.x[n] / Q });
  let cur = best.s;
  node(cur);
  let len = best.d;
  for (const id of ids) {
    const fwd = g.eu[id] === cur;
    const geo = g.egeo[id];
    const k = geo.length / 2;
    for (let j = 0; j < k; j++) {
      const q = fwd ? j : k - 1 - j;
      pts.push({ lat: geo[q * 2 + 1] / Q, lng: geo[q * 2] / Q });
    }
    cur = fwd ? g.ev[id] : g.eu[id];
    node(cur);
    len += g.elen[id];
  }
  pts.push(b);
  if (len > direct * MAX_DETOUR + 2000) return null;
  return pts;
}

const memo = new Map<string, Promise<Pt[] | null>>();
/** findRoadPath를 기억해 둔다(받다가 끊긴 것은 잊어 다음에 다시) */
export function roadPath(a: Pt, b: Pt): Promise<Pt[] | null> {
  const k = `${a.lat.toFixed(5)},${a.lng.toFixed(5)}>${b.lat.toFixed(5)},${b.lng.toFixed(5)}`;
  let p = memo.get(k);
  if (!p) {
    p = findRoadPath(a, b).catch((err) => {
      console.warn('[plans] 큰길 경로를 찾지 못했습니다', err);
      memo.delete(k);
      return null;
    });
    memo.set(k, p);
  }
  return p;
}
