/**
 * 여행 문진표(services/planSurvey.ts) 시험: 동행 단추 · 항목 켜고 끄기 · 파일 왕복. 네트워크 안 씀.
 *   node scripts/survey-test.mjs
 */
import { build } from 'esbuild';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = await build({
  stdin: { contents: "export * from './src/services/planSurvey.ts'; export { basicsOf } from './src/services/planBasics.ts';", resolveDir: root, loader: 'ts' },
  bundle: true, write: false, format: 'esm', platform: 'node', logLevel: 'error', define: { 'import.meta.env': '{}' },
});
const m = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString('base64')}`);

let pass = 0;
const fails = [];
const eq = (got, want, name) => {
  const [a, b] = [JSON.stringify(got), JSON.stringify(want)];
  if (a === b) pass++;
  else fails.push(`${name}\n    나온 값 ${a}\n    바란 값 ${b}`);
};

const items = Object.fromEntries(m.SURVEY_PARTS.map((p) => [p.id, p.items]));
eq(m.SURVEY_WHO.flatMap((w) => ['tour', 'meal', 'stay'].flatMap((k) => (w[k] ?? []).filter((x) => !items[k].includes(x)))), [], '동행에 딸린 항목은 모두 목록에 있음');
const kid = m.toggleWho({}, '어린이');
eq([kid.who, kid.meal], [['어린이'], ['맵지 않은 메뉴', '아이가 먹을 메뉴', '날것 빼기']], '동행을 켜면 딸린 항목도');
const both = m.toggleWho(kid, '맵질이');
eq(both.meal, kid.meal, '이미 있는 항목은 한 번만');
eq(m.toggleWho(both, '어린이').meal, ['맵지 않은 메뉴'], '끄면 남은 동행에 딸린 것은 둠');
eq(m.surveyOf(m.toggleWho(kid, '어린이')), undefined, '켰다 끄면 빈 문진표');
eq(m.toggleWho({ meal: ['가성비'] }, '반려견').meal, ['가성비', '반려견과 갈 수 있는 식당'], '따로 고른 것은 그대로');
eq(m.toggleItem({ meal: ['가성비'] }, 'meal', '가성비').meal, [], '항목 끄기');
eq(m.itemsOf('meal', { meal: ['땅콩 빼기'] }).at(-1), '땅콩 빼기', '목록에 없는 글도 보임');
eq(m.surveyOf({ who: ['a', 'a', 3, ' '], meal: '글', x: ['y'] }), { who: ['a'] }, '모르는 꼴은 거름');
eq([m.surveyOf(null), m.surveyOf([]), m.surveyOf({ who: [] })], [null, null, null].map(() => undefined), '빈 것');
eq([m.basicsOf('', undefined) ?? null, m.basicsOf('글', undefined), m.basicsOf('', { who: ['노인'] })], [null, { text: '글' }, { text: '', survey: { who: ['노인'] } }], '글과 문진표 묶기');

for (const f of fails) console.log(`✗ ${f}`);
console.log(`문진표: 통과 ${pass}, 실패 ${fails.length}`);
process.exit(fails.length ? 1 : 0);
