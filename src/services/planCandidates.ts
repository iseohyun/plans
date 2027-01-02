import { parkingOf, type PlanAlternative, type PlanEntry } from '../types/plan';
import { sharesWho } from './party';

/**
 * 일정의 후보(Plan B ~) 다루기: 순서 바꾸기 · Plan A와 교체 · 다음 일정으로 넣기 · 지도의 짧은 설명 · 주차 한 줄.
 * 사용자 결정, 2026-12-31. 시험: scripts/candidate-test.mjs
 */

/** 「Plan C」처럼 차례를 뜻하는 이름표는 차례가 바뀌면 틀리므로 뺀다(직접 지은 이름표는 둔다) */
const freeLabel = (a: PlanAlternative): PlanAlternative => {
  if (!a.label || !/^\s*plan\s*[a-z]\d*\s*$/i.test(a.label)) return a;
  const { label: _drop, ...rest } = a;
  return rest;
};

/** from 자리의 후보를 to 자리로 */
export function moveAlternative(alts: PlanAlternative[], from: number, to: number): PlanAlternative[] {
  if (!alts[from] || to < 0 || to >= alts.length || from === to) return alts;
  const next = alts.slice();
  next.splice(to, 0, ...next.splice(from, 1));
  return next.map(freeLabel);
}

/** 후속 일정의 시각: 앞 일정이 끝나는 때(없으면 앞 일정의 시각). 그날 다음 일정보다 늦어지지 않게 */
function followTime(entries: PlanEntry[], i: number): string | undefined {
  const e = entries[i];
  const at = e.time && e.end && e.end > e.time ? e.end : e.time;
  const next = entries.slice(i + 1).find((x) => x.date === e.date && x.time && sharesWho(e, x));
  return at && next?.time && next.time < at ? next.time : at;
}

/**
 * 후보를 그 일정 바로 뒤의 새 일정으로 넣는다. 남은 후보들은 새 일정의 후보로 옮긴다.
 * 이동 메모는 옮기지 않는다(앞뒤 자리가 달라져 다시 찾아야 한다).
 */
export function addFollowUp(entries: PlanEntry[], entryId: string, altId: string, newEntryId: string): PlanEntry[] {
  const i = entries.findIndex((e) => e.id === entryId);
  const from = entries[i];
  const alt = from?.alternatives?.find((a) => a.id === altId);
  if (!from || !alt) throw new Error('넣을 후보를 찾지 못했습니다. 다른 곳에서 바꿨을 수 있습니다.');
  const rest = from.alternatives!.filter((a) => a !== alt).map(freeLabel);
  const { id: _id, label: _label, ...place } = alt;
  const time = followTime(entries, i);
  const added: PlanEntry = {
    ...place,
    id: newEntryId,
    date: from.date,
    ...(time ? { time } : {}),
    ...(from.category ? { category: from.category } : {}),
    ...(from.meal ? { meal: from.meal } : {}),
    ...(from.branch ? { branch: from.branch } : {}),
    ...(from.who ? { who: from.who } : {}),
    ...(rest.length ? { alternatives: rest } : {}),
  };
  const { alternatives: _moved, ...kept } = from;
  return [...entries.slice(0, i), kept, added, ...entries.slice(i + 1)];
}

/** 장소를 따라다니는 칸. 날짜 · 시각 · 분류 · 누구 · 이동은 일정에 남는다 */
const PLACE_KEYS = ['name', 'place', 'address', 'lat', 'lng', 'scope', 'regionCode', 'sigunguCode', 'country', 'area', 'memo', 'details', 'links'] as const;

const placeOf = (p: PlanEntry | PlanAlternative) =>
  Object.fromEntries(PLACE_KEYS.flatMap((k) => (p[k] === undefined ? [] : [[k, p[k]]]))) as Pick<PlanEntry, (typeof PLACE_KEYS)[number]>;

/** 후보와 Plan A의 장소를 맞바꾼다. Plan A였던 곳은 그 후보의 자리로 가므로, 같은 자리를 다시 바꾸면 처음으로 돌아온다 */
export function swapWithMain(entries: PlanEntry[], entryId: string, altId: string, demotedId: string): PlanEntry[] {
  const from = entries.find((e) => e.id === entryId);
  const alt = from?.alternatives?.find((a) => a.id === altId);
  if (!from || !alt) throw new Error('바꿀 후보를 찾지 못했습니다. 다른 곳에서 바꿨을 수 있습니다.');
  const kept = { ...from } as Partial<PlanEntry>;
  for (const k of PLACE_KEYS) delete kept[k];
  const next = {
    ...kept,
    ...placeOf(alt),
    alternatives: from.alternatives!.map((a) => (a === alt ? { id: demotedId, ...placeOf(from) } : a)),
  } as PlanEntry;
  return entries.map((e) => (e === from ? next : e));
}

/** 이 일정에 닿거나 여기서 떠나는 이동을 적어 두었는지(장소를 바꾸면 다시 봐야 한다) */
export function hasMovesAround(entries: PlanEntry[], entryId: string): boolean {
  const i = entries.findIndex((e) => e.id === entryId);
  const e = entries[i];
  if (!e) return false;
  const next = entries.slice(i + 1).find((x) => !x.cancelled && sharesWho(e, x));
  return !!(e.move || e.moveAfter || e.partyMoves?.length || (next?.date === e.date && (next.move || next.partyMoves?.length)));
}

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
type Place = Pick<PlanEntry, 'name' | 'memo' | 'details'>;

/** 지도 이름표에 덧붙이는 짧은 설명: 적어 둔 한 줄 소개 → 메뉴 → 메모 첫 문장 */
export function blurbOf(p: Place, max = 22): string {
  const d = p.details;
  const text = str(d?.summary) || str(d?.menuName) || str(d?.['메뉴명']) || str(p.memo).split(/\n|(?<=[.!?。])\s/)[0] || str(d?.menuDesc) || str(d?.['메뉴설명']);
  const line = text.replace(/\s+/g, ' ').replace(/\.$/, '');
  return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line;
}

/**
 * 그 일정에 차로 닿는지(「주차공간 있음」 배지를 보일지). 헤더의 기준이 대중교통이면 아니다.
 * 적어 둔 이동이 있으면 그것으로(택시는 댈 일이 없어 뺌), 없으면 헤더의 기준으로 정한다.
 */
export function comesByCar(move: { by?: string; mode?: string } | undefined, travelBy: 'car' | 'transit'): boolean {
  if (travelBy !== 'car') return false;
  const by = str(move?.by);
  if (/택시/.test(by)) return false;
  if (move?.mode) return move.mode === 'car';
  return by ? /자차|자가용|승용차|렌터카|렌트|자동차|드라이브/.test(by) : true;
}

/** 주차 한 줄. ok면 그곳에 댈 수 있음, 모르면 null */
export function parkingLine(p: Place): { ok: boolean; text: string } | null {
  const info = parkingOf(p.details?.parking);
  if (!info) return null;
  const lots = info.lots?.length ? `주변 주차장 ${info.lots.length}곳` : '';
  const text = [info.onsite ? '주차 가능' : lots, info.note].filter(Boolean).join(' · ');
  return { ok: !!info.onsite, text };
}
