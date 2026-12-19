/**
 * 일정 나누기 · 합치기 시험: 이름의 「[일정 분리]」 · 「[일정 합체]」로 정해지는 자리(갈래), 고치기 상자에서 갈래를 보일 자리,
 * 공유 사본에 갈래가 남는지. 자료는 지어낸 플랜. 네트워크 · Firebase는 쓰지 않는다.
 *   node scripts/branch-test.mjs
 * TS 원본을 esbuild로 묶어 임시 폴더에서 불러온다(빌드 도구에 이미 들어 있는 esbuild).
 */
import { build } from 'esbuild';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = await build({
  stdin: {
    contents: "export * from './src/components/branches.ts'; export { buildShareCopy } from './src/services/share.ts';",
    resolveDir: root,
    loader: 'ts',
  },
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node',
  logLevel: 'error',
});
const dir = mkdtempSync(join(tmpdir(), 'plans-branch-test-'));
const file = join(dir, 'branch.mjs');
writeFileSync(file, out.outputFiles[0].text);
const B = await import(pathToFileURL(file).href);
rmSync(dir, { recursive: true, force: true });

let pass = 0;
let fail = 0;
const eq = (a, b, name) => {
  if (JSON.stringify(a) === JSON.stringify(b)) pass++;
  else {
    fail++;
    console.log(`실패: ${name} — ${JSON.stringify({ got: a, want: b })}`);
  }
};

const E = (id, date, time, name, branch) => ({ id, date, time, name, ...(branch ? { branch } : {}) });
const plan = [
  E('a', '2027-01-10', '09:00', '공항 집합'),
  E('b', '2027-01-10', '12:00', '[일정 분리] 골프 · 관광'),
  E('c', '2027-01-10', '13:00', '골프장', 'L'),
  E('d', '2027-01-10', '13:30', '신사 관광', 'R'),
  E('e', '2027-01-10', '18:00', '저녁(같이)'),
  E('f', '2027-01-11', '09:00', '골프 2일째', 'L'),
  E('g', '2027-01-11', '15:00', '[일정 합체] 호텔 로비'),
  E('h', '2027-01-11', '19:00', '저녁', 'L'),
];

// 1) 자리
eq(B.branchRoles(plan), ['trunk', 'split', 'L', 'R', 'both', 'L', 'merge', 'trunk'], '분리 ~ 합체 사이만 갈래, 합체 뒤의 갈래 표시는 쓰지 않음');
eq(B.branchRoles(plan.slice(0, 6)), ['trunk', 'split', 'L', 'R', 'both', 'L'], '합체가 없으면 끝까지 나뉨');
eq(
  B.branchRoles([E('a', '2027-01-10', '09:00', '[일정 합체]'), E('b', '2027-01-10', '10:00', '[일정 분리]'), E('c', '2027-01-10', '11:00', '[일정 분리] 또'), E('d', '2027-01-10', '12:00', 'x', 'R')]),
  ['trunk', 'split', 'both', 'R'],
  '나뉘기 전 합체 · 나뉜 동안 또 분리는 보통 일정',
);
eq(B.branchRoles([E('a', '2027-01-10', '', '아무거나', 'L')]), ['trunk'], '나뉜 구간 밖의 갈래 표시는 무시');

// 2) 고치기 상자에서 갈래를 보일지(같은 시각이면 그 일정 뒤에 놓인다고 봄, 자기 자신은 빼고 셈)
eq(B.inSplitAt(plan, '2027-01-10', '11:00'), false, '분리 앞');
eq(B.inSplitAt(plan, '2027-01-10', '12:00'), true, '분리와 같은 시각(뒤에 놓임)');
eq(B.inSplitAt(plan, '2027-01-10', '', null), false, '시각 없는 일정은 그날 맨 앞');
eq(B.inSplitAt(plan, '2027-01-11', '10:00', 'f'), true, '고치는 일정 자신');
eq(B.inSplitAt(plan, '2027-01-11', '15:00'), false, '합체와 같은 시각은 합친 뒤');
eq(B.inSplitAt(plan, '2027-01-12', '09:00'), false, '합체 뒤');
eq(B.inSplitAt(plan, '2027-01-10', '14:00', 'b'), false, '분리 표시 일정 자신을 고칠 때는 그 표시를 세지 않음');

// 3) 공유 사본에도 갈래가 남는다(타임라인을 같은 모양으로)
{
  const copy = B.buildShareCopy({ id: 'p', title: 't', entries: plan }, { from: '2027-01-10', to: '2027-01-11', memo: false, booking: false, seats: false, actual: false });
  eq(copy?.entries?.find((x) => x.id === 'c')?.branch, 'L', '공유 사본에 갈래');
}

console.log(`일정 나누기 · 합치기: 통과 ${pass}, 실패 ${fail}`);
process.exit(fail ? 1 : 0);
