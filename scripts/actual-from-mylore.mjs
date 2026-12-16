#!/usr/bin/env node
/**
 * myLore의 위치 기록으로 plans의 「실제 동선」 파일(JSON)을 만든다.
 * 만든 파일은 plans 플랜 화면(편집 모드)의 「실제 동선 넣기」로 올린다. 계획 일정은 바꾸지 않는다.
 *
 *   node scripts/actual-from-mylore.mjs <myLore DB 파일> <첫날 YYYY-MM-DD> <끝날 YYYY-MM-DD> [내보낼 파일]
 *
 * - DB는 읽기 전용으로 연다(myLore가 켜져 있어도 된다). Node 22.5 이상(node:sqlite).
 * - 머문 곳: 정확도 100m 안의 기록을 시간 차례로 보며, 모인 자리 가운데에서 150m 안에 10분 넘게 있은 곳
 *   (myLore 동선 요약과 같은 기준). 이름은 myLore 거점(별명 → 업체명), 없으면 「?」.
 * - 집(myLore 거점 「집」)에서 1km 안은 좌표를 담지 않는다: 경로 점은 빼고, 머문 곳은 이름 「집」만.
 * - 경로는 하루 단위로 줄여(더글러스-포커, 40m) 플랜 문서 크기 안에 들게 한다.
 * - 이 저장소는 공개이므로 파일 경로 · 좌표를 여기에 적지 않는다. 내보낸 파일도 커밋하지 않는다.
 */
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';

const [dbPath, from, to, outArg] = process.argv.slice(2);
if (!dbPath || !/^\d{4}-\d{2}-\d{2}$/.test(from ?? '') || !/^\d{4}-\d{2}-\d{2}$/.test(to ?? '')) {
  console.error('쓰는 법: node scripts/actual-from-mylore.mjs <myLore DB 파일> <첫날 YYYY-MM-DD> <끝날 YYYY-MM-DD> [내보낼 파일]');
  process.exit(1);
}
const out = outArg ?? `actual-${from}_${to}.json`;

const STAY_RADIUS_M = 150;
const STAY_MIN_MS = 10 * 60_000;
const MAX_ACCURACY_M = 100;
const HOME_HIDE_M = 1000;
const SIMPLIFY_M = 40;

const db = new DatabaseSync(dbPath, { readOnly: true });
const rows = db
  .prepare(
    `SELECT log_date AS date, log_time AS time, timestamp_ms AS ts, latitude AS lat, longitude AS lng, accuracy_m AS acc
       FROM lifelog_location_logs
      WHERE log_date BETWEEN ? AND ? AND NOT (latitude = 0 AND longitude = 0)
      ORDER BY timestamp_ms`,
  )
  .all(from, to);
const places = db.prepare('SELECT name, alias, latitude AS lat, longitude AS lng, radius_m AS r FROM lifelog_saved_places').all();
db.close();

