import type { Feed, FeedFlight, FeedItem, FeedPlace } from './feed';
import { mealAt, transportTitle, type EntryInput, type MealKind, type PlanEntry, type Stay, type StayInput, type Transport } from '../types/plan';

/**
 * 원본(읽기 주소의 일정) → plans 칸. 사용자 결정(2026-12-18):
 * - 일차 · 시작 → 날짜 · 시각, 끝 → 끝 시각(end), 메모 → 메모(memo), 제목 → 이름.
 * - 장소 → 장소 이름(한국어 이름, 없으면 현지 이름) · 좌표 · 주소(없으면 현지 이름). 이름과 같으면 장소 이름은 비운다.
 * - 이동 → 교통편(버스): 출발 → 도착, 도착 시각, 경유. 거리 · 걸리는 시간은 메모. 항공 → 교통편(비행기): 항공편 표에서 항공사 · 편명.
 * - 식사 → 끼니(조식 아침 · 중식 점심 · 석식 저녁). 관광 · 집합 · 수속 · 자유 · 숙소 → 보통 일정.
 * - 일자별 숙소 → 숙박(같은 숙소에 이어서 묵으면 하나로: 이름 · 주소 · 전화).
 * - 가져오지 않음: 일자별 식사 글 · 요약, 집결 정보(집합 일정에 있음), 시각 추정 표시.
 *
 * 지문(hash): 원본 지문(r)은 원본 항목과 그 항목이 쓰는 장소 · 항공편 · 날짜로, plans 값 지문(h)은 아래 *_KEYS 칸만으로 만든다.
 * 사람이 상자에서 고치지 않고 저장해도 같은 값이 되도록, 가져올 때 상자와 같은 방법으로 다듬는다(앞뒤 빈칸 · 좌표 6자리).
 */

/** 가져온 값 하나: 원본 항목 번호(숙박은 열쇠) · 원본 지문 · plans 값 */
export interface Mapped<T> {
  id: string;
  r: string;
  v: T;
}

export interface MappedFeed {
  entries: Mapped<EntryInput>[];
  stays: Mapped<StayInput>[];
  /** 가져오지 못한 것(날짜를 모르는 일차 등) */
  warnings: string[];
}

/** 일정에서 원본이 채우는 칸. 이 칸들만 견주고(내가 고쳤는지), 원본이 바뀌면 이 칸들만 바꾼다 */
export const ENTRY_KEYS = ['name', 'date', 'time', 'end', 'place', 'address', 'lat', 'lng', 'memo', 'meal', 'transport'] as const;
/** 교통편에서 원본이 채우는 칸. 좌석 · 승차권 · 결제처럼 내가 더한 칸은 견주지도 바꾸지도 않는다 */
export const TRANSPORT_KEYS = ['kind', 'carrier', 'number', 'from', 'via', 'to', 'arriveDate', 'arriveTime', 'memo'] as const;
/** 숙박에서 원본이 채우는 칸. 예약번호 · 가격처럼 내가 더한 칸은 견주지도 바꾸지도 않는다 */
export const STAY_KEYS = ['name', 'address', 'phone', 'checkIn', 'checkOut'] as const;

const MEAL_BY_NAME: Record<string, MealKind> = { 조식: 'breakfast', 중식: 'lunch', 석식: 'dinner' };
const KIND_NAME: Record<string, string> = {
  meet: '집합', task: '수속', flight: '항공', move: '이동', visit: '관광', meal: '식사', hotel: '숙소', free: '자유',
};

const round6 = (n: number) => Math.round(n * 1e6) / 1e6;
const text = (v: unknown) => (typeof v === 'string' ? v.replace(/\r\n?/g, '\n').trim() : '');
const opt = (v: unknown) => text(v) || undefined;

/** 「9:05」 → 「09:05」. 시각이 아니면 undefined */
function hhmm(v: unknown): string | undefined {
  const m = /^(\d{1,2}):(\d{2})$/.exec(text(v));
  if (!m) return undefined;
  const h = Number(m[1]);
  const min = Number(m[2]);
  return h < 24 && min < 60 ? `${String(h).padStart(2, '0')}:${m[2]}` : undefined;
}

function isDate(v: unknown): v is string {
  return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
}

