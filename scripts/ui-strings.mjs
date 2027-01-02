/**
 * 화면 글(한국어) 모으기: src의 문자열 · 템플릿 · JSX 글에서 한글이 든 것을 뽑는다. 템플릿의 값 자리는 {0} {1} …
 *   node scripts/ui-strings.mjs           영어 묶음(src/i18n/en.json)에 없는 것을 파일별로 보여 줌
 *   node scripts/ui-strings.mjs --json    모두 JSON으로
 */
import ts from 'typescript';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
/** 자료(역 이름)나 아직 옮기지 않은 화면(국내 교통편 찾기 · 문진표), 두 언어를 스스로 적는 글(aiHandoff) */
const SKIP = /i18n|constants[\\/](stations|stationCoords|holidays|regions)|transitRecommend|cityTransit|TransitDetailBlock|subwayNames|subwayLines|firestoreMigrate|japanFare|transitous|sampleTrip|aiHandoff|ProtoSampleButton/;
const KO = /[가-힣]/;

export function uiStrings() {
  const out = new Map();
  const add = (file, text) => {
    const t = text.replace(/\s+/g, ' ').trim();
    if (/font-family|sans-serif|, serif|\\s|^일월화/.test(t)) return;
    if (!KO.test(t) || /^\[일정 (분리|합체)\]$/.test(t)) return; // 이름에 적는 표시라 옮기지 않는다
    if (!out.has(t)) out.set(t, file);
  };
  for (const rel of readdirSync(join(root, 'src'), { recursive: true })) {
    if (!/\.tsx?$/.test(rel) || SKIP.test(rel)) continue;
    const src = ts.createSourceFile(rel, readFileSync(join(root, 'src', rel), 'utf8'), ts.ScriptTarget.Latest, true, rel.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const walk = (n) => {
      if (ts.isCallExpression(n) && /^console\./.test(n.expression.getText(src))) return;
      if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) add(rel, n.text);
      else if (ts.isJsxText(n)) add(rel, n.text);
      else if (ts.isTemplateExpression(n)) add(rel, n.head.text + n.templateSpans.map((s, i) => `{${i}}${s.literal.text}`).join(''));
      ts.forEachChild(n, walk);
    };
    walk(src);
  }
  return out;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? 'x').href) {
  const all = uiStrings();
  if (process.argv.includes('--json')) console.log(JSON.stringify([...all.keys()]));
  else {
    const f = join(root, 'src/i18n/en.json');
    const have = existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : {};
    const miss = [...all].filter(([k]) => !(k in have));
    let last = '';
    for (const [k, file] of miss) {
      if (file !== last) console.log(`\n# ${(last = file)}`);
      console.log(k);
    }
    console.log(`\n모두 ${all.size}, 없는 것 ${miss.length}`);
  }
}