function dist(a, b) {
  const R = 6371000;
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

const home = places.find((p) => p.name.trim() === '집' || p.alias.trim() === '집');
const nearHome = (p) => !!home && dist(p, home) < HOME_HIDE_M;
const placeName = (c) => {
  let best = null;
  for (const p of places) {
    const d = dist(c, p);
    if (d <= (p.r || STAY_RADIUS_M) && (!best || d < best.d)) best = { d, name: p.alias.trim() || p.name.trim() };
  }
  return best?.name ?? '?';
};

// 정확도를 모르는 0은 쓰고, 나쁜 기록은 뺀다
const good = rows.filter((r) => r.acc <= MAX_ACCURACY_M);

/** 머문 곳: 모인 자리의 가운데에서 반경 안이면 이어 붙이고, 혼자 튄 기록 하나는 건너뛴다 */
const visits = [];
let cl = null;
const close = () => {
  if (cl && cl.last.ts - cl.first.ts >= STAY_MIN_MS) visits.push(cl);
};
for (let i = 0; i < good.length; i++) {
  const p = good[i];
  if (cl) {
    const center = { lat: cl.sumLat / cl.n, lng: cl.sumLng / cl.n };
    if (dist(center, p) <= STAY_RADIUS_M) {
      cl.sumLat += p.lat; cl.sumLng += p.lng; cl.n += 1; cl.last = p;
      continue;
    }
    const next = good[i + 1];
    if (next && dist(center, next) <= STAY_RADIUS_M) continue; // 튄 기록 하나
    close();
  }
  cl = { sumLat: p.lat, sumLng: p.lng, n: 1, first: p, last: p };
}
close();

// 한자리에서 잠깐 끊긴 머묾(150m 안, 20분 안에 다시 시작)은 하나로 합친다
const MERGE_GAP_MS = 20 * 60_000;
const merged = [];
for (const v of visits) {
  const prev = merged[merged.length - 1];
  if (prev && v.first.ts - prev.last.ts <= MERGE_GAP_MS
    && dist({ lat: prev.sumLat / prev.n, lng: prev.sumLng / prev.n }, { lat: v.sumLat / v.n, lng: v.sumLng / v.n }) <= STAY_RADIUS_M) {
    prev.sumLat += v.sumLat; prev.sumLng += v.sumLng; prev.n += v.n; prev.last = v.last;
  } else merged.push({ ...v });
}
visits.splice(0, visits.length, ...merged);

const hm = (t) => t.slice(0, 5);
const visitOut = visits.map((v) => {
  const c = { lat: v.sumLat / v.n, lng: v.sumLng / v.n };
  const base = {
    date: v.first.date,
    start: hm(v.first.time),
    ...(v.last.date !== v.first.date ? { endDate: v.last.date } : {}),
    end: hm(v.last.time),
    min: Math.round((v.last.ts - v.first.ts) / 60_000),
  };
  if (nearHome(c)) return { ...base, name: '집' };
  return { ...base, name: placeName(c), lat: +c.lat.toFixed(5), lng: +c.lng.toFixed(5) };
});

/** 더글러스-포커: 선에서 tol(m)보다 덜 벗어난 점을 뺀다 */
function simplify(pts, tol) {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  const off = (p, a, b) => {
    // 짧은 거리라 위경도를 평면(m)으로 본다
    const k = 111320;
    const kx = k * Math.cos((a.lat * Math.PI) / 180);
    const ax = 0, ay = 0;
    const bx = (b.lng - a.lng) * kx, by = (b.lat - a.lat) * k;
    const px = (p.lng - a.lng) * kx, py = (p.lat - a.lat) * k;
    const len = Math.hypot(bx - ax, by - ay);
    if (!len) return Math.hypot(px, py);
    return Math.abs(bx * py - by * px) / len;
  };
  while (stack.length) {
    const [s, e] = stack.pop();
    let md = 0, mi = -1;
    for (let i = s + 1; i < e; i++) {
      const d = off(pts[i], pts[s], pts[e]);
      if (d > md) { md = d; mi = i; }
    }
    if (md > tol && mi > 0) { keep[mi] = 1; stack.push([s, mi], [mi, e]); }
  }
  return pts.filter((_, i) => keep[i]);
}

const days = [];
for (let d = new Date(`${from}T00:00:00Z`); d <= new Date(`${to}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 1)) {
  const date = d.toISOString().slice(0, 10);
  const all = rows.filter((r) => r.date === date);
  let maxGap = 0;
  for (let i = 1; i < all.length; i++) maxGap = Math.max(maxGap, all[i].ts - all[i - 1].ts);
  const pts = simplify(good.filter((r) => r.date === date && !nearHome(r)), SIMPLIFY_M);
  days.push({
    date,
    records: all.length,
    ...(all.length ? { first: hm(all[0].time), last: hm(all[all.length - 1].time), maxGapMin: Math.round(maxGap / 60_000) } : {}),
    // 「위도,경도,시각」을 ;로 이은 글(Firestore는 배열 안 배열을 받지 않는다)
    track: pts.map((p) => `${p.lat.toFixed(5)},${p.lng.toFixed(5)},${hm(p.time)}`).join(';'),
  });
}

const result = { kind: 'plans-actual', version: 1, source: 'myLore', from, to, createdAt: new Date().toISOString(), days, visits: visitOut };
fs.writeFileSync(out, JSON.stringify(result));
const size = fs.statSync(out).size;
console.log(`기록 ${rows.length}건 → 머문 곳 ${visitOut.length}곳, 경로 점 ${days.reduce((a, x) => a + (x.track ? x.track.split(';').length : 0), 0)}개, ${Math.round(size / 1024)}KB → ${out}`);
for (const x of days) console.log(`  ${x.date}: 기록 ${x.records}건${x.records ? ` (${x.first}~${x.last}, 가장 긴 빈 시간 ${x.maxGapMin}분)` : ''}`);
