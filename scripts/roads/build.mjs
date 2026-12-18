/**
 * 큰길 길 찾기 자료 만들기: OSM 큰길 원본을 「교차로 = 마디, 교차로 사이 길 = 줄기」 그래프로 바꿔
 * 1°×1° 칸 파일(<출력 폴더>/<위도>_<경도>.json)과 목록(index.json)으로 쓴다.
 * 앱(src/services/roads.ts)은 이 칸을 지도 자료 저장소(geo)에서 플랜이 지나는 곳만 받아 브라우저 안에서 길을 찾는다
 * (플랜 좌표를 바깥으로 보내지 않음). 출력 폴더는 저장소 밖 임시 폴더의 public/roads로 주고 geo 저장소로 옮긴다
 * (.agents/rules/project_architecture.md 「지도 자료」).
 *
 * 쓰는 법: node --max-old-space-size=8192 scripts/roads/build.mjs <출력 폴더> --waysgz <파일> [--waysgz <파일>]...
 *   --waysgz: {way id: [종류(m t p ml tl pl s sl), [[경도, 위도], …]]} 꼴의 .json.gz(scripts/roads/pbf-ways.mjs가 OSM 추출본에서 큰길만 골라 둔 것)
 *
 * 만드는 법
 * 1) 길(way)을 모아 같은 좌표 = 같은 점으로 본다. 길 끝점이나 두 번 넘게 쓰인 점이 교차로(마디)다.
 * 2) 길을 교차로마다 끊고, 종류가 같은 길끼리 갈림 없이 이어지는 곳(마디에 줄기 둘)은 한 줄기로 잇는다.
 * 3) 전체 길이가 짧은 외딴 조각(MIN_PART_M 미만)은 버린다. 길 찾기에도 그리기에도 쓸모가 없다.
 * 4) 줄기 모양은 Douglas–Peucker로 줄이고(SIMPLIFY_DEG ≈ 13m) 좌표는 1e-5°(약 1m) 정수로 적는다. 길이(m)는 줄이기 전 모양으로 잰다.
 * 5) 줄기는 첫 마디가 든 칸에 넣는다. 다른 칸의 마디도 좌표로 적어 두어, 앱이 여러 칸을 받으면 좌표로 이어 붙인다.
 *
 * 칸 파일: {"v":1,"n":[x,y, …],"e":[u,v,c,len,k,dx,dy, …]}
 *   n: 마디 좌표(1e-5° 정수, 경도 · 위도 차례). e: 줄기마다 [첫 마디, 끝 마디(이 칸의 n 차례), 종류, 길이(m), 중간 점 수 k,
 *   중간 점 k개(앞 점에서 옮긴 만큼: 첫 점은 첫 마디에서)]. 끝 마디로 가는 마지막 토막은 적지 않는다.
 * 종류(c): 0 고속(motorway) 1 국도(trunk) 2 주요 도로(primary) 3~5 그 연결로(link) 6 보조 간선(secondary, 섬처럼 큰길이 없는 곳만) 7 그 연결로
 * 자료: © OpenStreetMap contributors, ODbL 1.0 — 이 가공본도 ODbL을 따른다(화면에 출처를 적는다).
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const [outDir, ...rest] = process.argv.slice(2);
if (!outDir || rest.length < 2) {
  console.error('쓰는 법: node scripts/roads/build.mjs <출력 폴더> --waysgz <파일> [--waysgz <파일>]...');
  process.exit(1);
}
const SIMPLIFY_DEG = 0.00012;
const MIN_PART_M = 3000;
const SHORT = { m: 0, t: 1, p: 2, ml: 3, tl: 4, pl: 5, s: 6, sl: 7 };

/* ---------- 1) 길 모으기 (좌표는 1e-6° 정수) ---------- */
const ways = new Map();
const addWay = (key, c, pts) => {
  if (pts.length < 2 || ways.has(key)) return;
  const xy = new Int32Array(pts.length * 2);
  pts.forEach(([lon, lat], i) => { xy[i * 2] = Math.round(lon * 1e6); xy[i * 2 + 1] = Math.round(lat * 1e6); });
  ways.set(key, { c, xy });
};
for (let i = 0; i < rest.length; i += 2) {
  const [kind, src] = [rest[i], rest[i + 1]];
  if (kind === '--waysgz') {
    const obj = JSON.parse(zlib.gunzipSync(fs.readFileSync(src)));
    for (const [wid, [c, pts]] of Object.entries(obj)) if (SHORT[c] !== undefined) addWay(`w${wid}`, SHORT[c], pts);
  } else throw new Error(`모르는 원본 종류: ${kind}`);
  console.log(`${kind} ${path.basename(src)}: 길 ${ways.size}개까지`);
}

