import type { Move, PartyMove, PlanEntry, Stay, Traveler } from '../types/plan';
import { branchRoles } from '../components/branches';

/**
 * 일행이 갈라져 다니는 플랜(사용자 결정, 2027-01-01). 순수 함수, 시험: scripts/party-test.mjs
 * - 일정 · 숙소의 `who`(없으면 모두)가 하나뿐인 기준이다. 앞뒤 일정은 배열의 옆 칸이 아니라 「같은 사람의 앞뒤」로 센다.
 *   겹치는 사람이 없는 두 일정 사이에는 이동도 지도 선도 없다.
 * - 일정의 `move`는 대표(나, 내가 없으면 첫 사람)가 오는 이동이고, 다른 데서 오는 사람의 이동은 `partyMoves`에 둔다.
 * - 사람들은 나(`me`)와 문진을 부탁하는 일행(`basics.companions`)이다. 이름을 뺀 공유 사본만 `travelers`(A · B …)를 따로 갖는다.
 * - 일행을 적지 않은 옛 플랜의 「[일정 분리] · 갈래」는 두 사람(L · R)으로 읽는다. 갈라진 적이 없으면 party는 null이고 모두 한 줄이다.
 */
type Who = { id: string; who?: string[]; cancelled?: boolean };

export interface Party {
  /** 나를 맨 앞에 둔 사람들 */
  ids: string[];
  /** 일행을 적은 플랜이면 그 목록. 옛 갈래(L · R)로 읽은 것이면 없음 */
  travelers?: Traveler[];
  who(e: Who): string[];
  /** 그 일정의 `move` · `moveAfter`가 말하는 사람 */
  lead(e: Who): string;
}

export const TRAVELERS_MAX = 21;
const NAME_MAX = 30;
const ME: Traveler = { id: 'me', name: '나', me: true };

/** 이름을 따로 적지 않은 「나」 */
export const isPlainMe = (t: Traveler) => t.name === ME.name;

/** 파일의 `data.travelers` → 일행. 나(me)는 한 사람만, 정하지 않았으면 첫 사람 */
export function travelersOf(raw: unknown): Traveler[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: Traveler[] = [];
  let me = -1;
  for (const x of raw) {
    if (!x || typeof x !== 'object' || out.length >= TRAVELERS_MAX) continue;
    const { id, name, me: mine } = x as Record<string, unknown>;
    if (typeof id !== 'string' || !id.trim() || typeof name !== 'string' || !name.trim()) continue;
    if (out.some((t) => t.id === id.trim())) continue;
    if (mine === true && me < 0) me = out.length;
    out.push({ id: id.trim(), name: name.trim().slice(0, NAME_MAX) });
  }
  if (!out.length) return undefined;
  out[Math.max(0, me)].me = true;
  return out;
}

/** 이 플랜의 사람들: 나와 일행. 일행을 적지 않았으면 undefined */
export function peopleOf(plan: { travelers?: Traveler[]; basics?: { companions?: { id: string; name: string }[] } }): Traveler[] | undefined {
  const others = (plan.basics?.companions ?? []).map(({ id, name }) => ({ id, name }));
  return others.length ? [...(plan.travelers ?? [ME]), ...others] : plan.travelers;
}

/** 파일의 `who` → 사람 id들. 비었으면 undefined(모두) */
export function whoOf(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out = [...new Set(raw.filter((x): x is string => typeof x === 'string' && !!x.trim()).map((x) => x.trim()))];
  return out.length ? out : undefined;
}

export function partyMovesOf(raw: unknown): PartyMove[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out = raw.flatMap((x): PartyMove[] => {
    const who = whoOf((x as PartyMove | null)?.who);
    return who && (x.min !== undefined || x.by) ? [{ ...x, who }] : [];
  });
  return out.length ? out : undefined;
}

