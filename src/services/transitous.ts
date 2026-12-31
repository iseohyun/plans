/**
 * 일본 철도 편 찾기 — Transitous(자원봉사로 운영하는 공개 길찾기, MOTIS API).
 * - 교통편 서랍에서 「대중교통」 · 「KTX · 기차」를 골랐을 때만 두 지점의 좌표와 시각을 보낸다(이름 · 플랜 내용은 보내지 않음).
 * - 이용 규칙(https://transitous.org/api/): 비상업 · 오픈소스 앱, 출처 링크 표시, 자료를 긁어 모으지 않기.
 *   그래서 한 번에 하나만 부르고, 같은 검색은 기억해 둔 답을 쓰고, 고른 편만 플랜에 저장한다.
 * - 버스는 찾지 않는다(사용자 결정, 2026-12-30).
 * - 시간표는 약 80일 뒤까지만 있다. 그보다 먼 날 · 지난 날은 같은 요일의 시간표로 찾고 `usedDate`로 알린다.
 */
import type { MoveFare, TransitRailLeg } from '../types/plan';
import { estimateJapanFare, isExpressName, type FareLeg } from './japanFare';

const API = 'https://api.transitous.org/api/v5/plan';
export const TRANSITOUS_SOURCES_URL = 'https://transitous.org/sources/';
const TIMEOUT_MS = 15_000;
/** 역까지 걷는 시간 상한(초) */
const MAX_WALK_S = 1800;
/** 갈아타는 최소 시간(분). 서버 기본은 2분이라 처음 가는 역에서 놓치기 쉽다 */
const MIN_TRANSFER_MIN = 7;
const MAX_ITEMS = 5;
const MODES = 'RAIL,TRAM,FUNICULAR';
const MODES_NO_SHINKANSEN = 'REGIONAL_FAST_RAIL,REGIONAL_RAIL,SUBURBAN,SUBWAY,TRAM,FUNICULAR';
/** 묻는 시각에서 이보다 멀리 떨어진 편은 그날의 편이 아니다(시간표가 빈 날 다음 날 편이 오는 것 막기) */
const MAX_GAP_MS = 6 * 3600_000;
/** 구간 하나에 저장할 선로 좌표 수 상한 */
const MAX_TRACK_PTS = 80;
const DAY_MS = 86_400_000;
const JST_MS = 9 * 3600_000;

export interface RailPoint {
  lat: number;
  lng: number;
  /** YYYY-MM-DD(숙소처럼 날짜가 없는 곳은 비움) */
  date?: string;
  time?: string;
  end?: string;
}

export interface RailQueryTime {
  date: string;
  time: string;
  arriveBy: boolean;
}

export interface RailItinerary {
  dep: string;
  arr: string;
  /** 문에서 문까지(기다림 포함) 분 */
  min: number;
  transfers: number;
  walkFromMin: number;
  walkFromKm: number;
  walkToMin: number;
  walkToKm: number;
  legs: TransitRailLeg[];
  fare: MoveFare;
}

export type RailSearchResult =
  | { ok: true; items: RailItinerary[]; query: RailQueryTime; usedDate: string }
  | { ok: false; reason: 'none' | 'unreachable' };

/* ---------- 날짜 · 시각(일본 시각) ---------- */

const HHMM = /^\d{1,2}:\d{2}$/;
const cleanTime = (t?: string) => (t && HHMM.test(t.trim()) ? t.trim().padStart(5, '0') : undefined);
const dayMs = (date: string) => Date.parse(`${date}T00:00:00Z`);
export const addDays = (date: string, n: number) => new Date(dayMs(date) + n * DAY_MS).toISOString().slice(0, 10);
const jstToday = (now = Date.now()) => new Date(now + JST_MS).toISOString().slice(0, 10);
const jstClock = (iso: string) => new Date(Date.parse(iso) + JST_MS).toISOString().slice(11, 16);

