/**
 * 다른 곳 일정 가져오기 시험: 칸 맞춤(feedMap.ts) · 합치기(feedMerge.ts)와 일정 · 교통편 · 숙박 상자의 저장 다듬기.
 * 자료는 scripts/feed-cases.json(지어낸 플랜). 네트워크 · Firebase는 쓰지 않는다.
 *   node scripts/feed-test.mjs
 * TS 원본을 esbuild로 묶어 임시 폴더에서 불러온다(빌드 도구에 이미 들어 있는 esbuild).
 */
import { build } from 'esbuild';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = await build({
  stdin: {
    contents: [
      "export * from './src/services/feedMap.ts';",
      "export * from './src/services/feedMerge.ts';",
      "export { draftFrom, entryInputFrom } from './src/components/EntryForm.tsx';",
      "export { transportDraftFrom, transportInputFrom } from './src/components/TransportForm.tsx';",
      "export { stayDraftFrom, stayInputFrom } from './src/components/StayForm.tsx';",
    ].join('\n'),
    resolveDir: root,
    loader: 'ts',
  },
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node',
  jsx: 'automatic',
  logLevel: 'error',
  // 상자 파일의 CSS 모듈은 그리지 않으므로 빈 객체로
  plugins: [
    {
      name: 'css-stub',
      setup(b) {
        b.onResolve({ filter: /\.css$/ }, (a) => ({ path: a.path, namespace: 'css-stub' }));
        b.onLoad({ filter: /.*/, namespace: 'css-stub' }, () => ({ contents: 'export default {};', loader: 'js' }));
      },
    },
  ],
});
const dir = mkdtempSync(join(tmpdir(), 'plans-feed-test-'));
const file = join(dir, 'bundle.mjs');
writeFileSync(file, out.outputFiles[0].text);
const M = await import(pathToFileURL(file).href);
rmSync(dir, { recursive: true, force: true });

// 다른 자료로 돌리려면: node scripts/feed-test.mjs <자료.json>
const data = JSON.parse(readFileSync(process.argv[2] ?? join(root, 'scripts', 'feed-cases.json'), 'utf8'));
const clone = (v) => JSON.parse(JSON.stringify(v));

/** 판 만들기: from 판에 ops를 적용 */
const feeds = {};
function feedOf(name) {
  if (feeds[name]) return clone(feeds[name]);
  const def = data.feeds[name];
  if (!def.from) return (feeds[name] = clone(def)), clone(def);
  const f = feedOf(def.from);
  f.version = def.version;
  const it = f.itinerary;
  for (const op of def.ops) {
    if (op.item != null && op.remove) it.items = it.items.filter((x) => x.id !== op.item);
    else if (op.item != null) Object.assign(it.items.find((x) => x.id === op.item), op.set);
    else if (op.add) it.items = [...it.items.filter((x) => x.id !== op.add.id), clone(op.add)].sort((a, b) => a.d - b.d || (a.s ?? '').localeCompare(b.s ?? ''));
    else if (op.place) Object.assign(it.places[op.place], op.set);
    else if (op.day != null) Object.assign(it.days.find((x) => x.d === op.day), op.set);
    else if (op.flight != null) Object.assign(it.flights[op.flight], op.set);
    else throw new Error(`모르는 판 바꾸기: ${JSON.stringify(op)}`);
  }
  feeds[name] = f;
  return clone(f);
}

/** 지어낸 지역 판정: 한반도 근처면 국내(인천), 아니면 국외 */
const regionOf = (lat, lng) => (lat > 33 && lat < 39 && lng > 124 && lng < 132 ? { scope: 'domestic', regionCode: '23' } : { scope: 'overseas' });
let seq = 0;
const newId = () => `t${++seq}`;
const KEEP = ['move', 'moveAfter', 'meal', 'end', 'memo', 'src'];

/** 상자에서 열어 그대로(또는 set만 바꿔) 저장한 모양: 앱의 saveEntry · saveStay와 같게 */
function saveViaForm(x, set = {}, kind = 'entry') {
  if (kind === 'stay') {
    const d = M.stayDraftFrom(x);
    Object.assign(d, set);
    const input = M.stayInputFrom(d);
    return { ...input, id: x.id, ...(x.src ? { src: x.src } : {}) };
  }
  let input;
  if (x.transport) {
    const d = M.transportDraftFrom(x);
    Object.assign(d, set);
    input = M.transportInputFrom(d);
  } else {
    const d = M.draftFrom(x);
    Object.assign(d, set);
    input = M.entryInputFrom(d, d.region ?? null);
  }
  const keep = {};
  for (const k of KEEP) if (!(k in input) && x[k] !== undefined) keep[k] = x[k];
  const saved = { ...keep, ...input, id: x.id };
  for (const k of Object.keys(saved)) if (saved[k] === undefined) delete saved[k];
  return saved;
}