/** 갈라져 다니는 일행. 갈라진 일정도 숙소도 없으면 null */
export function partyOf(entries: PlanEntry[], travelers?: Traveler[], stays: Stay[] = []): Party | null {
  if (travelers && travelers.length > 1 && [...entries, ...stays].some((x) => x.who?.length)) {
    const list = [...travelers].sort((a, b) => Number(!!b.me) - Number(!!a.me));
    const ids = list.map((t) => t.id);
    // 일행을 적기 전에 나눠 둔 갈래: 왼쪽은 나, 오른쪽은 나머지
    const old = new Map<string, string[]>();
    branchRoles(entries).forEach((r, i) => {
      if (r === 'L') old.set(entries[i].id, [ids[0]]);
      if (r === 'R') old.set(entries[i].id, ids.slice(1));
    });
    const who = (e: Who) => {
      const mine = e.who ? ids.filter((id) => e.who!.includes(id)) : [];
      return mine.length ? mine : old.get(e.id) ?? ids;
    };
    return { ids, travelers: list, who, lead: (e) => who(e)[0] };
  }
  const roles = branchRoles(entries);
  if (!roles.some((r) => r === 'L' || r === 'R')) return null;
  const ids = ['L', 'R'];
  const side = new Map(entries.map((e, i) => [e.id, roles[i] === 'L' || roles[i] === 'R' ? roles[i] : '']));
  // 사람을 모르는 옛 플랜의 합체는 바로 앞 일정에서 온 것으로 적어 두었다
  const lead = new Map(entries.map((e, i) => [e.id, side.get(e.id) || (i > 0 && side.get(entries[i - 1].id)) || 'L']));
  return { ids, who: (e) => (side.get(e.id) ? [side.get(e.id)!] : ids), lead: (e) => lead.get(e.id) ?? 'L' };
}

export const nameOf = (party: Party | null, id: string) => party?.travelers?.find((t) => t.id === id)?.name ?? '';
export const namesOf = (party: Party | null, ids: string[]) => ids.map((id) => nameOf(party, id)).filter(Boolean).join(' · ');

/** 두 일정을 함께하는 사람이 있을 수 있는가(party를 모를 때) */
export const sharesWho = (a: Pick<PlanEntry, 'who'>, b: Pick<PlanEntry, 'who'>) => !a.who?.length || !b.who?.length || a.who.some((id) => b.who!.includes(id));

/** 한 사람의 일정만. person이 없거나 party가 null이면 그대로 */
export const pathOf = <T extends Who>(list: T[], party: Party | null, person?: string): T[] =>
  party && person ? list.filter((e) => party.who(e).includes(person)) : list;

/** 앞 자리 하나에서 오는 사람들. from은 목록의 번호, 앞이 없으면 -1 */
export interface Arrival {
  from: number;
  people: string[];
  /** 대표가 오는 길(이동은 `move`) */
  lead: boolean;
}

/** 목록의 자리마다 어디에서 오는가. 사람마다 앞 일정이 다르면 여럿이고, 대표의 것이 맨 앞. 처음 시작하는 사람은 from이 -1 */
export function arrivals(list: Who[], party: Party | null): Arrival[][] {
  if (!party) return list.map((_, i) => [{ from: i - 1, people: [], lead: true }]);
  const last = new Map<string, number>();
  return list.map((e, i) => {
    // 참여를 취소한 일정은 지나친다
    if (e.cancelled) return [];
    const out: Arrival[] = [];
    const lead = party.lead(e);
    for (const p of party.who(e)) {
      const from = last.get(p) ?? -1;
      const hit = out.find((a) => a.from === from);
      if (hit) hit.people.push(p);
      else out.push({ from, people: [p], lead: false });
      last.set(p, i);
    }
    const mine = out.findIndex((a) => a.people.includes(lead));
    out[mine].lead = true;
    return [out[mine], ...out.filter((_, k) => k !== mine)];
  });
}

/** 여기까지 오는 이동: 대표는 `move`(없으면 앞 일정의 `moveAfter`), 다른 사람은 `partyMoves` */
export function moveOf(e: Pick<PlanEntry, 'move' | 'partyMoves'>, a: Arrival): Move | undefined {
  return a.lead ? e.move : e.partyMoves?.find((m) => m.who.some((id) => a.people.includes(id)));
}

export type Turn = 'join' | 'split';
export const TURN_LABEL: Record<Turn, string> = { join: '합류', split: '분리' };

/**
 * 합류 · 분리: 직접 고른 것이 있으면 그것, 없으면 「누구」에서 읽는다.
 * 여기 모인 사람들의 앞 일정이 서로 다르면 합류, 뒤 일정이 서로 다르면 분리(돌아가는 날 저마다 떠나는 것도).
 */