/**
 * 언제로 찾을지: 앞 일정의 끝 시각이 있으면 그때 떠나고, 없으면 다음 일정 시각까지 닿는 편을 찾는다.
 * 둘 다 없으면 앞 일정 시각, 그것도 없으면 09:00에 떠난다.
 */
export function railQueryTime(from: RailPoint, to: RailPoint, now = Date.now()): RailQueryTime {
  const fromTime = cleanTime(from.time);
  const fromEnd = cleanTime(from.end);
  const toTime = cleanTime(to.time);
  const date = from.date ?? to.date ?? jstToday(now);
  if (from.date && fromEnd) {
    const overnight = !!fromTime && fromEnd < fromTime;
    return { date: overnight ? addDays(from.date, 1) : from.date, time: fromEnd, arriveBy: false };
  }
  if (to.date && toTime && !(from.date === to.date && fromTime && toTime <= fromTime)) {
    return { date: to.date, time: toTime, arriveBy: true };
  }
  if (from.date && fromTime) return { date: from.date, time: fromTime, arriveBy: false };
  return { date: to.date ?? date, time: '09:00', arriveBy: false };
}

/** [first, last] 안에서 date와 같은 요일인 날. 앞쪽이면 가장 이른 날, 뒤쪽이면 가장 늦은 날 */
export function sameWeekdayWithin(date: string, first: string, last: string): string {
  if (date < first) {
    const gap = Math.round((dayMs(first) - dayMs(date)) / DAY_MS);
    return addDays(date, Math.ceil(gap / 7) * 7);
  }
  if (date > last) {
    const gap = Math.round((dayMs(date) - dayMs(last)) / DAY_MS);
    return addDays(date, -Math.ceil(gap / 7) * 7);
  }
  return date;
}

/* ---------- 이름 다듬기 ---------- */

const TRAIN_KO: Array<[string, string]> = [
  ['みやこ路快速', '미야코지 쾌속'],
  ['サンダーバード', '선더버드'],
  ['成田エクスプレス', '나리타 익스프레스'],
  ['スカイライナー', '스카이라이너'],
  ['エアポート', '에어포트'],
  ['ラピートα', '라피트α'],
  ['ラピートβ', '라피트β'],
  ['ラピート', '라피트'],
  ['ソニック', '소닉'],
  ['はやぶさ', '하야부사'],
  ['やまびこ', '야마비코'],
  ['たにがわ', '다니가와'],
  ['かがやき', '가가야키'],
  ['はくたか', '하쿠타카'],
  ['のぞみ', '노조미'],
  ['ひかり', '히카리'],
  ['こだま', '고다마'],
  ['みずほ', '미즈호'],
  ['さくら', '사쿠라'],
  ['つばめ', '쓰바메'],
  ['はやて', '하야테'],
  ['なすの', '나스노'],
  ['つばさ', '쓰바사'],
  ['こまち', '고마치'],
  ['つるぎ', '쓰루기'],
  ['あさま', '아사마'],
  ['かもめ', '가모메'],
  ['はるか', '하루카'],
  ['くろしお', '구로시오'],
  ['とき', '도키'],
];

/** 열차 이름: 잘 알려진 이름은 한국어로, 나머지는 원래 이름 그대로 */
export function trainNameKo(raw: string): string {
  // 앞에 붙는 노선 기호 한 글자(전각 Ｄ みやこ路快速)는 뺀다
  const s = raw.normalize('NFKC').trim().replace(/^[A-Z](?=[\u3040-\u30ff\u4e00-\u9fff])/, '');
  const hit = TRAIN_KO.find(([ja]) => s.startsWith(ja));
  if (!hit) return s;
  const rest = s.slice(hit[0].length).trim();
  const no = rest.match(/^(\d+)号$/);
  return [hit[1], no ? `${no[1]}호` : rest].filter(Boolean).join(' ');
}

/** 전국 철도 자료는 이름 없는 열차에 내부 번호(594540)를 넣어 준다. 이용자가 볼 이름이 아니다 */
const isInternalNo = (s: string) => /^\d{4,}$/.test(s);

