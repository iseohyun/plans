/**
 * 한 구간에 저장한 이동 여러 개: 채택한 것이 `move`(또는 `moveAfter`) 자신이고 나머지는 그 안의 `others`에 있다.
 * 이동 하나로 함께 다녀서 저장 · Drive 합치기 · 공유 범위 · 숙소 거점으로 옮기기가 모두 그대로 통한다.
 */
import type { Move, MoveOption } from '../types/plan';
import { moveCost } from './moveSummary';

/** 한 구간에 저장할 수 있는 수(채택 포함): Plan A ~ Z */
export const MOVE_MAX = 26;
/** 채택한 이동을 가리키는 이름(후보의 id 자리에 쓴다) */
export const ADOPTED = 'adopted';

export class MoveLimitError extends Error {
  constructor() {
    super(`한 구간에는 이동을 ${MOVE_MAX}개까지 저장할 수 있습니다. 쓰지 않는 후보를 지운 뒤 다시 해 주세요.`);
  }
}

const newId = () => `mv-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

/** 후보 목록 · id 같은 저장용 칸을 뺀 이동 자체 */
export function bareMove(m: Move | MoveOption): Move {
  const out = { ...m } as Move & Partial<MoveOption>;
  delete out.others;
  delete out.id;
  delete out.shown;
  return out;
}

const withOthers = (m: Move, others: MoveOption[]): Move => ({ ...bareMove(m), ...(others.length ? { others } : {}) });
const isMove = (m?: Move): m is Move => !!m && (m.min != null || !!m.by);

/** 같은 편인지(수단 · 이름 · 자세한 경로가 같으면) */
/** 후보가 모두 같은 노선 · 같은 역이면(시각만 다름) 다른 길이 없다 */
export function isOnlyRoute(moves: Move[]): boolean {
  const routes = moves.map((m) => m.info?.railLegs?.map((l) => [l.name, l.fromName, l.toName].join('|')).join('>'));
  return routes.length > 0 && !!routes[0] && routes.every((r) => r === routes[0]);
}

export const sameMove = (a: Move, b: Move) => a.mode === b.mode && a.by === b.by && a.detail === b.detail;

export interface SavedMove {
  id: string;
  move: Move;
  adopted: boolean;
  shown: boolean;
}

/** 채택한 것 먼저, 그다음 후보 */
export function savedMoves(m?: Move): SavedMove[] {
  if (!m) return [];
  return [
    { id: ADOPTED, move: bareMove(m), adopted: true, shown: true },
    ...(m.others ?? []).map((o) => ({ id: o.id, move: bareMove(o), adopted: false, shown: !!o.shown })),
  ];
}

/** 후보로 담기(이미 있는 편은 건너뜀). 채택한 이동은 그대로 */
export function addMoves(cur: Move, add: Move[]): Move {
  const others = (cur.others ?? []).slice();
  for (const m of add) {
    if (sameMove(m, cur) || others.some((o) => sameMove(o, m))) continue;
    others.push({ ...bareMove(m), id: newId() });
  }
  if (others.length + 1 > MOVE_MAX) throw new MoveLimitError();
  return withOthers(cur, others);
}

/** 같은 편을 다시 찾아 채택해도 직접 적어 둔 요금 · 정거장은 이어 간다 */
function keepManualFare(found: Move, old?: Move): Move {
  const next: Move = { ...found };
  if (next.stops === undefined && old?.stops !== undefined) next.stops = old.stops;
  if (next.cost === undefined && old?.cost !== undefined) Object.assign(next, { cost: old.cost, currency: old.currency });
  const manual = old?.info?.fare?.manual;
  if (manual === undefined || !next.info || next.info.fare?.manual !== undefined) return next;
  return { ...next, info: { ...next.info, fare: { ...(next.info.fare ?? { currency: 'JPY' }), manual } } };
}

/** 새 이동을 채택한다. 먼저 채택했던 이동은 후보로 남는다 */
export function adoptNew(cur: Move | undefined, next: Move, add: Move[] = []): Move {
  if (!isMove(cur)) return addMoves(bareMove(next), add);
  if (sameMove(cur, next)) return addMoves(withOthers(keepManualFare(next, cur), cur.others ?? []), add);
  const rest = (cur.others ?? []).filter((o) => !sameMove(o, next));
  const old = cur.others?.find((o) => sameMove(o, next));
  return addMoves(withOthers(keepManualFare(next, old), rest), [bareMove(cur), ...add]);
}

/** 후보를 채택으로. 먼저 채택했던 이동이 그 자리에 후보로 들어간다 */
export function adoptSaved(cur: Move, id: string): Move {
  const pick = cur.others?.find((o) => o.id === id);
  if (!pick) return cur;
  return withOthers(pick, cur.others!.map((o) => (o.id === id ? { ...bareMove(cur), id: newId(), ...(o.shown ? { shown: true } : {}) } : o)));
}

/** 저장한 이동 하나를 고친다(id가 ADOPTED면 채택한 것) */
export function updateSaved(cur: Move, id: string, next: Move): Move {
  if (id === ADOPTED) return withOthers(next, cur.others ?? []);
  return withOthers(cur, (cur.others ?? []).map((o) => (o.id === id ? { ...bareMove(next), id, ...(o.shown ? { shown: true } : {}) } : o)));
}

export function setShown(cur: Move, id: string, shown: boolean): Move {
  return withOthers(cur, (cur.others ?? []).map((o) => (o.id === id ? { ...bareMove(o), id, ...(shown ? { shown: true } : {}) } : o)));
}

/** 하나를 지운다. 채택한 것을 지우면 첫 후보가 채택되고, 남은 것이 없으면 undefined */
export function removeSaved(cur: Move, id: string): Move | undefined {
  const others = cur.others ?? [];
  if (id !== ADOPTED) return withOthers(cur, others.filter((o) => o.id !== id));
  return others.length ? withOthers(others[0], others.slice(1)) : undefined;
}

/* ---------- 세 기준으로 견주기 ---------- */

export type MoveCriterion = 'time' | 'comfort' | 'price';
export const CRITERIA: Array<{ id: MoveCriterion; label: string; hint: string; best: string }> = [
  { id: 'time', label: '시간', hint: '문에서 문까지 짧은 순', best: '가장 빠름' },
  { id: 'comfort', label: '편의', hint: '환승이 적고 덜 걷는 순', best: '가장 편함' },
  { id: 'price', label: '가격', hint: '예상 요금이 싼 순(모르는 것은 뒤로)', best: '가장 쌈' },
];

export function moveScore(m: Move) {
  const legs = m.info?.railLegs ?? m.info?.subwayLegs;
  const access = [m.info?.accessFrom, m.info?.accessTo].flatMap((a) => a?.options.find((o) => o.mode === a.selectedMode) ?? []);
  const walk = access.reduce((s, o) => s + (o.mode === 'walk' ? o.min : (o.walkFromMin ?? 0) + (o.walkToMin ?? 0)), m.mode === 'walk' ? m.min ?? 0 : 0);
  // 역 · 정류장까지 타고 가는 버스 · 지하철도 갈아타는 것으로 센다
  const rides = (legs?.length || 1) + access.reduce((s, o) => s + (o.mode === 'bus' || o.mode === 'subway' ? o.subwayLegs?.length || 1 : 0), 0);
  return { min: m.min ?? Infinity, transfers: rides - 1, walk, yen: moveCost(m)?.amount ?? Infinity };
}

/** 정렬에 쓰는 비교. 같으면 걸리는 시간, 그래도 같으면 받은 순서 */
export function compareMoves(by: MoveCriterion, a: Move, b: Move): number {
  const [x, y] = [moveScore(a), moveScore(b)];
  const diff = (p: number, q: number) => (p === q ? 0 : p - q);
  const first = by === 'price' ? diff(x.yen, y.yen) : by === 'comfort' ? diff(x.transfers, y.transfers) || diff(x.walk, y.walk) : 0;
  return first || diff(x.min, y.min);
}

/** 이동마다 붙일 글(「가장 빠름」 …). 모두 같으면 붙이지 않고, 요금을 모르는 이동이 섞였으면 그렇게 적는다 */
export function bestLabels(moves: Move[]): string[][] {
  const out: string[][] = moves.map(() => []);
  if (moves.length < 2) return out;
  const s = moves.map(moveScore);
  const mark = (values: number[], label: string) => {
    const best = Math.min(...values);
    if (!Number.isFinite(best) || values.every((v) => v === best)) return;
    values.forEach((v, i) => { if (v === best) out[i].push(label); });
  };
  mark(s.map((x) => x.min), '가장 빠름');
  // 직접 적은 이동처럼 환승 · 걷기를 모르는 것은 견주지 않는다
  const comfort = s.map((x, i) => (moves[i].info || moves[i].mode === 'walk' || moves[i].mode === 'car' ? x.transfers * 1000 + x.walk : Infinity));
  if (comfort.filter(Number.isFinite).length >= 2) mark(comfort, '가장 편함');
  const known = s.filter((x) => Number.isFinite(x.yen)).length;
  if (known >= 2) mark(s.map((x) => x.yen), known === s.length ? '가장 쌈' : '아는 요금 중 가장 쌈');
  return out;
}
