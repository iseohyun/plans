/**
 * 일본 행정경계(도도부현 · 시정촌)를 경계 자료 모양으로 옮긴다. 앱은 이 파일을 묶지 않고 지도 자료 저장소(geo)에서 받으므로,
 * 저장소 밖 임시 폴더에 만들어 geo 저장소로 옮긴다(.agents/rules/project_architecture.md 「지도 자료」).
 *
 * 원본: 국토수치정보 행정구역 데이터(N03, 2026-01-01 기준, 일본 국토교통성, CC BY 4.0)를 간략화 · 병합한 가공본.
 *   가공본 폴더에는 japan.js(`window.JAPAN_PREFS = {코드: {name, rings}}`, 도도부현 47개)와
 *   munis/NN.js(`window.JAPAN_MUNIS = Object.assign(…, {코드: {name, rings}})`, 도도부현마다 시정촌)가 있어야 한다.
 * 쓰는 법: node scripts/japan-geo.mjs <가공본 폴더> <출력 폴더>
 * 만드는 것: <출력 폴더>/japan-prefs-geo.json, <출력 폴더>/japan-munis/01.json … 47.json
 *   geo 저장소의 tools/import-plans.mjs는 「plans 모양 폴더」의 public/geo를 읽으므로, 출력 폴더를 <임시 폴더>/public/geo로 준다.
 *
 * - 코드 앞에 jp를 붙인다(jp40 후쿠오카현, jp40133 福岡市中央区). 국내 시도 코드(11 서울 …)와 섞이지 않게.
 * - 도도부현 이름은 한국어(src/constants/regions.ts의 JAPAN_PREF_SHORT와 같은 이름), 시정촌 이름은 원본(일본어) 그대로.
 * - 고리(ring)는 홀짝 규칙으로 읽는다: 같은 구역의 다른 고리 안에 홀수 번 든 고리는 구멍. GeoJSON 다각형(바깥 + 구멍)으로 묶는다.
 * - 다른 구역 안에 박힌 조각은 바깥 구역의 구멍으로 뚫는다(cutEnclaves). 그래야 점이 한 구역에만 든다.
 * - 독도가 들어 있으면 멈춘다(원자료는 시마네현에 넣어 두었고, 가공본은 이미 뺐다).
 * - 화면에 쓸 때는 출처를 적는다: 出典：「国土数値情報（行政区域データ）」（国土交通省）をもとに加工
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const [src, outArg] = process.argv.slice(2);
if (!src || !outArg) {
  console.error('쓰는 법: node scripts/japan-geo.mjs <가공본 폴더(japan.js · munis/가 있는 곳)> <출력 폴더>');
  process.exit(1);
}
const out = path.resolve(outArg);

/** 도도부현 한국어 짧은 이름(코드 01~47 차례) */
const SHORT = ('홋카이도 아오모리 이와테 미야기 아키타 야마가타 후쿠시마 이바라키 도치기 군마 사이타마 지바 도쿄 가나가와 니가타 '
  + '도야마 이시카와 후쿠이 야마나시 나가노 기후 시즈오카 아이치 미에 시가 교토 오사카 효고 나라 와카야마 돗토리 시마네 '
  + '오카야마 히로시마 야마구치 도쿠시마 가가와 에히메 고치 후쿠오카 사가 나가사키 구마모토 오이타 미야자키 가고시마 오키나와').split(' ');
/** 전체 이름: 도(도쿄도) · 도(홋카이도) · 부(교토부 · 오사카부) · 현 */
const fullName = (n) => (n === 1 ? SHORT[0] : n === 13 ? '도쿄도' : n === 26 || n === 27 ? `${SHORT[n - 1]}부` : `${SHORT[n - 1]}현`);

// 독도(경계 자료에 넣지 않는다)
const DOKDO = [131.8, 37.2, 131.95, 37.3];