/* ---------- 2) 교차로 찾기 ---------- */
let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
for (const { xy } of ways.values()) for (let i = 0; i < xy.length; i += 2) {
  if (xy[i] < minX) minX = xy[i]; if (xy[i] > maxX) maxX = xy[i];
  if (xy[i + 1] < minY) minY = xy[i + 1]; if (xy[i + 1] > maxY) maxY = xy[i + 1];
}
const spanY = maxY - minY + 1;
if ((maxX - minX + 1) * spanY > Number.MAX_SAFE_INTEGER) throw new Error('범위가 너무 넓어 좌표 열쇠를 만들 수 없습니다');
const K = (x, y) => (x - minX) * spanY + (y - minY);
const use = new Map();
for (const { xy } of ways.values()) {
  const n = xy.length / 2;
  for (let i = 0; i < n; i++) {
    const k = K(xy[i * 2], xy[i * 2 + 1]);
    use.set(k, (use.get(k) ?? 0) + (i === 0 || i === n - 1 ? 2 : 1));
  }
}
const nodeId = new Map();
const NX = [], NY = [];
const idOf = (x, y) => {
  const k = K(x, y);
  let id = nodeId.get(k);
  if (id === undefined) { id = NX.length; nodeId.set(k, id); NX.push(x); NY.push(y); }
  return id;
};
/** 끊은 길: {u, v, c, xy(양 끝 포함)} */
const raw = [];
for (const { c, xy } of ways.values()) {
  const n = xy.length / 2;
  let start = 0;
  for (let i = 1; i < n; i++) {
    if (i < n - 1 && (use.get(K(xy[i * 2], xy[i * 2 + 1])) ?? 0) < 2) continue;
    const part = xy.slice(start * 2, i * 2 + 2);
    if (part.length >= 4) raw.push({ u: idOf(part[0], part[1]), v: idOf(part[part.length - 2], part[part.length - 1]), c, xy: part });
    start = i;
  }
}
use.clear();
ways.clear();
console.log(`끊은 길 ${raw.length}개, 마디 ${NX.length}개`);

/* ---------- 3) 갈림 없는 곳 잇기 ---------- */
const inc = Array.from({ length: NX.length }, () => []);
raw.forEach((e, i) => { inc[e.u].push(i); if (e.v !== e.u) inc[e.v].push(i); });
const keep = new Uint8Array(NX.length);
for (let n = 0; n < NX.length; n++) {
  const a = inc[n];
  keep[n] = a.length !== 2 || raw[a[0]].c !== raw[a[1]].c || a[0] === a[1] ? 1 : 0;
}
const seen = new Uint8Array(raw.length);
const merged = [];
/** 마디 s에서 길 i를 따라 갈림(keep)까지 간다 */
const walk = (s, i) => {
  const c = raw[i].c;
  const pts = [];
  let cur = s, e = i;
  for (;;) {
    seen[e] = 1;
    const r = raw[e];
    const fwd = r.u === cur;
    const xy = r.xy;
    const n = xy.length / 2;
    for (let j = pts.length ? 1 : 0; j < n; j++) { const q = fwd ? j : n - 1 - j; pts.push(xy[q * 2], xy[q * 2 + 1]); }
    cur = fwd ? r.v : r.u;
    if (keep[cur]) break;
    const next = inc[cur].find((x) => x !== e);
    if (next === undefined || seen[next]) break;
    e = next;
  }
  merged.push({ u: s, v: cur, c, xy: pts });
};
for (let n = 0; n < NX.length; n++) if (keep[n]) for (const i of inc[n]) if (!seen[i]) walk(n, i);
for (let i = 0; i < raw.length; i++) if (!seen[i]) { keep[raw[i].u] = 1; walk(raw[i].u, i); } // 갈림 없는 고리
raw.length = 0;

