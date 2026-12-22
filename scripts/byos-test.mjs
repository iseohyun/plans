/**
 * SH BYOS 데이터 표준(plan.v1) 1단계 단위 시험:
 * - Plan ↔ BYOS plan.v1 왕복 변환 및 표준 봉투 검증
 * - Base64 영수증/캡처 이미지 제외 및 건수 반환
 * - buildShareCopy 민감 정보(pin · bookingUrl · email · receipt · capture · src) 절대 제외
 * - Auto-Hydration(좌표만 있는 일정의 지역 정보 자동 보강)
 * - #s/z/ 압축 링크 인코딩·디코딩 왕복 및 4종 참조(gd/od/url/z) vs 기존 Firestore 토큰 구분
 *   node scripts/byos-test.mjs
 */
import { build } from 'esbuild';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = await build({
  stdin: { contents: "export * from './src/services/byosPlan.ts';", resolveDir: root, loader: 'ts' },
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node',
  logLevel: 'error',
});
const dir = mkdtempSync(join(tmpdir(), 'plans-byos-test-'));
const file = join(dir, 'byosPlan.mjs');
writeFileSync(file, out.outputFiles[0].text);
const B = await import(pathToFileURL(file).href);
rmSync(dir, { recursive: true, force: true });

let pass = 0;
let fail = 0;
const ok = (cond, name, detail) => {
  if (cond) {
    pass++;
  } else {
    fail++;
    console.error(`✗ ${name}${detail ? `: ${detail}` : ''}`);
  }
};

// 1. 지어낸 테스트 플랜 (Base64 영수증·캡처 및 민감 필드 포함)
const samplePlan = {
  id: 'trip 2026/sample',
  title: '부산 · 거제 테스트 여행',
  entries: [
    {
      id: 'e-01',
      date: '2026-12-21',
      time: '09:00',
      name: 'KTX 101 서울 → 부산',
      lat: 35.1152,
      lng: 129.0422,
      scope: 'domestic',
      regionCode: '21',
      memo: '창가 좌석',
      transport: {
        kind: 'train',
        carrier: '코레일',
        number: 'KTX 101',
        from: '서울역',
        to: '부산역',
        arriveTime: '11:40',
        seats: [{ car: '5', seat: '12A' }],
        ticketNo: 'TKT-9999',
        price: 59800,
        currency: 'KRW',
        receipt: 'data:image/jpeg;base64,' + 'A'.repeat(400),
      },
      src: { id: '12', r: 'rrr', h: 'hhh' },
    },
    {
      id: 'e-02',
      date: '2026-12-22',
      time: '14:00',
      name: '광화문역 (좌표만 있음)',
      lat: 37.5716,
      lng: 126.9769,
    },
  ],
  stays: [
    {
      id: 'stay-01',
      name: '가상 오션뷰 호텔',
      checkIn: '2026-12-21',
      checkOut: '2026-12-22',
      room: '스탠다드 더블',
      breakfast: true,
      site: '아고다',
      bookingUrl: 'https://example.com/secret-booking',
      bookingNo: 'BK-1234',
      pin: '9876',
      guestName: '테스트',
      email: 'secret@example.com',
      phone: '010-0000-0000',
      price: 120000,
      currency: 'KRW',
      capture: 'data:image/png;base64,' + 'B'.repeat(400),
    },
  ],
};

// 2. planToByos 변환 + Base64 제거 + 표준 봉투 검증
const { doc, strippedImages } = B.planToByos(samplePlan);
ok(strippedImages === 2, 'Base64 영수증·캡처 2건 자동 제외', `got ${strippedImages}`);
ok(doc.spec === 'sh-byos/1.0' && doc.kind === 'plan', '봉투 spec/kind 일치');
ok(/^[A-Za-z0-9._-]+$/.test(doc.id), '문서 id 패턴 정규화', doc.id);
const v = B.ShByos.validateEnvelope(doc, 'plan');
ok(v.ok, '표준 봉투 스키마 검증 통과', v.errors.join(', '));
ok(doc.data.entries[0].transport?.private?.ticketNo === 'TKT-9999', '교통편 예약번호 private 분리');
ok(!doc.data.entries[0].transport?.private?.receiptAsset, 'Base64 영수증 JSON 미포함');
ok(doc.data.stays?.[0]?.public?.room === '스탠다드 더블', '숙박 객실 public 분리');
ok(doc.data.stays?.[0]?.private?.pin === '9876', '숙박 PIN private 분리');
ok(!doc.data.stays?.[0]?.private?.captureAsset, 'Base64 캡처 JSON 미포함');

// 3. byosToPlan 왕복 복원
const restored = B.byosToPlan(doc);
ok(restored.title === samplePlan.title, '제목 복원');
ok(restored.entries.length === 2, '일정 개수 복원');
ok(restored.entries[0].transport?.ticketNo === 'TKT-9999', '교통편 private → flat 복원');
ok(restored.stays[0].room === '스탠다드 더블' && restored.stays[0].pin === '9876', '숙박 public/private → flat 복원');

// 4. 공유 사본 민감 필드 절대 제외 검증 (booking: true여도 pin/bookingUrl/email 제외!)
const shareCopy = B.ShByos.buildShareCopy(doc, { memo: true, seats: true, booking: true, actual: false });
const shareStr = JSON.stringify(shareCopy);
ok(!shareStr.includes('9876'), '공유 사본에 PIN 절대 미포함');
ok(!shareStr.includes('secret-booking'), '공유 사본에 bookingUrl 절대 미포함');
ok(!shareStr.includes('secret@example.com'), '공유 사본에 email 절대 미포함');
ok(shareStr.includes('BK-1234'), 'booking: true일 때 bookingNo 포함');