function load(file, ctx) {
  vm.runInContext(fs.readFileSync(file, 'utf8'), ctx, { filename: file });
}

function inRing(x, y, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

const ringArea = (r) => Math.abs(r.reduce((s, [x, y], i) => { const [x2, y2] = r[(i + 1) % r.length]; return s + (x * y2 - x2 * y); }, 0) / 2);

function bboxOf(rings) {
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  for (const r of rings) for (const [x, y] of r) {
    b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y);
  }
  return b;
}

/** 고리 목록 → 다각형 목록([바깥, 구멍…]). 다른 고리 안에 홀수 번 든 고리는 그것을 품은 가장 작은 바깥 고리의 구멍 */
function toPolygons(rings) {
  const depth = rings.map((r, i) => rings.filter((o, j) => j !== i && inRing(r[0][0], r[0][1], o)).length);
  const outers = rings.map((_, i) => i).filter((i) => depth[i] % 2 === 0);
  const polys = new Map(outers.map((i) => [i, [rings[i]]]));
  rings.forEach((r, i) => {
    if (depth[i] % 2 === 0) return;
    const host = outers
      .filter((o) => inRing(r[0][0], r[0][1], rings[o]))
      .sort((a, b) => ringArea(rings[a]) - ringArea(rings[b]))[0];
    if (host === undefined) throw new Error('구멍을 품은 바깥 고리를 찾지 못했습니다');
    polys.get(host).push(r);
  });
  return [...polys.values()];
}

/** 점에서 선분까지 거리(경도는 위도에 맞춰 줄임) */
function segDist(px, py, [ax, ay], [bx, by], k) {
  px *= k; ax *= k; bx *= k;
  const dx = bx - ax;
  const dy = by - ay;
  const t = dx || dy ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy))) : 0;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/** 이름 자리: 가장 큰 다각형 안에서 경계와 가장 먼 점(격자로 찾고 그 둘레를 한 번 더) */
function labelPoint(polys, n) {
  const poly = polys.reduce((a, b) => (ringArea(b[0]) > ringArea(a[0]) ? b : a));
  const [x0, y0, x1, y1] = bboxOf([poly[0]]);
  const k = Math.cos((((y0 + y1) / 2) * Math.PI) / 180);
  const inside = (x, y) => inRing(x, y, poly[0]) && !poly.slice(1).some((h) => inRing(x, y, h));
  const edge = (x, y) => {
    let best = Infinity;
    for (const r of poly) for (let i = 0, j = r.length - 1; i < r.length; j = i++) best = Math.min(best, segDist(x, y, r[j], r[i], k));
    return best;
  };
  let best = null;
  const search = (ax, ay, bx, by) => {
    for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) {
      const x = ax + ((bx - ax) * i) / n;
      const y = ay + ((by - ay) * j) / n;
      if (!inside(x, y)) continue;
      const d = edge(x, y);
      if (!best || d > best.d) best = { x, y, d };
    }
  };
  search(x0, y0, x1, y1);
  if (best) {
    const dx = (x1 - x0) / n;
    const dy = (y1 - y0) / n;
    search(best.x - dx, best.y - dy, best.x + dx, best.y + dy);
  }
  const [x, y] = best ? [best.x, best.y] : [(x0 + x1) / 2, (y0 + y1) / 2];
  return [Math.round(x * 1e4) / 1e4, Math.round(y * 1e4) / 1e4];
}

/** 고리 → 다각형. 독도 자리의 점이 있으면 멈춘다 */
function shape(properties, rings) {
  for (const r of rings) for (const [x, y] of r) {
    if (x >= DOKDO[0] && x <= DOKDO[2] && y >= DOKDO[1] && y <= DOKDO[3]) {
      throw new Error(`독도 자리의 점이 들어 있습니다(${properties.code}). 이 자료는 쓰지 않습니다.`);
    }
  }
  return { properties, polys: toPolygons(rings) };
}

