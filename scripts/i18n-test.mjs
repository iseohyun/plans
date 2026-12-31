/** 화면 언어 시험: 옮기는 규칙(src/i18n/translate.ts)과 빠진 글 */
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const js = ts.transpileModule(readFileSync(join(root, 'src/i18n/translate.ts'), 'utf8'), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const { compile } = await import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`);
const words = JSON.parse(readFileSync(join(root, 'src/i18n/en.json'), 'utf8'));
let ok = 0;
const fails = [];
const eq = (a, b, name) => (JSON.stringify(a) === JSON.stringify(b) ? ok++ : fails.push(`${name}\n  받음 ${JSON.stringify(a)}\n  기대 ${JSON.stringify(b)}`));

const t = compile({ 저장: 'Save', '일정 {0}개': '{0} entries', '{0}개': '{0}', '{0} 삭제': 'Delete {0}', '{0}월 보기': 'See {0|month}', 서울: 'Seoul', 종로구: 'Jongno', 점심: 'Lunch' });
eq(t('  저장\n'), '  Save\n', '앞뒤 빈칸은 그대로');
eq(t('Save'), 'Save', '한글이 없으면 그대로');
eq(t('일정 3개'), '3 entries', '글자가 많이 맞는 틀부터');
eq(t('점심 삭제'), 'Delete Lunch', '자리에 든 글도 옮김');
eq(t('10월 보기'), 'See Oct', '달 이름');
eq([t('서울·종로구'), t('서울 종로구'), t('저장 · 서울')], ['Seoul·Jongno', 'Seoul Jongno', 'Save · Seoul'], '이어 붙인 글');
eq([t('2027년 1월 7일'), t('1시간 20분'), t('01/07(목)')], ['Jan 7, 2027', '1 h 20 min', '01/07(Thu)'], '날짜와 시간');
eq(t('모르는 글'), '모르는 글', '없는 글은 한국어 그대로');

const slots = (s) => [...new Set([...s.matchAll(/\{(\d)/g)].map((m) => m[1]))].sort().join();
eq(Object.entries(words).filter(([k, v]) => slots(v).split(',').some((n) => n && !slots(k).includes(n))).map(([k]) => k), [], '원문에 없는 자리를 쓰지 않음');
eq(Object.entries(words).filter(([, v]) => /[가-힣]/.test(v.replace(/\[일정 (분리|합체)\]/g, ''))).map(([k]) => k), [], '옮긴 글에 한글이 없음(되돌이 방지)');
const last = execFileSync(process.execPath, [join(root, 'scripts/ui-strings.mjs')], { encoding: 'utf8' }).trim().split('\n').pop();
eq(last.replace(/^.*없는 것 /, ''), '0', '빠진 글이 없음(node scripts/ui-strings.mjs로 찾기)');

for (const f of fails) console.log(`실패: ${f}`);
console.log(`화면 언어: 통과 ${ok}, 실패 ${fails.length}`);
process.exit(fails.length ? 1 : 0);
