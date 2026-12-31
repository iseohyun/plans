/**
 * 안드로이드 앱과 주고받기(services/native.ts · appLogin.ts · rideTrack.ts) 시험: 가짜 앱을 붙여 본다. 네트워크 안 씀.
 *   node scripts/native-test.mjs
 */
import { build } from 'esbuild';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = await build({
  stdin: { contents: "export * from './src/components/rideTrack.ts'; export * from './src/services/appLogin.ts';", resolveDir: root, loader: 'ts' },
  bundle: true, write: false, format: 'esm', platform: 'node', logLevel: 'error', define: { 'import.meta.env': '{}' },
});

const got = [];
let answer = () => null;
const port = {
  onmessage: null,
  postMessage(text) {
    const m = JSON.parse(text);
    got.push(m);
    queueMicrotask(() => {
      let r;
      try {
        r = { id: m.id, ok: answer(m) };
      } catch (e) {
        r = { id: m.id, error: e.message };
      }
      port.onmessage({ data: JSON.stringify(r) });
    });
  },
};
const send = (ev, data = null) => port.onmessage({ data: JSON.stringify({ ev, data }) });
const mem = new Map();
Object.assign(globalThis, {
  PlansNative: port,
  window: globalThis,
  addEventListener() {},
  removeEventListener() {},
  document: { addEventListener() {}, removeEventListener() {}, visibilityState: 'hidden' },
  localStorage: { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) },
});
const m = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString('base64')}`);

let pass = 0;
const fails = [];
const eq = (a, b, name) => {
  const [x, y] = [JSON.stringify(a), JSON.stringify(b)];
  if (x === y) pass++;
  else fails.push(`${name}\n    나온 값 ${x}\n    바란 값 ${y}`);
};
const settle = () => new Promise((r) => setTimeout(r, 5));
const cmds = () => got.splice(0).map((x) => x.cmd + (x.on === undefined ? '' : `:${x.on}`));

const pt = (n) => ({ lat: 35 + n / 111.195, lng: 129 });
const stops = [0, 1, 2, 3].map((n) => ({ name: `역${n}`, ...pt(n) }));
const parts = [{ idx: 0, step: { kind: 'subway', transport: '가선', destName: '역3' }, pts: stops, stopMarkers: stops, stopProgressFracs: [0, 1 / 3, 2 / 3, 1], weightMin: 6, label: '가선 · 6분' }];

answer = () => ({ notify: true });
m.startTrack('k', parts);
await settle();
eq([cmds(), m.getTrack().on, m.getTrack().muted], [['ride:true'], true, false], '켜면 앱에 추적을 맡김');
send('fix', { ...pt(0.5), accuracy: 20 });
eq(got.splice(0).map((x) => [x.cmd, x.text]), [['rideText', '가선 · 6분 → 역3']], '지금 구간을 앱 알림에 적음');
send('fix', { ...pt(0.6), accuracy: 20 });
eq(cmds(), [], '글이 그대로면 다시 보내지 않음');
send('fix', { ...pt(2.1), accuracy: 20 });
eq(got.splice(0).map((x) => [x.cmd, x.title]), [['alert', '곧 내리세요 · 역3']], '알림을 앱이 띄움');
send('tick');
eq(m.getTrack().on, true, '시각만 와도 이어 감');
send('fix', { ...pt(3), accuracy: 20 });
eq([cmds().sort(), m.getTrack().on, m.getTrack().st.done], [['alert', 'ride:false'], false, true], '도착하면 알리고 끔');
m.startTrack('k', parts);
await settle();
cmds();
send('rideEnd');
eq(m.getTrack(), null, '앱 알림에서 끄면 화면도 꺼짐');
answer = () => { throw new Error('위치 권한이 막혀 있습니다'); };
m.startTrack('k', parts);
await settle();
eq(m.getTrack(), null, '권한이 없으면 켜지지 않음');

got.length = 0;
answer = (x) => ({ nonce: x.nonce, id: 'i', access: 'a' });
eq((await m.askAppLogin())?.id, 'i', '로그인 결과를 받음');
eq(m.appLoginNonce(`?applogin=${got[0].nonce}`), got[0].nonce, '보낸 표를 로그인 화면이 알아봄');
answer = () => ({ nonce: 'f'.repeat(32), id: 'i', access: 'a' });
eq(await m.askAppLogin(), null, '다른 표로 온 결과는 버림');
answer = () => null;
eq(await m.askAppLogin(), null, '로그인하지 않고 돌아옴');
eq([m.appLoginNonce(''), m.appLoginNonce('?applogin=<x>')], [null, null], '표가 아니면 로그인 화면이 아님');
eq(m.appLoginUrl({ nonce: 'n', id: 'a;b', access: 'c=' }), 'intent://login#Intent;scheme=com.iseohyun.plans;package=com.iseohyun.plans;S.nonce=n;S.id=a%3Bb;S.access=c%3D;end', '받을 앱을 못박은 주소');

for (const f of fails) console.log(`✗ ${f}`);
console.log(`안드로이드 앱 연결: 통과 ${pass}, 실패 ${fails.length}`);
process.exit(fails.length ? 1 : 0);
