/**
 * 기간 제한 공유 링크 시험: 공유 사본 만들기(날짜 · 칸 거르기, 늘 빼는 칸), 지문, 열쇠, 기한 계산, 받는 사람 메일, 글귀.
 * 자료는 지어낸 플랜. 네트워크 · Firebase는 쓰지 않는다(규칙은 실제 시험에서 본다).
 *   node scripts/share-test.mjs
 * TS 원본을 esbuild로 묶어 임시 폴더에서 불러온다(빌드 도구에 이미 들어 있는 esbuild).
 */
import { build } from 'esbuild';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = await build({
  stdin: { contents: "export * from './src/services/share.ts';", resolveDir: root, loader: 'ts' },
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node',
  logLevel: 'error',
});
const dir = mkdtempSync(join(tmpdir(), 'plans-share-test-'));
const file = join(dir, 'share.mjs');
writeFileSync(file, out.outputFiles[0].text);
const S = await import(pathToFileURL(file).href);
rmSync(dir, { recursive: true, force: true });

let pass = 0;
let fail = 0;
const ok = (cond, name, detail) => {
  if (cond) pass++;
  else {
    fail++;
    console.log(`실패: ${name}${detail === undefined ? '' : ` — ${JSON.stringify(detail)}`}`);
  }
};
const eq = (a, b, name) => ok(JSON.stringify(a) === JSON.stringify(b), name, { got: a, want: b });
const has = (o, k) => Object.prototype.hasOwnProperty.call(o ?? {}, k);

// 지어낸 플랜: 1/10 ~ 1/13, 교통편 · 숙박 둘 · 실제 동선
const plan = {
  id: 'p1',
  title: '시험 여행',
  entries: [
    { id: 'e1', name: '집합', date: '2027-01-10', time: '08:00', place: '공항', lat: 35.1, lng: 128.9, scope: 'domestic', regionCode: '26', memo: '3번 출구', move: { min: 20, by: '버스' }, src: { id: '1', r: 'x', h: 'y' }, secretX: '새어 나가면 안 됨' },
    {
      id: 'e2', name: '김해 → 후쿠오카 · 시험항공 ZZ1', date: '2027-01-10', time: '10:00',
      transport: { kind: 'flight', carrier: '시험항공', number: 'ZZ1', from: '김해', to: '후쿠오카', arriveTime: '11:00', terminal: 'T2', passengers: '두 명', seats: [{ seat: '12A' }], seatClass: '이코노미', ticketNo: 'PNR123', payments: [{ method: '카드', amount: 100 }], price: 100, currency: 'KRW', site: '항공사', paidAt: '2026-12-01T10:00', receipt: 'data:image/jpeg;base64,AAAA', memo: '창가' },
    },
    { id: 'e3', name: '다자이후', date: '2027-01-11', time: '11:30', memo: '참배', moveAfter: { min: 40 } },
    { id: 'e4', name: '나가사키', date: '2027-01-12', time: '12:00' },
    { id: 'e5', name: '귀국', date: '2027-01-13', time: '15:00' },
  ],
  stays: [
    { id: 's1', name: '하카타 호텔', address: '후쿠오카', checkIn: '2027-01-10', checkOut: '2027-01-12', bookingNo: 'B-1', pin: '9999', guestName: '홍길동', email: 'guest@example.com', phone: '010-0000-0000', room: '트윈', price: 200, currency: 'JPY', bookingUrl: 'https://example.com/booking?id=secret', capture: 'data:image/jpeg;base64,BBBB', cancelPolicy: '3일 전', breakfast: true, src: { id: 'h:1', r: 'a', h: 'b' } },
    { id: 's2', name: '나가사키 호텔', checkIn: '2027-01-12', checkOut: '2027-01-13' },
  ],
  actual: {
    source: 'myLore', from: '2027-01-10', to: '2027-01-12', importedAt: '2027-01-14T00:00:00Z',
    days: [{ date: '2027-01-10', records: 10, track: '' }, { date: '2027-01-11', records: 5, track: '' }, { date: '2027-01-12', records: 3, track: '' }],
    visits: [{ date: '2027-01-10', start: '08:00', end: '09:00', min: 60, name: '공항' }, { date: '2027-01-12', start: '12:00', end: '13:00', min: 60, name: '?' }],
    notes: { '2027-01-10 08:00': { label: '공항' }, '2027-01-12 12:00': { label: '시장', forEntry: 'e4' } },
    cancelled: ['e3'],
    decided: { e1: 'actual', e4: 'plan' },
  },
  source: { host: '시험', planId: 'x', version: 1, importedAt: '2027-01-01', seen: [] },
};

