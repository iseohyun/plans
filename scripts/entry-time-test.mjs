/** 「이 일정 다음에 추가」의 처음 시각(services/entryTime.ts). node scripts/entry-time-test.mjs */
import { build } from 'esbuild';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = await build({ entryPoints: [join(root, 'src/services/entryTime.ts')], bundle: true, write: false, format: 'esm', logLevel: 'error' });
const { timeAfter } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString('base64')}`);
let pass = 0;
const fails = [];
const D = '2027-01-01';
const e = (time, more = {}) => ({ id: time, name: time, date: D, time, ...more });
const eq = (got, date, time, name) => (got.date === date && got.time === time ? pass++ : fails.push(`${name}: ${JSON.stringify(got)}`));
eq(timeAfter(e('10:00')), D, '11:00', '끝 시각이 없으면 한 시간 뒤');
eq(timeAfter(e('10:00', { end: '12:30' })), D, '12:30', '끝 시각');
eq(timeAfter(e('10:00'), e('10:30')), D, '10:15', '다음 일정보다 늦으면 가운데');
eq(timeAfter(e('10:00', { end: '12:00' }), e('12:00')), D, '11:00', '끝 시각이 다음 일정과 같으면 가운데');
eq(timeAfter(e('10:00'), e('10:00')), D, '10:00', '같은 시각');
eq(timeAfter(e('10:00'), { ...e('09:00'), date: '2027-01-02' }), D, '11:00', '다음 날 일정은 보지 않음');
eq(timeAfter(e('23:30')), D, '23:59', '자정을 넘기지 않음');
eq(timeAfter(e('22:00', { end: '01:00' })), D, '23:00', '자정을 넘는 끝 시각');
eq(timeAfter(e(undefined)), D, '', '종일 일정');
eq(timeAfter(e('23:00', { transport: { kind: 'plane', arriveDate: '2027-01-02', arriveTime: '05:10' } })), '2027-01-02', '05:10', '교통편은 도착한 때');
for (const f of fails) console.log(`실패: ${f}`);
console.log(`다음에 추가할 시각: 통과 ${pass}, 실패 ${fails.length}`);
process.exit(fails.length ? 1 : 0);
