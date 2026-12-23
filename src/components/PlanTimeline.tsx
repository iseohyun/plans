import { todayStr } from '../types/plan';
import { useSettings } from '../services/settings';
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { TRANSPORT_LABEL, entryPhoneOf, type MealKind, type Move, abroadOf, hasPoint, transportRoute, transportVehicle, nightsOf, type PlanEntry, type Stay } from '../types/plan';
import { areaGroups, stayAreaOf, continuationNote, continuations, dayLabel, entryTitle, inFocus, sameFocus, type Focus } from './planFocus';
import { openInMap } from '../services/mapApp';
import { actualTimeOf, isLate, needsCheck, visitKey, visitLabel, visitsOn, type ActualMatch, type EntryActual } from '../services/actual';
import type { ActualTrack, ActualVisit } from '../types/plan';
import { distanceKm } from '../services/nearStation';
import { formatDurationHHMM } from '../services/transitRecommend';
import { branchRoles, type BranchRole } from './branches';
import { TransportPopover } from './TransportPopover';
import type { RouteEndpoint } from '../services/transitRecommend';
import styles from './PlanTimeline.module.css';

/** 줄 높이와 갈래 간격(px). 글자 줄과 왼쪽 그래프가 같은 값을 써서 점이 줄 가운데에 온다. */
const HEAD_H = 6;
const DATE_H = 34;
const ENTRY_H = 40;
/** 일정 사이 이동 요약 줄(「21분 3호선」) */
const MOVE_H = 22;
/** 연필을 눌렀을 때 일정 아래에 펼치는 단추 줄 */
const MENU_H = 40;
/** 계획에 없던 실제 머문 곳 한 줄 */
const ACT_H = 24;
/** 머문 곳 이름을 적는 줄 */
const ACT_NAME_H = 34;
/** 「!」를 누르면 펼치는 줄(무엇이 다른지 · 실제로 반영 · 수정) */
const DECIDE_H = 64;
/** 실제와 맞추기 상자(바뀐 일정 · 안 함 · 계획대로 했음) */
const ACT_EDIT_H = 76;
/** 날짜 사이 숙박 줄 하나의 가장 낮은 높이(한 줄). 상호가 길면 줄을 바꿔 다 보이고 그만큼 높아진다 */
const STAY_H = 30;
/** 숙박 상호 글자: 0.8rem 굵게, 줄 높이 1.35 */
const STAY_FONT_REM = 0.8;
const STAY_LINE = 1.35;
/** 숙박 버튼에서 상호 글자 밖에 드는 너비(왼쪽 들임 3.4em · 안쪽 여백 · 침대 그림 · 테두리 · 줄 오른쪽 여백) */
const STAY_CHROME = 96;

let measureCtx: CanvasRenderingContext2D | null = null;
/** 글자 너비(px). 화면과 같은 글꼴로 잰다 */
/**
 * 상호가 몇 줄이 되는지: CSS(word-break: keep-all)처럼 띄어쓰기에서만 줄을 바꾸고,
 * 한 낱말이 한 줄보다 길면 그 안에서 끊는다(overflow-wrap: anywhere).
 */
function lineCount(text: string, font: string, avail: number) {
  const space = textWidth(' ', font);
  let lines = 1;
  let used = 0;
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const w = textWidth(word, font);
    const need = used ? used + space + w : w;
    if (need <= avail) {
      used = need;
      continue;
    }
    if (used) lines += 1;
    // 긴 낱말은 여러 줄을 차지한다
    lines += Math.max(0, Math.ceil(w / avail) - 1);
    used = w > avail ? w % avail || avail : w;
  }
  return lines;
}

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
  /** 지금 진하게 보일 것(마우스를 올린 것, 없으면 고른 것) */
  focus: Focus;
  selected: Focus;
  editingId: string | null;
  onHover: (f: Focus) => void;
  onSelect: (f: Focus) => void;
  onEdit: (e: PlanEntry) => void;
  onRemove: (e: PlanEntry) => void;
  /** 숙박 예약. 주면 날짜 사이마다 숙박 줄을 둔다 */
  stays?: Stay[];
  editingStayId?: string | null;
  /** 「+ 숙박」: 그 밤의 체크인 · 체크아웃 날짜 */
  onNewStay?: (checkIn: string, checkOut: string) => void;
  onEditStay?: (s: Stay) => void;
  /** 편집 모드. 아니면 「고치기 · 지우기」와 빈 밤의 「+ 숙박」을 숨긴다 */
  editable: boolean;
  /** 읽기 모드에서 교통편 줄을 누르면(예약 내용 서랍) */
  onOpenTransport?: (e: PlanEntry) => void;
  /** 읽기 모드에서 고른 줄의 연필 → 「식사 넣기」: 그날 그 뒤에 식사 */
  onAddMeal?: (after: PlanEntry) => void;
  /** 읽기 모드 연필 → 아이콘: 이 일정의 끼니 그림(null이면 뺀다) */
  onSetMeal?: (e: PlanEntry, meal: MealKind | null) => void;
  /** 읽기 모드 연필 → ↑ · ↓: 이 일정 위 · 아래의 이동 메모 쓰기 */
  onEditMove?: (e: PlanEntry, where: 'above' | 'below') => void;
  /** 일정 줄 클릭 → 교통편 선택 · 추천 말풍선에서 선택한 이동 정보 저장 (표준: timeline-transport-popover) */
  onSaveQuickMove?: (e: PlanEntry, dir: 'from' | 'to', move: Move) => Promise<void> | void;
  /** 교통편 선택 · 추천 말풍선에서 이동 편집 중 지도에 실시간 집중 프리뷰 반영 */
  onPreviewQuickMove?: (e: PlanEntry, dir: 'from' | 'to', move: Move | null) => void;
  /** 타임라인의 이동 줄 클릭 시 지도에서 해당 이동 구간 선택(집중) — 상세 서랍은 「상세 ▸」 버튼으로만 연다 */
  onSelectMove?: (e: PlanEntry, after: boolean) => void;
  /** 현재 지도에서 선택(집중)된 이동 식별자(entryId + after) */
  focusedMoveKey?: string | null;
  /** 타임라인의 이동 줄 「상세 ▸」 버튼 클릭 시 교통편 상세 서랍(정류장 위치 · 배차 · 시간표) 열기 */
  onOpenMoveDetail?: (e: PlanEntry, after: boolean) => void;
  /** 고치는 중인 일정의 상자: 그 일정 줄 바로 아래에 펼친다 */
  inline?: { id: string; node: ReactNode } | null;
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
  onOpenScenarios?: (e: PlanEntry) => void;
}

