/**
 * 문진 답 수집함의 보안 규칙(firestore/plans.rules 12번) 시험. 로컬 에뮬레이터만 쓰고 운영 서버에는 닿지 않는다.
 *   firebase emulators:exec --only firestore --project demo-plans "node scripts/ask-rules-test.mjs"
 * (firebase.json의 rules가 이 블록을 담은 파일을 가리키는 폴더에서 실행)
 */
const host = process.env.FIRESTORE_EMULATOR_HOST;
if (!host) {
  console.log('건너뜀: Firestore 에뮬레이터 안에서 실행하세요(파일 머리말 참고).');
  process.exit(0);
}
const project = process.env.GCLOUD_PROJECT ?? 'demo-plans';
const base = `projects/${project}/databases/(default)/documents`;
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const user = (uid) => `${b64({ alg: 'none' })}.${b64({ sub: uid, user_id: uid, iss: `https://securetoken.google.com/${project}`, aud: project, iat: 1, exp: 9999999999 })}.`;
const val = (v) =>
  v instanceof Date ? { timestampValue: v.toISOString() } : Array.isArray(v) ? { arrayValue: { values: v.map(val) } }
  : typeof v === 'number' ? { integerValue: String(v) } : typeof v === 'object' ? { mapValue: { fields: fields(v) } } : { stringValue: v };
const fields = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, val(v)]));
const call = (path, body, auth) => fetch(`http://${host}/v1/${base}${path}`, { method: body ? 'POST' : 'GET', headers: { 'content-type': 'application/json', ...(auth ? { authorization: `Bearer ${auth}` } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) }).then((r) => r.status);
/** now에 든 칸은 서버 시각으로 */
const write = (id, data, now, auth, mask) => call(':commit', { writes: [{ update: { name: `${base}/planAsks/${id}`, fields: fields(data) }, ...(mask ? { updateMask: { fieldPaths: mask } } : {}), updateTransforms: now.map((f) => ({ fieldPath: f, setToServerValue: 'REQUEST_TIME' })) }] }, auth);
const remove = (id, auth) => call(':commit', { writes: [{ delete: `${base}/planAsks/${id}` }] }, auth);
const list = (auth, owner) => call(':runQuery', { structuredQuery: { from: [{ collectionId: 'planAsks' }], ...(owner ? { where: { fieldFilter: { field: { fieldPath: 'owner' }, op: 'EQUAL', value: { stringValue: owner } } } } : {}) } }, auth);

let pass = 0;
const fails = [];
const ok = async (p, want, name) => { const s = await p; (s === 200) === want ? pass++ : fails.push(`${name} (HTTP ${s})`); };
const T = (c) => c.repeat(32);
const day = (n) => new Date(Date.now() + n * 864e5);
const [me, other, plain] = [user('me'), user('other'), user('plain')];
for (const u of ['me', 'other']) await call(':commit', { writes: [{ update: { name: `${base}/admins/${u}`, fields: {} } }] }, 'owner');
const open = (o = {}) => ({ owner: 'me', ref: 'c1', status: 'open', expiresAt: day(14), ...o });
const answer = (id, survey, o = {}, auth) => write(id, { survey, status: 'answered', ...o }, ['answeredAt'], auth, ['survey', 'status', ...Object.keys(o)]);

await ok(write(T('a'), open(), ['createdAt'], me), true, '주인이 만듦');
await ok(write(T('b'), open(), ['createdAt']), false, '로그인 없이는 못 만듦');
await ok(write(T('b'), open({ owner: 'plain' }), ['createdAt'], plain), false, '관리자 명부에 없으면 못 만듦');
await ok(write(T('b'), open(), ['createdAt'], other), false, '남의 이름으로 못 만듦');
await ok(write(T('b'), open({ expiresAt: day(30) }), ['createdAt'], me), false, '기한이 너무 긺');
await ok(write(T('b'), open({ name: '상필' }), ['createdAt'], me), false, '이름 같은 다른 칸은 못 넣음');
await ok(write('short', open(), ['createdAt'], me), false, '짧은 열쇠');
await ok(call(`/planAsks/${T('a')}`), true, '받은 사람이 열린 링크를 엶');
await ok(list(), false, '받은 사람은 목록을 못 봄');
await ok(list(other, 'me'), false, '다른 관리자는 내 목록을 못 봄');
await ok(answer(T('a'), { meal: ['채식'] }, { owner: 'other' }), false, '답하면서 주인을 못 바꿈');
await ok(answer(T('a'), { memo: ['x'] }), false, '모르는 칸');
await ok(answer(T('a'), {}), false, '빈 답');
await ok(answer(T('a'), { meal: Array.from({ length: 41 }, (_, i) => `${i}`) }), false, '너무 긴 목록');
await ok(remove(T('a')), false, '받은 사람은 못 지움');
await ok(answer(T('a'), { meal: ['채식'], wait: { askMin: 30, dropMin: 60 } }), true, '로그인 없이 답함');
await ok(answer(T('a'), { meal: ['조식'] }), false, '두 번은 못 답함');
await ok(call(`/planAsks/${T('a')}`), false, '답한 뒤에는 링크로 못 봄');
await ok(call(`/planAsks/${T('a')}`, undefined, other), false, '다른 관리자도 못 봄');
await ok(call(`/planAsks/${T('a')}`, undefined, me), true, '주인은 봄');
await ok(list(me, 'me'), true, '주인은 목록을 봄');
await ok(remove(T('a'), other), false, '다른 관리자는 못 지움');
await ok(remove(T('a'), me), true, '주인이 지움');
await call(':commit', { writes: [{ update: { name: `${base}/planAsks/${T('e')}`, fields: fields(open({ expiresAt: day(-1) })) } }] }, 'owner');
await ok(call(`/planAsks/${T('e')}`), false, '기한이 지난 링크는 못 엶');
await ok(answer(T('e'), { meal: ['채식'] }), false, '기한이 지나면 못 답함');
for (const f of fails) console.log(`실패: ${f}`);
console.log(`문진 수집함 규칙: 통과 ${pass}, 실패 ${fails.length}`);
process.exit(fails.length ? 1 : 0);
