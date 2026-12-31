import type { CancelledMoves, Move, PlanEntry, Stay, Traveler } from '../types/plan';
import { changePartyMove, partyOf } from './party';
import { neighborsOf, savedMove, type StayPoints } from './stayOrder';

/**
 * 일정 참여 취소 · 다시 참여(순수 함수, 시험: scripts/cancel-test.mjs).
 * 취소하면 그 일정으로 오고 가는 이동을 지우고, 앞뒤 일정은 서로 바로 이어진 것으로 본다(stayOrder.ts의 neighborsOf).
 * 일행이 갈라져 있으면 그 일정을 하는 사람마다 자기 앞뒤를 본다.
 * 지운 이동은 취소한 일정의 cancelledMoves에 두었다가, 다시 참여하면 앞 자리가 그대로인 것만 되돌린다.
 */

const NO_POINTS: StayPoints = new Map();

function without(e: PlanEntry, ...keys: (keyof PlanEntry)[]): PlanEntry {
  const out = { ...e };
  for (const k of keys) delete out[k];
  return out;
}
interface Slot {
  id: string;
  field: 'move' | 'moveAfter';
  /** 그 일정의 대표가 아닌 이 사람의 이동(partyMoves) */
  person?: string;
}
const put = (e: PlanEntry, { field, person }: Omit<Slot, 'id'>, move: Move | undefined): PlanEntry => {
  if (!person) return move ? { ...e, [field]: move } : without(e, field);
  const partyMoves = changePartyMove(e.partyMoves, [person], () => move);
  return partyMoves ? { ...e, partyMoves } : without(e, 'partyMoves');
};

/** 이 일정과 맞닿은 이동 자리: 이 일정에서 떠나는 뒤 일정의 move, 이 일정으로 오는 앞 일정의 moveAfter */
function touching(entries: PlanEntry[], stays: Stay[], id: string, people?: Traveler[]): Slot[] {
  const party = partyOf(entries, people, stays);
  const self = entries.find((e) => e.id === id)!;
  const real = (x?: PlanEntry) => (x ? entries.find((e) => e.id === x.id) : undefined);
  const out: Slot[] = [];
  for (const who of party ? party.who(self) : [undefined]) {
    const { prev, next } = neighborsOf(entries, stays, NO_POINTS, id, party, who);
    const [p, n] = [real(prev), real(next)];
    const lead = (e: PlanEntry) => !who || party!.lead(e) === who;
    if (n && neighborsOf(entries, stays, NO_POINTS, n.id, party, who).prev?.id === id) out.push({ id: n.id, field: 'move', ...(lead(n) ? {} : { person: who }) });
    if (p && lead(p) && neighborsOf(entries, stays, NO_POINTS, p.id, party, who).next?.id === id) out.push({ id: p.id, field: 'moveAfter' });
  }
  return out;
}

export function cancelEntry(entries: PlanEntry[], stays: Stay[], id: string, people?: Traveler[]): PlanEntry[] {
  const e = entries.find((x) => x.id === id);
  if (!e) throw new Error('고칠 일정을 찾지 못했습니다. 다른 곳에서 지웠을 수 있습니다.');
  if (e.cancelled) return entries;
  const { prev, next } = neighborsOf(entries, stays, NO_POINTS, id, partyOf(entries, people, stays));
  const slots = touching(entries, stays, id, people);
  const others = slots.flatMap((s) => {
    const move = savedMove(entries.find((x) => x.id === s.id), s.field, s.person);
    return move ? [{ ...s, move }] : [];
  });
  const kept: CancelledMoves = {
    ...(e.move ? { move: e.move, from: prev?.id } : {}),
    ...(e.moveAfter ? { moveAfter: e.moveAfter, to: next?.id } : {}),
    ...(others.length ? { others } : {}),
  };
  return entries.map((x) => {
    if (x.id === id) return { ...without(x, 'move', 'moveAfter'), cancelled: true, ...(Object.keys(kept).length ? { cancelledMoves: kept } : {}) };
    return slots.filter((s) => s.id === x.id).reduce((cur, s) => put(cur, s, undefined), x);
  });
}

export function restoreEntry(entries: PlanEntry[], stays: Stay[], id: string, people?: Traveler[]): PlanEntry[] {
  const e = entries.find((x) => x.id === id);
  if (!e) throw new Error('고칠 일정을 찾지 못했습니다. 다른 곳에서 지웠을 수 있습니다.');
  if (!e.cancelled) return entries;
  const kept = e.cancelledMoves;
  const back = entries.map((x) => (x.id === id ? without(x, 'cancelled', 'cancelledMoves') : x));
  const { prev, next } = neighborsOf(back, stays, NO_POINTS, id, partyOf(back, people, stays));
  // 취소한 동안 고른 이동은 이 일정을 건너뛴 것이라 두지 않는다
  const slots = touching(back, stays, id, people);
  return back.map((x) => {
    if (x.id === id) return put(put(x, { field: 'move' }, kept?.move && kept.from === prev?.id ? kept.move : undefined), { field: 'moveAfter' }, kept?.moveAfter && kept.to === next?.id ? kept.moveAfter : undefined);
    return slots.filter((s) => s.id === x.id).reduce((cur, s) => put(cur, s, kept?.others?.find((o) => o.id === s.id && o.field === s.field && o.person === s.person)?.move), x);
  });
}