type Row =
  | { type: 'date'; date: string; top: number; count: number }
  | { type: 'entry'; e: PlanEntry; top: number; lane: number; idx: number }
  /** 「!」를 눌러 펼친 줄: 무엇이 다른지 · 실제로 반영 · 수정 */
  | { type: 'decide'; e: PlanEntry; top: number }
  /** 실제와 맞추기 상자 */
  | { type: 'actEdit'; e: PlanEntry; top: number }
  /** 고치는 중인 일정 바로 아래에 펼친 상자 */
  | { type: 'editor'; e: PlanEntry; top: number }
  /** 앞 일정에서 e까지(after면 e에서 다음까지)의 이동 요약 */
  | { type: 'move'; e: PlanEntry; top: number; after?: boolean }
  /** 읽기 모드에서 연필을 누른 일정 아래의 단추 줄 */
  | { type: 'menu'; e: PlanEntry; top: number }
  /** from 날 밤부터 to 날 아침까지(날짜 사이). 그 사이에 걸친 숙박들 */
  | { type: 'stay'; from: string; to: string; top: number; stays: Stay[]; heights: number[] }
  /** 계획에 없던 실제 머문 곳 */
  | { type: 'actual'; v: ActualVisit; top: number; h: number };

/** YYYY-MM-DD에 하루 더하기 */
function nextDay(date: string) {
  const [y, m, d] = date.split('-').map(Number);
  const t = new Date(y, m - 1, d + 1);
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
}

/** [from, to) 밤들에 걸친 숙박 */
const staysIn = (stays: Stay[], from: string, to: string) => stays.filter((s) => s.checkIn < to && s.checkOut > from);

/**
 * 갈래를 갈아타는 선: 앞 갈래를 곧게 내려오다가, 두 점의 한가운데에서 반지름 = 갈래 간격의 절반인
 * 원호 두 개(¼원 + ¼원)로 옆 갈래에 건너가고, 다시 곧게 내려간다. 거리가 멀어도 늘어진 곡선이 되지 않는다.
 */