/* ---------- 응답 → 후보 ---------- */

interface ApiPlace {
  name: string;
  lat: number;
  lon: number;
}
interface ApiLeg {
  mode: string;
  from: ApiPlace;
  to: ApiPlace;
  startTime: string;
  endTime: string;
  duration: number;
  distance?: number;
  headsign?: string;
  agencyName?: string;
  routeShortName?: string;
  routeLongName?: string;
  routeColor?: string;
  cancelled?: boolean;
  intermediateStops?: ApiPlace[];
  legGeometry?: { points: string; precision: number };
}
interface ApiItinerary {
  startTime: string;
  endTime: string;
  duration: number;
  legs: ApiLeg[];
}
interface ApiPlan {
  error?: string;
  itineraries?: ApiItinerary[];
}

export function decodePolyline(text: string, precision: number): Array<{ lat: number; lng: number }> {
  const out: Array<{ lat: number; lng: number }> = [];
  const f = 10 ** precision;
  let i = 0;
  let lat = 0;
  let lng = 0;
  const next = () => {
    let shift = 0;
    let value = 0;
    let b = 0;
    do {
      b = text.charCodeAt(i++) - 63;
      value |= (b & 31) << shift;
      shift += 5;
    } while (b >= 32 && i < text.length);
    return value & 1 ? ~(value >> 1) : value >> 1;
  };
  while (i < text.length) {
    lat += next();
    lng += next();
    out.push({ lat: lat / f, lng: lng / f });
  }
  return out;
}

const round5 = (n: number) => Math.round(n * 1e5) / 1e5;

/** 꺾인 정도가 큰 점부터 남겨 max개 이하로 줄인다(Douglas-Peucker 순서) */
export function thinTrack(pts: Array<{ lat: number; lng: number }>, max = MAX_TRACK_PTS) {
  const keep = new Set([0, pts.length - 1]);
  const farthest = (a: number, b: number) => {
    const A = pts[a];
    const B = pts[b];
    const dx = B.lng - A.lng;
    const dy = B.lat - A.lat;
    const l2 = dx * dx + dy * dy;
    let d = 0;
    let at = -1;
    for (let k = a + 1; k < b; k++) {
      const px = pts[k].lng - A.lng;
      const py = pts[k].lat - A.lat;
      const t = l2 ? Math.max(0, Math.min(1, (px * dx + py * dy) / l2)) : 0;
      const e = Math.hypot(px - t * dx, py - t * dy);
      if (e > d) {
        d = e;
        at = k;
      }
    }
    return { a, b, d, at };
  };
  let parts = pts.length > 2 ? [farthest(0, pts.length - 1)] : [];
  while (keep.size < max && parts.length) {
    const worst = parts.reduce((x, y) => (y.d > x.d ? y : x));
    // 약 10m보다 덜 꺾이면 더 넣지 않는다
    if (worst.at < 0 || worst.d < 0.0001) break;
    keep.add(worst.at);
    parts = parts.filter((p) => p !== worst).concat(farthest(worst.a, worst.at), farthest(worst.at, worst.b));
  }
  return [...keep].sort((x, y) => x - y).map((k) => ({ lat: round5(pts[k].lat), lng: round5(pts[k].lng) }));
}