// ① 기본 범위(메모만): 전체 날짜, 좌석 · 예약 · 실제 기록 · 출처는 빠짐
{
  const c = S.buildShareCopy(plan, S.DEFAULT_SCOPE);
  eq(c.title, '시험 여행', '제목');
  eq(c.entries.map((e) => e.id), ['e1', 'e2', 'e3', 'e4', 'e5'], '전체 날짜: 일정 다섯');
  eq(c.stays.map((s) => s.id), ['s1', 's2'], '전체 날짜: 숙박 둘');
  ok(!has(c, 'actual'), '실제 기록은 고르지 않으면 없음');
  ok(!has(c, 'source'), '출처 정보는 늘 없음');
  const e1 = c.entries[0];
  eq([e1.memo, e1.move], ['3번 출구', { min: 20, by: '버스' }], '메모 · 이동 메모 남음');
  ok(!has(e1, 'src'), '일정의 출처 표시(src)는 늘 빠짐');
  ok(!has(e1, 'secretX'), '모르는 칸은 사본에 들어가지 않음');
  eq([e1.place, e1.lat, e1.lng, e1.regionCode, e1.scope], ['공항', 35.1, 128.9, '26', 'domestic'], '장소 · 좌표 · 지역 코드 남음');
  const t = c.entries[1].transport;
  eq([t.kind, t.carrier, t.number, t.from, t.to, t.arriveTime, t.memo], ['flight', '시험항공', 'ZZ1', '김해', '후쿠오카', '11:00', '창가'], '교통편 기본 칸 · 메모 남음');
  for (const k of ['terminal', 'passengers', 'seats', 'seatClass']) ok(!has(t, k), `좌석 칸(${k})은 고르지 않으면 빠짐`);
  for (const k of ['ticketNo', 'payments', 'price', 'currency', 'site', 'paidAt']) ok(!has(t, k), `예약 칸(${k})은 고르지 않으면 빠짐`);
  ok(!has(t, 'receipt'), '영수증 사진은 늘 빠짐');
  const s1 = c.stays[0];
  eq([s1.name, s1.address, s1.checkIn, s1.checkOut], ['하카타 호텔', '후쿠오카', '2027-01-10', '2027-01-12'], '숙소 이름 · 주소 · 날짜 남음');
  for (const k of ['bookingNo', 'guestName', 'phone', 'room', 'price', 'currency', 'cancelPolicy', 'breakfast']) ok(!has(s1, k), `숙소 예약 칸(${k})은 고르지 않으면 빠짐`);
  for (const k of ['pin', 'email', 'bookingUrl', 'capture', 'src']) ok(!has(s1, k), `숙소의 ${k}는 늘 빠짐`);
}

// ② 메모 빼기, 좌석 · 예약 넣기
{
  const c = S.buildShareCopy(plan, { memo: false, seats: true, booking: true, actual: false });
  const e1 = c.entries[0];
  ok(!has(e1, 'memo') && !has(e1, 'move'), '메모를 빼면 일정 메모 · 이동 메모가 없음');
  ok(!has(c.entries[2], 'moveAfter'), '메모를 빼면 다음으로 가는 이동 메모도 없음');
  const t = c.entries[1].transport;
  ok(!has(t, 'memo'), '메모를 빼면 교통편 메모도 없음');
  eq([t.terminal, t.passengers, t.seats, t.seatClass], ['T2', '두 명', [{ seat: '12A' }], '이코노미'], '좌석을 넣으면 좌석 칸 남음');
  eq([t.ticketNo, t.price, t.site, t.paidAt], ['PNR123', 100, '항공사', '2026-12-01T10:00'], '예약을 넣으면 예약번호 · 결제 남음');
  ok(!has(t, 'receipt'), '예약을 넣어도 영수증 사진은 빠짐');
  const s1 = c.stays[0];
  eq([s1.bookingNo, s1.guestName, s1.phone, s1.room, s1.breakfast], ['B-1', '홍길동', '010-0000-0000', '트윈', true], '예약을 넣으면 숙소 예약 정보 남음');
  for (const k of ['pin', 'email', 'bookingUrl', 'capture']) ok(!has(s1, k), `예약을 넣어도 숙소의 ${k}는 빠짐`);
}