function laneSwitch(ax: number, ay: number, bx: number, by: number) {
  const r = Math.abs(bx - ax) / 2;
  const dir = bx > ax ? 1 : -1;
  const y0 = Math.max(ay, Math.min((ay + by) / 2 - r, by - 2 * r));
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
function layoutAreas(entries: PlanEntry[], stays: Stay[]) {
  const g = areaGroups(entries, stays);
  const roles = branchRoles(entries);
  // 나뉜 동안(L · R · both)은 갈래가 정해져 있고 건너가지 않는다. 나뉘지 않은 곳만 지역이 바뀔 때 건너간다
  const apart = (r: BranchRole) => r === 'L' || r === 'R' || r === 'both';
  let lane = 0;
  let prev = -1;
  const laneIdx = g.map((x, i) => {
    if (apart(roles[i])) return roles[i] === 'R' ? 1 : 0;
    if (prev >= 0 && x.group !== g[prev].group) lane = 1 - lane;
    prev = i;
    return lane;
  });
  const split = roles.some(apart);
  return { areas: g.map((x) => x.area), groups: g.map((x) => x.group), roles, laneIdx, laneCount: split || laneIdx.some((l) => l === 1) ? 2 : 1 };
}

/**
 * 플랜의 타임라인. 날짜가 바뀌면 「12/11(금)」 줄을 넣고, 일정은 그 갈래의 세로선 위 굵은 점으로 찍는다.
 * 일정 사이의 이동은 git 기록 그래프처럼 갈래 사이를 오가는 선으로 잇는다.
 */
export function PlanTimeline({
  entries, focus, selected, editingId, onHover, onSelect, onEdit, onRemove, stays, editingStayId, onNewStay, onEditStay, editable, onOpenTransport, onAddMeal, onSetMeal, onEditMove, onSaveQuickMove, onPreviewQuickMove, onSelectMove, focusedMoveKey, onOpenMoveDetail, inline, actual, actualTrack, onVisitLabel, onEntryActual, readOnly, onOpenDetails, onOpenScenarios,
}: Props) {
  // 숙박 상호를 줄여 쓰지 않고 다 보이려고, 타임라인 너비를 재서 줄 수를 정한다.
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(0);
  // 웹 글꼴이 늦게 오면(display=swap) 그 글꼴로 다시 잰다
  const [, setFontTick] = useState(0);
  useEffect(() => {
    let live = true;
    document.fonts?.ready.then(() => live && setFontTick((n) => n + 1));
    return () => {
      live = false;
    };
  }, []);
  const { showMoves, dimPast, highlightNow } = useSettings();
  /** 해외 여행 플랜이면 위치를 모르는 일정도 지도 앱을 구글 지도로 연다 */
  const abroad = useMemo(() => abroadOf(entries), [entries]);
  // 「지금」은 1분마다 다시 본다(현재 일정 강조 · 지난 일정)
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(t);
  }, []);
  const today = todayStr(now);
  /**
   * 지금 강조할 것. 일정은 끝나는 시각이 없으므로:
   *  - 오늘 시작 시각이 지난 마지막 일정. 단 그 일정이 22시 전에 시작했고 지금이 22시를 넘었으면 숙소(오늘 밤 숙박).
   *  - 오늘 아직 시작한 일정이 없으면(아침) 지난밤 숙소.
   *  - 22시 이후에 시작하는 일정은 적어 둔 대로 그 일정(사용자 결정, 2026-12-11).
   */
  const NIGHT_FROM = '22:00';
  const { nowId, nowStayId, nowNight } = (() => {
    const none = { nowId: null, nowStayId: null, nowNight: '' };
    if (!highlightNow) return none;
    const hm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    let last: PlanEntry | null = null;
    for (const x of entries) if (x.date === today && x.time && x.time <= hm) last = x;
    const stayOn = (night: string) => (stays ?? []).find((s) => s.checkIn <= night && night < s.checkOut)?.id ?? null;
    if (hm >= NIGHT_FROM && (!last || (last.time ?? '') < NIGHT_FROM)) {
      const st = stayOn(today);
      if (st) return { nowId: null, nowStayId: st, nowNight: today };
    }
    if (!last) {
      const night = todayStr(new Date(now.getTime() - 864e5));
      return { nowId: null, nowStayId: stayOn(night), nowNight: night };
    }
    return { ...none, nowId: last.id };
  })();
  /** 읽기 모드: 연필을 눌러 펼친 줄(고치기 · 식사 넣기) */
  const [menuId, setMenuId] = useState<string | null>(null);
  /** 읽기 모드: 오른쪽 …(더보기) 액션 팝오버가 열린 일정 id */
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
  /** 펼친 상자의 높이(재어서 아래 줄들을 그만큼 내린다) */
  // 상자 요소가 바뀔 때마다(같은 일정이라도 다시 그려지면) 새로 재고 지켜본다. 높이가 모자라면 아래(지도)와 겹친다
  const [editorH, setEditorH] = useState(420);
  const editorRo = useRef<ResizeObserver | null>(null);
  const editorRef = useCallback((el: HTMLDivElement | null) => {
    editorRo.current?.disconnect();
    editorRo.current = null;
    if (!el) return;
    const measure = () => setEditorH(Math.ceil(el.getBoundingClientRect().height) + 8);
    measure();
    editorRo.current = new ResizeObserver(measure);
    editorRo.current.observe(el);
  }, []);
  useEffect(() => () => editorRo.current?.disconnect(), []);
  /** 단추 줄에서 「아이콘」을 눌러 끼니 고르기를 펼쳤는지 */
  const [iconPick, setIconPick] = useState(false);
  /** 실제와 맞추기 상자를 연 일정 · 고른 머문 곳 · 적는 이름 */
  const [actEdit, setActEdit] = useState<{ id: string; key: string; name: string } | null>(null);
  /** 「!」를 눌러 펼친 일정 */
  const [decideId, setDecideId] = useState<string | null>(null);
  /** 이름을 적는 머문 곳(키)과 적는 글 */
  const [naming, setNaming] = useState<{ key: string; name: string } | null>(null);
  /** 접은 날짜들(날짜 줄을 누르면 접고 펼친다) */
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  /** 일정 줄 클릭 시 열리는 교통편 선택 · 추천 말풍선 */
  const [trPop, setTrPop] = useState<{ id: string; anchorEl: HTMLElement } | null>(null);
  useEffect(() => {
    if (readOnly || inline) setTrPop(null);
  }, [readOnly, inline]);
  useLayoutEffect(() => {
    if (selected?.kind !== 'entry' || selected.id !== menuId) setMenuId(null);
  }, [selected, menuId]);
  useLayoutEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    setWidth(el.clientWidth);
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, [entries.length === 0]);

  if (entries.length === 0) {
    return (
      <p className={styles.empty}>
        {readOnly ? '보여 줄 일정이 없습니다.' : editable ? '아직 일정이 없습니다. 오른쪽 위 + 로 첫 일정을 넣어 주세요.' : '아직 일정이 없습니다. 위쪽의 편집(연필)을 눌러 일정을 넣어 주세요.'}
      </p>
    );
  }

  const { areas, groups, roles, laneIdx, laneCount } = layoutAreas(entries, stays ?? []);
  // 이어진 일정(앞 일정과 장소 · 위치가 같음)은 같은 약속: 하나를 강조하면 그 약속 전체가 진해진다.
  const cont = continuations(entries);
  const rootOf = (e: PlanEntry) => cont.get(e.id) ?? e;
  const isOn = (e: PlanEntry) => {
    if (focus?.kind !== 'entry') return inFocus(e, focus);
    const target = entries.find((x) => x.id === focus.id);
    return !!target && rootOf(target).id === rootOf(e).id;
  };
  const gutter = PAD_L + PAD_R + (laneCount - 1) * LANE_GAP;
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  const stayPx = STAY_FONT_REM * rem;
  const stayFont = `700 ${stayPx}px ${getComputedStyle(document.body).fontFamily}`;
  const stayAvail = Math.max(80, width - gutter - STAY_CHROME);
  /** 숙박 줄 높이: 상호가 몇 줄이 되는지(재 둔 너비가 없으면 한 줄) */
  const stayHeight = (s: Stay) => {
    // 블록 오른쪽에 행정구역 이름(약 5글자)이 붙으면 그만큼 좁다
    const area = stayAreaOf(s);
    const avail = Math.max(60, stayAvail - (area ? textWidth(area, `400 ${stayPx * 0.95}px ${getComputedStyle(document.body).fontFamily}`) + 10 : 0));
    const lines = width ? lineCount(s.name, stayFont, avail) : 1;
    return Math.max(STAY_H, Math.ceil(lines * stayPx * STAY_LINE + 12));
  };

  const rows: Row[] = [];
  let top = HEAD_H;
  const pushStay = (from: string, to: string, always: boolean) => {
    if (!stays) return;
    const list = staysIn(stays, from, to);
    if (!list.length && !always) return;
    const heights = list.length ? list.map(stayHeight) : [STAY_H];
    rows.push({ type: 'stay', from, to, top, stays: list, heights });
    top += heights.reduce((a, b) => a + b, 0);
  };
  // 첫 날 앞 밤에 걸친 숙박(일정보다 먼저 체크인)
  const firstDate = entries[0].date;
  const earliest = stays?.reduce((m, s) => (s.checkIn < m ? s.checkIn : m), firstDate) ?? firstDate;
  if (earliest < firstDate) pushStay(earliest, firstDate, false);
  // 계획에 없던 머문 곳: 그날 일정들 사이에 시각 차례로 끼운다(일정이 없는 날의 것은 싣지 않는다)
  const extras = [...(actual?.extras ?? [])];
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
      rows.push({ type: 'date', date: e.date, top, count: entries.filter((x) => x.date === e.date).length });
      top += DATE_H;
    }
    const shut = collapsed.has(e.date);
    if (shut) {
      // 접은 날: 날짜 줄만. 그날 일정 · 이동 · 실제 머문 곳은 숨긴다(숙박 줄은 아래에서 그대로)
      const next = entries[i + 1];
      if (next && next.date !== e.date) pushStay(e.date, next.date, editable);
      if (!next) {
        const latest = stays?.reduce((m, s) => (s.checkOut > m ? s.checkOut : m), e.date) ?? e.date;
        if (latest > e.date) pushStay(e.date, latest, false);
      }
      return;
    }
    // 실제 보기에서는 실제 시각(머문 시작)으로 계획에 없던 머문 곳과 섞는다
    const at = actual ? actualTimeOf(e, actual.byEntry.get(e.id)) : e.time;
    if (at) pushExtras(e.date, at);
    // 앞 일정에서 여기까지의 이동(대중교통 등)은 두 일정 사이에 한 줄
    if (showMoves && e.move && (e.move.min != null || e.move.by)) {
      rows.push({ type: 'move', e, top });
      top += MOVE_H;
    }
    rows.push({ type: 'entry', e, top, lane: laneIdx[i], idx: i });
    top += ENTRY_H;
    if (actual && decideId === e.id && needsCheck(e, actual.byEntry.get(e.id))) {
      rows.push({ type: 'decide', e, top });
      top += DECIDE_H;
    }
    if (actEdit?.id === e.id) {
      rows.push({ type: 'actEdit', e, top });
      top += ACT_EDIT_H;
    }
    // 고치는 중이면 그 상자를 바로 아래에
    if (inline?.id === e.id) {
      rows.push({ type: 'editor', e, top });
      top += editorH;
    }
    // 편집 모드에서 연필을 누른 일정 아래: 편집 · 아이콘 · ↑ 위 메모 · ↓ 아래 메모
    else if (editable && !readOnly && menuId === e.id) {
      rows.push({ type: 'menu', e, top });
      top += MENU_H;
    }
    // 이 일정에서 숙소 · 다음 날로 가는 이동
    if (showMoves && e.moveAfter && (e.moveAfter.min != null || e.moveAfter.by)) {
      rows.push({ type: 'move', e, top, after: true });
      top += MOVE_H;
    }
    // 그날의 마지막 일정 뒤: 남은 실제 머문 곳, 그리고 다음 날짜 줄 앞에 그 사이 밤의 숙박 줄(없으면 「+ 숙박」)
    const next = entries[i + 1];
    if (!next || next.date !== e.date) pushExtras(e.date);
    if (next && next.date !== e.date) pushStay(e.date, next.date, editable);
    // 마지막 날 뒤: 걸친 숙박이 있을 때만(체크아웃이 일정보다 늦음)
    if (!next) {
      const latest = stays?.reduce((m, s) => (s.checkOut > m ? s.checkOut : m), e.date) ?? e.date;
      if (latest > e.date) pushStay(e.date, latest, false);
    }
  });
  const height = top + 6;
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
  for (const p of points) {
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
  const spans: { area: string; x: number; y1: number; y2: number; key: string }[] = [];
  let prevTrunk: Pt | null = null;
  for (const p of points) {
    const role = roles[p.idx];
    if (role !== 'trunk' && role !== 'split' && role !== 'merge') {
      prevTrunk = null;
      continue;
    }
    const last = spans[spans.length - 1];
    if (last && prevTrunk && groups[prevTrunk.idx] === groups[p.idx]) last.y2 = p.y;
    else spans.push({ area: areas[p.idx], x: p.x, y1: p.y, y2: p.y, key: p.e.id });
    prevTrunk = role === 'split' ? null : p;
  }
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
    <div ref={wrapRef} className={styles.wrap} style={{ height }}>
      <svg className={styles.graph} width={gutter} height={height} aria-hidden="true">
        {spans.map((s) => {
          const x = s.x <= laneX(0) ? s.x + AREA_DX : s.x - AREA_DX;
          const y = (s.y1 + s.y2) / 2;
          return (
            <text key={s.key} x={x} y={y} transform={`rotate(90 ${x} ${y})`} className={styles.areaLabel}>
              {s.area}
            </text>
          );
        })}
        {edges.map(([a, b]) => {
          const d = a.x === b.x ? `M${a.x},${a.y}V${b.y}` : laneSwitch(a.x, a.y, b.x, b.y);
          return <path key={`${a.key}>${b.key}`} d={d} className={`${styles.seg} ${segOn(a.e, b.e) ? styles.segOn : ''}`} />;
        })}
        {points.map((p) => {
          const on = isOn(p.e);
          // 이어진 일정은 작은 속빈 점
          const r = cont.has(p.e.id) ? DOT_R - 2 : on ? DOT_R + 1.5 : DOT_R;
          const dotCls = [styles.dot, on ? styles.dotOn : '', cont.has(p.e.id) ? styles.dotCont : ''];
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
        if (r.type === 'stay') {
          const night = r.to === nextDay(r.from) ? `${dayLabel(r.from)} 밤` : `${dayLabel(r.from)} ~ ${dayLabel(r.to)} 사이`;
          if (!r.stays.length) {
            return (
              <div key={`s${r.from}`} className={`${styles.row} ${styles.stayRow}`} style={{ top: r.top, height: STAY_H, paddingLeft: gutter }}>
                <button className={styles.stayAdd} onClick={() => onNewStay?.(r.from, r.to)} title={`${night} 숙박 예약 넣기`}>
                  <svg className="ico ico-14" aria-hidden="true"><use href="/icons.svg#i-bed" /></svg> + 숙박
                </button>
              </div>
            );
          }
          // 상호만 다 보인다(날짜 · 박 수는 누르면 나오는 서랍에)
          return r.stays.map((s, k) => (
            <div
              key={`s${r.from}-${s.id}`}
              className={`${styles.row} ${styles.stayRow} ${editingStayId === s.id ? styles.rowEdit : ''} ${nowStayId === s.id && r.from <= nowNight && nowNight < r.to ? styles.now : ''}`}
              style={{ top: r.top + r.heights.slice(0, k).reduce((a, b) => a + b, 0), height: r.heights[k], paddingLeft: gutter }}
            >
              <button
                className={styles.stayBtn}
                onClick={() => onEditStay?.(s)}
                title={`${s.name} · ${dayLabel(s.checkIn)} ~ ${dayLabel(s.checkOut)} · ${nightsOf(s)}박`}
              >
                <svg className="ico ico-14" aria-hidden="true"><use href="/icons.svg#i-bed" /></svg>
                <span className={styles.stayName}>{s.name}</span>
                {s.src?.gone ? (
                  <span className={`${styles.actualTag} ${styles.actualMiss}`} title="원본 일정에서 빠진 숙박입니다">원본에서 빠짐</span>
                ) : s.src?.pend ? (
                  <span className={`${styles.actualTag} ${styles.actualOff}`} title="원본도 바뀌고 내가 고친 숙박입니다">원본 바뀜</span>
                ) : null}
              </button>
              {stayAreaOf(s) && <span className={styles.stayArea}>{stayAreaOf(s)}</span>}
            </div>
          ));
        }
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
        if (r.type === 'editor') {
          return (
            <div key={`ed${r.e.id}`} ref={editorRef} className={styles.editor} style={{ top: r.top }}>
              {inline?.node}
            </div>
          );
        }
        if (r.type === 'menu') {
          const e = r.e;
          const meals: [MealKind | null, string][] = [[null, '없음'], ['breakfast', '아침'], ['lunch', '점심'], ['dinner', '저녁'], ['snack', '간식']];
          return (
            <div key={`menu${e.id}`} className={`${styles.row} ${styles.menuRow}`} style={{ top: r.top, height: MENU_H, paddingLeft: gutter }}
              role="toolbar" aria-label={`${e.name} 편집 단추`}>
              {iconPick ? (
                <>
                  {meals.map(([m, label]) => (
                    <button key={label} className={`${styles.menuBtn} ${(e.meal ?? null) === m ? styles.menuOn : ''}`}
                      onClick={() => { onSetMeal?.(e, m); setIconPick(false); }}>
                      {m && <svg className="ico ico-14" aria-hidden="true"><use href="/icons.svg#i-meal" /></svg>}{label}
                    </button>
                  ))}
                  {onAddMeal && <button className={styles.menuBtn} onClick={() => onAddMeal(e)}>+ 식사 일정</button>}
                </>
              ) : (
                <>
                  <button className={styles.menuBtn} onClick={() => { setMenuId(null); onEdit(e); }} title="세부 내용 모두 보고 고치기(이 줄 바로 아래에)">
                    <svg className="ico ico-14" aria-hidden="true"><use href="/icons.svg#i-edit" /></svg>편집
                  </button>
                  {!e.transport && (
                    <button className={styles.menuBtn} onClick={() => setIconPick(true)} title="세부: 줄 앞 그림(끼니)">
                      <svg className="ico ico-14" aria-hidden="true"><use href="/icons.svg#i-meal" /></svg>세부
                    </button>
                  )}
                  <button className={`${styles.menuBtn} ${styles.memoBtn}`} onClick={() => onEditMove?.(e, 'above')} title="이 일정 위(앞 일정에서 오는 길)에 메모" aria-label="위 메모">
                    <svg className="ico ico-14" aria-hidden="true"><use href="/icons.svg#i-up" /></svg>메모
                  </button>
                  <button className={`${styles.menuBtn} ${styles.memoBtn}`} onClick={() => onEditMove?.(e, 'below')} title="이 일정 아래(다음으로 가는 길)에 메모" aria-label="아래 메모">
                    <svg className="ico ico-14" aria-hidden="true"><use href="/icons.svg#i-down" /></svg>메모
                  </button>
                </>
              )}
            </div>
          );
        }
        if (r.type === 'move') {
          const mv = (r.after ? r.e.moveAfter : r.e.move)!;
          const mKey = `${r.e.id}:${r.after ? 'after' : 'before'}`;
          const isFocused = focusedMoveKey === mKey;
          return (
            <div
              key={`m${r.after ? 'a' : ''}${r.e.id}`}
              className={`${styles.row} ${styles.moveRow} ${isFocused ? styles.moveFocused : ''}`}
              style={{ top: r.top, height: MOVE_H, paddingLeft: gutter }}
            >
              <button
                type="button"
                className={styles.moveBtn}
                aria-pressed={isFocused}
                onClick={() => (onSelectMove ? onSelectMove(r.e, !!r.after) : onOpenMoveDetail?.(r.e, !!r.after))}
                title={`${mv.by ?? '이동'}${mv.detail ? ` · ${mv.detail}` : ''} (클릭하여 지도에서 선택 · 상세 버튼으로 서랍 열기)`}
                aria-label={`이동 구간 선택 ${mv.min != null ? formatDurationHHMM(mv.min) : ''} ${mv.by ?? ''}`.trim()}
              >
                <span className={styles.time}>{mv.min != null ? formatDurationHHMM(mv.min) : ''}</span>
                <span className={styles.moveLine} aria-hidden="true" />
                {mv.mode && (
                  <svg className={`ico ico-14 ${styles.moveIco}`} aria-hidden="true">
                    <use href={`/icons.svg#i-${mv.mode}`} />
                  </svg>
                )}
                <span className={styles.moveBy}>{mv.by}</span>
              </button>
              <button
                type="button"
                className={styles.moveMore}
                onClick={() => onOpenMoveDetail?.(r.e, !!r.after)}
                title="정류장 · 배차 · 시간표 상세 서랍 열기"
                aria-label={`이동 상세 서랍 열기 ${mv.by ?? ''}`.trim()}
              >
                상세 ▸
              </button>
            </div>
          );
        }
        if (r.type === 'date') {
          const f: Focus = { kind: 'date', date: r.date };
          const cls = [styles.row, styles.dateRow, sameFocus(focus, f) ? styles.rowOn : '', sameFocus(selected, f) ? styles.rowSel : ''];
          // 편집 모드에서는 타임라인 위에 + 줄이 있으므로 늘리지 않는다
          const first = !editable && r.top === HEAD_H;
          return (
            // 날짜 줄은 화면 왼쪽 끝부터 오른쪽 끝까지(본문 여백 --content-pad만큼 밖으로) 배경을 칠한다
            <div key={`d${r.date}`} className={cls.join(' ')} style={{
              paddingLeft: `calc(${gutter}px + var(--content-pad, 0px))`,
              // 읽기 모드의 첫 날짜 줄은 본문 맨 위(헤더 바로 아래)까지 늘려 그라디언트가 위 여백 없이 이어지게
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
        const f: Focus = { kind: 'entry', id: e.id };
        const isSel = sameFocus(selected, f);
        const cls = [styles.row, isOn(e) ? styles.rowOn : '', isSel ? styles.rowSel : '', editingId === e.id ? styles.rowEdit : '', dimPast && e.date < today ? styles.past : '', nowId === e.id ? styles.now : ''];
        const root = cont.get(e.id);
        const note = root ? continuationNote(e, root) : '';
        // 실제 보기: 같은 곳에 머묾 · 바뀐 일정이면 시각 자리에 실제로 머문 시각(시작 아래 ~끝)
        const a = actual?.byEntry.get(e.id);
        const span = (a?.kind === 'seen' || a?.kind === 'changed') && a.start ? { start: a.start, end: a.end } : null;
        const check = !!actual && needsCheck(e, a);
        return (
          <div key={e.id} data-entry={e.id} className={cls.join(' ')} style={{ top: r.top, height: ENTRY_H, paddingLeft: gutter }}>
            <button
              className={styles.entryBtn}
              onClick={() => {
                setMoreId(null);
                if (e.transport && !editable && onOpenTransport) {
                  setTrPop(null);
                  onOpenTransport(e);
                  return;
                }
                setTrPop(null);
                toggle(f);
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
                <span className={styles.time}>{e.time || '종일'}</span>
              )}
              <span className={styles.line} />
              {e.meal && !e.transport && (
                <svg className={`ico ico-14 ${styles.mealIco}`} aria-hidden="true"><use href="/icons.svg#i-meal" /></svg>
              )}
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
              ) : e.memo ? (
                // 메모가 있으면 이름 아래 흐린 줄(첫 줄만, 전체는 마우스를 올리면)
                <span className={`${styles.title} ${styles.withMemo}`}>
                  <span className={styles.trRoute}>{entryTitle(e)}</span>
                  <span className={styles.memoLine}>{e.memo.split('\n')[0]}</span>
                </span>
              ) : (
                <span className={styles.title}>{entryTitle(e)}</span>
              )}
              {!hasPoint(e) && !e.transport && <span className={styles.noPoint}>위치 없음</span>}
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
            {!e.transport && (e.alternatives?.length ?? 0) > 0 && onOpenScenarios && (
              <button
                type="button"
                className={styles.planBBadge}
                title="대안 시나리오(Plan B · C · D…) 검토"
                aria-label={`${e.name} Plan B 시나리오 검토`}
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
              <button className={`${styles.bang} ${decideId === e.id ? styles.bangOn : ''}`} title="계획과 다릅니다: 실제로 반영할지 수정할지 정하기"
                aria-label={`${e.name}: 계획과 다름. 실제로 반영 또는 수정`} aria-expanded={decideId === e.id}
                onClick={() => { setActEdit(null); setDecideId(decideId === e.id ? null : e.id); }}>!</button>
            )}
            {/* 편집 모드에서만 각 일정 오른쪽에 편집(i-edit) · 지우기(i-x) 버튼 노출 */}
            {editable && !readOnly && (
              <span className={styles.actions}>
                {isSel && onEntryActual && actualTrack && !e.transport && e.date >= actualTrack.from && e.date <= actualTrack.to && (
                  <button className={`${styles.linkBtn} ${actEdit?.id === e.id ? styles.penOn : ''}`} title="실제와 맞추기: 바뀐 일정 · 안 함"
                    onClick={() => { setDecideId(null); if (actEdit?.id === e.id) setActEdit(null); else openActEdit(e); }}>실제</button>
                )}
                <button
                  className={`${styles.pen} ${menuId === e.id ? styles.penOn : ''}`}
                  title="편집 · 아이콘 · 메모"
                  aria-label={`${e.name} 편집`}
                  aria-expanded={menuId === e.id}
                  onClick={() => { setIconPick(false); setMenuId(menuId === e.id ? null : e.id); }}
                >
                  <svg className="ico ico-14" aria-hidden="true"><use href="/icons.svg#i-edit" /></svg>
                </button>
                <button className={styles.del} title="지우기" aria-label={`${e.name} 지우기`} onClick={() => onRemove(e)}>
                  <svg className="ico ico-14" aria-hidden="true"><use href="/icons.svg#i-x" /></svg>
                </button>
              </span>
            )}
            {/* 읽기 모드: 선택 또는 호버 시 오른쪽에 …(더보기) 버튼 표시 → 지도 · 상세설정 · 이동수단 · Plan B · 전화기 */}
            {!editable && (isSel || isOn(e) || moreId === e.id) && (
              <span className={styles.actions} data-more-menu>
                {isSel && onEntryActual && actualTrack && !e.transport && e.date >= actualTrack.from && e.date <= actualTrack.to && (
                  <button className={`${styles.linkBtn} ${actEdit?.id === e.id ? styles.penOn : ''}`} title="실제와 맞추기: 바뀐 일정 · 안 함"
                    onClick={() => { setDecideId(null); if (actEdit?.id === e.id) setActEdit(null); else openActEdit(e); }}>실제</button>
                )}
                {!e.transport && (() => {
                  const phone = entryPhoneOf(e.details);
                  const canMap = hasPoint(e) || !!e.address;
                  const open = moreId === e.id;
                  return (
                    <span className={styles.moreWrap}>
                      <button
                        type="button"
                        className={`${styles.pen} ${open ? styles.penOn : ''}`}
                        title="더보기 (지도 · 상세 · 이동수단 · Plan B)"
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
                          {canMap && (
                            <button
                              type="button"
                              role="menuitem"
                              className={styles.moreIconBtn}
                              title="지도 앱으로 열기"
                              aria-label="지도 앱으로 열기"
                              onClick={() => {
                                setMoreId(null);
                                openInMap({ name: e.place || e.name, lat: e.lat, lng: e.lng, address: e.address, overseas: e.scope ? e.scope === 'overseas' : !!abroad });
                              }}
                            >
                              <svg className="ico ico-14" aria-hidden="true"><use href="/icons.svg#i-pin" /></svg>
                            </button>
                          )}
                          {onOpenDetails && (
                            <button
                              type="button"
                              role="menuitem"
                              className={styles.moreIconBtn}
                              title="상세 정보 (메뉴 · 운영시간 · 전화번호 등)"
                              aria-label="상세 정보"
                              onClick={() => {
                                setMoreId(null);
                                onOpenDetails(e);
                              }}
                            >
                              <svg className="ico ico-14" aria-hidden="true"><use href="/icons.svg#i-info" /></svg>
                            </button>
                          )}
                          {!readOnly && onSaveQuickMove && (
                            <button
                              type="button"
                              role="menuitem"
                              className={styles.moreIconBtn}
                              title="이동수단 선택 · 추천"
                              aria-label="이동수단 선택"
                              onClick={(ev) => {
                                const rowEl = ev.currentTarget.closest<HTMLElement>('[data-entry]') ?? ev.currentTarget;
                                setMoreId(null);
                                onSelect(f);
                                setTrPop({ id: e.id, anchorEl: rowEl });
                              }}
                            >
                              <svg className="ico ico-14" aria-hidden="true"><use href="/icons.svg#i-bus" /></svg>
                            </button>
                          )}
                          {onOpenScenarios && (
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
                              <svg className="ico ico-14" aria-hidden="true"><use href="/icons.svg#i-phone" /></svg>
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
      {(() => {
        if (!trPop || readOnly || !onSaveQuickMove) return null;
        const idx = entries.findIndex((x) => x.id === trPop.id);
        if (idx < 0) return null;
        const target = entries[idx];
        const toEp = (x: PlanEntry | undefined): RouteEndpoint | null =>
          x ? { name: x.place?.trim() || x.name.trim(), lat: x.lat, lng: x.lng, time: x.time } : null;
        const stayOn = (date: string) => stays?.find((s) => s.checkIn <= date && date < s.checkOut);
        const prevEp = toEp(entries[idx - 1]);
        const nextEntry = entries[idx + 1];
        const nextEp: RouteEndpoint | null = nextEntry
          ? toEp(nextEntry)
          : (() => {
              const st = stayOn(target.date);
              return st ? { name: st.name } : null;
            })();
        return (
          <TransportPopover
            anchorEl={trPop.anchorEl}
            entry={target}
            prevEndpoint={prevEp}
            nextEndpoint={nextEp}
            onSave={(dir, move) => onSaveQuickMove(target, dir, move)}
            onPreviewMove={onPreviewQuickMove ? (dir, move) => onPreviewQuickMove(target, dir, move) : undefined}
            onClose={() => {
              onPreviewQuickMove?.(target, 'to', null);
              setTrPop(null);
            }}
          />
        );
      })()}
    </div>
  );
}
