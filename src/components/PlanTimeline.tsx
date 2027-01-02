import { BP } from '../constants/breakpoints';
import { TitleText } from './TitleText';
import { todayStr } from '../types/plan';
import { useSettings } from '../services/settings';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { TRANSPORT_LABEL, entryPhoneOf, hasPoint, parkingOf, planAltLabel, transportRoute, transportVehicle, type Move, type MoveOption, type PlanAlternative, type PlanEntry, type Stay } from '../types/plan';
import { entryMisuse } from '../services/entryRules';
import { memoLine } from '../services/entryTitle';
import { categoryIcon, findCategory } from '../services/categories';
import { areaGroups, continuationNote, continuations, dayLabel, entryTitle, inFocus, sameFocus, type Focus } from './planFocus';
import { openInMap } from '../services/mapApp';
import { AVERAGE, ratingsOf } from '../services/ratings';
import { comesByCar, parkingLine } from '../services/planCandidates';
import { RatingBar } from './Ratings';
import { actualTimeOf, isLate, needsCheck, visitKey, visitLabel, visitsOn, type ActualMatch, type EntryActual } from '../services/actual';
import type { ActualTrack, ActualVisit } from '../types/plan';
import { distanceKm } from '../services/nearStation';
import { reachKey, type Reach } from '../services/reach';
import { MOVE_MAX } from '../services/moveOptions';
import { movePlanLabel, rideFacts } from '../services/moveSummary';
import { formatDurationHHMM } from '../services/transitRecommend';
import { isHomeName, isStayId, moveSlots, stayEntryId, stayOfId, withStays, type MoveSlot, type StayPoints } from '../services/stayOrder';
import { branchRoles, type BranchRole } from './branches';
import { canDrag, dropTime, type DropSlot } from '../services/entryDrag';
import { useHoldDrag } from './useHoldDrag';
import { AddButtons, type AddKind } from './EntryHoldSheet';
import { TURN_LABEL, arrivals, turnsOf, type Party } from '../services/party';
import { WhoNames } from './WhoPicker';
import styles from './PlanTimeline.module.css';

/** 줄 높이와 갈래 간격(px). 글자 줄과 왼쪽 그래프가 같은 값을 써서 점이 줄 가운데에 온다. */
const HEAD_H = 6;
/** 폰(시제품)은 손가락으로 누르기 쉽게 줄을 높인다 */
const PHONE = typeof window !== 'undefined' && window.matchMedia(`(max-width: ${BP.phone}px)`).matches;
const DATE_H = PHONE ? 44 : 34;
const ENTRY_H = PHONE ? 48 : 40;
/** 일정의 후보(Plan B ~) 한 줄 */
const ALT_H = 28;
/** 평점이나 주차를 적어 둔 후보는 둘째 줄이 있다 */
const ALT_H2 = 48;
const altHeight = (a: PlanAlternative) => (ratingsOf(a).length || parkingLine(a) ? ALT_H2 : ALT_H);
/** 일정 사이 이동 요약 줄(「21분 3호선」) */
const MOVE_H = PHONE ? 30 : 22;
/** 정거장 · 비용을 아는 이동은 이름 아래 둘째 줄에 적는다(폰에서 이름이 잘리지 않게) */
const moveHeight = (m: Move) => (rideFacts(m) ? (PHONE ? 44 : 40) : MOVE_H);
/** 계획에 없던 실제 머문 곳 한 줄 */
const ACT_H = 24;
/** 머문 곳 이름을 적는 줄 */
const ACT_NAME_H = 34;
/** 「!」를 누르면 펼치는 줄(무엇이 다른지 · 실제로 반영 · 수정) */
const DECIDE_H = 64;
/** 실제와 맞추기 상자(바뀐 일정 · 안 함 · 계획대로 했음) */
const ACT_EDIT_H = 76;

let measureCtx: CanvasRenderingContext2D | null = null;
/** 글자 너비(px). 화면과 같은 글꼴로 잰다 */
function textWidth(text: string, font: string) {
  measureCtx ??= document.createElement('canvas').getContext('2d');
  if (!measureCtx) return text.length * 12;
  measureCtx.font = font;
  return measureCtx.measureText(text).width;
}
const LANE_GAP = 34;
/** 왼쪽 여백(지역 이름은 두 갈래 사이에 적으므로 좁다) */
const PAD_L = 12;
/** 오른쪽 여백: 갈래가 하나뿐일 때 그 오른쪽에 지역 이름이 들어갈 자리 */
const PAD_R = 22;
/** 지역 이름을 갈래 선에서 띄우는 거리: 왼쪽 갈래면 오른쪽에, 오른쪽 갈래면 왼쪽에(늘 두 갈래 사이) */
const AREA_DX = 13;
const DOT_R = 6;

interface Props {
  /** 날짜 · 시간 순으로 정렬된 일정 */
  entries: PlanEntry[];
  /** 갈라져 다니는 일행: 사람마다 자기 앞 일정과 잇는다 */
  party?: Party | null;
  /** 지금 진하게 보일 것(마우스를 올린 것, 없으면 고른 것) */
  focus: Focus;
  selected: Focus;
  editingId: string | null;
  onHover: (f: Focus) => void;
  /** 헤더의 이동 기준: 「주차공간 있음」은 차로 닿는 일정에만 */
  travelBy: 'car' | 'transit';
  onSelect: (f: Focus) => void;
  /** 숙박 예약. 체크인 날짜 · 시각 자리에 일정과 같은 줄로 보인다(services/stayOrder.ts) */
  stays?: Stay[];
  /** 주소로 찾은 숙소 위치 */
  stayPoints?: StayPoints;
  editingStayId?: string | null;
  /** 숙박 예약 내용 서랍 */
  onOpenStay?: (s: Stay) => void;
  /** 지도 아이콘: 행선지 지도와 주차장 서랍. 숙소 줄도 일정 모양으로 넘긴다 */
  onOpenPlace?: (e: PlanEntry) => void;
  /** 「↑교통편 · ↓교통편」: 아직 없거나 타임라인에 보이지 않는 이동 넣기 */
  onAddMove?: (slot: MoveSlot) => void;
  /** 일정 · 교통편 · 숙소 줄을 길게 누르면(고치기 · 다음에 추가) */
  onHold?: (e: PlanEntry) => void;
  /** 길게 눌러 잡은 일정을 다른 자리에 놓으면 */
  onDropAt?: (e: PlanEntry, slot: DropSlot) => void;
  /** 빈 플랜의 첫 일정 넣기 */
  onAddFirst?: (kind: AddKind) => void;
  /** 교통편 줄을 누르면(예약 내용 서랍) */
  onOpenTransport?: (e: PlanEntry) => void;
  /** 타임라인의 이동 줄 클릭 시 지도에서 해당 이동 구간 선택(집중) — 상세 서랍은 「…」(i-more) 버튼으로만 연다 */
  onSelectMove?: (e: PlanEntry, after: boolean) => void;
  /** 현재 지도에서 선택(집중)된 이동 식별자(entryId + after) */
  focusedMoveKey?: string | null;
  /** 타임라인의 이동 줄 「…」(i-more) 버튼 클릭 시 교통편 상세 서랍(정류장 위치 · 배차 · 시간표) 열기 */
  onOpenMoveDetail?: (e: PlanEntry, after: boolean) => void;
  /** 이동 줄의 「+」: 그 구간에 Plan B … Z 교통편 넣기 */
  onAddMoveOption?: (e: PlanEntry, after: boolean) => void;
  /**
   * 실제 보기에서만 준다: 실제 동선과 맞춰 본 결과. 일정 줄은 실제 시각 · 결과로 보이고(entries는 실제 시각 순),
   * 사이에 계획에 없던 머문 곳, 계획과 다른 일정에는 「!」. 없으면(계획 보기) 계획만 보인다
   */
  actual?: ActualMatch | null;
  /** 실제 동선 원본(머문 곳 이름 · 그날 머문 곳 고르기) */
  actualTrack?: ActualTrack | null;
  /** 머문 곳 이름 적기(빈 글이면 지움) */
  onVisitLabel?: (key: string, label: string) => void;
  /** 계획 일정의 실제: 머문 곳으로 바뀜 · 안 함(취소) · 기록대로(accept) · 계획대로 했음(plan) · 되돌리기(null). 계획은 바꾸지 않는다 */
  onEntryActual?: (entryId: string, value: { key: string; label: string } | 'cancel' | 'accept' | 'plan' | null) => void;
  /** 공유받은 플랜(받은 사람 화면): 연필 · 「!」처럼 고치는 단추를 모두 숨긴다 */
  readOnly?: boolean;
  /** … → 상세설정 아이콘 클릭 시 일정 확장 상세(JSON) 서랍 열기 */
  onOpenDetails?: (e: PlanEntry) => void;
  /** Plan B 배지 또는 … → B 아이콘 클릭 시 시나리오(Plan B/C/D) 서랍 열기 */
  onOpenScenarios?: (e: PlanEntry, altIndex?: number) => void;
  /** 견주는 중인 일정의 후보 목록: 그 일정과 다음 일정 사이에 펼친다(펼친 동안 그 일정의 후보 줄은 대신한다). panel이 null이면 서랍에서 보고 있다 */
  review?: { entryId: string; panel: ReactNode } | null;
  /** 현재 위치에서 후보까지의 안내(열쇠: reachKey). 펼친 후보 줄 오른쪽에 적는다 */
  reach?: Map<string, Reach>;
}