const isWalk = (l: ApiLeg) => l.mode === 'WALK';
/** 원래 열차 이름(내부 번호는 뺌) */
function rawTrainName(l: ApiLeg): string {
  const short = (l.routeShortName ?? '').trim();
  return (l.routeLongName ?? '').trim() || (isInternalNo(short) ? '' : short);
}
const isHighspeed = (l: ApiLeg) => l.mode === 'HIGHSPEED_RAIL';
const isExpress = (l: ApiLeg) => !isHighspeed(l) && isExpressName(rawTrainName(l).normalize('NFKC'));
/** 따로 내는 돈의 정도: 0 운임만 · 1 특급 · 2 신칸센 */
const extraClass = (l: ApiLeg) => (isHighspeed(l) ? 2 : isExpress(l) ? 1 : 0);
const trackOf = (l: ApiLeg) => (l.legGeometry?.points ? decodePolyline(l.legGeometry.points, l.legGeometry.precision) : []);
const toFareLeg = (l: ApiLeg): FareLeg => ({
  agency: l.agencyName ?? '',
  train: rawTrainName(l).normalize('NFKC'),
  highspeed: isHighspeed(l),
  stops: [l.from, ...(l.intermediateStops ?? []), l.to].map((p) => ({ name: p.name, lat: p.lat, lng: p.lon })),
  track: trackOf(l),
});
const mins = (s: number) => Math.round(s / 60);

function toRailLeg(l: ApiLeg): TransitRailLeg {
  const named = rawTrainName(l);
  const headsign = (l.headsign ?? '').replace(/【[^】]*】/g, '').trim();
  const track = trackOf(l);
  const leg: TransitRailLeg = {
    name: named ? trainNameKo(named) : l.agencyName || '철도',
    named: !!named,
    highspeed: isHighspeed(l),
    fromName: l.from.name,
    fromLat: round5(l.from.lat),
    fromLng: round5(l.from.lon),
    toName: l.to.name,
    toLat: round5(l.to.lat),
    toLng: round5(l.to.lon),
    dep: jstClock(l.startTime),
    arr: jstClock(l.endTime),
    min: Math.max(1, mins(l.duration)),
    stopsCount: (l.intermediateStops?.length ?? 0) + 1,
  };
  if (isExpress(l)) leg.express = true;
  if (l.agencyName) leg.operator = l.agencyName;
  if (headsign) leg.headsign = headsign;
  if (l.routeColor && /^[0-9a-f]{6}$/i.test(l.routeColor)) leg.color = `#${l.routeColor}`;
  if (track.length >= 2) leg.pts = thinTrack(track);
  return leg;
}

export function parseItineraries(plan: ApiPlan, query: RailQueryTime): RailItinerary[] {
  const asked = Date.parse(`${query.date}T${query.time}:00+09:00`);
  const rows = (plan.itineraries ?? [])
    .filter((it) => {
      const rail = it.legs.filter((l) => !isWalk(l));
      if (!rail.length || rail.some((l) => l.cancelled)) return false;
      const at = Date.parse(query.arriveBy ? it.endTime : it.startTime);
      return Math.abs(at - asked) <= MAX_GAP_MS;
    })
    .map((it) => {
      const rail = it.legs.filter((l) => !isWalk(l));
      const first = it.legs[0];
      const last = it.legs[it.legs.length - 1];
      return {
        start: Date.parse(it.startTime),
        end: Date.parse(it.endTime),
        cls: Math.max(...rail.map(extraClass)),
        item: {
          dep: jstClock(it.startTime),
          arr: jstClock(it.endTime),
          min: Math.max(1, mins(it.duration)),
          transfers: rail.length - 1,
          walkFromMin: isWalk(first) ? mins(first.duration) : 0,
          walkFromKm: isWalk(first) ? (first.distance ?? 0) / 1000 : 0,
          walkToMin: isWalk(last) ? mins(last.duration) : 0,
          walkToKm: isWalk(last) ? (last.distance ?? 0) / 1000 : 0,
          legs: rail.map(toRailLeg),
          fare: estimateJapanFare(rail.map(toFareLeg)),
        } satisfies RailItinerary,
      };
    });
  // 더 늦게 떠나 더 일찍 닿고 환승도 많지 않은 편이 있으면 뺀다. 다만 더 비싼 열차에 밀려 싼 편이 사라지지는 않게
  const best = rows.filter(
    (r, i) =>
      !rows.some((o, j) => {
        if (i === j || o.start < r.start || o.end > r.end || o.item.transfers > r.item.transfers || o.cls > r.cls) return false;
        const same = o.start === r.start && o.end === r.end && o.item.transfers === r.item.transfers && o.cls === r.cls;
        return !same || j < i;
      }),
  );
  best.sort((a, b) => (query.arriveBy ? b.start - a.start || a.end - b.end : a.end - b.end || b.start - a.start));
  return best.slice(0, MAX_ITEMS).map((r) => r.item);
}