export function turnsOf(list: PlanEntry[], party: Party | null): Turn[][] {
  if (!party?.travelers) return list.map(() => []);
  const came = arrivals(list, party);
  const next = new Map<string, number>();
  const apart: boolean[] = [];
  for (let i = list.length - 1; i >= 0; i--) {
    if (list[i].cancelled) continue;
    const who = party.who(list[i]);
    apart[i] = new Set(who.map((p) => next.get(p) ?? -1)).size > 1;
    for (const p of who) next.set(p, i);
  }
  return list.map((e, i) => {
    if (e.cancelled) return [];
    if (e.turn) return e.turn === 'none' ? [] : [e.turn];
    return [...(came[i].length > 1 ? (['join'] as const) : []), ...(apart[i] ? (['split'] as const) : [])];
  });
}

/** `partyMoves`에서 people의 이동만 바꾼다. 남는 것이 없으면 undefined */
export function changePartyMove(list: PartyMove[] | undefined, people: string[], change: (cur: Move | undefined) => Move | undefined): PartyMove[] | undefined {
  const cur = list?.find((m) => m.who.some((id) => people.includes(id)));
  const { who: _who, ...move } = cur ?? { who: [] };
  const next = change(cur ? move : undefined);
  const out = [...(list ?? []).filter((m) => m !== cur), ...(next ? [{ ...next, who: people }] : [])];
  return out.length ? out : undefined;
}

type ShareData = { travelers?: Traveler[]; basics?: unknown; entries: unknown[]; stays?: unknown[] };
/**
 * 공유 사본에 갈라진 일행을 옮긴다. 이름과 id는 A · B …로 바꾼다(동행자 이름은 넘기지 않는다).
 * 사본에 남은 일정 · 숙소에만 붙이고, 이동은 메모를 함께 보일 때만.
 */
export function shareParty<T extends ShareData>(from: ShareData, copy: T, memo: boolean): T {
  const list = peopleOf(from as Parameters<typeof peopleOf>[0]);
  if (!list || !partyOf(from.entries as PlanEntry[], list, from.stays as Stay[])?.travelers) return copy;
  type Item = { id: string; who?: string[]; turn?: string; partyMoves?: PartyMove[] };
  const code = new Map([...list].sort((a, b) => Number(!!b.me) - Number(!!a.me)).map((t, i) => [t.id, String.fromCharCode(65 + i)]));
  const coded = (who: string[] | undefined) => whoOf(who?.map((id) => code.get(id) ?? ''));
  const add = (items: unknown[] | undefined, source: unknown[] | undefined) =>
    (items as Item[] | undefined)?.map((x) => {
      const src = (source as Item[] | undefined)?.find((y) => y.id === x.id);
      const who = coded(src?.who);
      const moves = memo ? partyMovesOf(src?.partyMoves?.map((m) => ({ ...m, who: coded(m.who) ?? [] }))) : undefined;
      return { ...x, ...(who ? { who } : {}), ...(src?.turn ? { turn: src.turn } : {}), ...(moves ? { partyMoves: moves } : {}) };
    });
  return {
    ...copy,
    travelers: [...code.values()].map((id, i) => ({ id, name: id, ...(i ? {} : { me: true }) })),
    entries: add(copy.entries, from.entries)!,
    ...(copy.stays ? { stays: add(copy.stays, from.stays) } : {}),
  };
}

/** 일행 한 사람을 뺀 플랜. 그 사람 혼자의 일정 · 숙소가 있으면 까닭을 던진다(모두의 일정으로 바뀌어 버리므로) */
export function withoutPerson<T extends { entries: PlanEntry[]; stays: Stay[] }>(plan: T, id: string, name: string): T {
  const alone = [...plan.entries, ...plan.stays].filter((x) => x.who?.length && x.who.every((p) => p === id)).length;
  if (alone) throw new Error(`${name}만의 일정 · 숙소가 ${alone}개 있어 뺄 수 없습니다. 먼저 「누구」를 바꿔 주세요.`);
  const fix = <X extends { who?: string[] }>(x: X): X => (x.who?.includes(id) ? { ...x, who: x.who.filter((p) => p !== id) } : x);
  const entries = plan.entries.map((e) => {
    const out = fix(e);
    if (!out.partyMoves) return out;
    const { partyMoves, ...rest } = out;
    const left = partyMovesOf(partyMoves.map((m) => ({ ...m, who: m.who.filter((p) => p !== id) })));
    return left ? { ...rest, partyMoves: left } : rest;
  });
  return { ...plan, entries, stays: plan.stays.map(fix) };
}