type Row =
  | { type: 'date'; date: string; top: number; count: number }
  | { type: 'entry'; e: PlanEntry; top: number; lane: number; idx: number }
  /** 「!」를 눌러 펼친 줄: 무엇이 다른지 · 실제로 반영 · 수정 */
  | { type: 'decide'; e: PlanEntry; top: number }
  /** 실제와 맞추기 상자 */
  | { type: 'actEdit'; e: PlanEntry; top: number }
  /** 앞 일정에서 e까지(after면 e에서 다음까지)의 이동 요약 */
  | { type: 'move'; e: PlanEntry; top: number; after?: boolean; option?: MoveOption }
  | { type: 'alt'; e: PlanEntry; top: number; idx: number }
  /** 펼친 후보 목록 */
  | { type: 'review'; e: PlanEntry; top: number }
  /** 계획에 없던 실제 머문 곳 */
  | { type: 'actual'; v: ActualVisit; top: number; h: number };

/** YYYY-MM-DD에 하루 더하기 */
export function nextDay(date: string) {
  const [y, m, d] = date.split('-').map(Number);
  const t = new Date(y, m - 1, d + 1);
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
}

const NO_POINTS: StayPoints = new Map();

/**
 * 갈래를 갈아타는 선: 앞 갈래를 곧게 내려오다가, 두 점의 한가운데(또는 at)에서 반지름 = 갈래 간격의 절반인
 * 원호 두 개(¼원 + ¼원)로 옆 갈래에 건너가고, 다시 곧게 내려간다. 거리가 멀어도 늘어진 곡선이 되지 않는다.
 */
function laneSwitch(ax: number, ay: number, bx: number, by: number, at = (ay + by) / 2) {
  const r = Math.abs(bx - ax) / 2;
  const dir = bx > ax ? 1 : -1;
  const y0 = Math.max(ay, Math.min(at - r, by - 2 * r));
  // 아래로 가다 옆으로 꺾고(오른쪽이면 반시계), 다시 아래로(시계)
  const s1 = dir > 0 ? 0 : 1;
  const s2 = dir > 0 ? 1 : 0;
  return `M${ax},${ay}V${y0}A${r},${r} 0 0 ${s1} ${ax + dir * r},${y0 + r}A${r},${r} 0 0 ${s2} ${bx},${y0 + 2 * r}V${by}`;
}

/**
 * 일정마다 구간(areaGroups: 가까운 곳은 묶고 길게 옮겨 간 곳에서만 끊음)과 갈래를 정한다.
 * 갈래는 둘뿐: 구간이 바뀔 때마다 다른 갈래로 건너가 「옮겨 갔다」만 보인다.
 * 들른 곳이 많아도 갈래(세로선)가 늘지 않는다. 구간 이름은 그 구간 옆에 세로로 한 번 적는다.
 */
function layoutAreas(entries: PlanEntry[], stays: Stay[], party: Party | null) {
  const g = areaGroups(entries, stays, party);
  // 일행을 적은 플랜: 내가 하는 것은 왼쪽, 다른 사람끼리만 하는 것은 오른쪽, 모두 하는 것은 한 줄
  const role = (e: PlanEntry): BranchRole => {
    const who = party!.who(e);
    return who.length === party!.ids.length ? 'trunk' : who.includes(party!.ids[0]) ? 'L' : 'R';
  };
  const roles = party?.travelers ? entries.map(role) : branchRoles(entries);
  // 나뉜 동안(L · R · both)은 갈래가 정해져 있고 건너가지 않는다. 나뉘지 않은 곳만 지역이 바뀔 때 건너간다
  const apart = (r: BranchRole) => r === 'L' || r === 'R' || r === 'both';
  let lane = 0;
  let prev = -1;
  const laneIdx = g.map((x, i) => {
    if (apart(roles[i])) return roles[i] === 'R' ? 1 : 0;
    // 일행을 적은 플랜의 오른쪽은 「나 없이」라는 뜻이므로, 모두 하는 것은 지역이 바뀌어도 왼쪽에 둔다
    if (party?.travelers) return 0;
    if (prev >= 0 && x.group !== g[prev].group) lane = 1 - lane;
    prev = i;
    return lane;
  });
  const split = roles.some(apart);
  return {
    areas: g.map((x) => x.area),
    areasFull: g.map((x) => x.areaFull),
    groups: g.map((x) => x.group),
    roles,
    laneIdx,
    laneCount: split || laneIdx.some((l) => l === 1) ? 2 : 1,
  };
}

/**
 * 플랜의 타임라인. 날짜가 바뀌면 「12/11(금)」 줄을 넣고, 일정은 그 갈래의 세로선 위 굵은 점으로 찍는다.
 * 일정 사이의 이동은 git 기록 그래프처럼 갈래 사이를 오가는 선으로 잇는다.
 */
