/**
 * OSM 추출본(.osm.pbf)에서 큰길만 골라 build.mjs가 읽는 꼴(.json.gz)로 쓴다. 다른 도구 없이 Node만으로 읽는다.
 *   node --max-old-space-size=8192 scripts/roads/pbf-ways.mjs <추출본.osm.pbf> <출력.json.gz>
 *   node --max-old-space-size=8192 scripts/roads/pbf-ways.mjs <추출본> <출력> --secondary "33.0,126.0,33.7,127.1;37.4,130.7,37.6,131.0"
 * 출력: {way id: [종류, [[경도, 위도], …]]} — 종류 m 고속 · t 국도 · p 주요 도로 · ml tl pl 그 연결로
 *   --secondary [남,서,북,동;…]: 보조 간선(s · sl)도 넣는다. 범위를 주면 그 안에 걸친 것만.
 *   큰길이 primary 아래로 적힌 곳에 쓴다(제주 · 울릉은 국도가 지방도로 바뀌어 일주도로가 secondary).
 * 두 번 읽는다: ① 큰길 way와 그 노드 id ② 그 노드 좌표만(나라 전체 노드를 메모리에 다 올리지 않으려고)
 * 추출본: Geofabrik(download.geofabrik.de)의 나라별 파일. © OpenStreetMap contributors, ODbL 1.0
 * 읽는 형식: OSM PBF(wiki.openstreetmap.org/wiki/PBF_Format) 중 압축 없음 · zlib 블록, DenseNodes · Node · Way
 */
import fs from 'node:fs';
import zlib from 'node:zlib';

const [src, dst, flag, boxArg] = process.argv.slice(2);
if (!src || !dst || (flag && flag !== '--secondary')) {
  console.error('쓰는 법: node scripts/roads/pbf-ways.mjs <추출본.osm.pbf> <출력.json.gz> [--secondary [남,서,북,동;…]]');
  process.exit(1);
}
const CLS = { motorway: 'm', trunk: 't', primary: 'p', motorway_link: 'ml', trunk_link: 'tl', primary_link: 'pl' };
if (flag === '--secondary') Object.assign(CLS, { secondary: 's', secondary_link: 'sl' });
/** 보조 간선을 둘 범위들([남, 서, 북, 동]). 비면 모든 곳 */
const secBoxes = (boxArg ?? '').split(';').filter(Boolean).map((b) => b.split(',').map(Number));
const keepWay = (c, pts) =>
  c[0] !== 's' || !secBoxes.length || pts.some(([x, y]) => secBoxes.some(([s, w, n, e]) => y >= s && y <= n && x >= w && x <= e));

/* ---------- protobuf 읽기: 64비트 정수도 2^53 아래라 Number로 센다(비트 연산 대신 곱셈) ---------- */
let buf;
let pos = 0;
const varint = () => {
  let r = 0, s = 1, b;
  do { b = buf[pos++]; r += (b & 127) * s; s *= 128; } while (b & 128);
  return r;
};
const zigzag = (n) => (n % 2 ? -(n + 1) / 2 : n / 2);
/** int64(음수는 10바이트 2의 보수) */
const int64 = (n) => (n >= 2 ** 63 ? n - 2 ** 64 : n);
/** [start, end) 안의 필드마다 f(번호, 값, 구간 시작, 구간 끝). 길이 구간 필드는 값 0, 숫자 필드는 구간 -1 */
function each(start, end, f) {
  pos = start;
  while (pos < end) {
    const key = varint();
    const no = Math.floor(key / 8);
    const wt = key % 8;
    if (wt === 0) {
      const v = varint();
      const back = pos;
      f(no, v, -1, -1);
      pos = back;
    } else if (wt === 2) {
      const len = varint();
      const s = pos;
      pos += len;
      const back = pos;
      f(no, 0, s, s + len);
      pos = back;
    } else if (wt === 1) pos += 8;
    else if (wt === 5) pos += 4;
    else throw new Error(`읽지 못하는 protobuf 형식 ${wt}`);
  }
}
const packed = (s, e, f) => {
  pos = s;
  while (pos < e) f(varint());
};

/** 파일의 OSMData 블록을 차례로 풀어 준다(블록마다 읽어 큰 파일도 메모리에 다 올리지 않는다) */
function* blocks(file) {
  const fd = fs.openSync(file, 'r');
  const len4 = Buffer.alloc(4);
  let off = 0;
  try {
    for (;;) {
      if (fs.readSync(fd, len4, 0, 4, off) < 4) break;
      const hl = len4.readUInt32BE(0);
      off += 4;
      const hb = Buffer.alloc(hl);
      fs.readSync(fd, hb, 0, hl, off);
      off += hl;
      let type = '';
      let size = 0;
      buf = hb;
      each(0, hl, (no, v, s, e) => {
        if (no === 1) type = hb.toString('utf8', s, e);
        else if (no === 3) size = v;
      });
      const bb = Buffer.alloc(size);
      fs.readSync(fd, bb, 0, size, off);
      off += size;
      if (type !== 'OSMData') continue;
      let raw = null;
      let z = null;
      buf = bb;
      each(0, size, (no, _v, s, e) => {
        if (no === 1) raw = bb.subarray(s, e);
        else if (no === 3) z = bb.subarray(s, e);
        else if (no >= 4 && no <= 7) throw new Error('zlib가 아닌 압축 블록은 읽지 못합니다');
      });
      yield raw ?? zlib.inflateSync(z);
    }
  } finally {
    fs.closeSync(fd);
  }
}