/* ---------- 받기 ---------- */

/** 시간표가 있는 마지막 날. 벗어난 날짜를 물었을 때 서버가 알려 준다 */
let timetableEnd: string | null = null;
const cache = new Map<string, RailSearchResult>();
let current: { key: string; ctl: AbortController; run: Promise<RailSearchResult> } | null = null;

export function windowEnd(error?: string): string | null {
  const m = error?.match(/timetable window \[\S+ \S+, (\d{4}-\d{2}-\d{2})/);
  // 끝은 그날 0시(빠짐). 밤을 넘기는 편까지 들도록 하루 더 당긴다
  return m ? addDays(m[1], -2) : null;
}

async function fetchPlan(from: RailPoint, to: RailPoint, q: RailQueryTime, modes: string, signal: AbortSignal): Promise<ApiPlan> {
  const params = new URLSearchParams({
    fromPlace: `${round5(from.lat)},${round5(from.lng)}`,
    toPlace: `${round5(to.lat)},${round5(to.lng)}`,
    time: new Date(`${q.date}T${q.time}:00+09:00`).toISOString(),
    arriveBy: String(q.arriveBy),
    transitModes: modes,
    language: 'ja',
    minTransferTime: String(MIN_TRANSFER_MIN),
    numItineraries: String(MAX_ITEMS),
    maxPreTransitTime: String(MAX_WALK_S),
    maxPostTransitTime: String(MAX_WALK_S),
  });
  const res = await fetch(`${API}?${params}`, { signal });
  const body = (await res.json()) as ApiPlan;
  if (!res.ok && !windowEnd(body.error)) throw new Error(`transitous ${res.status}`);
  return body;
}

async function search(from: RailPoint, to: RailPoint, query: RailQueryTime, modes: string, signal: AbortSignal): Promise<RailSearchResult> {
  const today = jstToday();
  let used = sameWeekdayWithin(query.date, today, timetableEnd ?? '9999-12-31');
  let body = await fetchPlan(from, to, { ...query, date: used }, modes, signal);
  const end = windowEnd(body.error);
  if (end) {
    timetableEnd = end;
    used = sameWeekdayWithin(query.date, today, end);
    body = await fetchPlan(from, to, { ...query, date: used }, modes, signal);
    if (windowEnd(body.error)) return { ok: false, reason: 'none' };
  }
  const items = parseItineraries(body, { ...query, date: used });
  return items.length ? { ok: true, items, query, usedDate: used } : { ok: false, reason: 'none' };
}

/** 두 지점 사이 철도 편. 새로 찾으면 앞서 찾던 것은 멈춘다(서버에 한 번에 하나만) */
export function searchJapanRail(from: RailPoint, to: RailPoint, opts: { noShinkansen?: boolean } = {}): Promise<RailSearchResult> {
  const query = railQueryTime(from, to);
  const key = [from.lat.toFixed(4), from.lng.toFixed(4), to.lat.toFixed(4), to.lng.toFixed(4), query.date, query.time, query.arriveBy, !!opts.noShinkansen].join('|');
  const saved = cache.get(key);
  if (saved) return Promise.resolve(saved);
  if (current?.key === key) return current.run;
  current?.ctl.abort();
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  const run = search(from, to, query, opts.noShinkansen ? MODES_NO_SHINKANSEN : MODES, ctl.signal)
    .then((r) => {
      cache.set(key, r);
      return r;
    })
    .catch((): RailSearchResult => ({ ok: false, reason: 'unreachable' }))
    .finally(() => {
      clearTimeout(timer);
      if (current?.ctl === ctl) current = null;
    });
  current = { key, ctl, run };
  return run;
}