/**
 * 다른 구역 안에 박힌 조각(예: 柏崎市 안의 刈羽村 한 조각)을 그 구역의 구멍으로 뚫는다.
 * 가공본은 구역마다 따로 병합해 바깥 구역에 구멍이 없어, 그대로면 박힌 조각 안의 점이 바깥 구역에도 든다.
 * 박힌 조각: 바깥 고리 꼭짓점의 절반 넘게가 다른 구역의 다각형 안에 있고, 그 꼭짓점이 그 다각형의 꼭짓점과 겹치지 않는다.
 */
function cutEnclaves(shapes) {
  const cut = [];
  for (const a of shapes) for (const pa of a.polys) {
    const ring = pa[0];
    const [ax0, ay0, ax1, ay1] = bboxOf([ring]);
    for (const b of shapes) {
      if (b === a) continue;
      for (const pb of b.polys) {
        const [bx0, by0, bx1, by1] = bboxOf([pb[0]]);
        if (ax0 < bx0 || ay0 < by0 || ax1 > bx1 || ay1 > by1) continue;
        const corners = new Set(pb.flatMap((r) => r.map(([x, y]) => `${x},${y}`)));
        const inner = ring.filter(([x, y]) => !corners.has(`${x},${y}`) && inRing(x, y, pb[0]) && !pb.slice(1).some((h) => inRing(x, y, h)));
        if (inner.length * 2 > ring.length) {
          pb.push(ring);
          cut.push(`${a.properties.name} → ${b.properties.name}`);
        }
      }
    }
  }
  return cut;
}

function feature({ properties, polys }, grid) {
  return {
    type: 'Feature',
    properties: { ...properties, center: labelPoint(polys, grid), bbox: bboxOf(polys.map((p) => p[0])).map((v) => Math.round(v * 1e3) / 1e3) },
    geometry: polys.length === 1 ? { type: 'Polygon', coordinates: polys[0] } : { type: 'MultiPolygon', coordinates: polys },
  };
}

const write = (file, features) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ type: 'FeatureCollection', features }));
  return fs.statSync(file).size;
};

const ctx = { window: {} };
vm.createContext(ctx);
load(path.join(src, 'japan.js'), ctx);
const prefs = ctx.window.JAPAN_PREFS;
const codes = Object.keys(prefs ?? {}).sort();
if (codes.length !== 47) throw new Error(`도도부현이 47개가 아닙니다(${codes.length}개)`);

const enclaves = [];
const prefShapes = codes.map((c) => {
  const n = Number(c);
  return shape({ code: `jp${c}`, name: fullName(n), shortName: SHORT[n - 1], nameJa: prefs[c].name }, prefs[c].rings);
});
enclaves.push(...cutEnclaves(prefShapes));
let total = write(path.join(out, 'japan-prefs-geo.json'), prefShapes.map((s) => feature(s, 24)));

let muniCount = 0;
for (const c of codes) {
  ctx.window.JAPAN_MUNIS = {};
  load(path.join(src, 'munis', `${c}.js`), ctx);
  const munis = Object.entries(ctx.window.JAPAN_MUNIS).filter(([code]) => code.startsWith(c)).sort(([a], [b]) => a.localeCompare(b));
  if (!munis.length) throw new Error(`${c}: 시정촌이 없습니다`);
  muniCount += munis.length;
  const shapes = munis.map(([code, m]) => shape({ code: `jp${code}`, name: m.name, parent: `jp${c}` }, m.rings));
  enclaves.push(...cutEnclaves(shapes));
  total += write(path.join(out, 'japan-munis', `${c}.json`), shapes.map((s) => feature(s, 16)));
}
console.log(`도도부현 ${prefShapes.length}개 · 시정촌 ${muniCount}개 · ${(total / 1024 / 1024).toFixed(2)}MB`);
if (enclaves.length) console.log(`박힌 조각을 구멍으로 뚫음: ${enclaves.join(', ')}`);
