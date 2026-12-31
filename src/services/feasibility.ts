import { partyOf, pathOf, peopleOf, type Party } from './party';
import { visitsOf } from './stayOrder';
import { KR_HOLIDAYS } from '../constants/holidays';
import { parkingOf, type EntryDetails, type PlanAlternative, type PlanEntry, type Stay, type Traveler } from '../types/plan';
import type { WaitLimit } from './planSurvey';
import { distanceKm } from './nearStation';

/*
 * 일정 검증: 적어 둔 값만으로 이 일정이 소화되는지 본다(도착 여유 · 입장 마감 · 선착순 · 운영시간 · 브레이크타임 ·
 * 라스트오더 · 휴무일 · 주차 · 특별 공지). 모르는 값은 괜찮다고 하지 않고 「확인 안 됨」으로 남긴다.
 */

/** bad 못 할 수 있음 · warn 살펴볼 것 · unknown 확인 안 됨 · ok 맞음 */
export type CheckLevel = 'bad' | 'warn' | 'unknown' | 'ok';
export interface CheckItem {
  key: 'reach' | 'entry' | 'first' | 'hours' | 'break' | 'order' | 'wait' | 'closed' | 'parking' | 'notice';
  label: string;
  level: CheckLevel;
  text: string;
}
export const LEVEL_LABEL: Record<CheckLevel, string> = { bad: '문제', warn: '주의', unknown: '확인 안 됨', ok: '맞음' };
const RANK: Record<CheckLevel, number> = { bad: 0, warn: 1, unknown: 2, ok: 3 };

/** 공지 · 커뮤니티 글 하나. url은 화면에서 http(s)만 연다 */
export interface CheckNote {
  text: string;
  source?: string;
  url?: string;
  date?: string;
}
/** details.check: AI나 사람이 조사해 적은 값. 확인해서 없으면 「없음」 */
export interface EntryCheck {
  /** 공식행사(축제 · 카운트다운 · 공연 …) */
  event?: boolean;
  /** 입장 마감 HH:MM */
  entryBy?: string;
  firstCome?: boolean;
  entryNote?: string;
  /** HH:MM~HH:MM */
  breakTime?: string;
  /** HH:MM */
  lastOrder?: string;
  /** 그 시간대에 예상되는 대기(분) */
  waitMin?: number;
  notices: CheckNote[];
  /** 커뮤니티(블로그 · 카페 · 후기)에서 얻은 정보 */
  reports: CheckNote[];
  /** 확인한 날 YYYY-MM-DD */
  checkedAt?: string;
}

const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
function notesOf(v: unknown): CheckNote[] {
  return (Array.isArray(v) ? v : v ? [v] : []).flatMap((x): CheckNote[] => {
    if (typeof x === 'string') return x.trim() ? [{ text: x.trim() }] : [];
    const r = (x ?? {}) as Record<string, unknown>;
    const text = str(r.text);
    return text ? [{ text, source: str(r.source), url: str(r.url), date: str(r.date) }] : [];
  });
}

export function checkOf(details?: EntryDetails): EntryCheck {
  const r = (details?.check && typeof details.check === 'object' && !Array.isArray(details.check) ? details.check : {}) as Record<string, unknown>;
  return {
    ...(typeof r.event === 'boolean' ? { event: r.event } : {}),
    ...(typeof r.firstCome === 'boolean' ? { firstCome: r.firstCome } : {}),
    entryBy: str(r.entryBy), entryNote: str(r.entryNote), breakTime: str(r.breakTime), lastOrder: str(r.lastOrder), checkedAt: str(r.checkedAt),
    ...(typeof r.waitMin === 'number' && r.waitMin >= 0 ? { waitMin: Math.round(r.waitMin) } : {}),
    notices: notesOf(r.notices), reports: notesOf(r.reports),
  };
}

const EVENT = /축제|페스티벌|페스타|행사|카운트다운|타종|불꽃|드론쇼|콘서트|공연|해맞이|festival|countdown|fireworks|concert/i;
const NONE = /^(없음|없다|무관|none|no)$/i;
const HM = /(\d{1,2}):(\d{2})/;
const RANGE = /(\d{1,2}):(\d{2})\s*[~\-–—]\s*(\d{1,2}):(\d{2})/g;
const DAY = 1440;

const hm = (t?: string) => {
  const m = t?.match(HM);
  return m ? Number(m[1]) * 60 + Number(m[2]) : undefined;
};
const clock = (min: number) => {
  const m = ((min % DAY) + DAY) % DAY;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};
