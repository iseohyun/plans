/**
 * 「AI에게 건네기」 글(aiHandoff.ts)과 llms.txt 시험. 네트워크 안 씀.
 *   node scripts/handoff-test.mjs
 */
import { build } from 'esbuild';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = await build({
  entryPoints: [join(root, 'src/services/aiHandoff.ts')], bundle: true, write: false, format: 'esm', platform: 'node', logLevel: 'error', define: { 'import.meta.env': '{}' },
  // Drive · 로그인은 쓰지 않는다
  plugins: [{ name: 'no-firebase', setup(b) { b.onLoad({ filter: /[\\/]firebase\.ts$/ }, () => ({ contents: 'export const getDriveAccessToken = () => null, setDriveAccessToken = () => {}, connectGoogleDrive = async () => null;', loader: 'js' })); } }],
});
const tmp = mkdtempSync(join(tmpdir(), 'plans-handoff-test-'));
writeFileSync(join(tmp, 'mod.mjs'), out.outputFiles[0].text);
let m;
try { m = await import(pathToFileURL(join(tmp, 'mod.mjs')).href); } finally { rmSync(tmp, { recursive: true, force: true }); }

let pass = 0;
const fails = [];
const ok = (v, name) => (v ? pass++ : fails.push(name));
const plan = (...entries) => ({ id: 'plan-1', title: '해돋이', entries });
const kr = { id: 'a', date: '2027-01-01', name: '비밀 장소', scope: 'domestic', regionCode: '21', transport: { ticketNo: 'T-999' } };
const jp = { id: 'b', date: '2027-01-02', name: 'b', scope: 'overseas', regionCode: 'jp40' };
const row = { remoteFileId: 'FILE1', dirty: false };

const a = m.buildHandoff(plan(kr), row, [], 'ko');
ok(a.file === 'drive' && a.text.includes('https://drive.google.com/file/d/FILE1/view') && a.text.includes('iseohyun-data/plans/plan-1.plan.json'), '플랜 파일 주소와 이름');
ok(a.text.includes('https://plans.iseohyun.com/#plan/plan-1/survey'), '문진표를 바로 여는 주소');
ok(a.text.includes('/guides/common.md') && a.text.includes('/guides/domestic.md') && !a.text.includes('/guides/japan.md'), '국내 플랜: 공통 · 국내편');
ok(!a.text.includes('비밀 장소') && !a.text.includes('T-999'), '플랜 내용은 넣지 않음');
const b = m.buildHandoff(plan(jp), row, [], 'ko').text;
ok(b.includes('/guides/japan.md') && !b.includes('/guides/domestic.md'), '일본 플랜: 공통 · 일본편');
const c = m.buildHandoff(plan(), row, [], 'ko').text;
ok(c.includes('/guides/japan.md') && c.includes('/guides/domestic.md'), '빈 플랜: 모두');
ok(m.buildHandoff(plan(kr), { ...row, dirty: true }, [], 'ko').file === 'pending', '올리지 못한 변경');
for (const r of [null, { dirty: true }]) {
  const d = m.buildHandoff(plan(kr), r, [], 'ko');
  ok(d.file === 'none' && !d.text.includes('drive.google.com'), 'Drive에 없으면 링크 대신 파일을 달라고');
}
const mine = [{ id: 'common', title: '공통', body: '', file: { id: 'G1', rev: 2 } }, { id: 'guide-x', title: '대만편', body: '', file: { id: 'G2', rev: 1 } }];
const e = m.buildHandoff(plan(kr), row, mine, 'ko').text;
ok(e.includes('/d/G1/view') && !e.includes('/guides/common.md') && e.includes('대만편: https://drive.google.com/file/d/G2/view'), '내가 고친 가이드가 먼저');
ok(m.buildHandoff(plan(kr), row, [], 'en').text.startsWith('Please help me edit'), '영어 화면은 영어로');

const llms = readFileSync(join(root, 'public/llms.txt'), 'utf8');
const links = [...llms.matchAll(/https:\/\/plans\.iseohyun\.com\/(guides\/[a-z]+\.md)/g)].map((x) => x[1]);
ok(links.length === 3 && links.every((f) => existsSync(join(root, 'public', f))), 'llms.txt의 가이드 주소가 모두 있음');
ok(/<noscript>[^]*\/llms\.txt[^]*<\/noscript>/.test(readFileSync(join(root, 'index.html'), 'utf8')), '첫 HTML의 noscript에 안내 주소');
for (const f of fails) console.log(`실패: ${f}`);
console.log(`AI에게 건네기: 통과 ${pass}, 실패 ${fails.length}`);
process.exit(fails.length ? 1 : 0);