/** 다음 날(YYYY-MM-DD) */
export function nextDay(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** 걸리는 시간: 45분, 1시간 20분 */
function dur(min: number) {
  const m = Math.round(min);
  if (m < 60) return `${m}분`;
  const h = Math.floor(m / 60);
  return `${h}시간${m % 60 ? ` ${m % 60}분` : ''}`;
}

const placeName = (p?: FeedPlace) => (p ? text(p.name) || text(p.ja) : '');
/** 주소: 원본 주소, 없으면 (한국어 이름과 다른) 현지 이름 — 지도 앱에서 찾기 좋게 */
function addressOf(p?: FeedPlace) {
  if (!p) return undefined;
  const addr = text(p.addr);
  if (addr) return addr;
  const ja = text(p.ja);
  return ja && ja !== text(p.name) && text(p.name) ? ja : undefined;
}
function pointOf(p?: FeedPlace) {
  if (!p || p.offmap || typeof p.lat !== 'number' || typeof p.lon !== 'number') return null;
  if (!Number.isFinite(p.lat) || !Number.isFinite(p.lon) || Math.abs(p.lat) > 90 || Math.abs(p.lon) > 180) return null;
  return { lat: round6(p.lat), lng: round6(p.lon) };
}
/** 장소 미정 메모 */
function tbdOf(p?: FeedPlace) {
  if (!p || !p.tbd) return '';
  return typeof p.tbd === 'string' && text(p.tbd) ? `장소 미정: ${text(p.tbd)}` : '장소 미정';
}

/** 정렬한 JSON(빈 칸은 뺌): 같은 값이면 늘 같은 글 */
export function stableJson(v: unknown): string {
  if (v === undefined) return '';
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map((x) => (x === undefined ? 'null' : stableJson(x))).join(',')}]`;
  const o = v as Record<string, unknown>;
  const keys = Object.keys(o).filter((k) => o[k] !== undefined && o[k] !== '').sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableJson(o[k])}`).join(',')}}`;
}

/** 짧은 해시(cyrb53, 36진수). 같은지 견주는 데만 쓴다 */
export function hashOf(s: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const ch = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

/** 교통편에서 원본이 채우는 칸만 */
export function pickTransport(t?: Transport): Partial<Transport> | undefined {
  if (!t) return undefined;
  const out: Record<string, unknown> = {};
  for (const k of TRANSPORT_KEYS) {
    let v: unknown = t[k];
    // 경유는 상자가 저장하는 모양(시각이 없으면 이름만)으로
    if (k === 'via' && Array.isArray(v)) {
      const via = (v as (string | { place?: string; time?: string })[])
        .map((x) => (typeof x === 'string' ? { place: x.trim() } : { place: (x.place ?? '').trim(), time: x.time || undefined }))
        .filter((x) => x.place);
      v = via.length ? via : undefined;
    }
    if (typeof v === 'string') v = v.trim() || undefined;
    if (v !== undefined) out[k] = v;
  }
  return out as Partial<Transport>;
}

/** 일정의 plans 값 지문: 원본이 채우는 칸만 */
export function entryHash(e: Partial<PlanEntry>): string {
  const o: Record<string, unknown> = {};
  for (const k of ENTRY_KEYS) {
    const v = k === 'transport' ? pickTransport(e.transport) : e[k];
    o[k] = typeof v === 'string' ? v.trim() || undefined : v;
  }
  return hashOf(stableJson(o));
}

/** 숙박의 plans 값 지문: 원본이 채우는 칸만 */
export function stayHash(s: Partial<Stay>): string {
  const o: Record<string, unknown> = {};
  for (const k of STAY_KEYS) o[k] = typeof s[k] === 'string' ? (s[k] as string).trim() || undefined : s[k];
  return hashOf(stableJson(o));
}

/** 항공 항목에 맞는 항공편 표 줄: 같은 날 · 같은 출발 시각, 없으면 같은 날 하나뿐인 편 */
function flightFor(flights: FeedFlight[], date: string, s?: string): FeedFlight | undefined {
  const sameDay = flights.filter((f) => f.date === date);
  return sameDay.find((f) => s && hhmm(f.dep) === s) ?? (sameDay.length === 1 ? sameDay[0] : undefined);
}

/** 빈 칸(undefined)은 뺀다: Firestore 배열 안 객체 · 지문을 늘 같게 */
function clean<T extends object>(o: T): T {
  for (const k of Object.keys(o) as (keyof T)[]) if (o[k] === undefined) delete o[k];
  return o;
}

function mapItem(it: FeedItem, date: string, places: Record<string, FeedPlace>, flights: FeedFlight[]): Mapped<EntryInput> {
  const s = hhmm(it.s);
  const e = hhmm(it.e);
  const title = text(it.title);
  const note = text(it.note);
  const kind = it.kind ?? '';
  const P = (k?: string) => (k ? places[k] : undefined);
  let v: EntryInput;
  let flight: FeedFlight | undefined;
  if (kind === 'move' || kind === 'flight') {
    const from = placeName(P(it.from)) || undefined;
    const to = placeName(P(it.to)) || undefined;
    const via = placeName(P(it.via));
    const route = from && to ? `${from} → ${to}` : '';
    flight = kind === 'flight' ? flightFor(flights, date, s) : undefined;
    const info = [typeof it.km === 'number' && it.km > 0 ? `약 ${it.km}km` : '', typeof it.min === 'number' && it.min > 0 ? dur(it.min) : ''].filter(Boolean).join(' · ');
    const team = flight?.team ? `팀: ${text(flight.team)}` : '';
    const transport = clean<Transport>({
      kind: kind === 'flight' ? 'flight' : 'bus',
      carrier: flight?.airline ? text(flight.airline) : title && title !== route ? title : undefined,
      number: flight?.no ? text(flight.no) || undefined : undefined,
      from,
      via: via ? [{ place: via }] : undefined,
      to,
      arriveDate: e && s && e < s ? nextDay(date) : undefined,
      arriveTime: e && e !== s ? e : hhmm(flight?.arr),
      memo: [info, team, tbdOf(P(it.from)), tbdOf(P(it.to)), note].filter(Boolean).join('\n') || undefined,
    });
    v = clean<EntryInput>({ name: transportTitle(transport), date, time: s, transport });
  } else {
    const p = P(it.place);
    const pname = placeName(p);
    const name = title || pname || KIND_NAME[kind] || '일정';
    const pt = pointOf(p);
    const meal = kind === 'meal' ? MEAL_BY_NAME[text(it.meal)] ?? mealAt(s) : undefined;
    v = clean<EntryInput>({
      name,
      date,
      time: s,
      // 끝 시각은 시작 시각이 있을 때만(일정 상자와 같게)
      end: s && e && e !== s ? e : undefined,
      place: pname && pname !== name ? pname : undefined,
      address: addressOf(p),
      lat: pt?.lat,
      lng: pt?.lng,
      memo: [tbdOf(p), note].filter(Boolean).join('\n') || undefined,
      meal,
    });
  }
  // 원본 지문: 항목(번호 빼고)과 그 항목이 쓰는 장소 · 항공편 · 날짜. 장소 이름 · 좌표가 바뀌어도 「바뀜」
  const raw: Record<string, unknown> = { ...it };
  delete raw.id;
  const r = hashOf(stableJson({ raw, date, place: P(it.place), from: P(it.from), to: P(it.to), via: P(it.via), flight }));
  return { id: String(it.id), r, v };
}

/** 원본 일정 전체를 plans 일정 · 숙박으로 옮긴다(지역 코드는 좌표로 따로 정한다) */
export function mapFeed(feed: Feed): MappedFeed {
  const it = feed.itinerary ?? {};
  const dates = Array.isArray(it.dates) ? it.dates : [];
  const places = it.places && typeof it.places === 'object' ? it.places : {};
  const flights = Array.isArray(it.flights) ? it.flights : [];
  const warnings: string[] = [];
  const entries: Mapped<EntryInput>[] = [];
  const ids = new Set<string>();
  for (const item of Array.isArray(it.items) ? it.items : []) {
    if (!item || typeof item.id !== 'number') {
      warnings.push(`번호 없는 일정 「${text(item?.title) || '?'}」은 가져오지 않았습니다.`);
      continue;
    }
    const date = dates[(item.d ?? 0) - 1];
    if (!isDate(date)) {
      warnings.push(`${item.d}일차(날짜 모름) 「${text(item.title) || '?'}」은 가져오지 않았습니다.`);
      continue;
    }
    const m = mapItem(item, date, places, flights);
    if (ids.has(m.id)) continue;
    ids.add(m.id);
    entries.push(m);
  }
  // 일자별 숙소 → 숙박: 같은 숙소에 이어서 묵은 밤은 하나로
  const stays: Mapped<StayInput>[] = [];
  const nights = (Array.isArray(it.days) ? it.days : [])
    .filter((d) => d && typeof d.d === 'number' && d.hotel && isDate(dates[d.d - 1]))
    .sort((a, b) => a.d - b.d);
  for (let i = 0; i < nights.length; ) {
    const key = nights[i].hotel as string;
    let j = i;
    while (j + 1 < nights.length && nights[j + 1].hotel === key && nights[j + 1].d === nights[j].d + 1) j++;
    const checkIn = dates[nights[i].d - 1];
    const lastNight = dates[nights[j].d - 1];
    const after = dates[nights[j].d];
    const checkOut = isDate(after) && after > lastNight ? after : nextDay(lastNight);
    const p = places[key];
    const v = clean<StayInput>({
      name: placeName(p) || key,
      address: addressOf(p),
      phone: opt(p?.tel),
      checkIn,
      checkOut,
    });
    stays.push({ id: `h:${key}@${checkIn}`, r: hashOf(stableJson({ key, place: p, checkIn, checkOut })), v });
    i = j + 1;
  }
  return { entries, stays, warnings };
}
