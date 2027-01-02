import { hashOf, stableJson } from './feedMap';
import { compareEntries, compareStays, planRange, type ActualTrack, type Plan, type PlanEntry, type Stay, type Transport, type Traveler } from '../types/plan';
import { shareParty } from './party';

/**
 * 기간 제한 공유 링크(사용자 결정 2026-12-18): 플랜을 고른 범위만 복사한 「공유 사본」을 따로 두고,
 * 링크(plans.iseohyun.com/#s/{열쇠})를 가진 사람이 기한까지 로그인 없이(또는 정한 구글 계정으로) 읽게 한다.
 * 원본 플랜은 계속 주인만 읽는다. 빼기로 한 칸은 사본에 처음부터 넣지 않으므로 링크로 새어 나갈 길이 없다.
 * 이 파일은 화면 · 저장과 떨어진 순수 함수만 둔다(시험: scripts/share-test.mjs). 저장은 shareStore.ts.
 */

/** 기한은 길어야 이만큼(규칙도 같은 값보다 조금 넉넉히 막는다: firestore/plans.rules) */
export const MAX_SHARE_DAYS = 365;
/** 받는 사람을 정할 때 적을 수 있는 계정 수 */
export const MAX_SHARE_EMAILS = 20;
const DAY_MS = 86_400_000;

/** 공유 링크로 보여 줄 범위: 날짜(from~to, 비우면 전체)와 넣을 칸 */
export interface ShareScope {
  /** 보여 줄 첫날 · 끝날(YYYY-MM-DD). 둘 다 없으면 플랜 전체 */
  from?: string;
  to?: string;
  /** 메모: 일정 · 교통편 메모와 일정 사이 이동 메모 */
  memo: boolean;
  /** 좌석 · 탑승자 · 좌석 등급 · 터미널 */
  seats: boolean;
  /** 예약 정보: 승차권 · 예약번호, 결제, 숙소 예약자 · 연락처 · 객실 · 가격 · 취소 규정 */
  booking: boolean;
  /** 실제 이동 기록(위치 기록으로 넣은 실제 동선) */
  actual: boolean;
}

export const DEFAULT_SCOPE: ShareScope = { memo: true, seats: false, booking: false, actual: false };

/** 받는 사람: 링크 있는 누구나 · 정한 구글 계정으로 로그인한 사람만 */
export type ShareAudience = 'anyone' | 'emails';

/** 공유 사본: 받은 사람이 보는 플랜 */
export interface SharePlan {
  title: string;
  /** 이름 대신 A · B … */
  travelers?: Traveler[];
  entries: PlanEntry[];
  stays: Stay[];
  actual?: ActualTrack;
}

/** `planShares/{token}` 문서(화면에서 쓰는 모양. 시각은 ms) */
export interface ShareDoc {
  /** 문서 id = 링크의 비밀 열쇠 */
  token: string;
  owner: string;
  planId: string;
  title: string;
  audience: ShareAudience;
  /** audience가 'emails'일 때만: 소문자 메일 주소 */
  emails: string[];
  scope: ShareScope;
  plan: SharePlan;
  /** 사본의 지문. 원본 플랜이 바뀌어 지문이 달라지면 사본을 새로 쓴다 */
  hash: string;
  expiresAt: number;
  createdAt?: number;
  updatedAt?: number;
}

const pick = <T extends object>(o: T, keys: readonly (keyof T)[]) => {
  const out: Partial<T> = {};
  for (const k of keys) if (o[k] !== undefined && o[k] !== '') out[k] = o[k];
  return out;
};

// 칸 나누기. 여기에 없는 칸은 사본에 넣지 않는다(새 칸이 생겨도 저절로 새어 나가지 않게)
const ENTRY_BASE = ['id', 'name', 'date', 'time', 'end', 'place', 'address', 'lat', 'lng', 'scope', 'regionCode', 'sigunguCode', 'country', 'area', 'meal', 'category', 'branch', 'cancelled', 'details', 'links', 'alternatives'] as const;
const ENTRY_MEMO = ['memo', 'move', 'moveAfter'] as const;
const TRANSPORT_BASE = ['kind', 'carrier', 'number', 'from', 'via', 'to', 'arriveDate', 'arriveTime'] as const;
const TRANSPORT_SEATS = ['terminal', 'passengers', 'seats', 'seatClass'] as const;
const TRANSPORT_BOOKING = ['ticketNo', 'payments', 'price', 'currency', 'site', 'paidAt'] as const;
const STAY_BASE = ['id', 'name', 'address', 'addressEn', 'checkIn', 'checkInFrom', 'checkInTo', 'checkOut', 'checkOutBy', 'parking', 'rating', 'visits'] as const;
const STAY_BOOKING = ['bookingNo', 'guestName', 'guestNameEn', 'phone', 'room', 'breakfast', 'price', 'currency', 'vatIncluded', 'payment', 'site', 'cancelPolicy'] as const;
// 늘 빼는 칸: 출처 표시(src), 영수증 · 예약 화면 사진(receipt · capture), 예약 PIN · 예약 화면 주소 · 예약자 메일