// ③ 일부 날짜: 1/11 ~ 1/12
{
  const c = S.buildShareCopy(plan, { ...S.DEFAULT_SCOPE, from: '2027-01-11', to: '2027-01-12', actual: true });
  eq(c.entries.map((e) => e.id), ['e3', 'e4'], '일부 날짜: 그 날짜의 일정만');
  eq(c.stays.map((s) => s.id), ['s1', 's2'], '일부 날짜: 걸친 숙박(체크아웃 · 체크인하는 날 포함)');
  const a = c.actual;
  ok(!!a, '실제 기록을 넣으면 그 날짜의 기록');
  eq([a.from, a.to, a.days.map((d) => d.date), a.visits.map((v) => v.date)], ['2027-01-11', '2027-01-12', ['2027-01-11', '2027-01-12'], ['2027-01-12']], '실제 기록도 그 날짜만');
  eq(a.notes, { '2027-01-12 12:00': { label: '시장', forEntry: 'e4' } }, '머문 곳 메모도 그 날짜만');
  eq(a.cancelled, ['e3'], '남은 일정의 취소만');
  eq(a.decided, { e4: 'plan' }, '남은 일정의 정한 것만');
  const c2 = S.buildShareCopy(plan, { ...S.DEFAULT_SCOPE, from: '2027-01-13', to: '2027-01-13', actual: true });
  eq(c2.entries.map((e) => e.id), ['e5'], '마지막 날만');
  eq(c2.stays.map((s) => s.id), ['s2'], '마지막 날: 그날 체크아웃하는 숙박');
  ok(!has(c2, 'actual'), '그 날짜에 실제 기록이 없으면 넣지 않음');
  const c3 = S.buildShareCopy(plan, { ...S.DEFAULT_SCOPE, from: '2027-02-01', to: '2027-02-02' });
  eq([c3.entries.length, c3.stays.length], [0, 0], '플랜 밖 날짜면 비어 있음');
}

// ④ 지문
{
  const a = S.shareHash(S.buildShareCopy(plan, S.DEFAULT_SCOPE));
  const b = S.shareHash(S.buildShareCopy(structuredClone(plan), S.DEFAULT_SCOPE));
  eq(a, b, '같은 플랜이면 지문이 같음');
  const changed = structuredClone(plan);
  changed.entries[2].time = '12:00';
  ok(S.shareHash(S.buildShareCopy(changed, S.DEFAULT_SCOPE)) !== a, '일정이 바뀌면 지문이 바뀜');
  const hidden = structuredClone(plan);
  hidden.stays[0].bookingNo = 'B-2';
  eq(S.shareHash(S.buildShareCopy(hidden, S.DEFAULT_SCOPE)), a, '보이지 않는 칸만 바뀌면 지문이 그대로(사본을 다시 쓰지 않음)');
}

// ⑤ 열쇠
{
  const tokens = Array.from({ length: 200 }, () => S.newShareToken());
  ok(tokens.every((t) => /^[A-Za-z0-9_-]{32}$/.test(t)), '열쇠는 주소에 쓸 수 있는 32자', tokens.find((t) => !/^[A-Za-z0-9_-]{32}$/.test(t)));
  eq(new Set(tokens).size, 200, '열쇠 200개가 모두 다름');
  eq(S.shareUrl('abc', 'https://plans.example'), 'https://plans.example/#s/abc', '링크 주소는 # 뒤에 열쇠');
}