export function PlanTimeline({
  entries: planned, party = null, focus, selected, editingId, onHover, travelBy, onSelect, stays, stayPoints = NO_POINTS, editingStayId, onOpenStay, onOpenPlace, onAddMove, onAddMoveOption, onHold, onDropAt, onAddFirst, onOpenTransport, onSelectMove, focusedMoveKey, onOpenMoveDetail, actual, actualTrack, onVisitLabel, onEntryActual, readOnly, onOpenDetails, onOpenScenarios, review, reach,
}: Props) {
  /** 펼친 후보 목록의 높이: 글 길이에 따라 달라 그린 뒤에 잰다 */
  const [reviewH, setReviewH] = useState(320);
  const reviewObs = useRef<ResizeObserver | null>(null);
  const reviewRef = useCallback((el: HTMLDivElement | null) => {
    reviewObs.current?.disconnect();
    if (!el) return;
    const measure = () => setReviewH(Math.ceil(el.offsetHeight));
    measure();
    reviewObs.current = new ResizeObserver(measure);
    reviewObs.current.observe(el);
  }, []);
  /** 일정과 숙소를 한 줄로 */
  const entries = useMemo(() => withStays(planned, stays ?? [], stayPoints, planned, party), [planned, stays, stayPoints, party]);
  /** 그린 줄들(놓은 높이에서 자리를 찾는 데 쓴다) */
  const rowsRef = useRef<Row[]>([]);
  /** 놓은 높이의 자리: 가운데선이 손가락보다 위에 있는 마지막 날짜 줄 · 일정 줄의 다음 */
  const slotAt = (y: number, id: string): DropSlot & { top: number } => {
    let slot: (DropSlot & { top: number }) | null = null;
    for (const r of rowsRef.current) {
      if (r.type === 'date') {
        if (slot && r.top + DATE_H / 2 >= y) break;
        // 접은 날에 놓으면 그날의 맨 뒤
        const last = collapsed.has(r.date) ? entries.filter((x) => x.date === r.date && x.id !== id).pop() : undefined;
        slot = { date: r.date, after: last?.id ?? null, top: r.top + DATE_H };
      } else if (r.type === 'entry' && r.e.id !== id) {
        if (r.top + ENTRY_H / 2 >= y) break;
        slot = { date: r.e.date, after: r.e.id, top: r.top + ENTRY_H };
      }
    }
    return slot ?? { date: entries[0].date, after: null, top: 0 };
  };
  const hold = useHoldDrag({
    enabled: !!onHold,
    onHold: (i) => entries[i] && onHold?.(entries[i]),
    // 제자리에 놓으면 길게 누르기만 한 것과 같다
    onDrop: onDropAt && ((i, y) => {
      const e = entries[i];
      if (!e) return;
      const slot = slotAt(y, e.id);
      if (dropTime(planned, stays ?? [], e.id, slot, party) || (!canDrag(e) && Math.abs(y - (rowsRef.current.find((r) => r.type === 'entry' && r.e.id === e.id)?.top ?? y) - ENTRY_H / 2) > ENTRY_H)) onDropAt(e, slot);
      else onHold?.(e);
    }),
  });
  // 웹 글꼴이 늦게 오면(display=swap) 그 글꼴로 다시 잰다
  const [, setFontTick] = useState(0);
  useEffect(() => {
    let live = true;
    document.fonts?.ready.then(() => live && setFontTick((n) => n + 1));
    return () => {
      live = false;
    };
  }, []);
  const { showMoves, showPlanB, dimPast, highlightNow, categories } = useSettings();
  // 「지금」은 1분마다 다시 본다(현재 일정 강조 · 지난 일정)
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(t);
  }, []);
  const today = todayStr(now);
  /**
   * 지금 강조할 것. 일정은 끝나는 시각이 없으므로:
   *  - 오늘 시작 시각이 지난 마지막 일정. 단 그 일정이 22시 전에 시작했고 지금이 22시를 넘었으면, 시각을 정하지 않고 그날의 마지막에 둔 숙소.
   *  - 오늘 아직 시작한 일정이 없으면(아침) 어제의 마지막 줄이 숙소일 때 그 숙소.
   *  - 22시 이후에 시작하는 일정은 적어 둔 대로 그 일정(사용자 결정, 2026-12-11).
   */
  const NIGHT_FROM = '22:00';
  const nowId = (() => {
    if (!highlightNow) return null;
    const hm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    let last: PlanEntry | null = null;
    // 갈라진 동안에는 내 일정만
    const mine = (x: PlanEntry) => !x.cancelled && (!party?.travelers || party.who(x).includes(party.ids[0]));
    for (const x of entries) if (mine(x) && x.date === today && x.time && x.time <= hm) last = x;
    // 숙소는 실제로 들르는 줄이 그날의 마지막일 때만(예약한 밤이라고 거기서 잔다고 보지 않는다)
    const tail = (day: string) => {
      const row = entries.filter((x) => x.date === day && mine(x)).pop();
      return row && isStayId(row.id) ? row : undefined;
    };
    if (hm >= NIGHT_FROM && (!last || (last.time ?? '') < NIGHT_FROM)) {
      const st = tail(today);
      if (st && !st.time) return st.id;
    }
    return last ? last.id : tail(todayStr(new Date(now.getTime() - 864e5)))?.id ?? null;
  })();
  /** 오른쪽 …(더보기) 액션 팝오버가 열린 일정 id */
  const [moreId, setMoreId] = useState<string | null>(null);
  useEffect(() => {
    if (!moreId) return;
    const onDocDown = (ev: MouseEvent) => {
      const target = ev.target as HTMLElement | null;
      if (target?.closest('[data-more-menu]')) return;
      setMoreId(null);
    };
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setMoreId(null);
    };
    document.addEventListener('mousedown', onDocDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [moreId]);
  /** 실제와 맞추기 상자를 연 일정 · 고른 머문 곳 · 적는 이름 */
  const [actEdit, setActEdit] = useState<{ id: string; key: string; name: string } | null>(null);
  /** 「!」를 눌러 펼친 일정 */
  const [decideId, setDecideId] = useState<string | null>(null);
  /** 이름을 적는 머문 곳(키)과 적는 글 */
  const [naming, setNaming] = useState<{ key: string; name: string } | null>(null);
  /** 접은 날짜들(날짜 줄을 누르면 접고 펼친다) */
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());

  if (entries.length === 0) {
    return (
      <div className={styles.empty}>
        <p>{onAddFirst ? '아직 일정이 없습니다. 첫 일정을 넣어 주세요.' : '보여 줄 일정이 없습니다.'}</p>
        {onAddFirst && <AddButtons onAdd={onAddFirst} />}
      </div>
    );
  }

  const { areas, areasFull, groups, roles, laneIdx, laneCount } = layoutAreas(entries, stays ?? [], party);
  // 이어진 일정(앞 일정과 장소 · 위치가 같음)은 같은 약속: 하나를 강조하면 그 약속 전체가 진해진다.
  const cont = continuations(planned.filter((e) => !e.cancelled), party);
  const turns = new Map(turnsOf(entries, party).map((t, i) => [entries[i].id, t]));
  /** 갈라진 일정의 사람들 */
  const apartIds = (e: PlanEntry) => (party?.travelers && party.who(e).length < party.ids.length ? party.who(e) : []);
  const rootOf = (e: PlanEntry) => cont.get(e.id) ?? e;
  const isOn = (e: PlanEntry) => {
    if (focus?.kind !== 'entry') return inFocus(e, focus);
    const st = isStayId(focus.id) ? stayOfId(stays ?? [], focus.id) : undefined;
    const target = entries.find((x) => x.id === focus.id) ?? (st && entries.find((x) => x.id === stayEntryId(st)));
    return !!target && rootOf(target).id === rootOf(e).id;
  };
  const gutter = PAD_L + PAD_R + (laneCount - 1) * LANE_GAP;

  const rows: Row[] = [];
  let top = HEAD_H;
  // 계획에 없던 머문 곳: 그날 일정들 사이에 시각 차례로 끼운다(일정이 없는 날의 것은 싣지 않는다)
  const extras = [...(actual?.extras ?? [])];
  /** 다른 이동(Plan B ~)을 채택한 이동 바로 아래에: 헤더의 Plan B를 켰으면 모두, 껐으면 「타임라인에 보이기」를 켠 것만 */
  const pushOptions = (e: PlanEntry, after: boolean) => {
    for (const option of (after ? e.moveAfter : e.move)?.others ?? []) {
      if (!option.shown && !showPlanB) continue;
      rows.push({ type: 'move', e, top, after, option });
      top += moveHeight(option);
    }
  };
  const pushExtras = (date: string, before?: string) => {
    while (extras.length) {
      const k = extras.findIndex((v) => v.date === date && (before === undefined || v.start < before));
      if (k < 0) break;
      const h = naming?.key === visitKey(extras[k]) ? ACT_NAME_H : ACT_H;
      rows.push({ type: 'actual', v: extras[k], top, h });
      top += h;
      extras.splice(k, 1);
    }
  };
  entries.forEach((e, i) => {
    if (i === 0 || entries[i - 1].date !== e.date) {
      rows.push({ type: 'date', date: e.date, top, count: entries.filter((x) => x.date === e.date && !x.cancelled).length });
      top += DATE_H;
    }
    const shut = collapsed.has(e.date);
    if (shut) {
      // 접은 날: 날짜 줄만. 그날 일정 · 이동 · 실제 머문 곳은 숨긴다
      return;
    }
    // 실제 보기에서는 실제 시각(머문 시작)으로 계획에 없던 머문 곳과 섞는다
    const at = actual ? actualTimeOf(e, actual.byEntry.get(e.id)) : e.time;
    if (at) pushExtras(e.date, at);
    // 앞 일정에서 여기까지의 이동(대중교통 등)은 두 일정 사이에 한 줄
    if (showMoves && e.move && (e.move.min != null || e.move.by)) {
      rows.push({ type: 'move', e, top });
      top += moveHeight(e.move);
      pushOptions(e, false);
    }
    rows.push({ type: 'entry', e, top, lane: laneIdx[i], idx: i });
    top += ENTRY_H;
    if (review?.panel && review.entryId === e.id) {
      rows.push({ type: 'review', e, top });
      top += reviewH + 10;
    } else if (showPlanB && onOpenScenarios) {
      e.alternatives?.forEach((alt, idx) => {
        rows.push({ type: 'alt', e, top, idx });
        top += altHeight(alt);
      });
    }
    if (actual && decideId === e.id && needsCheck(e, actual.byEntry.get(e.id))) {
      rows.push({ type: 'decide', e, top });
      top += DECIDE_H;
    }
    if (actEdit?.id === e.id) {
      rows.push({ type: 'actEdit', e, top });
      top += ACT_EDIT_H;
    }
    // 이 일정에서 숙소 · 다음 날로 가는 이동
    if (showMoves && e.moveAfter && (e.moveAfter.min != null || e.moveAfter.by)) {
      rows.push({ type: 'move', e, top, after: true });
      top += moveHeight(e.moveAfter);
      pushOptions(e, true);
    }
    // 그날의 마지막 일정 뒤: 남은 실제 머문 곳
    const next = entries[i + 1];
    if (!next || next.date !== e.date) pushExtras(e.date);
  });
  const height = top + 6;
  rowsRef.current = rows;
  /** 끄는 동안: 놓일 자리와 그 자리의 날짜 · 시각 */
  const dragged = hold.drag?.moved ? entries[hold.drag.index] : undefined;
  const dropAt = (() => {
    if (!dragged || !hold.drag || !canDrag(dragged)) return null;
    const slot = slotAt(hold.drag.y, dragged.id);
    const to = dropTime(planned, stays ?? [], dragged.id, slot, party);
    return to && { top: slot.top, label: `${dayLabel(to.date)} ${to.time || (isStayId(dragged.id) ? '시각 미정' : '종일')}` };
  })();
  const laneX = (i: number) => PAD_L + i * LANE_GAP;

  type Pt = { e: PlanEntry; x: number; y: number; lane: number; idx: number; key: string };
  // 두 갈래가 같이 하는 나뉜 동안의 일정은 두 갈래에 점을 하나씩 찍는다
  const points: Pt[] = rows.flatMap((r) => {
    if (r.type !== 'entry') return [];
    const y = r.top + ENTRY_H / 2;
    const lanes = roles[r.idx] === 'both' ? [0, 1] : [r.lane];
    return lanes.map((l) => ({ e: r.e, x: laneX(l), y, lane: l, idx: r.idx, key: lanes.length > 1 ? `${r.e.id}:${l}` : r.e.id }));
  });
  /**
   * 선 잇기. 나뉘지 않은 곳은 앞 점에서 다음 점으로. 「[일정 분리]」 뒤에는 갈래마다 자기 앞 점에서 잇고(L은 왼쪽, R은 오른쪽만),
   * 같이 하는 일정은 두 갈래 모두, 「[일정 합체]」는 두 갈래의 마지막 점에서 모두 이어 받는다.
   */
  const edges: [Pt, Pt][] = [];
  let heads: [Pt | null, Pt | null] = [null, null];
  // 일행을 적은 플랜은 사람마다 자기 앞 일정에서 잇는다. 겹치는 사람이 없으면 선도 없다
  if (party?.travelers) {
    arrivals(points.map((p) => p.e), party).forEach((list, i) => list.forEach((a) => a.from >= 0 && edges.push([points[a.from], points[i]])));
  }
  for (const p of party?.travelers ? [] : points) {
    // 참여를 취소한 일정은 건너뛰고 앞뒤를 바로 잇는다
    if (p.e.cancelled) continue;
    const role = roles[p.idx];
    if (role === 'L' || role === 'R' || role === 'both') {
      const h = heads[p.lane];
      if (h) edges.push([h, p]);
      heads[p.lane] = p;
      continue;
    }
    const from = new Set([heads[0], heads[1]].filter((h): h is Pt => !!h));
    for (const h of from) edges.push([h, p]);
    heads = [p, p];
  }
  // 같은 지역이 이어지는 구간: 그 옆에 지역 이름을 세로로 한 번(나뉜 동안은 두 갈래가 섞여 적지 않는다)
  const spans: { area: string; areaFull: string; x: number; y1: number; y2: number; key: string }[] = [];
  let prevTrunk: Pt | null = null;
  for (const p of points) {
    const role = roles[p.idx];
    if (role !== 'trunk' && role !== 'split' && role !== 'merge') {
      prevTrunk = null;
      continue;
    }
    const last = spans[spans.length - 1];
    if (last && prevTrunk && groups[prevTrunk.idx] === groups[p.idx]) last.y2 = p.y;
    else spans.push({ area: areas[p.idx], areaFull: areasFull[p.idx], x: p.x, y1: p.y, y2: p.y, key: p.e.id });
    prevTrunk = role === 'split' ? null : p;
  }
  const areaLabelFont = `700 11px ${getComputedStyle(document.body).fontFamily}`;
  const segOn = (a: PlanEntry, b: PlanEntry) =>
    focus?.kind === 'entry' ? isOn(a) || isOn(b) : isOn(a) && isOn(b);

  const toggle = (f: Focus) => onSelect(sameFocus(selected, f) ? null : f);
  /** 사람이 정한 것(되돌리기로 지울 수 있는 것)인가 */
  const decided = (a: EntryActual | undefined) =>
    a?.kind === 'changed' || a?.kind === 'cancelled' || a?.kind === 'asPlanned' || (a?.kind === 'seen' && !!a.accepted);
  /** 실제와 맞추기 상자 열기: 맞춰 본 머문 곳(있으면)과 그 이름을 미리 골라 둔다 */
  const openActEdit = (e: PlanEntry) => {
    if (!actualTrack) return;
    const a = actual?.byEntry.get(e.id);
    const v = a && (a.kind === 'elsewhere' || a.kind === 'changed' || a.kind === 'seen') ? a.visit : null;
    setActEdit({ id: e.id, key: v ? visitKey(v) : '', name: a?.kind === 'changed' ? a.label : (v ? actualTrack.notes?.[visitKey(v)]?.label ?? '' : '') });
  };
  const hoverProps = (f: Focus) => ({
    onMouseEnter: () => onHover(f),
    onMouseLeave: () => onHover(null),
    onFocus: () => onHover(f),
    onBlur: () => onHover(null),
  });

  return (
    <div {...hold.list} className={styles.wrap} style={{ height }}>
      {dropAt && <div className={styles.dropLine} style={{ top: dropAt.top }} aria-hidden="true"><span>{dropAt.label}</span></div>}
      <svg className={styles.graph} width={gutter} height={height} aria-hidden="true">
        {spans.map((s) => {
          const x = s.x <= laneX(0) ? s.x + AREA_DX : s.x - AREA_DX;
          const y = (s.y1 + s.y2) / 2;
          // 세로 구간 가용 길이가 충분하면 「광역·세부」(예: 부산·서면, 경남·양산), 부족하면 세부(서면, 양산)만 표시
          const availH = (s.y2 - s.y1) + ENTRY_H - 12;
          const label = s.areaFull && textWidth(s.areaFull, areaLabelFont) <= availH ? s.areaFull : s.area;
          return (
            <text key={s.key} x={x} y={y} transform={`rotate(90 ${x} ${y})`} className={styles.areaLabel}>
              {s.areaFull && <title>{s.areaFull}</title>}
              {label}
            </text>
          );
        })}
        {edges.map(([a, b]) => {
          // 일행이 갈라졌으면 사이에 낀 남의 일정(점)을 지나지 않게, 그 점을 피한 자리에서 갈아탄다
          const between = (x: number) => (party?.travelers ? points.filter((q) => q.x === x && q.y > a.y && q.y < b.y).map((q) => q.y) : []);
          const own = between(a.x);
          const before = own.length ? (a.y + Math.min(...own)) / 2 : undefined;
          const after = (ys: number[]) => (ys.length ? (Math.max(...ys) + b.y) / 2 : undefined);
          const [side, mid] = [laneX(1 - a.lane), (a.y + b.y) / 2];
          const d = a.x !== b.x
            ? laneSwitch(a.x, a.y, b.x, b.y, after(between(b.x)) ?? before)
            : own.length
              ? `${laneSwitch(a.x, a.y, side, mid, before)}${laneSwitch(side, mid, b.x, b.y, after(own))}`
              : `M${a.x},${a.y}V${b.y}`;
          return <path key={`${a.key}>${b.key}`} d={d} className={`${styles.seg} ${segOn(a.e, b.e) ? styles.segOn : ''}`} />;
        })}
        {points.map((p) => {
          const on = isOn(p.e);
          // 이어진 일정은 작은 속빈 점
          const r = cont.has(p.e.id) || p.e.cancelled ? DOT_R - 2 : on ? DOT_R + 1.5 : DOT_R;
          const dotCls = [styles.dot, on ? styles.dotOn : '', cont.has(p.e.id) || p.e.cancelled ? styles.dotCont : ''];
          // 두 갈래가 같이 하는 일정은 오른쪽 점에서만 글까지 잇는다(왼쪽 점은 오른쪽 점까지)
          const both = roles[p.idx] === 'both';
          return (
            <Fragment key={p.key}>
              <line x1={p.x + DOT_R + 2} x2={both && p.lane === 0 ? laneX(1) - DOT_R - 2 : gutter} y1={p.y} y2={p.y} className={`${styles.conn} ${on ? styles.connOn : ''}`} />
              <circle cx={p.x} cy={p.y} r={r} className={dotCls.join(' ')} />
            </Fragment>
          );
        })}
      </svg>

      {rows.map((r) => {
        if (r.type === 'actual') {
          const { v } = r;
          const when = `${v.start}~${v.endDate && v.endDate !== v.date ? `${v.endDate.slice(5).replace('-', '/')} ` : ''}${v.end}`;
          const key = visitKey(v);
          const name = visitLabel(actualTrack ?? undefined, v);
          const label = `실제 ${when} · ${v.min >= 60 ? `${Math.floor(v.min / 60)}시간 ${v.min % 60 ? `${v.min % 60}분` : ''}`.trim() : `${v.min}분`} 머묾${name !== '?' ? ` · ${name}` : ''}`;
          if (naming?.key === key) {
            const save = () => { onVisitLabel?.(key, naming.name.trim()); setNaming(null); };
            return (
              <form key={`a${key}`} className={`${styles.row} ${styles.actualRow} ${styles.actualName}`} style={{ top: r.top, height: r.h, paddingLeft: gutter }}
                onSubmit={(ev) => { ev.preventDefault(); save(); }}>
                <span className={styles.actualWhen}>{when}</span>
                <input autoFocus value={naming.name} maxLength={40} placeholder="어디였나요? (예: 카페, 친구 집)" aria-label={`${when} 머문 곳 이름`}
                  onChange={(ev) => setNaming({ key, name: ev.target.value })} onKeyDown={(ev) => ev.key === 'Escape' && setNaming(null)} />
                <button type="submit" className={styles.linkBtn}>저장</button>
                <button type="button" className={styles.linkBtn} onClick={() => setNaming(null)}>닫기</button>
              </form>
            );
          }
          return (
            <div key={`a${key}`} className={`${styles.row} ${styles.actualRow}`} style={{ top: r.top, height: r.h, paddingLeft: gutter }}>
              {v.lat !== undefined && v.lng !== undefined ? (
                <button className={styles.actualBtn} title="계획에 없던 곳 · 지도 앱으로 열기"
                  onClick={() => openInMap({ name: name !== '?' ? name : '실제 머문 곳', lat: v.lat, lng: v.lng, byPoint: true })}>
                  <span className={styles.actualDot} aria-hidden="true" />{label}
                </button>
              ) : (
                <span className={styles.actualBtn}><span className={styles.actualDot} aria-hidden="true" />{label}</span>
              )}
              {onVisitLabel && v.name !== '집' && (
                <button className={styles.actualPen} title="이 머문 곳에 이름 적기" aria-label={`${when} 머문 곳 이름 적기`}
                  onClick={() => setNaming({ key, name: actualTrack?.notes?.[key]?.label ?? '' })}>
                  <svg className="ico ico-14" aria-hidden="true"><use href="/icons.svg#i-edit" /></svg>
                </button>
              )}
            </div>
          );
        }
        if (r.type === 'decide') {
          const e = r.e;
          const a = actual!.byEntry.get(e.id)!;
          const km = (x: number) => (x < 10 ? x.toFixed(1) : String(Math.round(x)));
          // 무엇이 다른지, 「실제로 반영」하면 무엇이 되는지
          const [what, effect]: [string, string] =
            a.kind === 'elsewhere'
              ? [`그 시각(${a.start || '…'}~${a.end || '…'})에 ${km(a.km)}km 떨어진 곳${visitLabel(actualTrack ?? undefined, a.visit) !== '?' ? `(${visitLabel(actualTrack ?? undefined, a.visit)})` : ''}에 있었습니다.`, '그 머문 곳으로 바뀐 일정이 됩니다']
              : a.kind === 'missed'
                ? ['그 시각 위치 기록에 이 근처에 머문 적이 없습니다.', '안 한 일정(취소)이 됩니다']
                : [`계획 ${e.time} → 실제 ${a.kind === 'seen' ? `${a.start}~${a.end || '…'}` : ''}에 머물렀습니다.`, '실제 시각을 받아들입니다'];
          const accept = () => {
            if (a.kind === 'elsewhere') onEntryActual?.(e.id, { key: visitKey(a.visit), label: '' });
            else if (a.kind === 'missed') onEntryActual?.(e.id, 'cancel');
            else onEntryActual?.(e.id, 'accept');
            setDecideId(null);
          };
          return (
            <div key={`dc${e.id}`} className={`${styles.row} ${styles.actEditRow} ${styles.decideRow}`} style={{ top: r.top, height: DECIDE_H, paddingLeft: gutter }}
              role="group" aria-label={`${e.name} 계획과 다름`}>
              <p className={styles.decideWhat} title={what}>{what}</p>
              <div className={styles.actEditLine}>
                <button className={`${styles.menuBtn} ${styles.menuOn}`} title={`실제 기록에 넣습니다: ${effect}. 계획은 그대로입니다`} onClick={accept}>실제로 반영</button>
                <button className={styles.menuBtn} title="머문 곳 · 이름을 직접 고르거나, 안 함 · 계획대로 했음으로 정합니다"
                  onClick={() => { setDecideId(null); openActEdit(e); }}>수정</button>
                <button className={styles.menuBtn} onClick={() => setDecideId(null)}>닫기</button>
              </div>
            </div>
          );
        }
        if (r.type === 'actEdit') {
          const e = r.e;
          const ed = actEdit!;
          const cur = actual?.byEntry.get(e.id);
          const options = actualTrack ? visitsOn(actualTrack, e.date) : [];
          const close = () => setActEdit(null);
          return (
            <div key={`ae${e.id}`} className={`${styles.row} ${styles.actEditRow}`} style={{ top: r.top, height: ACT_EDIT_H, paddingLeft: gutter }}
              role="group" aria-label={`${e.name} 실제와 맞추기`}>
              <div className={styles.actEditLine}>
                <select value={ed.key} onChange={(ev) => setActEdit({ ...ed, key: ev.target.value })} aria-label="실제로 머문 곳">
                  <option value="">실제로 머문 곳 고르기</option>
                  {options.map((v) => {
                    const km = hasPoint(e) && v.lat !== undefined ? distanceKm([e.lat!, e.lng!], [v.lat, v.lng!]) : null;
                    const nm = visitLabel(actualTrack ?? undefined, v);
                    return (
                      <option key={visitKey(v)} value={visitKey(v)}>
                        {v.date === e.date ? v.start : `${v.date.slice(5).replace('-', '/')} ${v.start}`}~{v.end}{km !== null ? ` · ${km < 10 ? km.toFixed(1) : Math.round(km)}km` : ''}{nm !== '?' ? ` · ${nm}` : ''}
                      </option>
                    );
                  })}
                </select>
                <input value={ed.name} maxLength={40} placeholder="바뀐 곳 이름" aria-label="바뀐 곳 이름"
                  onChange={(ev) => setActEdit({ ...ed, name: ev.target.value })} />
              </div>
              <div className={styles.actEditLine}>
                <button className={styles.menuBtn} disabled={!ed.key}
                  onClick={() => { onEntryActual?.(e.id, { key: ed.key, label: ed.name.trim() }); close(); }}>바뀐 일정으로</button>
                <button className={styles.menuBtn} onClick={() => { onEntryActual?.(e.id, 'cancel'); close(); }}>안 함(취소)</button>
                <button className={styles.menuBtn} title="계획대로 했습니다(위치 기록이 틀림)" onClick={() => { onEntryActual?.(e.id, 'plan'); close(); }}>계획대로 했음</button>
                {decided(cur) && (
                  <button className={styles.menuBtn} title="정한 것을 지우고 위치 기록으로 다시 맞춰 봅니다" onClick={() => { onEntryActual?.(e.id, null); close(); }}>되돌리기</button>
                )}
                <button className={styles.menuBtn} onClick={close}>닫기</button>
              </div>
            </div>
          );
        }
        if (r.type === 'review') {
          return (
            <div key={`rv${r.e.id}`} data-review className={`${styles.row} ${styles.reviewRow}`} style={{ top: r.top, height: reviewH + 10, paddingLeft: gutter }}>
              <div ref={reviewRef}>{review?.panel}</div>
            </div>
          );
        }
        if (r.type === 'alt') {
          const alt = r.e.alternatives![r.idx];
          const label = planAltLabel(r.idx, alt.label);
          const way = typeof alt.lat === 'number' && typeof alt.lng === 'number' ? reach?.get(reachKey({ lat: alt.lat, lng: alt.lng })) : undefined;
          const dist = way?.short;
          const rated = ratingsOf(alt);
          const park = parkingLine(alt);
          return (
            <div key={`alt${r.e.id}:${alt.id}`} className={`${styles.row} ${styles.altRow} ${dimPast && r.e.date < today ? styles.past : ''}`} style={{ top: r.top, height: altHeight(alt), paddingLeft: gutter }}>
              <button type="button" className={styles.altBtn} onClick={() => onOpenScenarios?.(r.e, r.idx)}
                title={[entryTitle(alt), way && `현재 위치에서 ${way.long}`, alt.memo].filter(Boolean).join(' · ')} aria-label={`${r.e.name}의 후보 ${label}: ${entryTitle(alt)}${way ? `, 현재 위치에서 ${way.long}` : ''}`}>
                <span className={styles.altTop}>
                  <span className={styles.altLabel}>{label}</span>
                  <span className={styles.altName}><TitleText text={entryTitle(alt)} /></span>
                  {dist && <span className={styles.altDist}>{dist}</span>}
                </span>
                {(rated.length > 0 || park) && (
                  <span className={styles.altFacts}>
                    {rated.length > 0 && <RatingBar list={rated} site={AVERAGE} />}
                    {park && <span className={styles.altPark}>{park.ok ? '주차 가능' : park.text.replace('주변 ', '')}</span>}
                  </span>
                )}
              </button>
            </div>
          );
        }
        if (r.type === 'move') {
          const mv = (r.after ? r.e.moveAfter : r.e.move)!;
          const fare = (m: Move) => rideFacts(m) && <span className={styles.moveFare}>{rideFacts(m)}</span>;
          const others = mv.others ?? [];
          if (r.option) {
            const o = r.option;
            return (
              <div key={`mo${r.after ? 'a' : ''}${r.e.id}:${o.id}`} className={`${styles.row} ${styles.moveRow} ${styles.moveOption}`} style={{ top: r.top, height: moveHeight(o), paddingLeft: gutter }}>
                <button type="button" className={styles.moveBtn} onClick={() => onOpenMoveDetail?.(r.e, !!r.after)}
                  title={`${o.by ?? '이동'} (눌러서 교통편 Plan 견주기)`} aria-label={`이동 ${movePlanLabel(1 + others.findIndex((x) => x.id === o.id))} ${o.min != null ? formatDurationHHMM(o.min) : ''} ${o.by ?? ''} ${rideFacts(o)}`.trim()}>
                  <span className={styles.time}>{o.min != null ? formatDurationHHMM(o.min) : ''}</span>
                  <span className={styles.moveLine} aria-hidden="true" />
                  <span className={styles.moveText}>
                    <span className={styles.moveBy}>{movePlanLabel(1 + others.findIndex((x) => x.id === o.id))} · {o.by}</span>
                    {fare(o)}
                  </span>
                </button>
              </div>
            );
          }
          const mKey = `${r.e.id}:${r.after ? 'after' : 'before'}`;
          const isFocused = focusedMoveKey === mKey;
          return (
            <div
              key={`m${r.after ? 'a' : ''}${r.e.id}`}
              className={`${styles.row} ${styles.moveRow} ${isFocused ? styles.moveFocused : ''}`}
              style={{ top: r.top, height: moveHeight(mv), paddingLeft: gutter }}
            >
              <button
                type="button"
                className={styles.moveBtn}
                aria-pressed={isFocused}
                onClick={() => (onSelectMove ? onSelectMove(r.e, !!r.after) : onOpenMoveDetail?.(r.e, !!r.after))}
                title={`${mv.by ?? '이동'}${mv.detail ? ` · ${mv.detail}` : ''} (클릭하여 지도에서 선택 · 상세 버튼으로 서랍 열기)`}
                aria-label={`이동 구간 선택 ${mv.min != null ? formatDurationHHMM(mv.min) : ''} ${mv.by ?? ''} ${rideFacts(mv)}`.trim()}
              >
                <span className={styles.time}>{mv.min != null ? formatDurationHHMM(mv.min) : ''}</span>
                <span className={styles.moveLine} aria-hidden="true" />
                {mv.mode && (
                  <svg className={`ico ico-14 ${styles.moveIco}`} aria-hidden="true">
                    <use href={`/icons.svg#i-${mv.mode === 'walk' ? 'steps' : mv.mode}`} />
                  </svg>
                )}
                <span className={styles.moveText}>
                  <span className={styles.moveBy}>{mv.by}</span>
                  {fare(mv)}
                </span>
              </button>
              {others.length > 0 && (
                <button type="button" className={`${styles.planBBadge} ${styles.movePlans}`} onClick={() => onOpenMoveDetail?.(r.e, !!r.after)}
                  title="다른 교통편 Plan 견주기" aria-label={`교통편 ${movePlanLabel(1)}${others.length > 1 ? `부터 ${movePlanLabel(others.length)}까지` : ''} 보기`}>
                  {movePlanLabel(1).slice(5)}
                </button>
              )}
              {onAddMoveOption && !readOnly && others.length + 1 < MOVE_MAX && (
                <button type="button" className={styles.moveMore} onClick={() => onAddMoveOption(r.e, !!r.after)}
                  title={`교통편 ${movePlanLabel(others.length + 1)} 넣기`} aria-label={`${mv.by ?? '이동'}에 다른 교통편 넣기`}>
                  <svg className="ico ico-14" aria-hidden="true"><use href="/icons.svg#i-plus" /></svg>
                </button>
              )}
              {isFocused && !others.length && (
                <button
                  type="button"
                  className={styles.moveMore}
                  onClick={() => onOpenMoveDetail?.(r.e, !!r.after)}
                  title="정류장 · 배차 · 시간표 상세 서랍 열기"
                  aria-label={`이동 상세 서랍 열기 ${mv.by ?? ''}`.trim()}
                >
                  <svg className="ico ico-14" aria-hidden="true"><use href="/icons.svg#i-more" /></svg>
                </button>
              )}
            </div>
          );
        }
        if (r.type === 'date') {
          const f: Focus = { kind: 'date', date: r.date };
          const cls = [styles.row, styles.dateRow, sameFocus(focus, f) ? styles.rowOn : '', sameFocus(selected, f) ? styles.rowSel : ''];
          const first = r.top === HEAD_H;
          return (
            // 날짜 줄은 화면 왼쪽 끝부터 오른쪽 끝까지(본문 여백 --content-pad만큼 밖으로) 배경을 칠한다
            <div key={`d${r.date}`} data-date={r.date} className={cls.join(' ')} style={{
              paddingLeft: `calc(${gutter}px + var(--content-pad, 0px))`,
              // 첫 날짜 줄은 본문 맨 위(헤더 바로 아래)까지 늘려 그라디언트가 위 여백 없이 이어지게
              ...(first
                ? {
                    top: `calc(${r.top - HEAD_H}px - var(--content-pad-top, 0px))`,
                    height: `calc(${DATE_H + HEAD_H}px + var(--content-pad-top, 0px))`,
                    paddingTop: `calc(${HEAD_H}px + var(--content-pad-top, 0px))`,
                  }
                : { top: r.top, height: DATE_H }),
            }}>
              {/* 날짜를 누르면 그날을 접고(▸) 다시 누르면 펼친다. 고르기(지도에서 그날 보기)도 함께 */}
              <button className={styles.dateBtn} aria-expanded={!collapsed.has(r.date)}
                onClick={() => {
                  setCollapsed((c) => { const n = new Set(c); if (n.has(r.date)) n.delete(r.date); else n.add(r.date); return n; });
                  toggle(f);
                }} {...hoverProps(f)}>
                <span className={styles.fold} aria-hidden="true">{collapsed.has(r.date) ? '▸' : '▾'}</span>
                {dayLabel(r.date)} <span className={styles.count}>· {r.count}개{collapsed.has(r.date) ? ' · 접음' : ''}</span>
              </button>
            </div>
          );
        }
        const { e } = r;
        const st = isStayId(e.id) ? stayOfId(stays ?? [], e.id) : undefined;
        const parking = st ? st.parking : parkingOf(e.details?.parking);
        const parkHere = !!parking?.onsite && comesByCar(e.move, travelBy);
        const note2 = memoLine(st ? st.memo : e.memo, e.name);
        const f: Focus = { kind: 'entry', id: e.id };
        const isSel = sameFocus(selected, f);
        const cls = [styles.row, isOn(e) ? styles.rowOn : '', isSel ? styles.rowSel : '', editingId === e.id || (st && editingStayId === st.id) ? styles.rowEdit : '', dimPast && e.date < today ? styles.past : '', nowId === e.id ? styles.now : ''];
        const root = cont.get(e.id);
        const note = root ? continuationNote(e, root) : '';
        // 실제 보기: 같은 곳에 머묾 · 바뀐 일정이면 시각 자리에 실제로 머문 시각(시작 아래 ~끝)
        const a = actual?.byEntry.get(e.id);
        const span = (a?.kind === 'seen' || a?.kind === 'changed') && a.start ? { start: a.start, end: a.end } : null;
        const check = !!actual && needsCheck(e, a);
        return (
          <div key={e.id} {...(onHold ? hold.item(r.idx) : {})} data-entry={e.id} data-dragging={dragged?.id === e.id && canDrag(e) ? '' : undefined} className={cls.join(' ')} style={{ top: r.top, height: ENTRY_H, paddingLeft: gutter, ...(dragged?.id === e.id && canDrag(e) ? { transform: `translateY(${hold.drag?.dy ?? 0}px)`, zIndex: 3 } : {}) }}>
            <button
              className={styles.entryBtn}
              onClick={() => {
                setMoreId(null);
                if (e.transport && onOpenTransport) {
                  onOpenTransport(e);
                  return;
                }
                onSelect(f);
              }}
              title={[entryTitle(e), e.memo, e.address].filter(Boolean).join(' · ')}
              aria-pressed={isSel}
              {...hoverProps(f)}
            >
              {/* 교통편은 도착 시각을 출발 시각에 이어서: 14:32~16:46 */}
              {/* 교통편: 출발 시각(왼쪽) 아래 줄에 「~도착 시각」(오른쪽) */}
              {e.transport?.arriveTime ? (
                <span className={`${styles.time} ${styles.timeRange}`}>
                  <span>{e.time || '?'}</span>
                  <span className={styles.timeEnd}>
                    ~{e.transport.arriveDate && e.transport.arriveDate !== e.date ? `${e.transport.arriveDate.slice(5).replace('-', '/')} ` : ''}{e.transport.arriveTime}
                  </span>
                </span>
              ) : span ? (
                <span className={`${styles.time} ${styles.timeRange} ${styles.timeActual}`} title="위치 기록으로 본 실제 머문 시각">
                  <span>{span.start}</span>
                  {span.end && <span className={styles.timeEnd}>~{span.end}</span>}
                </span>
              ) : e.end && e.time ? (
                // 끝 시각이 있는 일정: 교통편처럼 시작 아래 줄에 「~끝」
                <span className={`${styles.time} ${styles.timeRange}`}>
                  <span>{e.time}</span>
                  <span className={styles.timeEnd}>~{e.end}</span>
                </span>
              ) : (
                <span className={styles.time}>{e.time || (st ? (isHomeName(st.name) ? '귀가' : '숙박') : '종일')}</span>
              )}
              <span className={styles.line} />
              {(() => {
                const cat = findCategory(categories, e.category);
                // 식사는 포크와 나이프, 숙소(집 · 숙소로 가는 일정 모두)는 침대. 색 점 대신 그림
                const icon = st ? 'bed' : e.transport ? undefined : e.meal ? 'meal' : categoryIcon(cat) ?? (entryMisuse(e.name) === 'home' ? 'bed' : undefined);
                if (icon) return <svg className={`ico ico-14 ${styles.mealIco}`} aria-hidden="true"><use href={`/icons.svg#i-${icon}`} /></svg>;
                return cat ? (
                  <span
                    className={styles.catDot}
                    style={{ backgroundColor: cat.color }}
                    title={`카테고리: ${cat.name}`}
                    aria-label={`카테고리 ${cat.name}`}
                  />
                ) : null;
              })()}
              {e.transport ? (
                // 교통편: 종류 그림 · 경로(굵게, 가장 중요) · 열차 · 편 이름(흐리게)
                <span className={`${styles.title} ${styles.transport}`}>
                  <svg className="ico ico-14" aria-hidden="true"><use href={`/icons.svg#i-${TRANSPORT_LABEL[e.transport.kind].icon}`} /></svg>
                  <span className={styles.trText}>
                    <span className={styles.trRoute}>{transportRoute(e.transport) || transportVehicle(e.transport)}</span>
                    {/* 열차 · 편 이름은 다음 줄에 */}
                    {transportRoute(e.transport) && <span className={styles.trVehicle}>{transportVehicle(e.transport)}</span>}
                  </span>
                </span>
              ) : e.cancelled ? (
                <span className={styles.title}><del className={styles.planDel}><TitleText text={entryTitle(e)} /></del></span>
              ) : root ? (
                <span className={styles.title}>
                  <span className={styles.cont}>〃 계속</span>
                  {note && <span className={styles.contNote}> {note}</span>}
                </span>
              ) : a?.kind === 'changed' && a.label ? (
                // 바뀐 일정: 실제로 간 곳 이름(계획 이름은 오른쪽에 취소선으로). 이름이 없으면 계획 이름 그대로에 「장소 바뀜」
                <span className={`${styles.title} ${styles.changedTitle}`}>{a.label}</span>
              ) : a?.kind === 'cancelled' ? (
                // 실제로는 안 한 계획: 취소선만
                <span className={styles.title}><del className={styles.planDel}>{entryTitle(e)}</del></span>
              ) : note2 || parkHere ? (
                // 이름 아래 흐린 줄: 주차 배지와 메모 첫 줄(전체는 마우스를 올리면). 숙소도 같고, 메모가 없으면 줄을 두지 않는다
                <span className={`${styles.title} ${styles.withMemo}`}>
                  <span className={styles.trRoute}><TitleText text={st ? st.name : entryTitle(e)} /></span>
                  <span className={styles.memoLine}>{parkHere && <span className={styles.parkBadge} title={parking?.note ?? '이곳에 주차할 수 있습니다'}>주차공간 있음</span>}{note2 && <span translate="no">{note2}</span>}</span>
                </span>
              ) : (
                <span className={styles.title}><TitleText text={st ? st.name : entryTitle(e)} /></span>
              )}
              {e.cancelled && <span className={`${styles.actualTag} ${styles.actualMiss} ${styles.cancelTag}`}>참여 취소</span>}
              {/* 갈라진 일정의 사람과, 합류 · 분리 */}
              {apartIds(e).length > 0 && <span className={styles.whoTag}><WhoNames party={party} ids={apartIds(e)} /></span>}
              {turns.get(e.id)?.map((t) => <span key={t} className={styles.turnTag}>{TURN_LABEL[t]}</span>)}
              {!hasPoint(e) && !e.transport && !st && !e.cancelled && <span className={styles.noPoint}>위치 없음</span>}
              {/* 다른 곳에서 가져온 일정: 원본도 바뀌고 내가 고친 것 · 원본에서 빠진 것(출처 줄의 「고르기」에서 정한다) */}
              {e.src?.gone ? (
                <span className={`${styles.actualTag} ${styles.actualMiss}`} title="원본 일정에서 빠졌습니다. 위 출처 줄의 「고르기」에서 지우거나 남겨 둡니다">원본에서 빠짐</span>
              ) : e.src?.pend ? (
                <span className={`${styles.actualTag} ${styles.actualOff}`} title="원본도 바뀌고 내가 고친 일정입니다. 위 출처 줄의 「고르기」에서 정합니다">원본 바뀜</span>
              ) : null}
              {(() => {
                if (!a) return null;
                const km = (x: number) => (x < 10 ? x.toFixed(1) : String(Math.round(x)));
                if (a.kind === 'changed') {
                  return a.label ? (
                    <span className={styles.actualTag} title={`계획: ${entryTitle(e)}${e.time ? ` ${e.time}` : ''}`}><del className={styles.planDel}>{entryTitle(e)}</del></span>
                  ) : (
                    <span className={`${styles.actualTag} ${styles.actualOff}`} title="실제로 머문 곳으로 반영했습니다(이름은 수정에서 적을 수 있습니다)">장소 바뀜</span>
                  );
                }
                if (a.kind === 'cancelled') return <span className={`${styles.actualTag} ${styles.actualMiss}`}>안 함</span>;
                if (a.kind === 'asPlanned') return <span className={styles.actualTag} title="계획대로 했음(위치 기록과 다름)">계획대로</span>;
                if (a.kind === 'missed') return <span className={`${styles.actualTag} ${styles.actualMiss}`} title="그 시각 위치 기록에 이 근처에 머문 적이 없습니다">안 감?</span>;
                if (a.kind === 'elsewhere') {
                  return (
                    <span className={`${styles.actualTag} ${a.moved ? styles.actualOff : styles.actualMiss}`}
                      title={`그 시각(${a.start || '…'}~${a.end || '…'})에 계획한 곳에서 ${km(a.km)}km 떨어진 곳에 있었습니다`}>
                      {a.moved ? `${km(a.km)}km 옆` : `안 감? · ${km(a.km)}km`}
                    </span>
                  );
                }
                // 같은 곳: 도착이 30분 넘게 어긋났으면 계획 시각을 곁에
                return isLate(e, a) ? (
                  <span className={`${styles.actualTag} ${a.accepted ? '' : styles.actualOff}`} title={a.accepted ? '실제 시각으로 반영했습니다' : '계획 시각과 30분 넘게 어긋났습니다'}>
                    계획 {e.time}
                  </span>
                ) : null;
              })()}
            </button>
            {/* 대안 시나리오(Plan B/C/D…)가 있으면 제목 오른쪽에 Plan B 배지 표시 */}
            {!e.transport && !st && !showPlanB && (e.alternatives?.length ?? 0) > 0 && onOpenScenarios && (
              <button
                type="button"
                data-no-hold
                className={styles.planBBadge}
                title={review?.entryId === e.id ? '후보 접기' : '후보(Plan B · C · D…) 펼치기'}
                aria-label={`${e.name} Plan B 시나리오 검토`}
                aria-expanded={review?.entryId === e.id}
                onClick={(ev) => {
                  ev.stopPropagation();
                  setMoreId(null);
                  onOpenScenarios(e);
                }}
              >
                Plan B
              </button>
            )}
            {/* 실제 보기: 계획과 다르면 「!」. 누르면 아래에 실제로 반영 · 수정 */}
            {check && !readOnly && (
              <button data-no-hold className={`${styles.bang} ${decideId === e.id ? styles.bangOn : ''}`} title="계획과 다릅니다: 실제로 반영할지 수정할지 정하기"
                aria-label={`${e.name}: 계획과 다름. 실제로 반영 또는 수정`} aria-expanded={decideId === e.id}
                onClick={() => { setActEdit(null); setDecideId(decideId === e.id ? null : e.id); }}>!</button>
            )}
            {/* 고른 일정에만(마우스를 올린 것으로는 안 보임) 오른쪽에 …(더보기) 버튼 표시 → 지도 · 상세(편집 포함) · Plan B · 전화기 */}
            {(isSel || moreId === e.id) && (
              <span className={styles.actions} data-more-menu data-no-hold>
                {isSel && onEntryActual && actualTrack && !e.transport && !st && e.date >= actualTrack.from && e.date <= actualTrack.to && (
                  <button className={`${styles.linkBtn} ${actEdit?.id === e.id ? styles.penOn : ''}`} title="실제와 맞추기: 바뀐 일정 · 안 함"
                    onClick={() => { setDecideId(null); if (actEdit?.id === e.id) setActEdit(null); else openActEdit(e); }}>실제</button>
                )}
                {!e.transport && (() => {
                  const phone = st ? st.phone : entryPhoneOf(e.details);
                  const slots = onAddMove && !readOnly ? moveSlots(planned, stays ?? [], e.id, party) : {};
                  // 이미 넣었고 타임라인에 보이는 이동은 그 줄에서 고친다
                  const adds = ([['↑교통편', 'up', slots.up], ['↓교통편', 'down', slots.down]] as const).filter(([, , slot]) => slot && !(slot.move && showMoves));
                  const canMap = hasPoint(e) || !!e.address;
                  const open = moreId === e.id;
                  return (
                    <span className={styles.moreWrap}>
                      <button
                        type="button"
                        className={`${styles.pen} ${open ? styles.penOn : ''}`}
                        title="더보기 (교통편 · 지도 · 상세)"
                        aria-label={`${e.name} 더보기`}
                        aria-expanded={open}
                        onClick={(ev) => {
                          ev.stopPropagation();
                          onSelect(f);
                          setMoreId(open ? null : e.id);
                        }}
                      >
                        <svg className="ico ico-14" aria-hidden="true"><use href="/icons.svg#i-more" /></svg>
                      </button>
                      {open && (
                        <div className={styles.moreMenu} role="menu" aria-label={`${e.name} 빠른 동작`}>
                          {adds.map(([label, icon, slot]) => (
                            <button
                              key={icon}
                              type="button"
                              role="menuitem"
                              className={styles.moreTextBtn}
                              title={icon === 'up' ? '앞에서 여기로 오는 교통편 넣기' : '여기서 다음으로 가는 교통편 넣기'}
                              onClick={() => {
                                setMoreId(null);
                                onAddMove?.(slot!);
                              }}
                            >
                              {label}
                            </button>
                          ))}
                          {canMap && (
                            <button
                              type="button"
                              role="menuitem"
                              className={styles.moreIconBtn}
                              title="지도 · 주차장"
                              aria-label="지도와 주차장 보기"
                              onClick={() => {
                                setMoreId(null);
                                onOpenPlace?.(e);
                              }}
                            >
                              <svg className="ico" aria-hidden="true"><use href="/icons.svg#i-pin" /></svg>
                            </button>
                          )}
                          {(st ? onOpenStay : onOpenDetails) && (
                            <button
                              type="button"
                              role="menuitem"
                              className={styles.moreIconBtn}
                              title={st ? '숙박 예약 내용' : '상세 정보 · 편집 · 교통편'}
                              aria-label="상세 정보"
                              onClick={() => {
                                setMoreId(null);
                                if (st) onOpenStay?.(st);
                                else onOpenDetails?.(e);
                              }}
                            >
                              <svg className="ico" aria-hidden="true"><use href="/icons.svg#i-info" /></svg>
                            </button>
                          )}
                          {onOpenScenarios && !st && (
                            <button
                              type="button"
                              role="menuitem"
                              className={styles.moreIconBtn}
                              title="Plan B 시나리오 검토 · 추가 · 편집"
                              aria-label="Plan B 시나리오"
                              onClick={() => {
                                setMoreId(null);
                                onOpenScenarios(e);
                              }}
                            >
                              <span className={styles.planBIconText}>B</span>
                            </button>
                          )}
                          {phone && (
                            <a
                              role="menuitem"
                              className={styles.moreIconBtn}
                              href={`tel:${phone.replace(/[^0-9+*#]/g, '')}`}
                              title={`전화 걸기 (${phone})`}
                              aria-label={`전화 걸기 ${phone}`}
                              onClick={() => setMoreId(null)}
                            >
                              <svg className="ico" aria-hidden="true"><use href="/icons.svg#i-phone" /></svg>
                            </a>
                          )}
                        </div>
                      )}
                    </span>
                  );
                })()}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}