const shareNoBooking = B.ShByos.buildShareCopy(doc, { memo: false, seats: false, booking: false, actual: false });
const noBookStr = JSON.stringify(shareNoBooking);
ok(!noBookStr.includes('BK-1234'), 'booking: false일 때 bookingNo 제외');
ok(!noBookStr.includes('창가 좌석'), 'memo: false일 때 메모 제외');
ok(!noBookStr.includes('12A'), 'seats: false일 때 좌석 제외');

// 5. Auto-Hydration 검증 (좌표만 있는 e-02 보강, 이미 값이 있는 e-01 유지)
let lookupCalls = 0;
const { plan: hydrated, hydratedCount } = await B.hydrateByosPlan(doc, async (lat, lng) => {
  lookupCalls++;
  if (lat > 37 && lng < 127.2) return { scope: 'domestic', regionCode: '11', sigunguCode: '11110' };
  return { scope: 'overseas', country: '기타' };
});
ok(hydratedCount === 1 && lookupCalls === 1, '좌표만 있는 일정 1건만 Auto-Hydration 호출', `count=${hydratedCount}, calls=${lookupCalls}`);
const e2 = hydrated.entries.find((e) => e.id === 'e-02');
ok(e2?.scope === 'domestic' && e2?.regionCode === '11' && e2?.sigunguCode === '11110', 'Auto-Hydration 결과 반영');

// 6. #s/z/ 압축 링크 왕복 + parseByosShareToken 4종 및 Firestore 토큰 구분
const compact = await B.buildByosCompactLink(samplePlan, { memo: true, seats: false, booking: false, actual: false }, 'https://plans.iseohyun.com/');
ok(compact.url.startsWith('https://plans.iseohyun.com/#s/z/'), '압축 링크 #s/z/ 형식 생성');
const zToken = compact.url.split('#s/')[1];
const parsedZ = B.parseByosShareToken(zToken);
ok(parsedZ?.type === 'z', 'parseByosShareToken z 인식');
const loadedFromZ = await B.ShByos.loadSharedJson(parsedZ, { expectedKind: 'plan' });
ok(loadedFromZ.meta.title === samplePlan.title && loadedFromZ.data.entries.length === 2, '#s/z/ 링크 디코딩·검증 왕복');

ok(B.parseByosShareToken('gd/1AbCdEfGhIjKlMn')?.type === 'gd', 'parseByosShareToken gd 인식');
ok(B.parseByosShareToken('od/u!abc123')?.type === 'od', 'parseByosShareToken od 인식');
ok(B.parseByosShareToken('url/' + encodeURIComponent('https://iseohyun.com/demo.plan.json'))?.value === 'https://iseohyun.com/demo.plan.json', 'parseByosShareToken url 인식');
ok(B.parseByosShareToken('aBcDeFgHiJkLmNoPqRsTuVwXyZ012345') === null, '기존 Firestore 32자 토큰은 null(하위 호환)');

// 7. importedFrom (링크 연동 · 업데이트 · 끊김) 및 byosShares 왕복 검증
const linkedPlan = {
  ...samplePlan,
  rev: 3,
  importedFrom: {
    ref: '#s/gd/1AbCdEfGhIjKlMn',
    title: '원본 플랜',
    rev: 2,
    remoteRev: 4,
    importedAt: '2026-12-22T01:00:00Z',
    status: 'update-available',
  },
  byosShares: [
    {
      id: 'sh-test1',
      provider: 'gdrive',
      fileId: '1XyZ9876543210',
      audience: 'anyone',
      expiresAt: '2026-12-30T15:00:00Z',
      scope: { memo: true, seats: false, booking: false, actual: false },
      sourceHash: 'abc123',
    },
  ],
};
const { doc: linkedDoc } = B.planToByos(linkedPlan);
ok(linkedDoc.meta.rev === 3, 'rev 유지');
ok(linkedDoc.meta.importedFrom?.status === 'update-available' && linkedDoc.meta.importedFrom?.remoteRev === 4, 'importedFrom 메타 보존');
ok(linkedDoc.meta.shares?.[0]?.fileId === '1XyZ9876543210', 'byosShares → meta.shares 매핑');
const restoredLinked = B.byosToPlan(linkedDoc);
ok(restoredLinked.importedFrom?.status === 'update-available' && restoredLinked.importedFrom?.rev === 2, 'importedFrom 왕복 복원');
ok(restoredLinked.byosShares?.[0]?.fileId === '1XyZ9876543210', 'byosShares 왕복 복원');

// 8. 표준 견본 파일(있을 경우) 파싱 검증
const samplePath = join(root, '..', 'html', 'sh-standard', 'byos', 'examples', 'geoje-3day.plan.json');
if (existsSync(samplePath)) {
  const demoDoc = JSON.parse(readFileSync(samplePath, 'utf8'));
  const demoPlan = B.byosToPlan(demoDoc);
  ok(demoPlan.entries.length === 5 && demoPlan.stays.length === 1, '표준 견본 geoje-3day.plan.json 파싱 성공');
}

console.log(`BYOS 3단계: 통과 ${pass}, 실패 ${fail}`);
if (fail > 0) process.exit(1);