const dayNo = (date: string) => Math.round(Date.parse(`${date}T00:00:00Z`) / 86400000);
const at = (date: string, time?: string) => {
  const t = hm(time);
  const d = dayNo(date);
  return t === undefined || Number.isNaN(d) ? undefined : d * DAY + t;
};
/** 그 시각에 가장 가까운 날의 HH:MM(자정 행사의 마감 22:00은 전날) */
const nearest = (t: number, minute: number) => {
  const base = Math.floor(t / DAY) * DAY + minute;
  return [base - DAY, base, base + DAY].reduce((a, b) => (Math.abs(b - t) < Math.abs(a - t) ? b : a));
};
const spanText = (min: number) => (min >= 60 ? `${Math.floor(min / 60)}시간${min % 60 ? ` ${min % 60}분` : ''}` : `${min}분`);

interface Span { from: number; to: number }
/** 운영시간 글에서 여는 시간 · 브레이크타임 · 라스트오더 */
export function parseHours(text = '') {
  const open: Span[] = [];
  const rest: Span[] = [];
  for (const m of text.matchAll(RANGE)) {
    const s = { from: Number(m[1]) * 60 + Number(m[2]), to: Number(m[3]) * 60 + Number(m[4]) };
    if (s.to <= s.from) s.to += DAY;
    const after = text.slice(m.index! + m[0].length).match(/^\s*\(?\s*(브레이크|휴게|break)/i);
    const before = text.slice(0, m.index).match(/(브레이크\s*타임|브레이크|휴게\s*시간|break\s*time)\s*[:(]?\s*$/i);
    (after || before ? rest : open).push(s);
  }
  const lo = text.match(/(?:라스트\s*오더|마지막\s*주문|주문\s*마감|L\.?O\.?)\s*[:(]?\s*(\d{1,2}:\d{2})/i) ?? text.match(/(\d{1,2}:\d{2})\s*(?:라스트\s*오더|마지막\s*주문|주문\s*마감|L\.?O\b)/i);
  return { open, rest, lastOrder: lo?.[1], allDay: /24\s*시간|상시|always open/i.test(text) };
}
const inside = (minute: number, s: Span) => (minute >= s.from && minute < s.to) || (minute + DAY >= s.from && minute + DAY < s.to);

const WEEK = '일월화수목금토';
const NTH: Record<string, number> = { 첫: 1, 둘: 2, 셋: 3, 넷: 4, 1: 1, 2: 2, 3: 3, 4: 4, 5: 5 };
/** 그날이 쉬는 날인지. 뜻을 읽지 못하면 null */
export function closedOn(text: string, date: string): boolean | null {
  if (/연중\s*무휴/.test(text) || NONE.test(text.trim())) return false;
  const [, mo, da] = date.split('-').map(Number);
  const day = WEEK[new Date(`${date}T00:00:00Z`).getUTCDay()];
  let read = false;
  for (const m of text.matchAll(/(\d{1,2})\s*월\s*(\d{1,2})\s*일|(?<![\d/])(\d{1,2})\/(\d{1,2})(?![\d/])/g)) {
    read = true;
    if (Number(m[1] ?? m[3]) === mo && Number(m[2] ?? m[4]) === da) return true;
  }
  if (/신정|새해\s*첫날/.test(text)) {
    read = true;
    if (mo === 1 && da === 1) return true;
  }
  if (/격주/.test(text)) return null;
  const nths = [...text.matchAll(/(첫|둘|셋|넷|\d)(?=(?:\s*[,·]\s*\d)*\s*번?째)/g)].map((m) => NTH[m[1]]);
  const plain = text.trim().match(new RegExp(`^(?:매주\\s*)?([${WEEK}](?:[\\s,·/]*[${WEEK}])*)$`))?.[1] ?? '';
  const days = [...text.matchAll(new RegExp(`([${WEEK}](?:\\s*[,·/]\\s*[${WEEK}])*)요일`, 'g'))].map((m) => m[1]).join('') + plain;
  if (days) {
    read = true;
    if (days.includes(day) && (!nths.length || nths.includes(Math.ceil(da / 7)))) return true;
  }
  return read ? false : null;
}

type Target = Pick<PlanEntry, 'date' | 'time' | 'end' | 'name' | 'place' | 'lat' | 'lng' | 'details' | 'meal' | 'category' | 'move' | 'transport' | 'scope'>;

/** 앞 일정에서 떠나 도착하는 때. 앞 일정의 끝 시각이 없으면 시작하자마자 떠난 것으로(가장 빠른 때) */
function reachItem(e: Target, prev: PlanEntry | undefined, start: number): { item?: CheckItem; arrive?: number } {
  const min = e.move?.min ?? Number.NaN;
  if (!prev || !Number.isFinite(min)) return {};
  const begin = at(prev.date, prev.transport?.arriveTime ? undefined : prev.time);
  if (begin === undefined) return {};
  let leave = at(prev.date, prev.end) ?? begin;
  if (leave < begin) leave += DAY;
  const arrive = leave + min;
  const slack = start - arrive;
  const base = { key: 'reach' as const, label: '도착 여유' };
  const how = `${prev.end ? `${clock(leave)} 끝` : `${clock(leave)} 시작`} + 이동 ${spanText(min)} → 빨라야 ${clock(arrive)} 도착`;
  if (slack < 0) return { arrive, item: { ...base, level: 'bad', text: `${spanText(-slack)} 늦습니다. 앞 일정 ${how}` } };
  if (!prev.end) return { arrive, item: slack < 30 ? { ...base, level: 'warn', text: `앞 일정에 머물 수 있는 시간이 ${spanText(slack)}뿐입니다. 앞 일정 ${how}` } : { ...base, level: 'ok', text: `앞 일정에 ${spanText(slack)}까지 머물 수 있습니다` } };
  return { arrive, item: slack < 10 ? { ...base, level: 'warn', text: `여유가 ${spanText(slack)}뿐입니다. 앞 일정 ${how}` } : { ...base, level: 'ok', text: `${spanText(slack)} 여유` } };
}

export interface CheckContext {
  prev?: PlanEntry;
  /** 이동 방법이 적혀 있지 않은 일정에서 주차를 볼지 */
  car: boolean;
  /** 문진표의 기다릴 수 있는 시간 */
  wait?: WaitLimit;
}

/** 일정 하나(후보도 같은 꼴로)를 살핀다. 심한 것부터 */
export function checkEntry(e: Target, { prev, car, wait }: CheckContext): CheckItem[] {
  if (e.transport) return [];
  const out: CheckItem[] = [];
  const add = (key: CheckItem['key'], label: string, level: CheckLevel, text: string) => out.push({ key, label, level, text });
  const c = checkOf(e.details);
  const d = e.details ?? {};
  const hoursText = str(d.hours) ?? str(d['운영시간']) ?? '';
  const closedText = str(d.closedDays) ?? str(d['휴무일']) ?? '';
  const event = c.event ?? EVENT.test(e.name);
  const meal = !!e.meal || e.category === 'meal' || /^(아침|점심|저녁|간식)\s*:/.test(e.name);
  const start = at(e.date, e.time);

  let arrive = start;
  if (start !== undefined) {
    const r = reachItem(e, prev, start);
    if (r.item) out.push(r.item);
    arrive = Math.max(start, r.arrive ?? start);
  }

  // 입장 마감 · 선착순
  const by = hm(c.entryBy);
  if (by !== undefined && arrive !== undefined) {
    const left = nearest(arrive, by) - arrive;
    if (left < 0) add('entry', '입장 마감', 'bad', `${clock(by)} 마감인데 ${clock(arrive)} 도착입니다`);
    else add('entry', '입장 마감', left < 30 ? 'warn' : 'ok', `${clock(by)} 마감 · ${spanText(left)} 앞서 도착`);
  } else if (by !== undefined) add('entry', '입장 마감', 'warn', `${clock(by)} 마감 · 일정에 시각을 적으면 맞는지 봅니다`);
  else if (c.entryBy) add('entry', '입장 마감', NONE.test(c.entryBy) ? 'ok' : 'warn', c.entryBy);
  else if (event) add('entry', '입장 마감', 'unknown', '입장 마감이 있는지 확인해 주세요');
  if (c.firstCome) add('first', '선착순', 'warn', ['인원이 차면 일찍 마감될 수 있습니다', c.entryNote].filter(Boolean).join(' · '));
  else if (c.firstCome === false) add('first', '선착순', 'ok', c.entryNote ?? '선착순 아님');
  else if (event) add('first', '선착순', 'unknown', c.entryNote ?? '선착순 · 인원 제한이 있는지 확인해 주세요');

  // 운영시간 · 브레이크타임 · 라스트오더
  const h = parseHours(hoursText);
  const minute = arrive === undefined ? undefined : arrive % DAY;
  if (hoursText) {
    if (h.allDay) add('hours', '운영시간', 'ok', '24시간');
    else if (!h.open.length) add('hours', '운영시간', 'unknown', `「${hoursText}」 직접 확인해 주세요`);
    else if (minute !== undefined) {
      const on = h.open.find((s) => inside(minute, s));
      if (!on) add('hours', '운영시간', h.open.length > 1 ? 'warn' : 'bad', `${clock(minute)}은 운영시간(${h.open.map((s) => `${clock(s.from)}~${clock(s.to)}`).join(', ')}) 밖입니다`);
      else {
        const left = on.to - (minute >= on.from ? minute : minute + DAY);
        const end = at(e.date, e.end);
        const stay = end === undefined ? 0 : (end < arrive! ? end + DAY : end) - arrive!;
        if (stay > left) add('hours', '운영시간', 'warn', `${clock(on.to)}에 닫아 끝 시각(${e.end})까지 있을 수 없습니다`);
        else if (left < 30) add('hours', '운영시간', 'warn', `닫기(${clock(on.to)}) ${spanText(left)} 전에 도착합니다`);
        else add('hours', '운영시간', 'ok', `${clock(on.from)}~${clock(on.to)}`);
      }
    }
  } else if (meal) add('hours', '운영시간', 'unknown', '운영시간을 확인해 주세요');

  const breaks = [...parseHours(c.breakTime).open, ...parseHours(c.breakTime).rest, ...h.rest];
  if (breaks.length && minute !== undefined) {
    const hit = breaks.find((s) => inside(minute, s));
    const s = hit ?? breaks[0];
    add('break', '브레이크타임', hit ? 'bad' : 'ok', `${hit ? `${clock(minute)}은 브레이크타임입니다 · ` : ''}${clock(s.from)}~${clock(s.to)}`);
  } else if (c.breakTime) add('break', '브레이크타임', NONE.test(c.breakTime) ? 'ok' : 'warn', c.breakTime);
  else if (meal) add('break', '브레이크타임', 'unknown', '브레이크타임이 있는지 확인해 주세요');

  const order = c.lastOrder ?? h.lastOrder;
  const last = hm(order);
  if (last !== undefined && arrive !== undefined) {
    const left = nearest(arrive, last) - arrive;
    add('order', '라스트오더', left < 0 ? 'bad' : left < 30 ? 'warn' : 'ok', left < 0 ? `${clock(last)}까지인데 ${clock(arrive)} 도착입니다` : `${clock(last)} · ${spanText(left)} 앞서 도착`);
  } else if (order) add('order', '라스트오더', NONE.test(order) ? 'ok' : 'warn', order);
  else if (meal) add('order', '라스트오더', 'unknown', '마지막 주문 시각을 확인해 주세요');

  // 웨이팅: 문진표에서 정한 시간과 견준다
  if (c.waitMin !== undefined) {
    const over = wait && (c.waitMin > wait.dropMin ? 'drop' : c.waitMin > wait.askMin ? 'ask' : null);
    add('wait', '웨이팅', over === 'drop' ? 'bad' : over === 'ask' ? 'warn' : 'ok',
      `예상 ${spanText(c.waitMin)}${over === 'drop' ? ` · 뺄 기준(${spanText(wait!.dropMin)})을 넘습니다` : over === 'ask' ? ` · 물어볼 기준(${spanText(wait!.askMin)})을 넘습니다` : ''}`);
  } else if (meal && wait) add('wait', '웨이팅', 'unknown', '그 시간대에 얼마나 기다리는지 확인해 주세요');

  // 정기휴일 · 공휴일
  if (closedText) {
    const shut = closedOn(closedText, e.date);
    add('closed', '휴무일', shut ? 'bad' : shut === null ? 'unknown' : 'ok', shut ? `가는 날이 쉬는 날입니다: ${closedText}` : shut === null ? `「${closedText}」 가는 날인지 확인해 주세요` : closedText);
  } else if (meal || hoursText) add('closed', '휴무일', 'unknown', '정기휴일을 확인해 주세요');
  const holiday = e.scope === 'overseas' ? undefined : KR_HOLIDAYS[e.date]?.[0];
  if (holiday && (meal || hoursText) && !c.checkedAt) add('closed', '공휴일', 'warn', `${holiday} 당일은 운영이 평소와 다를 수 있습니다`);

  // 주차: 자동차로 갈 때만
  if (e.move?.mode ? e.move.mode === 'car' : car) {
    const p = parkingOf(d.parking);
    const lots = (p?.lots ?? []).map((l) => {
      const km = typeof l.lat === 'number' && typeof l.lng === 'number' && typeof e.lat === 'number' && typeof e.lng === 'number' ? distanceKm([l.lat, l.lng], [e.lat, e.lng]) : undefined;
      return { l, walk: l.walkMin ?? (km === undefined ? undefined : Math.max(1, Math.round((km * 1.3) / 0.075))), km };
    });
    const first = lots[0];
    if (p?.onsite) add('parking', '주차', 'ok', ['주차공간 있음', p.note].filter(Boolean).join(' · '));
    else if (first) {
      const far = first.km === undefined ? '' : ` ${first.km < 1 ? `${Math.round(first.km * 100) * 10}m` : `${first.km.toFixed(1)}km`}`;
      add('parking', '주차', first.walk === undefined || first.walk > 15 ? 'warn' : 'ok',
        `${first.l.name}에서${far}${first.walk === undefined ? ' · 거리 모름' : ` · 걸어서 ${first.walk}분`}${lots.length > 1 ? ` · 다른 곳 ${lots.length - 1}` : ''}${p?.note ? ` · ${p.note}` : ''}`);
    } else add('parking', '주차', p?.note ? 'warn' : 'unknown', p?.note ?? '차 댈 곳을 정해 주세요');
  }

  if (c.notices.length) for (const n of c.notices) add('notice', '특별 공지', 'warn', n.text);
  else if (event && !c.checkedAt) add('notice', '특별 공지', 'unknown', '공식 공지(취소 · 통제 · 변경)를 확인해 주세요');
  return out.sort((a, b) => RANK[a.level] - RANK[b.level]);
}

/** 후보(Plan B ~)를 그 일정 자리에 놓고 본다. 이동 시간은 Plan A의 것이라 도착 여유는 보지 않는다 */
export const altTarget = (e: PlanEntry, alt: PlanAlternative): PlanEntry => ({ ...e, ...alt, id: e.id, move: e.move && { ...e.move, min: Number.NaN } });

/** 이 일정으로 오기 바로 앞 일정. 사이에 숙소에 들르면 거기서 출발하므로 없음 */
export function prevOf(entries: PlanEntry[], stays: Stay[], e: PlanEntry, party: Party | null = null): PlanEntry | undefined {
  // 일행이 갈라져 있으면 이 일정 대표의 앞 일정만
  const who = party?.lead(e);
  const t = at(e.date, e.time);
  if (t === undefined) return undefined;
  let best: { e: PlanEntry; t: number } | undefined;
  for (const x of pathOf(entries, party, who)) {
    if (x.id === e.id || x.cancelled || (x.branch && e.branch && x.branch !== e.branch)) continue;
    const xt = at(x.date, x.time);
    if (xt !== undefined && xt < t && (!best || xt > best.t)) best = { e: x, t: xt };
  }
  if (!best || t - best.t > 12 * 60) return undefined;
  const from = best;
  const slept = visitsOf(entries, stays, party).filter((_, i) => !who || party!.who({ id: `stay:${stays[i].id}`, who: stays[i].who }).includes(who)).flat().some((v) => {
    const st = at(v.date, v.time);
    return st === undefined ? v.date === from.e.date && e.date > from.e.date : st > from.t && st <= t;
  });
  return slept ? undefined : best.e;
}

export interface EntryReport {
  entry: PlanEntry;
  items: CheckItem[];
}
/** 오늘부터의 일정 가운데 살펴볼 것이 있는 것 */
export function checkPlan(plan: { entries: PlanEntry[]; stays?: Stay[]; travelers?: Traveler[]; basics?: { survey?: { wait?: WaitLimit }; companions?: { id: string; name: string }[] } }, car: boolean, today: string): EntryReport[] {
  const party = partyOf(plan.entries, peopleOf(plan), plan.stays);
  return plan.entries
    .filter((e) => e.date >= today && !e.transport && !e.cancelled)
    .map((entry) => ({ entry, items: checkEntry(entry, { prev: prevOf(plan.entries, plan.stays ?? [], entry, party), car, wait: plan.basics?.survey?.wait }) }))
    .filter((r) => r.items.some((i) => i.level !== 'ok'));
}
export const countLevel = (rs: EntryReport[], level: CheckLevel) => rs.reduce((n, r) => n + r.items.filter((i) => i.level === level).length, 0);