let pass = 0;
let fail = 0;
const ok = (cond, msg) => {
  if (cond) pass++;
  else {
    fail++;
    console.log(`  ✗ ${msg}`);
  }
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

for (const c of data.cases) {
  console.log(`● ${c.name}`);
  let st = { entries: [], stays: [], source: null };
  let last = null;
  const find = (id) => (id.startsWith('h:') ? st.stays : st.entries).find((x) => x.src?.id === id);
  for (const [n, step] of c.steps.entries()) {
    const at = `${n + 1}단계`;
    if (step.feed) {
      const feed = feedOf(step.feed);
      const mapped = M.mapFeed(feed);
      last = M.mergeFeed({ ...st, feed, mapped, regionOf, newId, now: '2026-12-18T00:00:00.000Z' });
      last.warnings = mapped.warnings;
      st = { entries: last.entries, stays: last.stays, source: last.source };
    }
    for (const op of step.user ?? []) {
      if (op.edit || op.editTransport) {
        const id = op.edit ?? op.editTransport;
        const isStay = id.startsWith('h:');
        const list = isStay ? st.stays : st.entries;
        const i = list.findIndex((x) => x.src?.id === id);
        if (i < 0) throw new Error(`${at}: 고칠 것 없음 ${id}`);
        list[i] = saveViaForm(list[i], op.set, isStay ? 'stay' : 'entry');
      } else if (op.delete) {
        st.entries = st.entries.filter((x) => x.src?.id !== op.delete);
        st.stays = st.stays.filter((x) => x.src?.id !== op.delete);
      } else if (op.addOwn) {
        st.entries.push({ ...op.addOwn, id: newId() });
      } else if (op.decide) {
        const isStay = op.decide.startsWith('h:');
        const list = isStay ? st.stays : st.entries;
        const i = list.findIndex((x) => x.src?.id === op.decide);
        if (i < 0) throw new Error(`${at}: 고를 것 없음 ${op.decide}`);
        const next = isStay ? M.decideStay(list[i], op.choice) : M.decideEntry(list[i], op.choice, regionOf);
        if (next) list[i] = next;
        else list.splice(i, 1);
      } else throw new Error(`모르는 사람 일: ${JSON.stringify(op)}`);
    }
    if (step.roundTrip) {
      // 가져온 일정을 상자에서 열어 손대지 않고 저장해도 「내가 고침」이 되지 않아야 한다
      for (const e of st.entries.filter((x) => x.src)) {
        const saved = saveViaForm(e);
        ok(M.entryHash(saved) === e.src.h, `${at} 상자 왕복 · 일정 ${e.src.id} 「${e.name}」: 지문이 바뀜 ${JSON.stringify(saved)}`);
      }
      for (const s of st.stays.filter((x) => x.src)) {
        const saved = saveViaForm(s, {}, 'stay');
        ok(M.stayHash(saved) === s.src.h, `${at} 상자 왕복 · 숙박 ${s.src.id}: 지문이 바뀜`);
      }
    }
    const ex = step.expect;
    if (!ex) continue;
    if (ex.counts) ok(same(last.counts, ex.counts), `${at} 수: ${JSON.stringify(last.counts)} ≠ ${JSON.stringify(ex.counts)}`);
    if (ex.entries != null) ok(st.entries.length === ex.entries, `${at} 일정 수 ${st.entries.length} ≠ ${ex.entries}`);
    if (ex.stays != null) ok(st.stays.length === ex.stays, `${at} 숙박 수 ${st.stays.length} ≠ ${ex.stays}`);
    if (ex.warnings != null) ok(last.warnings.length === ex.warnings, `${at} 알림 수 ${last.warnings.length} ≠ ${ex.warnings}`);
    for (const p of ex.lines ?? []) ok(last.lines.some((l) => l.startsWith(p)), `${at} 기록에 「${p}」 줄 없음: ${JSON.stringify(last.lines)}`);
    if (ex.noLines) ok(last.lines.length === 0, `${at} 기록이 비어야 함: ${JSON.stringify(last.lines)}`);
    for (const k of ex.check ?? []) {
      const label = `${at} ${k.src ? `출처 ${k.src}` : `「${k.name}」`}`;
      const x = k.src ? find(k.src) : st.entries.find((e) => e.name === k.name);
      if (k.absent) {
        ok(!x, `${label}: 없어야 함`);
        continue;
      }
      if (!x) {
        ok(false, `${label}: 찾지 못함`);
        continue;
      }
      for (const [f, v] of Object.entries(k.has ?? {})) ok(same(x[f], v), `${label}.${f} = ${JSON.stringify(x[f])} ≠ ${JSON.stringify(v)}`);
      for (const [f, v] of Object.entries(k.transport ?? {})) ok(same(x.transport?.[f], v), `${label}.transport.${f} = ${JSON.stringify(x.transport?.[f])} ≠ ${JSON.stringify(v)}`);
      for (const f of k.lacks ?? []) ok(x[f] === undefined, `${label}.${f}는 없어야 함: ${JSON.stringify(x[f])}`);
      if (k.pend != null) ok(!!x.src?.pend === k.pend, `${label}: 고르기 ${!!x.src?.pend} ≠ ${k.pend}`);
      if (k.gone != null) ok(!!x.src?.gone === k.gone, `${label}: 빠짐 ${!!x.src?.gone} ≠ ${k.gone}`);
      if (k.noSrc) ok(!x.src, `${label}: 출처 표시가 없어야 함`);
    }
  }
}

console.log(`\n통과 ${pass} · 실패 ${fail}`);
process.exit(fail ? 1 : 0);