/* ---------- 4) 외딴 조각 버리기 ---------- */
const R = 6371008.8, RAD = Math.PI / 180;
const lengthOf = (xy) => {
  let m = 0;
  for (let i = 2; i < xy.length; i += 2) {
    const k = Math.cos(((xy[i + 1] + xy[i - 1]) / 2e6) * RAD);
    m += Math.hypot(((xy[i] - xy[i - 2]) / 1e6) * RAD * k, ((xy[i + 1] - xy[i - 1]) / 1e6) * RAD) * R;
  }
  return m;
};
const parent = Int32Array.from({ length: NX.length }, (_, i) => i);
const find = (a) => { while (parent[a] !== a) { parent[a] = parent[parent[a]]; a = parent[a]; } return a; };
for (const e of merged) { e.len = lengthOf(e.xy); const a = find(e.u), b = find(e.v); if (a !== b) parent[a] = b; }
const partLen = new Map();
for (const e of merged) { const r = find(e.u); partLen.set(r, (partLen.get(r) ?? 0) + e.len); }
const edges = merged.filter((e) => partLen.get(find(e.u)) >= MIN_PART_M);
console.log(`줄기 ${merged.length}개 → 외딴 조각을 빼고 ${edges.length}개 (조각 ${partLen.size}개)`);

/* ---------- 5) 모양 줄이기 · 칸 나누기 ---------- */
const simplify = (xy, tol) => {
  const n = xy.length / 2;
  if (n < 3) return xy;
  const keepPt = new Uint8Array(n);
  keepPt[0] = keepPt[n - 1] = 1;
  const st = [[0, n - 1]];
  const t2 = tol * tol * 1e12;
  while (st.length) {
    const [a, b] = st.pop();
    const x1 = xy[a * 2], y1 = xy[a * 2 + 1], dx = xy[b * 2] - x1, dy = xy[b * 2 + 1] - y1, L = dx * dx + dy * dy;
    let md = 0, mi = -1;
    for (let i = a + 1; i < b; i++) {
      const x = xy[i * 2], y = xy[i * 2 + 1];
      const t = L ? Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / L)) : 0;
      const ex = x1 + t * dx - x, ey = y1 + t * dy - y, d = ex * ex + ey * ey;
      if (d > md) { md = d; mi = i; }
    }
    if (md > t2) { keepPt[mi] = 1; st.push([a, mi], [mi, b]); }
  }
  const out = [];
  for (let i = 0; i < n; i++) if (keepPt[i]) out.push(xy[i * 2], xy[i * 2 + 1]);
  return out;
};
const q5 = (v) => Math.round(v / 10);
const cellOf = (x5, y5) => `${Math.floor(y5 / 1e5)}_${Math.floor(x5 / 1e5)}`;
const tiles = new Map();
for (const e of edges) {
  const s = simplify(e.xy, SIMPLIFY_DEG);
  const ux = q5(NX[e.u]), uy = q5(NY[e.u]), vx = q5(NX[e.v]), vy = q5(NY[e.v]);
  const key = cellOf(ux, uy);
  let t = tiles.get(key);
  if (!t) { t = { nodes: new Map(), n: [], e: [] }; tiles.set(key, t); }
  const local = (x, y) => {
    const k = `${x},${y}`;
    let id = t.nodes.get(k);
    if (id === undefined) { id = t.n.length / 2; t.nodes.set(k, id); t.n.push(x, y); }
    return id;
  };
  const mid = [];
  let px = ux, py = uy;
  for (let i = 2; i < s.length - 2; i += 2) {
    const x = q5(s[i]), y = q5(s[i + 1]);
    if (x === px && y === py) continue;
    mid.push(x - px, y - py);
    px = x; py = y;
  }
  t.e.push(local(ux, uy), local(vx, vy), e.c, Math.round(e.len), mid.length / 2, ...mid);
}

fs.mkdirSync(outDir, { recursive: true });
for (const f of fs.readdirSync(outDir)) if (/^-?\d+_-?\d+\.json$/.test(f)) fs.unlinkSync(path.join(outDir, f));
const cells = {};
let total = 0;
for (const [key, t] of [...tiles].sort(([a], [b]) => (a < b ? -1 : 1))) {
  const body = JSON.stringify({ v: 1, n: t.n, e: t.e });
  fs.writeFileSync(path.join(outDir, `${key}.json`), body);
  cells[key] = body.length;
  total += body.length;
}
const index = {
  v: 1,
  tile: 1,
  q: 1e5,
  classes: ['motorway', 'trunk', 'primary', 'motorway_link', 'trunk_link', 'primary_link', 'secondary', 'secondary_link'],
  credit: '© OpenStreetMap contributors (ODbL)',
  built: new Date().toISOString().slice(0, 10),
  cells,
};
fs.writeFileSync(path.join(outDir, 'index.json'), JSON.stringify(index));
console.log(`칸 ${tiles.size}개, 모두 ${(total / 1e6).toFixed(1)}MB (가장 큰 칸 ${(Math.max(...Object.values(cells)) / 1e6).toFixed(2)}MB)`);