// ⑥ 기한
{
  const now = new Date(2026, 11, 18, 21, 30); // 2026-12-18 21:30(기기 시간대)
  const DAY = 86_400_000;
  eq(S.expiryOf({ kind: 'days', days: 7 }, plan, now).at?.getTime(), now.getTime() + 7 * DAY, '7일: 지금부터 7일');
  eq(S.expiryOf({ kind: 'tripEnd' }, plan, now).at?.getTime(), new Date(2027, 0, 14).getTime(), '여행 끝날 때까지: 마지막 날(1/13)이 끝날 때');
  eq(S.expiryOf({ kind: 'date', date: '2026-12-25' }, plan, now).at?.getTime(), new Date(2026, 11, 26).getTime(), '끝나는 날 직접: 그날이 끝날 때');
  ok(!!S.expiryOf({ kind: 'date', date: '2026-12-18' }, plan, now).at, '오늘을 고르면 오늘 밤 자정까지');
  ok(!!S.expiryOf({ kind: 'date', date: '2026-12-17' }, plan, now).error, '지난 날짜는 고를 수 없음');
  ok(!!S.expiryOf({ kind: 'date', date: '2028-01-01' }, plan, now).error, '365일 넘게는 고를 수 없음');
  ok(!!S.expiryOf({ kind: 'date', date: '' }, plan, now).error, '날짜가 비면 고를 수 없음');
  ok(!!S.expiryOf({ kind: 'tripEnd' }, { entries: [], stays: [] }, now).error, '날짜 없는 플랜은 여행 끝날 때까지를 못 고름');
  ok(!!S.expiryOf({ kind: 'tripEnd' }, plan, new Date(2027, 0, 20)).error, '끝난 여행은 여행 끝날 때까지를 못 고름');
}

// ⑦ 받는 사람 메일
{
  const r = S.parseEmails(' A@Example.com, b@example.org ;bad\nfoo@bar a@example.com ');
  eq(r.emails, ['a@example.com', 'b@example.org'], '메일은 소문자로, 겹치면 하나');
  eq(r.bad, ['bad', 'foo@bar'], '모양이 틀린 것');
  eq(S.parseEmails('').emails, [], '빈 글');
}

// ⑧ 글귀
{
  eq(S.untilText(new Date(2026, 11, 26).getTime()), '12/25까지', '자정이면 그 앞날까지');
  eq(S.untilText(new Date(2026, 11, 25, 21, 5).getTime()), '12/25 21:05까지', '시각까지');
  const now = new Date(2026, 11, 18, 12, 0).getTime();
  eq(S.leftText(now + 3 * 86_400_000 + 5000, now), '3일 남음', '며칠 남음');
  eq(S.leftText(now + 7 * 86_400_000 - 120_000, now), '7일 남음', '7일 링크를 만든 직후도 7일 남음(반올림)');
  eq(S.leftText(now + 6.4 * 86_400_000, now), '6일 남음', '6.4일은 6일 남음');
  eq(S.leftText(now + 5 * 3_600_000 + 1, now), '5시간 남음', '몇 시간 남음');
  eq(S.leftText(now + 90_000, now), '2분 남음', '몇 분 남음');
  eq(S.leftText(now - 1, now), '끝남', '지남');
  eq(S.scopeText({ ...S.DEFAULT_SCOPE }, 'anyone', []), '전체 날짜 · 메모 · 링크 있는 누구나', '범위 글: 기본');
  eq(S.scopeText({ memo: false, seats: false, booking: true, actual: true, from: '2027-01-11', to: '2027-01-12' }, 'emails', ['a@example.com', 'b@example.org']),
    '1/11~1/12 · 예약 정보 · 실제 기록 · a@example.com 외 1명', '범위 글: 일부 날짜 · 정한 계정');
  eq(S.scopeText({ memo: false, seats: false, booking: false, actual: false, from: '2027-01-11', to: '2027-01-11' }, 'emails', ['a@example.com']),
    '1/11 · 일정만 · a@example.com', '범위 글: 하루 · 일정만');
}

// ⑨ 받은 사람 화면의 플랜 모양
{
  const p = S.sharedPlan({ token: 'tok', plan: { title: 'T', entries: [{ id: 'b', name: 'B', date: '2027-01-02' }, { id: 'a', name: 'A', date: '2027-01-01' }], stays: [] } });
  eq([p.id, p.title, p.entries.map((e) => e.id)], ['share-tok', 'T', ['a', 'b']], '열쇠로 만든 id, 일정은 날짜 순');
}

console.log(`통과 ${pass} · 실패 ${fail}`);
process.exit(fail ? 1 : 0);