/** 블록 머리: 글자표 구간, 묶음(PrimitiveGroup) 구간과 그 종류(1 Node · 2 Dense · 3 Way · 4 Relation), 좌표 배율 */
function blockHead(data) {
  buf = data;
  const head = { strings: [], groups: [], gran: 100, latOff: 0, lonOff: 0 };
  each(0, data.length, (no, v, s, e) => {
    if (no === 1) head.strings.push([s, e]);
    else if (no === 2) head.groups.push([s, e]);
    else if (no === 17) head.gran = v;
    else if (no === 19) head.latOff = int64(v);
    else if (no === 20) head.lonOff = int64(v);
  });
  head.groups = head.groups.map(([s, e]) => {
    pos = s;
    return { s, e, kind: s < e ? Math.floor(varint() / 8) : 0 };
  });
  return head;
}

/* ---------- ① 큰길 way ---------- */
const t0 = Date.now();
const ways = [];
const need = new Set();
let nBlocks = 0;
for (const data of blocks(src)) {
  nBlocks++;
  const head = blockHead(data);
  if (!head.groups.some((g) => g.kind === 3)) continue;
  // 글자표에서 「highway」와 큰길 종류 글자의 번호
  const table = [];
  each(head.strings[0][0], head.strings[0][1], (no, _v, s, e) => {
    if (no === 1) table.push(data.toString('utf8', s, e));
  });
  const hw = table.indexOf('highway');
  if (hw < 0) continue;
  const clsAt = new Map();
  table.forEach((t, i) => { if (CLS[t]) clsAt.set(i, CLS[t]); });
  for (const g of head.groups) {
    if (g.kind !== 3) continue;
    each(g.s, g.e, (no, _v, ws, we) => {
      if (no !== 3) return;
      let id = 0, keys = null, vals = null, refs = null;
      each(ws, we, (n2, v2, s2, e2) => {
        if (n2 === 1) id = v2;
        else if (n2 === 2) keys = [s2, e2];
        else if (n2 === 3) vals = [s2, e2];
        else if (n2 === 8) refs = [s2, e2];
      });
      if (!keys || !vals || !refs) return;
      const ks = [];
      const vs = [];
      packed(keys[0], keys[1], (k) => ks.push(k));
      packed(vals[0], vals[1], (v) => vs.push(v));
      const at = ks.indexOf(hw);
      const c = at >= 0 ? clsAt.get(vs[at]) : undefined;
      if (!c) return;
      const ids = [];
      let r = 0;
      packed(refs[0], refs[1], (d) => { r += zigzag(d); ids.push(r); need.add(r); });
      ways.push({ id, c, ids });
    });
  }
}
console.log(`① 블록 ${nBlocks}개, 큰길 ${ways.length}개, 필요한 노드 ${need.size}개 (${((Date.now() - t0) / 1000).toFixed(0)}초)`);

/* ---------- ② 그 노드 좌표 ---------- */
const loc = new Map();
const r7 = (n) => Math.round(n * 1e7) / 1e7;
for (const data of blocks(src)) {
  const head = blockHead(data);
  const { gran, latOff, lonOff } = head;
  const put = (id, lat, lon) => {
    if (need.has(id)) loc.set(id, [r7(1e-9 * (lonOff + gran * lon)), r7(1e-9 * (latOff + gran * lat))]);
  };
  for (const g of head.groups) {
    if (g.kind === 2) {
      each(g.s, g.e, (no, _v, ds, de) => {
        if (no !== 2) return;
        let I = null, LA = null, LO = null;
        each(ds, de, (n2, _v2, s2, e2) => {
          if (n2 === 1) I = [s2, e2];
          else if (n2 === 8) LA = [s2, e2];
          else if (n2 === 9) LO = [s2, e2];
        });
        if (!I || !LA || !LO) return;
        let id = 0, lat = 0, lon = 0;
        let p1 = I[0], p2 = LA[0], p3 = LO[0];
        while (p1 < I[1]) {
          pos = p1; id += zigzag(varint()); p1 = pos;
          pos = p2; lat += zigzag(varint()); p2 = pos;
          pos = p3; lon += zigzag(varint()); p3 = pos;
          put(id, lat, lon);
        }
      });
    } else if (g.kind === 1) {
      each(g.s, g.e, (no, _v, ns, ne) => {
        if (no !== 1) return;
        let id = 0, lat = 0, lon = 0;
        each(ns, ne, (n2, v2) => {
          if (n2 === 1) id = zigzag(v2);
          else if (n2 === 8) lat = zigzag(v2);
          else if (n2 === 9) lon = zigzag(v2);
        });
        put(id, lat, lon);
      });
    }
  }
}
console.log(`② 노드 좌표 ${loc.size}개 (${((Date.now() - t0) / 1000).toFixed(0)}초)`);

/* ---------- 쓰기 ---------- */
const out = {};
let kept = 0;
let lost = 0;
for (const w of ways) {
  const pts = [];
  for (const id of w.ids) {
    const p = loc.get(id);
    if (p) pts.push(p);
    else lost++;
  }
  if (pts.length >= 2 && keepWay(w.c, pts)) {
    out[w.id] = [w.c, pts];
    kept++;
  }
}
fs.writeFileSync(dst, zlib.gzipSync(JSON.stringify(out)));
const count = {};
for (const [c] of Object.values(out)) count[c] = (count[c] ?? 0) + 1;
console.log(`큰길 ${kept}개를 썼습니다 ${JSON.stringify(count)} (좌표 없는 노드 ${lost}개는 뺌, ${(fs.statSync(dst).size / 1e6).toFixed(1)}MB)`);