function shareTransport(t: Transport, scope: ShareScope): Transport {
  return {
    ...pick(t, TRANSPORT_BASE),
    ...(scope.seats ? pick(t, TRANSPORT_SEATS) : {}),
    ...(scope.booking ? pick(t, TRANSPORT_BOOKING) : {}),
    ...(scope.memo && t.memo ? { memo: t.memo } : {}),
    kind: t.kind,
  };
}

function shareEntry(e: PlanEntry, scope: ShareScope): PlanEntry {
  return {
    ...pick(e, ENTRY_BASE),
    ...(scope.memo ? pick(e, ENTRY_MEMO) : {}),
    // 후보의 메모도 같은 범위를 따른다(Plan A와 바꾸면 일정 메모가 후보로 간다)
    ...(!scope.memo && e.alternatives ? { alternatives: e.alternatives.map(({ memo: _memo, ...a }) => a) } : {}),
    ...(e.transport ? { transport: shareTransport(e.transport, scope) } : {}),
    id: e.id,
    name: e.name,
    date: e.date,
  };
}

function shareStay(s: Stay, scope: ShareScope): Stay {
  return { ...pick(s, STAY_BASE), ...(scope.booking ? pick(s, STAY_BOOKING) : {}), id: s.id, name: s.name, checkIn: s.checkIn, checkOut: s.checkOut };
}

const inRange = (date: string | undefined, from: string, to: string) => !!date && date >= from && date <= to;

/** 실제 동선은 보여 줄 날짜의 것만. 남은 날이 없으면 넣지 않는다 */
function shareActual(a: ActualTrack, from: string, to: string, entryIds: Set<string>): ActualTrack | undefined {
  const days = a.days.filter((d) => inRange(d.date, from, to));
  const visits = a.visits.filter((v) => inRange(v.date, from, to));
  if (!days.length && !visits.length) return undefined;
  const dates = [...days.map((d) => d.date), ...visits.map((v) => v.date)].sort();
  const notes = a.notes
    ? Object.fromEntries(Object.entries(a.notes).filter(([k, n]) => inRange(k.slice(0, 10), from, to) && (!n.forEntry || entryIds.has(n.forEntry))))
    : undefined;
  const cancelled = a.cancelled?.filter((id) => entryIds.has(id));
  const decided = a.decided ? Object.fromEntries(Object.entries(a.decided).filter(([id]) => entryIds.has(id))) : undefined;
  return {
    source: a.source,
    from: dates[0],
    to: dates[dates.length - 1],
    importedAt: a.importedAt,
    days,
    visits,
    ...(notes && Object.keys(notes).length ? { notes } : {}),
    ...(cancelled?.length ? { cancelled } : {}),
    ...(decided && Object.keys(decided).length ? { decided } : {}),
  };
}

/** 고른 범위만 담은 공유 사본을 만든다 */
export function buildShareCopy(plan: Plan, scope: ShareScope): SharePlan {
  const from = scope.from || '0000-00-00';
  const to = scope.to || '9999-99-99';
  const entries = plan.entries.filter((e) => inRange(e.date, from, to)).map((e) => shareEntry(e, scope)).sort(compareEntries);
  // 숙박은 보여 줄 날짜에 걸친 것(체크아웃하는 날 · 체크인하는 날 포함)
  const stays = (plan.stays ?? []).filter((s) => s.checkIn <= to && s.checkOut >= from).map((s) => shareStay(s, scope)).sort(compareStays);
  const actual = scope.actual && plan.actual ? shareActual(plan.actual, from, to, new Set(entries.map((e) => e.id))) : undefined;
  return shareParty({ ...plan, stays: plan.stays ?? [] }, { title: plan.title, entries, stays, ...(actual ? { actual } : {}) } as SharePlan, scope.memo);
}

/** 사본의 지문: 원본 플랜이 바뀌어 사본이 달라졌는지 견준다 */
export function shareHash(copy: SharePlan): string {
  return hashOf(stableJson(copy));
}

/** 링크의 비밀 열쇠: 무작위 24바이트(192비트)를 주소에 넣을 수 있는 글자 32자로 */
export function newShareToken(): string {
  for (;;) {
    const bytes = crypto.getRandomValues(new Uint8Array(24));
    const token = btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    if (!/^__.*__$/.test(token)) return token; // Firestore가 따로 쓰는 문서 id 모양은 피한다
  }
}

/** 링크 주소. 열쇠는 # 뒤에 두어 서버 기록 · 다른 사이트로 가는 주소(referrer)에 남지 않게 한다 */
export function shareUrl(token: string, origin = location.origin) {
  return `${origin}/#s/${token}`;
}

