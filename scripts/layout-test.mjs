/**
 * 배치 폭 기준 시험(WebApp Common GUI 「한눈에 보기」 「폭 기준은 한 곳에」).
 * CSS는 변수를 미디어 · 컨테이너 조건에 쓸 수 없어 숫자를 그대로 적는다. 그 숫자가 src/constants/breakpoints.ts의 BP와 맞는지 본다.
 * - 창 폭 @media (max-width: N) · (min-width: N) → BP.phone · BP.full(세 칸 축) 중 하나
 * - 상자 폭 @container content (width < N) → BP.homeSide, 이름 없는 @container는 쓰지 않는다
 * - 본문 상자(.content)가 컨테이너 content인지
 * - 스크립트가 matchMedia에 숫자를 다시 적지 않았는지(BP를 읽는다)
 *   node scripts/layout-test.mjs
 */
import { build } from 'esbuild';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = await build({
  stdin: { contents: "export * from './src/constants/breakpoints.ts';", resolveDir: root, loader: 'ts' },
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node',
  logLevel: 'error',
});
const dir = mkdtempSync(join(tmpdir(), 'plans-layout-test-'));
const file = join(dir, 'breakpoints.mjs');
writeFileSync(file, out.outputFiles[0].text);
const { BP } = await import(pathToFileURL(file).href);
rmSync(dir, { recursive: true, force: true });

let pass = 0;
let fail = 0;
const ok = (cond, name, detail) => {
  if (cond) pass++;
  else {
    fail++;
    console.log(`실패: ${name}${detail ? ` — ${detail}` : ''}`);
  }
};

/** src 아래 파일(확장자로 거름) */
function walk(d, exts, acc = []) {
  for (const ent of readdirSync(d, { withFileTypes: true })) {
    const p = join(d, ent.name);
    if (ent.isDirectory()) walk(p, exts, acc);
    else if (exts.some((x) => ent.name.endsWith(x))) acc.push(p);
  }
  return acc;
}
const rel = (p) => relative(root, p).replaceAll('\\', '/');
const lineOf = (text, index) => text.slice(0, index).split('\n').length;

// 세 칸 축의 경계: 모바일 ≤ BP.phone · 반쪽 · 전체 ≥ BP.full(반쪽 쪽에서 적는 601 · 1279도 같은 경계)
const windowWidths = new Set([BP.phone, BP.phone + 1, BP.full - 1, BP.full]);
// WebApp Common GUI 공유 파일은 원본 그대로라 이 앱의 BP로 보지 않는다
const SHARED = new Set(['tokens.css', 'shell.css', 'theme-icon.css', 'map.css']);
const boxWidths = new Set([BP.homeSide]);
let mediaCount = 0;
let containerCount = 0;

for (const f of walk(join(root, 'src'), ['.css']).filter((p) => !SHARED.has(p.split(/[\\/]/).pop()))) {
  const css = readFileSync(f, 'utf8');
  for (const m of css.matchAll(/@media[^{]*?\((?:max|min)-width:\s*(\d+)px\)/g)) {
    mediaCount++;
    const n = Number(m[1]);
    ok(windowWidths.has(n), `창 폭 기준 ${rel(f)}:${lineOf(css, m.index)}`, `${n}px는 세 칸 축 경계(BP.phone ${BP.phone} · BP.full ${BP.full})가 아님`);
  }
  for (const m of css.matchAll(/@container\b([^{]*)\{/g)) {
    containerCount++;
    const cond = m[1].trim();
    const named = /^content\s*\(\s*width\s*<\s*(\d+)px\s*\)$/.exec(cond);
    ok(!!named, `상자 폭 조건 ${rel(f)}:${lineOf(css, m.index)}`, `「${cond}」는 「content (width < Npx)」 꼴이 아님`);
    if (named) {
      const n = Number(named[1]);
      ok(boxWidths.has(n), `상자 폭 기준 ${rel(f)}:${lineOf(css, m.index)}`, `${n}px는 BP.homeSide(${BP.homeSide})가 아님`);
    }
  }
}
ok(mediaCount > 0, '창 폭 @media를 찾음');
ok(containerCount > 0, '상자 폭 @container를 찾음');

const appCss = readFileSync(join(root, 'src/App.module.css'), 'utf8');
ok(/\.content\s*\{[^}]*container:\s*content\s*\/\s*inline-size/.test(appCss), '본문 상자(.content)가 컨테이너 content');

for (const f of walk(join(root, 'src'), ['.ts', '.tsx'])) {
  const src = readFileSync(f, 'utf8');
  for (const m of src.matchAll(/matchMedia\(\s*['"`][^'"`]*?\d+px/g)) {
    ok(false, `matchMedia에 숫자 ${rel(f)}:${lineOf(src, m.index)}`, 'BP 값을 읽어 쓴다');
  }
}

console.log(`배치 폭 기준: 통과 ${pass}, 실패 ${fail}`);
if (fail) process.exit(1);