/** 기간 고르기: 1일 · 7일 · 30일처럼 지금부터 며칠, 여행 끝날 때까지, 끝나는 날 직접 */
export type ExpiryChoice = { kind: 'days'; days: number } | { kind: 'tripEnd' } | { kind: 'date'; date: string };

/** 그날이 끝나는 때(기기 시간대의 다음 날 0시) */
function endOfDay(date: string) {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(y, m - 1, d + 1);
}

/** 기한 계산. 고를 수 없는 경우(날짜 없음 · 이미 지남 · 너무 멂)는 error */
export function expiryOf(choice: ExpiryChoice, plan: Pick<Plan, 'entries' | 'stays'>, now = new Date()): { at?: Date; error?: string } {
  let at: Date;
  if (choice.kind === 'days') {
    at = new Date(now.getTime() + choice.days * DAY_MS);
  } else {
    const date = choice.kind === 'tripEnd' ? planRange(plan as Plan)?.end : choice.date;
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return { error: choice.kind === 'tripEnd' ? '플랜에 날짜가 없습니다.' : '끝나는 날을 골라 주세요.' };
    at = endOfDay(date);
    if (at.getTime() <= now.getTime()) return { error: choice.kind === 'tripEnd' ? '여행이 이미 끝났습니다.' : '이미 지난 날짜입니다.' };
  }
  if (at.getTime() - now.getTime() > MAX_SHARE_DAYS * DAY_MS) return { error: `기한은 ${MAX_SHARE_DAYS}일 안으로만 정할 수 있습니다.` };
  return { at };
}

/** 받는 사람 메일 주소: 쉼표 · 띄어쓰기 · 줄바꿈으로 나눠 소문자로. 모양이 틀린 것은 bad */
export function parseEmails(text: string): { emails: string[]; bad: string[] } {
  const emails: string[] = [];
  const bad: string[] = [];
  for (const raw of text.split(/[\s,;]+/)) {
    const v = raw.trim().toLowerCase();
    if (!v) continue;
    if (/^[^@\s]+@[^@\s]+\.[^@\s.]+$/.test(v)) {
      if (!emails.includes(v)) emails.push(v);
    } else bad.push(raw.trim());
  }
  return { emails, bad };
}

const md = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`;
const p2 = (n: number) => String(n).padStart(2, '0');

/** 「12/25 18:00까지」. 0시면 그 앞날 「12/24까지」 */
export function untilText(ms: number) {
  const d = new Date(ms);
  if (d.getHours() === 0 && d.getMinutes() === 0) {
    const prev = new Date(ms - 1);
    return `${prev.getMonth() + 1}/${prev.getDate()}까지`;
  }
  return `${d.getMonth() + 1}/${d.getDate()} ${p2(d.getHours())}:${p2(d.getMinutes())}까지`;
}

/** 남은 때: 「3일 남음」 · 「5시간 남음」 · 「끝남」 */
export function leftText(ms: number, now = Date.now()) {
  const left = ms - now;
  if (left <= 0) return '끝남';
  // 날은 반올림: 7일 링크를 만든 직후가 「6일 남음」으로 보이지 않게(정확한 때는 untilText가 함께 보임)
  if (left >= DAY_MS) return `${Math.round(left / DAY_MS)}일 남음`;
  const h = Math.floor(left / 3_600_000);
  return h >= 1 ? `${h}시간 남음` : `${Math.max(1, Math.ceil(left / 60_000))}분 남음`;
}

/** 범위 한 줄: 「12/15~12/16 · 메모 · 예약 정보 · 누구나」 */
export function scopeText(scope: ShareScope, audience: ShareAudience, emails: string[]) {
  const dates = scope.from && scope.to ? (scope.from === scope.to ? md(scope.from) : `${md(scope.from)}~${md(scope.to)}`) : '전체 날짜';
  const parts = [scope.memo && '메모', scope.seats && '좌석', scope.booking && '예약 정보', scope.actual && '실제 기록'].filter(Boolean);
  const who = audience === 'anyone' ? '링크 있는 누구나' : emails.length === 1 ? emails[0] : `${emails[0]} 외 ${emails.length - 1}명`;
  return [dates, parts.length ? parts.join(' · ') : '일정만', who].join(' · ');
}

/** 받은 사람 화면에 쓰는 플랜 모양(id는 링크 열쇠로) */
export function sharedPlan(share: Pick<ShareDoc, 'token' | 'plan'>): Plan {
  return {
    id: `share-${share.token}`,
    title: share.plan.title,
    ...(share.plan.travelers ? { travelers: share.plan.travelers } : {}),
    entries: [...(share.plan.entries ?? [])].sort(compareEntries),
    stays: [...(share.plan.stays ?? [])].sort(compareStays),
    ...(share.plan.actual ? { actual: share.plan.actual } : {}),
  };
}
