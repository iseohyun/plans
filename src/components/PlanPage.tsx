import { transitCountryAt } from '../services/transit';
import { usePatchSettings, useSettings, type PlanView } from '../services/settings';
import { useAxis } from '../services/axis';
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type PointerEvent as RPointerEvent } from 'react';
import { ADOPTED, MoveLimitError, addMoves, adoptNew, removeSaved, updateSaved } from '../services/moveOptions';
import { changeMove, createPlan, deletePlan, describeError, insertFollowUp, patchEntry, refreshPlansFromDrive, removeEntry, removeStay, renamePlan, saveEntry, saveStay, setActual, setBasics, setEntryCancelled, setSurvey, setPlanHidden, patchActual } from '../services/planStore';
import { useByosSyncState } from '../services/hooks';
import { useHere } from '../services/here';
import { rememberBack, stopTrack } from './rideTrack';
import { trackKeyOf, useTrack } from './RideTrackParts';
import { AVERAGE, ratingsOf, refusedOn } from '../services/ratings';
import { appFor, isOverseasTarget, mapTargetOf, openInMap } from '../services/mapApp';
import { blurbOf, moveAlternative, parkingLine } from '../services/planCandidates';
import { useHoldDrag } from './useHoldDrag';
import { Icon } from './Icon';
import { MapAppButton, ParkingNote, RatingBar, RatingPicker, siteIn } from './Ratings';
import { reachKey, useReach, type ReachTarget, type TravelBy } from '../services/reach';
import { showToast } from '../services/toast';
import { actualOrder, legBetween, matchActual, matchedVisit, parseActualFile, trackPoints, type ActualMatch } from '../services/actual';
import { isStayId, neighborsOf, moveSlots, stayEntry, stayOfId, withStayStops } from '../services/stayOrder';
import { BottomSheet } from './BottomSheet';
import { PlaceSheet, type PlaceTarget } from './PlaceSheet';
import { travelOf } from '../services/planBasics';
import { PlanCheckBar } from './CheckParts';
import { altTarget, checkEntry, prevOf } from '../services/feasibility';
import { CompanionBar } from './CompanionBar';
import { PlanBasicsBar } from './PlanBasicsBar';
import { MoveSheet } from './MoveSheet';
import { MoveDetailSheet } from './MoveDetailSheet';
import { EntryDetailSheet } from './EntryDetailSheet';
import { ScenarioSheet } from './ScenarioSheet';
import { TransportPopover } from './TransportPopover';
import type { RouteEndpoint } from '../services/transitRecommend';
import { searchPlace, type GeoResult } from '../services/geocode';
import { todayStr, abroadOf, hasPlanB, hasPoint, parkingOf, mapEntriesOf, planAltLabel, type ActualTrack, type ActualVisit, type EntryDetails, type EntryLink, type Move, type Plan, type PlanAlternative, type PlanEntry, type Stay } from '../types/plan';
import { JAPAN_PREFS_GEO, PROVINCES_GEO, japanMunisGeo } from '../services/geo';
import { prefetchWants, type PrefetchState } from '../services/mapPrefetch';
import { isJapanRegion } from '../constants/regions';
import { PrefetchNow } from './MapPrefetch';
import { ReviewDrawer, loadDrawerHeight } from './ReviewDrawer';
import { MapFullscreenHost, useMapFullscreen } from './mapFullscreen';
import { EntryForm, detailsFromDraft, emptyDraft, entryInputFrom, resolveRegion, type Draft } from './EntryForm';
import { MERGE_MARK, SPLIT_MARK, inSplitAt } from './branches';
import { PlanMap, type ActualStop, type LatLng } from './PlanMap';
import { PrismText } from './PrismText';
import { StayView } from './StayView';
import { TransportForm, emptyTransport, transportDraftFrom, transportInputFrom, type TransportDraft } from './TransportForm';
import { TransportView } from './TransportView';
import { StayForm, emptyStay, stayDraftFrom, stayInputFrom, type StayDraft } from './StayForm';
import { PlanTimeline } from './PlanTimeline';
import { FeedImport } from './FeedImport';
import { SourceBar } from './SourceBar';
import { LinkedPlanBar } from './LinkedPlanBar';
import { RegionMap, type RouteStop } from './RegionMap';
import { useRoadLegs } from './roadLegs';
import { touchFirst } from './mapLock';
import { collectMoveFocusPoints, type CandidatePin, type FocusedMoveSpec, type GeoViewport } from './mapViewport';
import { dayLabel, entryTitle, inFocus, sameFocus, stopInFocus, stopsOf, type Focus, type Stop } from './planFocus';
import page from './Page.module.css';
import styles from './PlanPage.module.css';

/** 행정경계 지도에 그리는 일정: 국내와 일본(도도부현을 아는 것). 그 밖의 국외는 거리 지도에서만 */
const onRegionMap = (e: PlanEntry) => e.scope === 'domestic' || isJapanRegion(e.regionCode);

/**
 * 행정경계 지도에 그릴 이동 경로: 국내 · 일본 약속(이어진 일정은 한 약속)을 차례대로.
 * 번호는 거리 지도와 같게 모든 약속 중의 차례, 글은 장소 이름(없으면 일정 이름)만. 날짜는 지도 위 줄에 보인다.
 */
function routeOf(entries: PlanEntry[], focus: Focus, legs?: Map<string, LatLng[]>, roads?: Map<string, LatLng[]>): RouteStop[] {
  const out: RouteStop[] = stopsOf(entries)
    .map((s, i) => ({ s, n: i + 1 }))
    .filter(({ s }) => hasPoint(s.root) && onRegionMap(s.root))
    .map(({ s, n }) => {
      const e = s.root;
      const where = e.name.trim();
      const firstMove = s.members.find((m) => m.move)?.move;
      const lastMoveAfter = [...s.members].reverse().find((m) => m.moveAfter)?.moveAfter;
      return {
        id: e.id,
        n,
        lat: e.lat!,
        lng: e.lng!,
        label: where.length > 12 ? `${where.slice(0, 12)}…` : where,
        title: `${where} · ${s.members.map((m) => `${dayLabel(m.date)}${m.time ? ` ${m.time}` : ''}`).join(', ')}`,
        date: e.date,
        dates: s.members.map((m) => m.date),
        regionCode: e.regionCode,
        on: stopInFocus(s, focus),
        move: firstMove,
        moveAfter: lastMoveAfter,
      };
    });
  // 앞뒤 약속이 모두 실제와 맞으면 그 사이 선은 실제로 지나간 길로, 아니면 찾아 둔 큰길을 따라
  out.forEach((r, i) => {
    if (i === 0) return;
    const key = `${out[i - 1].id}>${r.id}`;
    r.via = legs?.get(key);
    if (!r.via?.length) r.road = roads?.get(key);
    if (!r.move && out[i - 1].moveAfter) r.move = out[i - 1].moveAfter;
  });
  return out;
}

/**
 * 계획 보기의 경로: 이웃한 두 약속(위치 있는 것)이 모두 실제와 맞으면(같은 곳에 머묾 · 바뀐 일정으로 반영)
 * 그 사이를 실제로 지나간 길로 잇는다. 키는 「앞 약속 id>뒤 약속 id」, 값은 그 사이 점들(양 끝 약속 자리는 뺌)
 */
function legsOf(entries: PlanEntry[], match: ActualMatch | null, actual: ActualTrack | undefined) {
  const out = new Map<string, LatLng[]>();
  if (!match || !actual) return out;
  const visits = (s: Stop) => s.members.map((m) => matchedVisit(match.byEntry.get(m.id))).filter((v): v is ActualVisit => !!v);
  const at = (v: ActualVisit, end: boolean) => (end ? `${v.endDate ?? v.date} ${v.end}` : `${v.date} ${v.start}`);
  const placed = stopsOf(entries).filter((s) => hasPoint(s.root));
  placed.slice(1).forEach((b, i) => {
    const a = placed[i];
    const va = visits(a);
    const vb = visits(b);
    if (!va.length || !vb.length) return;
    // 앞 약속에서 가장 늦게 떠난 머묾 → 뒤 약속에 가장 먼저 닿은 머묾
    const from = va.reduce((m, v) => (at(v, true) > at(m, true) ? v : m));
    const to = vb.reduce((m, v) => (at(v, false) < at(m, false) ? v : m));
    const via = legBetween(actual, from, to);
    if (via.length) out.set(`${a.root.id}>${b.root.id}`, via);
  });
  return out;
}

/** 지도 위 글이 바뀌는 빠르기(ms) */
const STEP_MS = 2200;

interface Props {
  uid: string;
  plans: Plan[];
  /** 'new'이면 새 플랜 만들기 */
  planId: string;
  /** 플랜 목록을 한 번이라도 받았는지 */
  loaded: boolean;
  /** 편집 모드(헤더의 연필). 아니면 읽기만 */
  editMode: boolean;
  /** 레일의 계획 · 실제 보기. 실제 동선이 없는 플랜은 늘 계획 */
  view: PlanView;
  onOpen: (planId: string, replace?: boolean) => void;
  onBack: () => void;
  /** 지도 자료 미리 받기 상태(App의 usePrefetch). 이 플랜이 미리 받기 대상이면 지도 아래에 「지금 받기」 */
  prefetch?: Prefetch;
  /** 헤더의 초기화 단추를 누를 때마다 커지는 수 */
  resetSeq?: number;
  /** 주소가 #plan/{id}/survey면 문진표를 바로 연다 */
  openSurvey?: boolean;
  onSurveyClosed?: () => void;
}

/** 지도 자료 미리 받기 상태와 「지금 받기」 진행 */
type Prefetch = { state: PrefetchState | null; progress: { done: number; total: number } | null };

export function PlanPage({ uid, plans, planId, loaded, editMode, view, onOpen, onBack, prefetch, resetSeq, openSurvey, onSurveyClosed }: Props) {
  if (planId === 'new') return <NewPlan uid={uid} onCreated={(id) => onOpen(id, true)} />;
  const plan = plans.find((p) => p.id === planId);
  if (!plan) {
    return loaded ? <PlanNotFound uid={uid} onBack={onBack} /> : <p className={page.muted}>불러오는 중…</p>;
  }
  return <PlanEditor key={plan.id} uid={uid} plan={plan} allPlans={plans} editMode={editMode} view={view} onBack={onBack} prefetch={prefetch} resetSeq={resetSeq} openSurvey={openSurvey} onSurveyClosed={onSurveyClosed} />;
}

function PlanNotFound({ uid, onBack }: { uid: string; onBack: () => void }) {
  const syncState = useByosSyncState();
  const [busy, setBusy] = useState(false);
  const signedIn = !!uid && uid !== 'local';
  const syncing = busy || syncState.status === 'syncing';
  const needAuth = syncState.status === 'need-auth' || syncState.status === 'error';

  const onRefresh = async () => {
    if (syncing) return;
    setBusy(true);
    try {
      const res = await refreshPlansFromDrive();
      if (res.cancelled) return;
      if (res.error) showToast(`동기화 실패: ${res.error}`);
      else if (res.pulled > 0 || res.pushed > 0) showToast(`최신 목록을 불러왔습니다 (받음 ${res.pulled} · 올림 ${res.pushed})`);
      else showToast('Google Drive에도 해당 플랜이 없습니다');
    } finally {
      setBusy(false);
    }
  };

  if (syncing) {
    return (
      <div className={page.page}>
        <p className={page.muted}>Google Drive에서 최신 플랜을 불러오는 중…</p>
      </div>
    );
  }

  return (
    <div className={page.page}>
      <h2>플랜을 찾지 못했습니다</h2>
      <p className={page.muted}>
        {signedIn && needAuth
          ? 'Google Drive 연결이 만료되어 최신 목록을 아직 불러오지 못했을 수 있습니다.'
          : '지워졌거나 주소가 잘못되었을 수 있습니다.'}
      </p>
      <div className={page.row}>
        {signedIn && (
          <button className={page.btnPrimary} onClick={onRefresh} disabled={syncing}>
            Drive에서 새로고침
          </button>
        )}
        <button className={page.btn} onClick={onBack}>목록으로</button>
      </div>
    </div>
  );
}

/**
 * 공유받은 플랜(받은 사람 화면, 링크 #s/{열쇠}): 주인의 플랜 화면을 그대로 보이되 읽기만 한다.
 * 저장할 곳이 없으므로(uid 없음) 고치는 단추는 모두 숨긴다. 실제 기록이 든 공유면 view로 계획 · 실제를 고른다
 */
export function PlanReadOnly({ plan, view }: { plan: Plan; view: PlanView }) {
  return <PlanEditor key={plan.id} uid="" plan={plan} editMode={false} view={view} onBack={() => {}} readOnly />;
}

/** 헤더의 + 로 여는 화면: 플랜 제목만 받아 만든다. 일정은 만든 뒤에 넣는다. */
function NewPlan({ uid, onCreated }: { uid: string; onCreated: (id: string) => void }) {
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** 다른 곳(회사 관리 앱 등)의 읽기 주소로 일정을 복사해 만들기 */
  const [importing, setImporting] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return setError('플랜 제목을 적어 주세요.');
    setBusy(true);
    setError(null);
    try {
      onCreated(await createPlan(uid, title.trim()));
    } catch (err) {
      console.error('[plans] 플랜 만들기 실패', err);
      setError(`만들지 못했습니다: ${describeError(err)}`);
      setBusy(false);
    }
  };

  return (
    <div className={page.page}>
      <form className={page.card} onSubmit={submit}>
        <label className={styles.titleLabel}>
          플랜 제목
          <input
            autoFocus
            value={title}
            maxLength={200}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="예: 12월 부산 출장"
          />
        </label>
        <p className={page.muted}>만든 뒤 그 플랜에 일정(날짜 · 시간 · 위치 · 이름)을 넣습니다.</p>
        <div className={page.row}>
          <button className={page.btnPrimary} disabled={busy}>{busy ? '만드는 중…' : '만들기'}</button>
          {!importing && (
            <button type="button" className={page.btn} onClick={() => setImporting(true)} title="회사 관리 앱 같은 곳의 읽기 주소로 일정을 복사해 만들기">
              다른 곳 일정 가져오기
            </button>
          )}
          {error && <span className={page.error}>{error}</span>}
        </div>
      </form>
      {importing && <FeedImport uid={uid} target="new" onDone={onCreated} onClose={() => setImporting(false)} />}
    </div>
  );
}

type MapMode = 'street' | 'region';

/**
 * 플랜 한 개. 위에서부터 타임라인 → (열린 상자) → 지도를 상자로 묶지 않고 화면 너비 그대로 쌓는다.
 * 평소에는 읽기만: 숙박 줄을 누르면 예약 내용을 본다. 헤더의 연필(편집 모드)에서만
 * 제목 고치기(맨 위) · 일정 넣기(+) · 고치기 · 지우기 · 숙박 넣기/고치기 · 플랜 삭제(맨 아래 빨간 버튼).
 * 지도는 거리 지도 ↔ 행정경계로 바꾸고, 크게 보기는 지도로 화면을 가득 채운다(리모컨의 「원래 크기로」 · Esc · 뒤로 가기로 닫음).
 * 타임라인 · 지도에서 일정이나 날짜에 마우스를 올리거나 고르면 양쪽에서 같이 진하게 보인다.
 */
function PlanEditor({ uid, plan, allPlans = [], editMode, view, onBack, readOnly = false, prefetch, resetSeq = 0, openSurvey, onSurveyClosed }: {
  uid: string;
  plan: Plan;
  allPlans?: Plan[];
  editMode: boolean;
  view: PlanView;
  onBack: () => void;
  /** 공유받은 플랜(받은 사람 화면): 고치는 단추 · 출처 줄을 모두 숨기고 보기만 한다 */
  readOnly?: boolean;
  prefetch?: Prefetch;
  /** 헤더의 초기화 단추를 누를 때마다 커지는 수 */
  resetSeq?: number;
  openSurvey?: boolean;
  onSurveyClosed?: () => void;
}) {
  const [title, setTitle] = useState(plan.title);
  const [titleBusy, setTitleBusy] = useState(false);
  const lastDate = plan.entries[plan.entries.length - 1]?.date ?? '';
  const [draft, setDraft] = useState<Draft>(() => emptyDraft(lastDate));
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  /** 지도 크게 보기 = 화면 가득(mapFullscreen.tsx) */
  const mapFull = useMapFullscreen<HTMLDivElement>();
  const settings = useSettings();
  const { mapDefault, mapShowTitlebar } = settings;
  const patchSettings = usePatchSettings();
  const axis = useAxis();
  const gridRef = useRef<HTMLDivElement | null>(null);
  const [splitDrag, setSplitDrag] = useState<{ w: number; h: number } | null>(null);
  const isSplit = axis !== 'mobile' && (settings.mapLayout === 'split' || (settings.mapLayout === 'auto' && axis === 'full'));
  const splitW = splitDrag?.w ?? settings.mapSplitW ?? 52;
  const splitH = splitDrag?.h ?? settings.mapSplitH ?? 550;

  const onCornerDown = (e: RPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !gridRef.current) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const gridW = Math.max(320, gridRef.current.clientWidth);
    const startX = e.clientX;
    const startY = e.clientY;
    const baseW = settings.mapSplitW ?? 52;
    const baseH = settings.mapSplitH ?? 550;
    const side = settings.mapSplitSide;
    let curW = baseW;
    let curH = baseH;
    const onMove = (ev: PointerEvent) => {
      const dx = side === 'left' ? ev.clientX - startX : startX - ev.clientX;
      const dy = ev.clientY - startY;
      curW = Math.round(Math.min(75, Math.max(30, baseW + (dx / gridW) * 100)));
      curH = Math.round(Math.min(900, Math.max(300, baseH + dy)));
      setSplitDrag({ w: curW, h: curH });
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      setSplitDrag(null);
      patchSettings({ mapSplitW: curW, mapSplitH: curH });
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };
  const [mapMode, setMapMode] = useState<MapMode>(mapDefault);
  /** 행정구역도 ↔ 거리 지도 전환 시 중심 좌표 · 축척 양방향 동기화(Common GUI map-layer-view-sync) */
  const mapViewGetterRef = useRef<(() => GeoViewport | null) | null>(null);
  const [syncedGeoView, setSyncedGeoView] = useState<GeoViewport | null>(null);
  const prevMapDefaultRef = useRef<MapMode>(mapDefault);
  const switchMapMode = useCallback((next: MapMode) => {
    setMapMode((cur) => {
      if (cur === next) return cur;
      const v = mapViewGetterRef.current?.() ?? null;
      if (v) setSyncedGeoView(v);
      return next;
    });
  }, []);
  useEffect(() => {
    if (prevMapDefaultRef.current !== mapDefault) {
      prevMapDefaultRef.current = mapDefault;
      switchMapMode(mapDefault);
    }
  }, [mapDefault, switchMapMode]);
  /** 지도 고정(리모컨의 자물쇠): 거리 · 행정경계 지도가 함께 쓴다. 터치 기기는 고정된 채, 마우스면 풀린 채로 시작한다 */
  const [mapLocked, setMapLocked] = useState(touchFirst);
  const [hover, setHover] = useState<Focus>(null);
  const [selected, setSelected] = useState<Focus>(null);
  const [focusKey, setFocusKey] = useState(0);
  const [focusBounds, setFocusBounds] = useState<{ pts: LatLng[]; seq: number } | null>(null);
  /** 위치 선택 시 해당 좌표에 펄스 강조 애니메이션을 띄우기 위한 시퀀스 */
  const [highlightPin, setHighlightPin] = useState<{ lat: number; lng: number; seq: number } | null>(null);
  const [focusedMoveRef, setFocusedMoveRef] = useState<{ entryId: string; after: boolean; from: string; to: string; draftMove?: PlanEntry['move'] | null } | null>(null);
  const mapSlotRef = useRef<HTMLDivElement | null>(null);
  /** 지도의 ◀ ▶ 또는 재생 버튼으로 고른 약속(위치 있는 약속들 중의 차례) */
  const [step, setStep] = useState<number | null>(null);
  /** 리모컨 재생(i-play/i-pause) 자동 진행 여부 */
  const [playing, setPlaying] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** 편집 모드의 「+ 가져오기」 상자(다른 곳 일정을 이 플랜에 복사) */
  const [importOpen, setImportOpen] = useState(false);
  /** 실제 동선(위치 기록)과 계획을 맞춰 본 결과. 계획은 바꾸지 않고 화면에만 겹친다 */
  const actualMatch = useMemo(
    () => (plan.actual ? matchActual(plan.entries.filter((e) => !e.cancelled), plan.stays, plan.actual) : null),
    [plan.entries, plan.stays, plan.actual],
  );
  const [actualBusy, setActualBusy] = useState(false);
  const importActual = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setActualBusy(true);
    try {
      const track = parseActualFile(await file.text());
      // 다시 넣어도 사람이 적은 이름 · 바뀐 일정 · 취소는 지킨다(같은 머문 곳 키끼리)
      if (plan.actual?.notes) track.notes = plan.actual.notes;
      if (plan.actual?.cancelled) track.cancelled = plan.actual.cancelled;
      if (plan.actual && !confirm(`이미 넣은 실제 동선(${plan.actual.from} ~ ${plan.actual.to})을 이 파일(${track.from} ~ ${track.to})로 바꿀까요?`)) return;
      await setActual(uid, plan.id, track);
    } catch (err) {
      setError(`실제 동선을 넣지 못했습니다: ${describeError(err)}`);
    } finally {
      setActualBusy(false);
    }
  };
  /** 실제 동선 메모 고치기(계획은 그대로) */
  const editActual = async (change: (a: NonNullable<Plan['actual']>) => NonNullable<Plan['actual']>) => {
    setError(null);
    try {
      await patchActual(uid, plan.id, change);
    } catch (err) {
      setError(`실제 동선 메모를 저장하지 못했습니다: ${describeError(err)}`);
    }
  };
  const setVisitLabel = (key: string, label: string) =>
    editActual((a) => {
      const notes = { ...(a.notes ?? {}) };
      const n = { ...(notes[key] ?? {}) };
      if (label) n.label = label;
      else delete n.label;
      if (n.label || n.forEntry) notes[key] = n;
      else delete notes[key];
      return { ...a, notes };
    });
  /**
   * 계획 일정 하나의 실제를 정한다(계획은 그대로): 머문 곳으로 바뀜 · 안 함(cancel) · 기록대로(accept: 실제 시각을 받아들임) ·
   * 계획대로 했음(plan: 기록이 틀림) · 되돌리기(null: 정한 것을 모두 지워 다시 「!」)
   */
  const setEntryActual = (entryId: string, value: { key: string; label: string } | 'cancel' | 'accept' | 'plan' | null) =>
    editActual((a) => {
      const notes: NonNullable<typeof a.notes> = {};
      // 이 일정에 붙어 있던 바뀐 일정은 먼저 뗀다
      for (const [k, n] of Object.entries(a.notes ?? {})) {
        const m = n.forEntry === entryId ? { ...n, forEntry: undefined } : { ...n };
        if (m.forEntry === undefined) delete m.forEntry;
        if (m.label || m.forEntry) notes[k] = m;
      }
      const cancelled = (a.cancelled ?? []).filter((id) => id !== entryId);
      const decided = { ...(a.decided ?? {}) };
      delete decided[entryId];
      if (value === 'cancel') cancelled.push(entryId);
      else if (value === 'accept') decided[entryId] = 'actual';
      else if (value === 'plan') decided[entryId] = 'plan';
      else if (value) notes[value.key] = { ...(notes[value.key] ?? {}), forEntry: entryId, ...(value.label ? { label: value.label } : {}) };
      return { ...a, notes, cancelled, decided };
    });
  /** 실제 보기: 실제 동선이 있는 플랜에서 레일의 「실제」를 골랐을 때 */
  const [place, setPlace] = useState<PlaceTarget | null>(null);
  const actualView = view === 'actual' && !!plan.actual && !!actualMatch;
  /** 상세 정보(JSON) · 통합 편집 서랍 대상 (altIndex가 있으면 Plan B/C/D 후보 상세) */
  const [detailTarget, setDetailTarget] = useState<{ entryId: string; altIndex?: number; fromScenario?: boolean; initialEdit?: boolean } | null>(null);
  /** 상세 서랍 헤더 ↑/↓ 교통편 또는 다시 고르기 버튼으로 열리는 교통편 선택 서랍 */
  const [trPop, setTrPop] = useState<{ entryId: string; dir: 'from' | 'to'; add?: boolean } | null>(null);
  /** 시나리오 검토(Plan B/C/D) 서랍 대상 일정 id */
  const [scenarioEntryId, setScenarioEntryIdOnly] = useState<string | null>(null);
  /** 대안 검토 서랍을 열며 바로 편집할 후보 */
  const [scenarioEdit, setScenarioEdit] = useState<number | undefined>(undefined);
  const setScenarioEntryId = (id: string | null, edit?: number) => {
    setScenarioEntryIdOnly(id);
    setScenarioEdit(edit);
  };
  /** 주차장 서랍을 닫으면 돌아갈 대안 검토 서랍 */
  const [placeBack, setPlaceBack] = useState<string | null>(null);
  /** 지도의 후보 이름표에 짧은 설명을 덧붙이는지(리모컨의 「?」) */
  const [showNotes, setShowNotes] = useState(false);
  /** 견주는 중인 일정과 고른 후보: altIndex === -1이면 Plan A, 0 이상이면 alternatives[altIndex] */
  const [scenarioPreview, setScenarioPreview] = useState<{ entryId: string; altIndex: number } | null>(null);
  /** 모바일 후보 서랍의 높이(화면 높이의 %) */
  const [drawerH, setDrawerH] = useState(loadDrawerHeight);
  /** 서랍을 열기 전에 보던 자리: 접으면 그 일정으로 돌아간다 */
  const beforeReview = useRef<{ el: Element; top: number } | null>(null);
  /** 후보까지 안내의 이동 기준과, 후보를 보이는 동안만 묻는 현재 위치 */
  const travelBy: TravelBy = settings.travelBy[plan.id] ?? travelOf(plan.basics?.text) ?? 'car';
  const setTravelBy = (by: TravelBy) => patchSettings({ travelBy: { ...settings.travelBy, [plan.id]: by } });
  const here = useHere((settings.showPlanB && hasPlanB(plan)) || scenarioEntryId !== null || scenarioPreview !== null || detailTarget?.altIndex !== undefined);
  /** 안내를 찾을 후보: 연 서랍의 것 먼저, 타임라인에 펼쳤으면 오늘 뒤의 것, 지난 것 차례 */
  const reachTargets = useMemo<ReachTarget[]>(() => {
    if (!here) return [];
    const openId = scenarioEntryId ?? scenarioPreview?.entryId ?? (detailTarget?.altIndex !== undefined ? detailTarget.entryId : null);
    const today = todayStr();
    const rank = (e: PlanEntry) => (e.id === openId ? 0 : e.date >= today ? 1 : 2);
    return plan.entries
      .filter((e) => e.id === openId || (settings.showPlanB && e.alternatives?.length))
      .sort((a, b) => rank(a) - rank(b))
      .flatMap((e) => [...(e.id === openId ? [e] : []), ...(e.alternatives ?? [])])
      .flatMap((p) => (typeof p.lat === 'number' && typeof p.lng === 'number' ? [{ lat: p.lat, lng: p.lng, name: p.name, parking: parkingOf(p.details?.parking) }] : []));
  }, [here, scenarioEntryId, scenarioPreview?.entryId, detailTarget, plan.entries, settings.showPlanB]);
  const reach = useReach(here, travelBy, reachTargets);
  /** 후보의 막대로 보일 평점: 전체 평균 또는 플랫폼 이름 */
  const [ratingSite, setRatingSite] = useState(AVERAGE);

  /** 숙소(Stay) 주소 지오코딩 캐시 (좌표가 없는 기존 숙소도 지도 거점에 포함하기 위해 1회 조회) */
  const [stayCoords, setStayCoords] = useState<Map<string, LatLng>>(() => new Map());
  useEffect(() => {
    const missing = plan.stays.filter((st) => {
      if (typeof st.lat === 'number' && typeof st.lng === 'number') return false;
      if (stayCoords.has(st.id)) return false;
      // 이미 이동 정보(board/alight)에 좌표가 들어있으면 지오코딩 불필요
      const hasInMove = plan.entries.some((e, i) => {
        const next = plan.entries[i + 1];
        if (st.checkIn <= e.date && e.date < st.checkOut && (!next || next.date !== e.date)) {
          const al = e.moveAfter?.info?.alight;
          if (al && typeof al.lat === 'number' && typeof al.lng === 'number') return true;
        }
        if (st.checkIn < e.date && e.date <= st.checkOut && (i === 0 || plan.entries[i - 1].date !== e.date)) {
          const bd = e.move?.info?.board;
          if (bd && typeof bd.lat === 'number' && typeof bd.lng === 'number') return true;
        }
        return false;
      });
      return !hasInMove && !!(st.address?.trim() || st.name.trim());
    });
    if (!missing.length) return;
    let alive = true;
    (async () => {
      for (const st of missing) {
        const q = (st.address || st.name).trim();
        if (!q) continue;
        try {
          const hits = await searchPlace(q);
          if (!alive) return;
          if (hits[0]) {
            setStayCoords((prev) => {
              const next = new Map(prev);
              next.set(st.id, { lat: hits[0].lat, lng: hits[0].lng });
              return next;
            });
          }
        } catch {
          // 오프라인 등 실패 시 무시
        }
      }
    })();
    return () => { alive = false; };
  }, [plan.stays, plan.entries, stayCoords]);

  /** 주소로 찾았거나 이동에 적힌 숙소 위치(숙소에 좌표가 없을 때) */
  const stayPoints = useMemo(() => {
    const out = new Map<string, LatLng>(stayCoords);
    const at = (p: { lat?: number; lng?: number } | undefined) => (typeof p?.lat === 'number' && typeof p.lng === 'number' ? { lat: p.lat, lng: p.lng } : null);
    for (const st of plan.stays) {
      plan.entries.forEach((e, i) => {
        if (out.has(st.id)) return;
        const lastOfDay = plan.entries[i + 1]?.date !== e.date;
        const firstOfDay = plan.entries[i - 1]?.date !== e.date;
        const pt =
          (lastOfDay && st.checkIn <= e.date && e.date < st.checkOut ? at(e.moveAfter?.info?.alight) : null) ??
          (firstOfDay && st.checkIn < e.date && e.date <= st.checkOut ? at(e.move?.info?.board) : null);
        if (pt) out.set(st.id, pt);
      });
    }
    return out;
  }, [plan.stays, plan.entries, stayCoords]);

  /** 지도(거리 · 행정구역) · 재생 · 다음 거점에 쓸 일정:
   *  - 시나리오 검토 중이면 [이전 위치 일정 → 선택한 후보지(Plan A/B/C/D) → 다음 위치 일정]만 한눈에 보이게 구성
   *  - 일반 보기에서는 해외 여행이면 국내 공항(출발 · 도착)은 빼고 그리며,
   *    숙소(Stay)도 체크인 자리와 밤마다 다음 거점으로 경로 · ◀▶ · 재생에 포함한다(표준) */
  const mapEntries = useMemo(() => {
    const base = mapEntriesOf(plan.entries);
    if (!scenarioPreview) {
      return withStayStops(base, plan.stays, stayPoints);
    }
    const idx = plan.entries.findIndex((x) => x.id === scenarioPreview.entryId);
    if (idx < 0) return base;
    const target = plan.entries[idx];
    const alt = scenarioPreview.altIndex >= 0 ? target.alternatives?.[scenarioPreview.altIndex] : undefined;
    const candidate: PlanEntry = alt
      ? {
          ...target,
          // Plan 글자는 지도의 기호가 보인다(이름이 잘리지 않게)
          name: alt.name,
          place: alt.place || alt.name,
          address: alt.address,
          lat: alt.lat,
          lng: alt.lng,
          scope: alt.scope ?? target.scope,
          regionCode: alt.regionCode ?? target.regionCode,
          sigunguCode: alt.sigunguCode ?? target.sigunguCode,
          country: alt.country ?? target.country,
        }
      : target;
    let prev: PlanEntry | undefined;
    for (let i = idx - 1; i >= 0; i--) {
      if (hasPoint(plan.entries[i]) && !plan.entries[i].cancelled) {
        prev = plan.entries[i];
        break;
      }
    }
    let next: PlanEntry | undefined;
    for (let i = idx + 1; i < plan.entries.length; i++) {
      if (hasPoint(plan.entries[i]) && !plan.entries[i].cancelled) {
        next = plan.entries[i];
        break;
      }
    }
    return [prev, candidate, next].filter((x): x is PlanEntry => !!x && hasPoint(x));
  }, [plan.entries, plan.stays, stayPoints, scenarioPreview]);

  /** 검토 중인 일정의 모든 후보(Plan A ~): 두 지도가 기호와 이름표로 그린다 */
  const candidates = useMemo<CandidatePin[] | undefined>(() => {
    const e = scenarioPreview && plan.entries.find((x) => x.id === scenarioPreview.entryId);
    if (!e) return undefined;
    return [e, ...(e.alternatives ?? [])].flatMap((at, i) =>
      typeof at.lat === 'number' && typeof at.lng === 'number'
        ? [{ id: e.id, altIndex: i - 1, active: i - 1 === scenarioPreview.altIndex, lat: at.lat, lng: at.lng, badge: i ? planAltLabel(i - 1).slice(5) : 'A', name: at.name, ...(showNotes && blurbOf(at) ? { note: blurbOf(at) } : {}) }]
        : [],
    );
  }, [plan.entries, scenarioPreview, showNotes]);

  /** 일정(Plan A 또는 Plan B/C/D)의 상세 JSON 정보 저장 */
  const saveEntryDetails = async (
    entryId: string,
    altIndex: number | undefined,
    details: EntryDetails,
    patch?: { place?: string; address?: string; memo?: string; category?: string; links?: EntryLink[] },
  ) => {
    const target = plan.entries.find((x) => x.id === entryId);
    if (!target) return;
    if (altIndex === undefined) {
      await patchEntry(uid, plan.id, entryId, {
        details: Object.keys(details).length ? details : undefined,
        ...(patch?.place !== undefined ? { place: patch.place } : {}),
        ...(patch?.address !== undefined ? { address: patch.address } : {}),
        ...(patch?.memo !== undefined ? { memo: patch.memo } : {}),
        ...(patch && 'category' in patch ? { category: patch.category } : {}),
        ...(patch && 'links' in patch ? { links: patch.links } : {}),
      });
      showToast('상세 정보를 저장했습니다');
      return;
    }
    const alts = (target.alternatives ?? []).slice();
    if (!alts[altIndex]) return;
    alts[altIndex] = {
      ...alts[altIndex],
      details: Object.keys(details).length ? details : undefined,
      ...(patch?.place !== undefined ? { place: patch.place } : {}),
      ...(patch?.address !== undefined ? { address: patch.address } : {}),
      ...(patch?.memo !== undefined ? { memo: patch.memo } : {}),
    };
    await patchEntry(uid, plan.id, entryId, { alternatives: alts });
    showToast(`${planAltLabel(altIndex, alts[altIndex].label)} 상세 정보를 저장했습니다`);
  };

  /** 일정의 대안 시나리오 목록(Plan B, C, D…) 저장 */
  const saveEntryAlternatives = async (entryId: string, alts: PlanAlternative[]) => {
    await patchEntry(uid, plan.id, entryId, { alternatives: alts.length ? alts : undefined });
    showToast('시나리오 목록을 저장했습니다');
  };

  /** 후보 순서 바꾸기. 지도에서 보던 후보는 자리가 바뀌어도 그대로 고른 채로 둔다 */
  const reorderAlternatives = async (entryId: string, from: number, to: number) => {
    const alts = plan.entries.find((x) => x.id === entryId)?.alternatives ?? [];
    const next = moveAlternative(alts, from, to);
    if (next === alts) return;
    const seen = scenarioPreview?.entryId === entryId ? alts[scenarioPreview.altIndex]?.id : undefined;
    try {
      await patchEntry(uid, plan.id, entryId, { alternatives: next });
    } catch (err) {
      showToast(describeError(err));
      return;
    }
    if (seen) setScenarioPreview({ entryId, altIndex: next.findIndex((a) => a.id === seen) });
    showToast(`「${next[to].name}」 → ${planAltLabel(to, next[to].label)}`);
  };

  /** 후보를 바로 다음 일정으로 넣는다. 남은 후보는 새 일정의 후보가 된다 */
  const followAlternative = async (entryId: string, altIndex: number) => {
    const alt = plan.entries.find((x) => x.id === entryId)?.alternatives?.[altIndex];
    if (!alt) return;
    try {
      const added = await insertFollowUp(uid, plan.id, entryId, alt.id);
      const more = added.alternatives?.length ?? 0;
      if (scenarioEntryId) setScenarioEntryId(more ? added.id : null);
      setScenarioPreview(more ? { entryId: added.id, altIndex: -1 } : null);
      showToast(`다음 일정으로 넣음: ${added.time ? `${added.time} ` : ''}${added.name}${more ? ` · 후보 ${more}곳 옮김` : ''}`);
    } catch (err) {
      showToast(describeError(err));
    }
  };

  /** Plan B/C/D 후보를 Plan A(대표 일정)와 교체 */
  const promoteAlternative = async (entryId: string, altIndex: number) => {
    const target = plan.entries.find((x) => x.id === entryId);
    const alts = (target?.alternatives ?? []).slice();
    const chosen = alts[altIndex];
    if (!target || !chosen) return;
    const demoted: PlanAlternative = {
      id: target.id + '-prev-' + Date.now().toString(36),
      name: target.name,
      ...(target.place ? { place: target.place } : {}),
      ...(target.address ? { address: target.address } : {}),
      ...(target.lat !== undefined ? { lat: target.lat } : {}),
      ...(target.lng !== undefined ? { lng: target.lng } : {}),
      ...(target.scope ? { scope: target.scope } : {}),
      ...(target.regionCode ? { regionCode: target.regionCode } : {}),
      ...(target.sigunguCode ? { sigunguCode: target.sigunguCode } : {}),
      ...(target.country ? { country: target.country } : {}),
      ...(target.memo ? { memo: target.memo } : {}),
      ...(target.details ? { details: target.details } : {}),
    };
    alts[altIndex] = demoted;
    await patchEntry(uid, plan.id, entryId, {
      name: chosen.name,
      place: chosen.place,
      address: chosen.address,
      lat: chosen.lat,
      lng: chosen.lng,
      scope: chosen.scope,
      regionCode: chosen.regionCode,
      sigunguCode: chosen.sigunguCode,
      country: chosen.country,
      memo: chosen.memo,
      details: chosen.details,
      alternatives: alts,
    });
    setScenarioPreview({ entryId, altIndex: -1 });
    setDetailTarget(null);
    showToast(`「${chosen.name}」을(를) 대표 일정(Plan A)으로 확정했습니다`);
  };
  /** 약속 사이 구간 중 실제로 지나간 길로 맞춘 것. 계획 보기는 선으로 그리고, 실제 보기는 재생 점만 이 길로 간다 */
  const legs = useMemo(() => legsOf(mapEntries, actualMatch, plan.actual), [mapEntries, actualMatch, plan.actual]);
  /** 약속 사이 큰길 경로(실제로 지나간 길이 없는 구간). 계획 보기는 선으로 그리고, 실제 보기는 재생 점만 이 길로 간다 */
  const roads = useRoadLegs(mapEntries);
  /** 해외 여행 플랜인지('jp' 일본 · 'world' 그 밖): 위치 찾기 안내 · 지도 앱(구글)에 쓴다 */
  const abroad = useMemo(() => abroadOf(plan.entries), [plan.entries]);
  /** 실제 보기 지도의 머문 곳 고리: 계획에 없던 곳과 바뀐 일정으로 반영한 곳 */
  const actualStops = useMemo<ActualStop[]>(() => {
    if (!actualMatch || !plan.actual) return [];
    const label = (v: ActualVisit) => plan.actual?.notes?.[`${v.date} ${v.start}`]?.label || (v.name !== '?' ? v.name : '');
    const out: ActualStop[] = actualMatch.extras.map((v) => ({ v, label: label(v), note: '계획에 없던 곳' }));
    for (const e of plan.entries) {
      const a = actualMatch.byEntry.get(e.id);
      if (a?.kind === 'changed') out.push({ v: a.visit, label: a.label, note: `바뀐 일정 · 계획: ${entryTitle(e)}` });
    }
    return out;
  }, [actualMatch, plan.actual, plan.entries]);
  /** 타임라인에 보낼 일정: 실제 보기면 날짜마다 실제 시각 순 */
  const timelineEntries = useMemo(
    () => (actualView && actualMatch ? actualOrder(plan.entries, actualMatch.byEntry) : plan.entries),
    [actualView, actualMatch, plan.entries],
  );
  const dropActual = async () => {
    if (!plan.actual || !confirm('실제 동선을 이 플랜에서 뺄까요? 계획 일정은 그대로입니다.')) return;
    setError(null);
    setActualBusy(true);
    try {
      await setActual(uid, plan.id, null);
    } catch (err) {
      setError(`실제 동선을 빼지 못했습니다: ${describeError(err)}`);
    } finally {
      setActualBusy(false);
    }
  };
  /** 숙박 상자: id가 null이면 새 숙박 */
  const [stayForm, setStayForm] = useState<{ id: string | null; draft: StayDraft } | null>(null);
  const [stayBusy, setStayBusy] = useState(false);
  const [stayError, setStayError] = useState<string | null>(null);
  /** 교통편 상자: id가 null이면 새 교통편 */
  const [trForm, setTrForm] = useState<{ id: string | null; draft: TransportDraft } | null>(null);
  const [trBusy, setTrBusy] = useState(false);
  const [trError, setTrError] = useState<string | null>(null);
  /** 읽기 모드에서 연 교통편 서랍 */
  const [trViewId, setTrViewId] = useState<string | null>(null);
  const trView = trViewId ? plan.entries.find((e) => e.id === trViewId && e.transport) ?? null : null;
  const closeTrView = useCallback(() => setTrViewId(null), []);
  /** 읽기 모드에서 펼친 숙박 예약 */
  const [stayViewId, setStayViewId] = useState<string | null>(null);
  const stayView = stayViewId ? plan.stays.find((x) => x.id === stayViewId) ?? null : null;
  const playStops = stopsOf(mapEntries).filter((s) => hasPoint(s.root));
  const playStop = step != null ? playStops[Math.min(step, playStops.length - 1)] : undefined;
  // ◀ ▶ 로 고른 동안에는 그 약속만 강조한다(마우스를 올려도 바뀌지 않게).
  const focus: Focus = playStop ? { kind: 'entry', id: playStop.root.id } : (hover ?? selected);
  // 타임라인 · 지도에서 다른 것을 고르면 ◀ ▶ 고르기를 푼다.
  useEffect(() => {
    if (step == null) return;
    const id = playStops[step]?.root.id;
    if (!id || selected?.kind !== 'entry' || selected.id !== id) {
      setStep(null);
      setPlaying(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected]);
  /** 날짜 줄이 보이도록 타임라인 스크롤(표준: 지도 ◀ ▶ / 재생으로 날짜가 바뀔 때) */
  const scrollToDate = (date: string | undefined) => {
    if (!date) return;
    const el = document.querySelector(`[data-date="${CSS.escape(date)}"]`);
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  /** ◀(-1) ▶(+1): 고른 일정(없으면 처음 · 끝)에서 앞뒤 약속으로. 타임라인에서도 그 약속이 골라진다 */
  const stepBy = (d: 1 | -1) => {
    if (!playStops.length) return;
    setPlaying(false);
    let cur = step;
    if (cur == null && selected?.kind === 'entry') {
      const i = playStops.findIndex((s) => s.members.some((x) => x.id === selected.id));
      if (i >= 0) cur = i;
    }
    const prevDate = cur != null ? playStops[cur]?.root.date : undefined;
    const next = cur == null ? (d > 0 ? 0 : playStops.length - 1) : Math.max(0, Math.min(playStops.length - 1, cur + d));
    const nextDate = playStops[next].root.date;
    setStep(next);
    setSelected({ kind: 'entry', id: playStops[next].root.id });
    if (nextDate && ((prevDate && nextDate !== prevDate) || (cur == null && d < 0))) {
      scrollToDate(nextDate);
    }
  };
  /** 리모컨 재생(i-play / i-pause) 토글 */
  const togglePlay = () => {
    if (focusedMoveRef) {
      setPlaying((p) => !p);
      return;
    }
    if (!playStops.length) return;
    if (playing) {
      setPlaying(false);
      return;
    }
    const prevDate = step != null ? playStops[step]?.root.date : undefined;
    const startIdx = step == null || step >= playStops.length - 1 ? 0 : step + 1;
    const nextDate = playStops[startIdx].root.date;
    setStep(startIdx);
    setSelected({ kind: 'entry', id: playStops[startIdx].root.id });
    if (nextDate && prevDate && nextDate !== prevDate) scrollToDate(nextDate);
    setPlaying(true);
  };
  useEffect(() => {
    if (!playing || focusedMoveRef) return;
    if (step == null || step >= playStops.length - 1) {
      setPlaying(false);
      return;
    }
    const t = window.setTimeout(() => {
      const next = step + 1;
      if (next < playStops.length) {
        const prevDate = playStops[step]?.root.date;
        const nextDate = playStops[next]?.root.date;
        setStep(next);
        setSelected({ kind: 'entry', id: playStops[next].root.id });
        if (nextDate && prevDate && nextDate !== prevDate) scrollToDate(nextDate);
      } else {
        setPlaying(false);
      }
    }, STEP_MS);
    return () => window.clearTimeout(t);
  }, [playing, step, playStops, focusedMoveRef]);
  const resetMapExtra = () => {
    setPlaying(false);
    setStep(null);
    setSyncedGeoView(null);
    setFocusedMoveRef(null);
    setSelected(null);
    setHover(null);
    setFocusBounds(null);
    setHighlightPin(null);
    setScenarioPreview(null);
  };
  // 헤더의 초기화 단추: 고르기 · 재생 · 이동 집중을 풀고, 지도는 resetSeq를 받아 처음 보기로 돌아간다
  const seenReset = useRef(resetSeq);
  useEffect(() => {
    if (seenReset.current === resetSeq) return;
    seenReset.current = resetSeq;
    resetMapExtra();
  }, [resetSeq]);
  /** 고른 일정 · 날짜의 하루. 지도에는 이날의 약속 · 경로만 그린다(사용자 결정, 2026-12-31). 후보지 비교 중에는 가리지 않는다 */
  const onlyDay = useMemo(() => {
    if (!selected || scenarioPreview) return null;
    if (selected.kind === 'date') return selected.date;
    const e = mapEntries.find((x) => x.id === selected.id) ?? plan.entries.find((x) => x.id === selected.id);
    return e?.date ?? stayOfId(plan.stays, selected.id)?.checkIn ?? null;
  }, [selected, scenarioPreview, mapEntries, plan.entries, plan.stays]);
  const shownActual = useMemo(
    () => (plan.actual && onlyDay ? { ...plan.actual, days: plan.actual.days.filter((d) => d.date === onlyDay) } : plan.actual ?? null),
    [plan.actual, onlyDay],
  );
  const shownActualStops = useMemo(() => (onlyDay ? actualStops.filter(({ v }) => v.date === onlyDay) : actualStops), [actualStops, onlyDay]);
  const shownActualPaths = useMemo(() => shownActual?.days.map((d) => trackPoints(d)).filter((p) => p.length > 1) ?? [], [shownActual]);

  // 다른 기기에서 제목을 바꾸면 따라간다.
  useEffect(() => setTitle(plan.title), [plan.title]);
  // 고른 일정이 지워지면 고르기를 푼다(숙소도 같이).
  useEffect(() => {
    if (selected?.kind === 'entry' && !(isStayId(selected.id) ? stayOfId(plan.stays, selected.id) : plan.entries.some((e) => e.id === selected.id))) setSelected(null);
  }, [plan.entries, plan.stays, selected]);

  // 편집 모드를 켜고 끌 때 열린 상자를 모두 닫는다(읽기 ↔ 편집이 섞이지 않게).
  useEffect(() => {
    setFormOpen(false);
    setEditingId(null);
    setStayForm(null);
    setStayViewId(null);
    setTrForm(null);
    setTrViewId(null);
    setMoveEdit(null);
    setPlace(null);
    setError(null);
    setTitle(plan.title);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editMode]);

  const first = plan.entries[0]?.date;

  const saveTitle = async () => {
    const t = title.trim();
    if (!t || t === plan.title) return;
    setTitleBusy(true);
    try {
      await renamePlan(uid, plan.id, t);
    } catch (err) {
      console.error('[plans] 제목 저장 실패', err);
      setError(`제목을 저장하지 못했습니다: ${describeError(err)}`);
    } finally {
      setTitleBusy(false);
    }
  };

  const [hideBusy, setHideBusy] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteTyped, setDeleteTyped] = useState('');
  const [deleteBusy, setDeleteBusy] = useState(false);

  useEffect(() => {
    if (!editMode) {
      setDeleteOpen(false);
      setDeleteTyped('');
    }
  }, [editMode, plan.id]);

  const toggleHidePlan = async () => {
    setHideBusy(true);
    try {
      const nextHidden = !plan.hidden;
      await setPlanHidden(uid, plan.id, nextHidden);
      showToast(nextHidden ? '일정을 목록에서 숨겼습니다 (사이드바 「숨긴 일정」에서 복원 가능)' : '숨긴 일정을 다시 표시합니다');
      if (nextHidden) onBack();
    } catch (err) {
      console.error('[plans] 일정 숨기기 실패', err);
      setError(`숨기기 상태를 바꾸지 못했습니다: ${describeError(err)}`);
    } finally {
      setHideBusy(false);
    }
  };

  const confirmRemovePlan = async () => {
    if (deleteTyped.trim() !== plan.title.trim() || deleteBusy) return;
    setDeleteBusy(true);
    try {
      await deletePlan(uid, plan.id, !!plan.source);
      showToast(`「${plan.title}」 일정을 완전히 삭제했습니다`);
      onBack();
    } catch (err) {
      console.error('[plans] 플랜 지우기 실패', err);
      setError(`일정을 삭제하지 못했습니다: ${describeError(err)}`);
    } finally {
      setDeleteBusy(false);
    }
  };

  /** 위치를 고르려면 거리 지도가 보여야 한다. */
  /** 위치를 고르려고 거리 지도로 바꾸기 전의 보기. 상자를 닫으면 되돌린다 */
  const modeBeforePick = useRef<MapMode | null>(null);
  const revealStreetMap = () => {
    if (modeBeforePick.current === null) modeBeforePick.current = mapMode;
    switchMapMode('street');
  };

  /** 일정 상자를 열 때마다 바뀐다. 좁은 화면에서는 상자가 지도 위(화면 밖)에 생기므로 그리로 굴려 보인다. */
  const [formReveal, setFormReveal] = useState(0);
  const formRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (formReveal) formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [formReveal]);

  const openNew = () => {
    if (formOpen && !editingId) return setFormOpen(false);
    setStayForm(null);
    setTrForm(null);
    setFormReveal((n) => n + 1);
    setEditingId(null);
    setDraft(emptyDraft(draft.date || lastDate));
    setError(null);
    setFormOpen(true);
    revealStreetMap();
  };

  // 고치던 일정 · 교통편 · 숙박이 다른 기기에서 지워지면 그 상자를 닫는다(숨은 상자에 저장하지 않게)
  useEffect(() => {
    const has = (id: string | null) => !id || plan.entries.some((x) => x.id === id);
    if (editingId && !has(editingId)) {
      setFormOpen(false);
      setEditingId(null);
    }
    if (trForm?.id && !has(trForm.id)) setTrForm(null);
    if (stayForm?.id && !(plan.stays ?? []).some((x) => x.id === stayForm.id)) setStayForm(null);
  }, [plan.entries, plan.stays, editingId, trForm?.id, stayForm?.id]);

  const closeForm = () => {
    setFormOpen(false);
    setEditingId(null);
    setDraft(emptyDraft(draft.date));
    setError(null);
  };

  /**
   * 지도를 누르거나 핀을 끌었을 때. 지역은 새 자리로 다시 정한다(주소 이름 · 저장해 둔 지역은 버림).
   * 검색으로 고른 자리에서 조금 옮긴 것이면 나라 정보만 그대로 둔다.
   */
  const onPick = (p: LatLng) =>
    setDraft((d) => {
      const near = d.point && Math.abs(d.point.lat - p.lat) < 0.5 && Math.abs(d.point.lng - p.lng) < 0.5;
      return {
        ...d,
        point: p,
        adminNames: undefined,
        region: undefined,
        ...(near ? {} : { countryCode: undefined, country: undefined }),
      };
    });

  /** 검색 결과를 고르면 위치를 옮기고, 장소 이름이 비어 있으면 결과의 첫 이름으로 채운다. */
  const onChooseResult = (r: GeoResult) => {
    setDraft((d) => ({
      ...d,
      place: d.place || r.label.split(',')[0].trim(),
      point: { lat: r.lat, lng: r.lng },
      countryCode: r.countryCode,
      country: r.country,
      adminNames: r.adminNames,
      region: undefined,
    }));
    setFocusKey((k) => k + 1);
  };

  const startEdit = (e: PlanEntry) => {
    if (e.transport) return openTransport(e.id, transportDraftFrom(e));
    setStayForm(null);
    setTrForm(null);
    setFormOpen(false);
    setEditingId(null);
    setDetailTarget({ entryId: e.id, initialEdit: true });
  };

  /** 상세 서랍(EntryDetailSheet)에서 Plan A 전체 일정 저장 */
  const saveEntryFromSheet = async (entryId: string, nextDraft: Draft, nextDetails?: EntryDetails) => {
    const input = entryInputFrom(nextDraft, await resolveRegion(nextDraft));
    const inSplit = inSplitAt(plan.entries, nextDraft.date, nextDraft.time, entryId);
    if (!inSplit || input.name.includes(SPLIT_MARK) || input.name.includes(MERGE_MARK)) input.branch = undefined;
    input.details = nextDetails && Object.keys(nextDetails).length ? nextDetails : undefined;
    await saveEntry(uid, plan.id, input, entryId);
    showToast('일정을 저장했습니다');
  };

  const submit = async (draftOverride?: Draft) => {
    const cur = draftOverride ?? draft;
    setError(null);
    if (!cur.date) return setError('날짜를 골라 주세요.');
    if (!cur.name.trim()) return setError('이름을 적어 주세요.');
    if (cur.end && !cur.time) return setError('끝 시각을 넣으려면 시작 시각도 적어 주세요.');
    setBusy(true);
    try {
      const input = entryInputFrom(cur, await resolveRegion(cur));
      const det = detailsFromDraft(cur);
      if (det) input.details = det;
      // 나뉜 구간 밖으로 옮겼거나 분리 · 합체 표시 일정이면 갈래는 지운다
      if (!draftSplit || input.name.includes(SPLIT_MARK) || input.name.includes(MERGE_MARK)) input.branch = undefined;
      await saveEntry(uid, plan.id, input, editingId ?? undefined);
      // 고친 뒤에는 상자를 닫고, 새로 넣은 뒤에는 같은 날짜로 다음 일정을 받는다.
      if (editingId) closeForm();
      else setDraft(emptyDraft(cur.date));
    } catch (err) {
      console.error('[plans] 일정 저장 실패', err);
      setError(`저장하지 못했습니다: ${describeError(err)}`);
    } finally {
      setBusy(false);
    }
  };

  const removeEntryDirect = async (e: PlanEntry) => {
    try {
      await removeEntry(uid, plan.id, e.id);
      if (editingId === e.id) closeForm();
      if (trForm?.id === e.id) setTrForm(null);
      if (detailTarget?.entryId === e.id) setDetailTarget(null);
    } catch (err) {
      console.error('[plans] 일정 지우기 실패', err);
      setError(`지우지 못했습니다: ${describeError(err)}`);
    }
  };

  /** 참여 취소 · 다시 참여. 취소하면서 다음 일정으로 가던 이동을 지웠으면, 앞 일정에서 출발하는 이동을 바로 고르게 한다 */
  const toggleCancelled = async (e: PlanEntry) => {
    const on = !e.cancelled;
    const { prev, next, nextIsEntry } = near(e.id);
    const hadNext = nextIsEntry ? !!next?.move : !!e.moveAfter;
    try {
      await setEntryCancelled(uid, plan.id, e.id, on);
    } catch (err) {
      console.error('[plans] 참여 취소 저장 실패', err);
      showToast(describeError(err));
      return;
    }
    setDetailTarget(null);
    setFocusedMoveRef(null);
    const pick = !on || !hadNext || !prev || !next || prev.transport || next.transport ? null
      : nextIsEntry ? { entryId: next.id, dir: 'to' as const }
      : !isStayId(prev.id) && prev.date === e.date ? { entryId: prev.id, dir: 'from' as const } : null;
    if (pick) setTrPop(pick);
    showToast(!on ? `「${e.name}」 다시 참여합니다` : pick ? `「${e.name}」 참여를 취소했습니다. 앞 일정에서 출발하는 이동을 골라 주세요` : `「${e.name}」 참여를 취소했습니다`);
  };

  const remove = async (e: PlanEntry) => {
    if (!confirm(`「${e.name}」 일정을 지울까요?`)) return;
    await removeEntryDirect(e);
  };

  const closeStayView = useCallback(() => setStayViewId(null), []);

  /** 숙박 서랍 열기(일정 상자는 닫는다) */
  const openStay = (id: string | null, draft: StayDraft) => {
    if (formOpen) closeForm();
    setTrForm(null);
    setStayError(null);
    setStayForm({ id, draft });
  };

  /** 읽기 모드의 연필 → 「식사 넣기」: 고른 일정과 같은 날, 한 시간 뒤(끼니는 그 시각에 맞춰) */
  /**
   * 이동 메모를 쓸 자리: ↑ 위 메모는 이 일정의 move(앞에서 여기까지),
   * ↓ 아래 메모는 다음이 같은 날 일정이면 그 일정의 move, 아니면(숙소 · 다음 날) 이 일정의 moveAfter.
   */
  const [moveEdit, setMoveEdit] = useState<{ id: string; field: 'move' | 'moveAfter'; from: string; to: string } | null>(null);
  const [moveDetail, setMoveDetail] = useState<{ entry: PlanEntry; after: boolean; from: string; to: string } | null>(null);
  const [moveBusy, setMoveBusy] = useState(false);
  const [moveError, setMoveError] = useState<string | null>(null);
  /** 이동의 앞뒤 자리(일정 · 숙소). 저장 자리와 지도 · 서랍이 모두 이것으로 정한다 */
  const near = (id: string) => neighborsOf(plan.entries, plan.stays, stayPoints, id);
  const moveEnds = (e: PlanEntry, after: boolean) => {
    const { prev, next } = near(e.id);
    return after ? { fromE: e as PlanEntry | undefined, toE: next } : { fromE: prev, toE: e as PlanEntry | undefined };
  };
  const moveLabel = (x: PlanEntry | undefined) =>
    !x ? '' : isStayId(x.id) ? x.name : x.transport ? x.transport.to || x.name : x.place?.trim() ? `${x.name}(${x.place.trim()})` : x.name;
  /** 지도에서 이 이동이 지나는 길(실제 길 → 큰길). 앞뒤 거점이 같은 곳일 때만 */
  const viaOf = (e: PlanEntry, after: boolean) => {
    const other = after ? near(e.id).next : near(e.id).prev;
    const i = mapEntries.findIndex((x) => x.id === e.id);
    const stop = i < 0 ? undefined : mapEntries[after ? i + 1 : i - 1];
    if (!other || !stop) return undefined;
    const same = stop.id === other.id || (isStayId(other.id) && isStayId(stop.id) && stayOfId(plan.stays, stop.id) === stayOfId(plan.stays, other.id));
    if (!same) return undefined;
    const key = after ? `${e.id}>${stop.id}` : `${stop.id}>${e.id}`;
    return legs.get(key) ?? roads.get(key);
  };
  const openMove = (e: PlanEntry, where: 'above' | 'below') => {
    const { prev, next } = near(e.id);
    const { targetId, field } = moveSlot(e, where === 'above' ? 'to' : 'from');
    setMoveError(null);
    setMoveEdit({ id: targetId, field, from: moveLabel(where === 'above' ? prev : e), to: moveLabel(where === 'above' ? e : next) });
  };
  const saveMove = async (m: PlanEntry['move']) => {
    if (!moveEdit) return;
    setMoveBusy(true);
    setMoveError(null);
    try {
      await changeMove(uid, plan.id, moveEdit.id, moveEdit.field, (cur) => (m ? (cur ? updateSaved(cur, ADOPTED, m) : m) : cur && removeSaved(cur, ADOPTED)));
      setMoveEdit(null);
    } catch (err) {
      console.error('[plans] 이동 메모 저장 실패', err);
      setMoveError(`저장하지 못했습니다: ${describeError(err)}`);
    } finally {
      setMoveBusy(false);
    }
  };
  /** 이동 구간의 실제 출발/도착 좌표: 숙소 등 move.info.board/alight에 저장된 좌표를 최우선으로 사용하고 없을 때만 인접 일정 좌표로 폴백 */
  const resolveMovePoints = (mv: PlanEntry['move'] | undefined, fromE: PlanEntry | undefined, toE: PlanEntry | undefined) => {
    // 일본 철도 편은 걷는 길까지 한 경로라 실제 장소에서 시작하고 끝난다
    const whole = !!mv?.info?.railLegs?.length;
    const b = whole && fromE && hasPoint(fromE) ? undefined : mv?.info?.board;
    const a = whole && toE && hasPoint(toE) ? undefined : mv?.info?.alight;
    const fromPt: LatLng | null =
      b && typeof b.lat === 'number' && typeof b.lng === 'number'
        ? { lat: b.lat, lng: b.lng }
        : fromE && hasPoint(fromE)
          ? { lat: fromE.lat, lng: fromE.lng }
          : null;
    const toPt: LatLng | null =
      a && typeof a.lat === 'number' && typeof a.lng === 'number'
        ? { lat: a.lat, lng: a.lng }
        : toE && hasPoint(toE)
          ? { lat: toE.lat, lng: toE.lng }
          : null;
    return { fromPt, toPt };
  };
  /** 타임라인 이동 줄 클릭 시 상세 서랍을 열지 않고 지도에서 해당 구간만 선택(집중)한다 (표준) */
  const selectMoveOnMap = (e: PlanEntry, after: boolean) => {
    const { fromE, toE } = moveEnds(e, after);
    setFocusedMoveRef({ entryId: e.id, after, from: moveLabel(fromE), to: moveLabel(toE), draftMove: null });
    const mv = after ? e.moveAfter : e.move;
    const { fromPt, toPt } = resolveMovePoints(mv, fromE, toE);
    if (!fromPt || !toPt) return;
    const pts = collectMoveFocusPoints(fromPt, toPt, mv, viaOf(e, after));
    if (pts.length) setFocusBounds({ pts, seq: Date.now() });
  };
  /** 타임라인의 이동 줄 「…」(i-more) 버튼 또는 지도 집중 배너 「상세」 버튼 클릭 시 상세 서랍을 연다 */
  const openMoveDetail = (e: PlanEntry, after: boolean) => {
    const { fromE, toE } = moveEnds(e, after);
    setMoveDetail({ entry: e, after, from: moveLabel(fromE), to: moveLabel(toE) });
    selectMoveOnMap(e, after);
  };
  /** 타임라인 교통편 선택 서랍에서 이동 편집 중 지도에 즉시 집중 · 확대 프리뷰를 반영한다 */
  const previewQuickMove = (e: PlanEntry, dir: 'from' | 'to', draftMove: PlanEntry['move'] | null) => {
    if (!draftMove) {
      setFocusedMoveRef((prev) => (prev?.draftMove ? null : prev));
      return;
    }
    const { targetId, field } = moveSlot(e, dir);
    const targetE = plan.entries.find((x) => x.id === targetId);
    if (!targetE) return;
    const after = field === 'moveAfter';
    const { fromE, toE } = moveEnds(targetE, after);
    const { fromPt, toPt } = resolveMovePoints(draftMove, fromE, toE);
    if (!fromPt || !toPt) return;
    const whole = !!draftMove.info?.railLegs?.length;
    setFocusedMoveRef({
      entryId: targetE.id,
      after,
      from: (!whole && draftMove.info?.board?.name) || fromE?.place?.trim() || fromE?.name || '출발',
      to: (!whole && draftMove.info?.alight?.name) || toE?.place?.trim() || toE?.name || '도착',
      draftMove,
    });
    const pts = collectMoveFocusPoints(fromPt, toPt, draftMove, viaOf(targetE, after));
    if (pts.length) setFocusBounds({ pts, seq: Date.now() });
  };
  /** 고른 방향의 이동을 저장하는 자리: 같은 날 다음 일정의 move, 아니면 이 일정의 moveAfter */
  const moveSlot = (e: PlanEntry, dir: 'from' | 'to'): { targetId: string; field: 'move' | 'moveAfter' } => {
    const { next, nextIsEntry } = near(e.id);
    if (dir === 'to') return { targetId: e.id, field: 'move' };
    return next && nextIsEntry ? { targetId: next.id, field: 'move' } : { targetId: e.id, field: 'moveAfter' };
  };
  const savedMoveAt = (e: PlanEntry, dir: 'from' | 'to') => {
    const { targetId, field } = moveSlot(e, dir);
    const m = plan.entries.find((x) => x.id === targetId)?.[field];
    return m && (m.min != null || m.by) ? m : undefined;
  };
  /** 교통편 선택 서랍에서 고른 이동(채택)과 담은 후보를 저장한다 */
  const saveQuickMove = async (e: PlanEntry, dir: 'from' | 'to', pick: { adopt?: Move; add: Move[] }) => {
    const list = plan.entries;
    if (!list.some((x) => x.id === e.id)) return;
    const { targetId, field } = moveSlot(e, dir);
    try {
      await changeMove(uid, plan.id, targetId, field, (cur) => (pick.adopt ? adoptNew(cur, pick.adopt, pick.add) : cur && addMoves(cur, pick.add)));
      const tEntry = list.find((x) => x.id === targetId) ?? e;
      const { fromE, toE } = moveEnds(tEntry, field === 'moveAfter');
      if (fromE && toE) {
        setFocusedMoveRef({
          entryId: tEntry.id,
          after: field === 'moveAfter',
          from: fromE.place?.trim() || fromE.name,
          to: toE.place?.trim() || toE.name,
        });
      }
      showToast(pick.adopt ? `교통편 저장: ${pick.adopt.by ?? ''}${pick.add.length ? ` · 후보 ${pick.add.length}개` : ''}`.trim() : `이동 후보 ${pick.add.length}개를 담았습니다`);
    } catch (err) {
      if (err instanceof MoveLimitError) throw err;
      console.error('[plans] 교통편 저장 실패', err);
      setError(`교통편을 저장하지 못했습니다: ${describeError(err)}`);
    }
  };
  /** 교통편 상자 열기(일정 · 숙박 상자는 닫는다) */
  const openTransport = (id: string | null, draft: TransportDraft) => {
    if (formOpen) closeForm();
    setStayForm(null);
    setTrError(null);
    setTrForm({ id, draft });
    setFormReveal((n) => n + 1);
  };
  /** 새 교통편: 날짜는 플랜의 첫날(가는 편이 보통 맨 앞) */
  const newTransport = () => {
    if (trForm && !trForm.id) return setTrForm(null);
    openTransport(null, emptyTransport(first ?? ''));
  };

  const submitTransport = async () => {
    if (!trForm) return;
    setTrError(null);
    let input;
    try {
      input = transportInputFrom(trForm.draft);
    } catch (err) {
      return setTrError((err as Error).message);
    }
    setTrBusy(true);
    try {
      // 교통편 상자에 없는 칸(이동 메모 · 끼니)은 saveEntry가 트랜잭션 안에서 지킨다
      await saveEntry(uid, plan.id, input, trForm.id ?? undefined);
      setTrForm(null);
    } catch (err) {
      console.error('[plans] 교통편 저장 실패', err);
      setTrError(`저장하지 못했습니다: ${describeError(err)}`);
    } finally {
      setTrBusy(false);
    }
  };

  const submitStay = async () => {
    if (!stayForm) return;
    setStayError(null);
    let input;
    try {
      input = stayInputFrom(stayForm.draft);
    } catch (err) {
      return setStayError((err as Error).message);
    }
    setStayBusy(true);
    try {
      await saveStay(uid, plan.id, input, stayForm.id ?? undefined);
      setStayForm(null);
    } catch (err) {
      console.error('[plans] 숙박 저장 실패', err);
      setStayError(`저장하지 못했습니다: ${describeError(err)}`);
    } finally {
      setStayBusy(false);
    }
  };

  const deleteStay = async (st: Stay) => {
    if (!confirm(`「${st.name}」 숙박 예약을 지울까요? 되돌릴 수 없습니다.`)) return;
    setStayBusy(true);
    try {
      await removeStay(uid, plan.id, st.id);
      setStayForm(null);
      setStayViewId(null);
    } catch (err) {
      console.error('[plans] 숙박 지우기 실패', err);
      setStayError(`지우지 못했습니다: ${describeError(err)}`);
      setError(`숙박을 지우지 못했습니다: ${describeError(err)}`);
    } finally {
      setStayBusy(false);
    }
  };

  /** 그날 경로가 다 보이게 지도를 맞출 점. 표준: 숙소에서 이동 · 숙소로 이동은 빼서 관광 일정을 의미 있게 확대한다 */
  const dayPoints = (date: string, withStay = false): LatLng[] => {
    const rawDay = mapEntries.filter(hasPoint).filter((x) => x.date === date);
    const nonStayDay = rawDay.filter((x) => !x.id.startsWith('stay:'));
    const dayEntries = withStay || !nonStayDay.length ? rawDay : nonStayDay;
    const pts: LatLng[] = [];
    dayEntries.forEach((cur, i) => {
      pts.push({ lat: cur.lat, lng: cur.lng });
      if (!i) return;
      const prev = dayEntries[i - 1];
      const via = cur.move?.info?.roadPts ?? legs.get(`${prev.id}>${cur.id}`) ?? roads.get(`${prev.id}>${cur.id}`);
      if (!via?.length) return;
      const step = Math.max(1, Math.floor(via.length / 10));
      for (let k = 0; k < via.length; k += step) pts.push({ lat: via[k].lat, lng: via[k].lng });
    });
    return pts;
  };

  /**
   * 일정 · 날짜 선택 표준:
   * - 상세 경로(focusedMoveRef) 표시 중 다른 일정을 선택하면 먼저 전체 경로로 복귀한 뒤 표시한다.
   * - 위치(entry) · 날짜 선택 시: 지도에 그 날짜의 약속 · 경로만 남기고 그날 전체가 보이게 옮긴다. 위치면 강조 애니메이션도.
   * - 전체 일정으로 되돌리기: 헤더 · 지도의 초기화 단추(또는 고른 날짜를 한 번 더).
   */
  const select = (f: Focus) => {
    if (focusedMoveRef) {
      setFocusedMoveRef(null);
      setPlaying(false);
    }
    if (!f) {
      setSelected(null);
      return;
    }
    if (f.kind === 'date') {
      const off = sameFocus(selected, f);
      setSelected(off ? null : f);
      const pts = off ? mapEntries.filter(hasPoint).map((x) => ({ lat: x.lat, lng: x.lng })) : dayPoints(f.date);
      if (pts.length) setFocusBounds({ pts, seq: Date.now() });
      return;
    }
    // f.kind === 'entry'
    const target =
      mapEntries.find((x) => x.id === f.id) ??
      plan.entries.find((x) => x.id === f.id);
    setSelected(f);
    const seq = Date.now();
    if (target) {
      const pts = dayPoints(target.date, target.id.startsWith('stay:'));
      if (pts.length) setFocusBounds({ pts, seq });
      if (hasPoint(target)) {
        setHighlightPin({ lat: target.lat, lng: target.lng, seq });
      }
    }
  };

  // 「지금 받기」(WebApp 「지도」 「미리 받기」): 이 플랜이 미리 받기 대상(앞으로 30일 안 · 진행 중)일 때만 지도 아래에(사용자 결정, 2026-12-19).
  // 누르면 home과 같이 다가오는 여행 전체의 남은 지도를 받는다. 지난 플랜 · 공유받은 화면에는 없다
  const hasPrefetch = !!prefetch;
  const prefetchHere = useMemo(() => hasPrefetch && prefetchWants([plan]).length > 0, [hasPrefetch, plan]);
  const activeFocusedMove = useMemo<FocusedMoveSpec | null>(() => {
    if (!focusedMoveRef) return null;
    const curE = plan.entries.find((x) => x.id === focusedMoveRef.entryId);
    if (!curE) return null;
    const mv = focusedMoveRef.draftMove ?? (focusedMoveRef.after ? curE.moveAfter : curE.move);
    const { fromE, toE } = moveEnds(curE, focusedMoveRef.after);
    if (!mv) return null;
    const { fromPt, toPt } = resolveMovePoints(mv, fromE, toE);
    if (!fromPt || !toPt) return null;
    return {
      from: { id: fromE?.id ?? `${curE.id}-from`, name: focusedMoveRef.from, lat: fromPt.lat, lng: fromPt.lng },
      to: { id: toE?.id ?? `${curE.id}-to`, name: focusedMoveRef.to, lat: toPt.lat, lng: toPt.lng },
      move: mv,
      viaPath: viaOf(curE, focusedMoveRef.after),
      cc: abroad === 'jp' ? 'jp' : 'kr',
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusedMoveRef, plan.entries, plan.stays, stayPoints, mapEntries, legs, roads, abroad]);
  /** 켜 둔 위치 추적(rideTrack.ts). 이 이동을 보고 있으면 돌아올 자리를 적어 두고, 다른 것을 보는 동안에는 지도 타이틀바의 단추로 돌아온다 */
  const rideTrack = useTrack();
  const trackedHere = !!rideTrack && !!activeFocusedMove && trackKeyOf(activeFocusedMove) === rideTrack.key;
  useEffect(() => {
    if (trackedHere && rideTrack) rememberBack(rideTrack.key, { planId: plan.id, move: focusedMoveRef });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trackedHere, rideTrack?.key, focusedMoveRef]);
  const backToTrack = () => {
    const back = rideTrack?.back;
    if (back?.planId === plan.id) {
      setPlaying(false);
      setFocusedMoveRef(back.move as typeof focusedMoveRef);
    } else {
      stopTrack();
    }
  };
  const subwayCountries = useMemo(
    () => (settings.mapSubway ? [...new Set(plan.entries.flatMap((e) => (hasPoint(e) ? transitCountryAt([e.lat, e.lng]) ?? [] : [])))] : undefined),
    [settings.mapSubway, plan.entries],
  );
  const candidatePoints = (e: PlanEntry): LatLng[] =>
    [e, ...(e.alternatives ?? [])].flatMap((p) => (typeof p.lat === 'number' && typeof p.lng === 'number' ? [{ lat: p.lat, lng: p.lng }] : []));
  const scrollToMap = () => window.setTimeout(() => mapSlotRef.current?.scrollIntoView({ behavior: 'smooth', block: isSplit ? 'nearest' : 'start' }), 60);
  const closeReview = () => {
    setScenarioPreview(null);
    const back = beforeReview.current;
    beforeReview.current = null;
    if (back) window.setTimeout(() => back.el.scrollTo({ top: back.top }), 60);
  };
  /** 후보를 지도에서 보기. camera: all 후보가 모두 보이게 · one 그 후보로 · none 그대로(지도의 이름표를 눌렀을 때) */
  const showCandidate = (e: PlanEntry, altIndex: number, camera: 'all' | 'one' | 'none', toMap = false) => {
    const at = altIndex >= 0 ? e.alternatives?.[altIndex] : e;
    if (!at) return;
    const point = typeof at.lat === 'number' && typeof at.lng === 'number' ? { lat: at.lat, lng: at.lng } : null;
    if (!point && toMap) {
      showToast('위치가 없는 후보입니다');
      return;
    }
    const seq = Date.now();
    setFocusedMoveRef(null);
    setPlaying(false);
    setStep(null);
    setSelected(null);
    setScenarioPreview({ entryId: e.id, altIndex });
    // 위치가 없는 후보는 목록에서만 고른다
    const pts = camera === 'one' ? (point ? [point] : []) : candidatePoints(e);
    if (camera !== 'none' && pts.length) setFocusBounds({ pts, seq });
    if (point) setHighlightPin({ ...point, seq });
    setScenarioEntryId(null);
    if (!toMap) return;
    // 서랍이 닫히며 초점을 돌려준 뒤에 지도로 굴린다
    scrollToMap();
  };
  /**
   * Plan B를 누르면 지도를 후보 보기로 바꾸고 후보를 늘어놓는다. 한 번 더 누르면 접는다.
   * 지도와 일정이 나란히 보이면 그 일정과 다음 일정 사이에, 아니면 지도 아래쪽을 덮는 서랍에(사용자 결정, 2026-12-31)
   */
  const openPlanB = (e: PlanEntry, altIndex = -1) => {
    if (scenarioPreview?.entryId === e.id) {
      closeReview();
      return;
    }
    const main = mapSlotRef.current?.closest('main');
    if (!scenarioPreview) beforeReview.current = !isSplit && main ? { el: main, top: main.scrollTop } : null;
    showCandidate(e, altIndex, 'all');
    if (!isSplit) {
      scrollToMap();
      return;
    }
    // 펼친 칸이 화면 아래로 넘치면 보이게
    window.setTimeout(() => document.querySelector('[data-review]')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 120);
  };
  /** 지도 앱 아이콘(앱은 설정에서 고른 것): 차로 가면 바로 열지 않고 주차장부터 보인다. 대중교통이면 바로 연다 */
  const openAppFor = (e: PlanEntry, altIndex: number, back: string | null) => {
    const p = altIndex < 0 ? e : e.alternatives?.[altIndex];
    if (!p) return;
    const t = mapTargetOf(p);
    const overseas = p.scope ? p.scope === 'overseas' : isOverseasTarget(t);
    const parking = parkingOf(p.details?.parking);
    // 해외는 적어 둔 주차장만 있으므로 없으면 보일 것이 없다
    if (travelBy === 'transit' || (overseas && !parking)) {
      openInMap({ ...t, overseas });
      return;
    }
    setScenarioEntryId(null);
    setPlaceBack(back);
    setPlace({ id: `app-${p.id}`, name: t.name, lat: t.lat, lng: t.lng, address: t.address, overseas, parking, app: appFor(settings.mapApp, { ...t, overseas }) });
  };
  const reviewEntry = scenarioPreview ? plan.entries.find((x) => x.id === scenarioPreview.entryId) : undefined;
  const rowHold = useHoldDrag({
    enabled: !readOnly,
    onHold: (i) => {
      if (!reviewEntry) return;
      if (i < 0) setDetailTarget({ entryId: reviewEntry.id, initialEdit: true });
      else setScenarioEntryId(reviewEntry.id, i);
    },
    onMove: (from, to) => reviewEntry && void reorderAlternatives(reviewEntry.id, from, to),
  });
  const review = scenarioPreview ? {
    notes: showNotes,
    onToggleNotes: () => {
      setShowNotes(!showNotes);
      // 이름표가 길어지므로 다시 맞춘다
      if (!showNotes && reviewEntry) setFocusBounds({ pts: candidatePoints(reviewEntry), seq: Date.now() });
    },
  } : undefined;
  const pickCandidate = (altIndex: number) => {
    const e = plan.entries.find((x) => x.id === scenarioPreview?.entryId);
    if (e) showCandidate(e, altIndex, 'none');
  };
  /** 후보 목록(머리 · 속): 넓은 화면은 타임라인의 일정 사이에, 모바일은 서랍에 넣는다 */
  const reviewParts = scenarioPreview && reviewEntry && (() => {
    const se = reviewEntry;
    const points = [se, ...(se.alternatives ?? [])];
    const lists = points.map(ratingsOf);
    const site = siteIn(ratingSite, lists);
    return {
      head: (
        <div className={styles.scenarioHead}>
          <span className={styles.scenarioBarLabel}>{isSplit ? '' : `${se.name} · `}후보 {points.length - 1}곳</span>
          <span className={styles.scenarioTools}>
            <button type="button" className={styles.scenarioExit} onClick={() => setScenarioEntryId(se.id)}>자세히</button>
            <button type="button" className={styles.scenarioExit} onClick={closeReview}>접기</button>
          </span>
        </div>
      ),
      body: (
        <>
        <RatingPicker lists={lists} site={site} overseas={se.scope === 'overseas' || isOverseasTarget(mapTargetOf(se))} refused={refusedOn(points)} onChange={setRatingSite} />
        <div className={styles.scenarioRows} {...rowHold.list}>
          {points.map((p, i) => {
            const on = i - 1 === scenarioPreview.altIndex;
            const way = typeof p.lat === 'number' && typeof p.lng === 'number' ? reach.get(reachKey({ lat: p.lat, lng: p.lng })) : undefined;
            const park = parkingLine(p);
            return (
              <div key={p.id} className={`${styles.scenarioItem} ${on ? styles.scenarioItemOn : ''}`} {...rowHold.item(i - 1)}>
                <button type="button" className={styles.scenarioRow} aria-pressed={on} onClick={() => showCandidate(se, i - 1, 'one')}>
                  <b>{i ? planAltLabel(i - 1).slice(5) : 'A'}</b>
                  <span className={styles.scenarioText}>
                    <span className={styles.scenarioName}>{p.name}</span>
                    <RatingBar list={lists[i]} site={site} />
                    {!on && (way || park) && <span className={styles.scenarioFacts}>{[way?.short, park && (park.ok ? '주차 가능' : park.text)].filter(Boolean).join(' · ')}</span>}
                    {on && way && <span className={styles.scenarioFacts}>{way.long}</span>}
                  </span>
                </button>
                {i > 0 && !readOnly && (
                  <button type="button" className="cg-icon-btn" title="다음 일정으로 넣기 (남은 후보도 그 일정으로 옮김)" aria-label={`${p.name} 다음 일정으로 넣기`} onClick={() => void followAlternative(se.id, i - 1)}>
                    <Icon name="plus" />
                  </button>
                )}
                {on && (
                  <div className={styles.scenarioMore}>
                    <ParkingNote place={p} overseas={isOverseasTarget(mapTargetOf(p))} />
                    <MapAppButton target={mapTargetOf(p)} label={p.name} onOpen={() => openAppFor(se, i - 1, null)} />
                  </div>
                )}
              </div>
            );
          })}
        </div>
        </>
      ),
    };
  })();
  const reviewLabel = reviewEntry ? `${reviewEntry.name} 후보 견주기` : '';
  const drawerOpen = !!reviewParts && !isSplit;
  const mapCard = (large: boolean) => {
    const counts: Record<string, number> = {};
    for (const e of plan.entries) if (!e.cancelled && e.scope === 'domestic' && e.regionCode) counts[e.regionCode] = (counts[e.regionCode] ?? 0) + 1;
    const marked = mapEntries.filter((e) => inFocus(e, focus) && e.regionCode).map((e) => e.regionCode!);
    const overseas = plan.entries.filter((e) => !e.cancelled && e.scope === 'overseas' && !onRegionMap(e)).length;
    const route = routeOf(mapEntries, focus, legs, roads);
    const jpPrefs = [...new Set(route.flatMap((r) => (isJapanRegion(r.regionCode) ? [r.regionCode!] : [])))].sort();
    const homeStops = route.some((r) => !isJapanRegion(r.regionCode));
    const selectedDate = selected?.kind === 'date' ? selected.date : null;
    const toggleLayer = () => switchMapMode(mapMode === 'street' ? 'region' : 'street');
    const toggleFullscreen = () => (large ? mapFull.close() : mapFull.open());
    const exitFocusedMove = () => {
      setFocusedMoveRef(null);
      setPlaying(false);
    };
    const openFocusedMoveDetail = () => {
      if (!focusedMoveRef) return;
      const curE = plan.entries.find((x) => x.id === focusedMoveRef.entryId);
      if (curE) openMoveDetail(curE, focusedMoveRef.after);
    };
    return (
      <div
        ref={mapFull.ref}
        className={`cg-map-card ${large ? `is-fullscreen ${styles.mapFull}` : ''}`}
        role={large ? 'dialog' : undefined}
        aria-modal={large || undefined}
        aria-label={large ? '지도 크게 보기' : undefined}
      >
        {/* 지도 타이틀바(.cg-map-titlebar): 현재 일정 + 앞/뒤로 가기 버튼 + | 구분선 + 맨 오른쪽 재생 버튼(표준) */}
        <div className="cg-map-titlebar" hidden={!mapShowTitlebar}>
          <button
            type="button"
            className="cg-map-tb-btn"
            onClick={() => stepBy(-1)}
            disabled={!playStops.length || step === 0}
            title="이전 일정"
            aria-label="이전 일정"
          >
            <svg className="ico" aria-hidden="true"><use href="/icons.svg#i-chevl" /></svg>
          </button>
          <div className="cg-map-tb-main">
            {(() => {
              const curEntry =
                playStop?.root ??
                (selected?.kind === 'entry'
                  ? plan.entries.find((x) => x.id === selected.id) ?? mapEntries.find((x) => x.id === selected.id)
                  : undefined);
              const barText = curEntry
                ? `${dayLabel(curEntry.date)}${curEntry.time ? ` ${curEntry.time}` : ''} ${curEntry.name}`
                : plan.title;
              return (
                <PrismText
                  stepMs={STEP_MS}
                  text={barText}
                  label={curEntry ? '고른 일정' : '현재 일정 제목'}
                />
              );
            })()}
          </div>
          <button
            type="button"
            className="cg-map-tb-btn"
            onClick={() => stepBy(1)}
            disabled={!playStops.length || step === playStops.length - 1}
            title="다음 일정"
            aria-label="다음 일정"
          >
            <svg className="ico" aria-hidden="true"><use href="/icons.svg#i-chevr" /></svg>
          </button>
          <span className="cg-map-tb-sep" aria-hidden="true" />
          <button
            type="button"
            className={`cg-map-tb-btn ${playing ? 'is-on' : ''}`}
            onClick={togglePlay}
            disabled={!playStops.length && !activeFocusedMove}
            aria-pressed={playing}
            title={playing ? '일시 정지' : '경로 재생'}
            aria-label={playing ? '경로 재생 일시 정지' : '경로 재생'}
          >
            <svg className="ico" aria-hidden="true"><use href={`/icons.svg#i-${playing ? 'pause' : 'play'}`} /></svg>
          </button>
          {rideTrack?.on && !trackedHere && (() => {
            const label = rideTrack.back?.planId === plan.id ? '위치 추적 중인 이동 보기' : '다른 플랜의 위치 추적 끄기';
            return (
              <button type="button" className="cg-map-tb-btn is-on" title={label} aria-label={label} onClick={backToTrack}>
                <svg className="ico" aria-hidden="true"><use href="/icons.svg#i-trail" /></svg>
              </button>
            );
          })()}
        </div>
        <div className="cg-map-body">
          {mapMode === 'street' ? (
            <PlanMap
              entries={mapEntries}
              pick={formOpen ? draft.point : null}
              focusKey={focusKey}
              onPick={formOpen ? onPick : undefined}
              focus={focus}
              selected={selected}
              selectedDate={selectedDate}
              onSelectDay={(date) => select({ kind: 'date', date })}
              onHover={setHover}
              onSelect={select}
              large={large}
              playId={playStop?.root.id ?? null}
              locked={mapLocked}
              onLockedChange={setMapLocked}
              fullscreen={large}
              onToggleFullscreen={toggleFullscreen}
              onToggleLayer={toggleLayer}
              playing={playing}
              onTogglePlay={togglePlay}
              onResetExtra={resetMapExtra}
              resetSeq={resetSeq}
              onlyDay={onlyDay}
              initialView={syncedGeoView}
              viewGetterRef={mapViewGetterRef}
              actual={actualView ? shownActual : null}
              actualStops={actualView ? shownActualStops : undefined}
              legs={legs}
              roads={roads}
              routeLines={!actualView}
              focusBounds={focusBounds}
              highlightPin={highlightPin}
              candidates={candidates}
              onCandidate={pickCandidate}
              review={review}
              focusedMove={activeFocusedMove}
              subwayCountries={subwayCountries}
              onOpenFocusedMoveDetail={focusedMoveRef ? openFocusedMoveDetail : undefined}
              onExitFocusedMove={exitFocusedMove}
            />
          ) : (
            <RegionMap
              embedded
              geoKey={jpPrefs.length ? (homeStops ? [PROVINCES_GEO, JAPAN_PREFS_GEO] : JAPAN_PREFS_GEO) : PROVINCES_GEO}
              detailKeys={jpPrefs.map(japanMunisGeo)}
              counts={counts}
              marked={marked}
              route={route}
              focused={!!focus && step == null}
              selectedDate={selectedDate}
              onSelectDay={(date) => select({ kind: 'date', date })}
              playId={playStop?.root.id ?? null}
              onRouteHover={(id) => setHover(id ? { kind: 'entry', id } : null)}
              onRouteSelect={(id) => select({ kind: 'entry', id })}
              locked={mapLocked}
              onLockedChange={setMapLocked}
              fullscreen={large}
              onToggleFullscreen={toggleFullscreen}
              onToggleLayer={toggleLayer}
              playing={playing}
              onTogglePlay={togglePlay}
              onResetExtra={resetMapExtra}
              resetSeq={resetSeq}
              onlyDay={onlyDay}
              initialView={syncedGeoView}
              viewGetterRef={mapViewGetterRef}
              actualPaths={actualView ? shownActualPaths : undefined}
              routeLines={!actualView}
              focusBounds={focusBounds}
              highlightPin={highlightPin}
              candidates={candidates}
              onCandidate={pickCandidate}
              review={review}
              focusedMove={activeFocusedMove}
              subwayCountries={subwayCountries}
              onOpenFocusedMoveDetail={focusedMoveRef ? openFocusedMoveDetail : undefined}
              onExitFocusedMove={exitFocusedMove}
            />
          )}
        </div>
        {mapMode === 'region' && formOpen && <p className={styles.mapNote}>위치를 고르려면 「거리 지도」로 바꿔 주세요.</p>}
        {mapMode === 'region' && overseas > 0 && <p className={styles.mapNote}>국외 일정 {overseas}개는 거리 지도에서 보입니다.</p>}
        {!large && prefetch && (prefetch.state?.running || prefetchHere) && (
          <PrefetchNow state={prefetch.state} progress={prefetch.progress} />
        )}
      </div>
    );
  };

  // 새 일정 · 교통편 상자 (기존 일반 일정 편집은 EntryDetailSheet 서랍에서 수행)
  const editingEntry = editingId ? plan.entries.find((x) => x.id === editingId) : undefined;
  const editingTransport = trForm?.id ? plan.entries.find((x) => x.id === trForm.id) : undefined;
  const draftSplit = inSplitAt(plan.entries, draft.date, draft.time, editingId);
  const entryFormBox = formOpen ? (
    <div ref={formRef} className={styles.formWrap}>
      <EntryForm
        draft={draft}
        onChange={setDraft}
        onChooseResult={onChooseResult}
        editing={editingId !== null}
        busy={busy}
        error={error}
        onSubmit={submit}
        onClose={closeForm}
        onRemove={editingEntry ? () => remove(editingEntry) : undefined}
        sourced={!!editingEntry?.src}
        abroad={abroad}
        split={draftSplit}
      />
    </div>
  ) : null;
  const transportFormBox = trForm ? (
    <div ref={formRef} className={styles.formWrap}>
      <TransportForm
        key={trForm.id ?? 'new'}
        draft={trForm.draft}
        onChange={(d) => setTrForm((f) => (f ? { ...f, draft: d } : f))}
        editing={trForm.id !== null}
        busy={trBusy}
        error={trError}
        onSubmit={submitTransport}
        onClose={() => setTrForm(null)}
        onRemove={editingTransport ? () => remove(editingTransport) : undefined}
        entries={plan.entries}
      />
    </div>
  ) : null;

  // 상자가 모두 닫히면 위치 고르기로 바꿨던 지도 보기를 되돌린다
  const anyForm = formOpen || !!trForm;
  useEffect(() => {
    if (anyForm || modeBeforePick.current === null) return;
    switchMapMode(modeBeforePick.current);
    modeBeforePick.current = null;
  }, [anyForm, switchMapMode]);

  /** 지도 아이콘으로 연 행선지 · 주차장 서랍 */
  const openPlace = (e: PlanEntry) => {
    const st = isStayId(e.id) ? stayOfId(plan.stays, e.id) : undefined;
    setPlace({
      id: e.id,
      name: st ? st.name : e.place?.trim() || e.name,
      lat: e.lat,
      lng: e.lng,
      address: e.address,
      overseas: e.scope ? e.scope === 'overseas' : !!abroad,
      parking: st ? st.parking : parkingOf(e.details?.parking),
    });
  };

  return (
    <div className={styles.plan}>
      {editMode && (
        <div className={styles.editTitle}>
          <input
            value={title}
            maxLength={200}
            aria-label="플랜 제목"
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && saveTitle()}
          />
          {title.trim() !== plan.title && (
            <button className={page.btn} onClick={saveTitle} disabled={titleBusy || !title.trim()}>제목 저장</button>
          )}
        </div>
      )}
      {error && !formOpen && <p className={page.error}>{error}</p>}
      <PlanBasicsBar key={plan.id} text={plan.basics?.text} survey={plan.basics?.survey} onSave={readOnly ? undefined : (text) => setBasics(uid, plan.id, text)}
        onSaveSurvey={readOnly ? undefined : (s) => setSurvey(uid, plan.id, s)} openSurvey={openSurvey} onSurveyClosed={onSurveyClosed}
        companions={readOnly ? undefined : <CompanionBar uid={uid} planId={plan.id} companions={plan.basics?.companions} />} />
      <PlanCheckBar plan={plan} car={travelBy === 'car'} onOpen={(entryId) => setDetailTarget({ entryId })} />
      {/* 다른 곳에서 복사해 온 플랜: 출처 · 확인 · 고르기 · 기록. 열 때 저절로 한 번 확인한다 */}
      {plan.source && !readOnly && <SourceBar uid={uid} plan={plan} editMode={editMode} />}
      {/* BYOS 실시간 공유 링크에서 받아 연동된 플랜: 버전 비교 · 업데이트 반영 · 끊김 피드백 */}
      {plan.importedFrom && !readOnly && <LinkedPlanBar plan={plan} />}

      <div
        ref={gridRef}
        className={
          isSplit
            ? styles.planGridSplit
            : `${styles.planGrid} ${settings.mapVerticalOrder === 'map-first' ? styles.planGridMapFirst : ''}`
        }
        style={
          isSplit
            ? {
                gridTemplateColumns:
                  settings.mapSplitSide === 'left'
                    ? `${splitW}% minmax(0, 1fr)`
                    : `minmax(0, 1fr) ${splitW}%`,
              }
            : undefined
        }
      >
      <section
        className={styles.timeline}
        aria-label="타임라인"
        style={isSplit ? { gridColumn: settings.mapSplitSide === 'left' ? 2 : 1, gridRow: 1 } : undefined}
      >
        {/* 제목 글 · 지도 숨기기 없이 바로 타임라인. 편집 모드에서만 오른쪽에 + (새 일정) */}
        {editMode && (
          <div className={styles.cardBar}>
            <span />
            <div className={styles.tools}>
            {/* 실제 동선: myLore 위치 기록으로 만든 파일(scripts/actual-from-mylore.mjs)을 넣는다. 계획은 바꾸지 않는다 */}
            <label className={`${page.btn} ${styles.smallBtn} ${styles.fileBtn}`}
              title={plan.actual ? `실제 동선 바꾸기(지금: ${plan.actual.from} ~ ${plan.actual.to})` : '실제 동선 넣기(위치 기록 파일)'}>
              {actualBusy ? '…' : plan.actual ? '실제 동선 ↻' : '+ 실제 동선'}
              <input type="file" accept=".json,application/json" hidden disabled={actualBusy}
                onChange={(e) => { void importActual(e.target.files?.[0]); e.target.value = ''; }} />
            </label>
            {plan.actual && (
              <button className={`${page.btn} ${styles.smallBtn}`} onClick={dropActual} disabled={actualBusy} title="실제 동선 빼기(계획은 그대로)">
                실제 동선 빼기
              </button>
            )}
            {/* 다른 곳(회사 관리 앱 등)의 일정을 이 플랜에 복사. 이미 출처가 있으면 출처 줄의 「확인」으로 */}
            {!plan.source && (
              <button className={`${page.btn} ${styles.smallBtn} ${importOpen ? styles.iconOn : ''}`} onClick={() => setImportOpen((v) => !v)}
                title="다른 곳 일정 가져오기(읽기 주소)" aria-pressed={importOpen}>
                + 가져오기
              </button>
            )}
            <button
              className={`${page.btn} ${styles.smallBtn} ${trForm && !trForm.id ? styles.iconOn : ''}`}
              onClick={newTransport}
              title="교통편(비행기 · 기차 · 버스) 넣기"
              aria-pressed={!!trForm && !trForm.id}
            >
              + 교통편
            </button>
            <button
              className={`${styles.iconBtn} ${formOpen && !editingId ? styles.iconOn : ''}`}
              onClick={openNew}
              title="새 일정 넣기"
              aria-label="새 일정 넣기"
              aria-pressed={formOpen && !editingId}
            >
              <svg className="ico" aria-hidden="true"><use href="/icons.svg#i-plus" /></svg>
            </button>
            </div>
          </div>
        )}
        {editMode && importOpen && !plan.source && (
          <FeedImport uid={uid} target={{ planId: plan.id }} onDone={() => setImportOpen(false)} onClose={() => setImportOpen(false)} />
        )}
        <PlanTimeline
          entries={timelineEntries}
          focus={focus}
          selected={selected}
          editingId={detailTarget?.initialEdit ? detailTarget.entryId : trForm?.id ?? null}
          onHover={setHover}
          travelBy={travelBy}
          onSelect={select}
          onEdit={startEdit}
          onRemove={remove}
          stays={plan.stays}
          stayPoints={stayPoints}
          editingStayId={stayForm?.id ?? stayView?.id ?? null}
          onNewStay={(checkIn, checkOut) => openStay(null, emptyStay(checkIn, checkOut))}
          onEditStay={(st) => openStay(st.id, stayDraftFrom(st))}
          onRemoveStay={(st) => void deleteStay(st)}
          onOpenStay={(st) => setStayViewId(st.id)}
          onOpenPlace={openPlace}
          onAddMove={readOnly ? undefined : ({ entryId, dir }) => setTrPop({ entryId, dir })}
          editable={editMode}
          onOpenTransport={(e) => setTrViewId(e.id)}
          onSelectMove={selectMoveOnMap}
          focusedMoveKey={focusedMoveRef ? `${focusedMoveRef.entryId}:${focusedMoveRef.after ? 'after' : 'before'}` : null}
          onOpenMoveDetail={openMoveDetail}
          onAddMoveOption={readOnly ? undefined : (e, after) => setTrPop({ entryId: e.id, dir: after ? 'from' : 'to', add: true })}
          actual={actualView ? actualMatch : null}
          actualTrack={actualView ? plan.actual ?? null : null}
          onVisitLabel={actualView && !readOnly ? setVisitLabel : undefined}
          onEntryActual={actualView && !readOnly ? setEntryActual : undefined}
          readOnly={readOnly}
          onOpenDetails={(e) => setDetailTarget({ entryId: e.id })}
          onOpenScenarios={openPlanB}
          review={reviewParts && reviewEntry ? {
            entryId: reviewEntry.id,
            panel: isSplit ? <div className={styles.scenarioBar} role="region" aria-label={reviewLabel}>{reviewParts.head}{reviewParts.body}</div> : null,
          } : null}
          reach={reach}
        />
        {formOpen && !editingId && entryFormBox}
        {stayForm && (
          <BottomSheet labelledBy="stay-form-title" head={null} startFull onClose={() => setStayForm(null)}>
            <StayForm
              key={stayForm.id ?? 'new'}
              draft={stayForm.draft}
              onChange={(d) => setStayForm((f) => (f ? { ...f, draft: d } : f))}
              editing={stayForm.id !== null}
              busy={stayBusy}
              error={stayError}
              onSubmit={submitStay}
              onRemove={() => {
                const st = plan.stays.find((x) => x.id === stayForm.id);
                if (st) void deleteStay(st);
              }}
              onClose={() => setStayForm(null)}
              allPlans={allPlans}
              titleId="stay-form-title"
            />
          </BottomSheet>
        )}
        {trForm && transportFormBox}
      </section>
      {stayView && (
        <StayView
          stay={stayView}
          onClose={closeStayView}
          onMap={() => {
            setStayViewId(null);
            openPlace(stayEntry(stayView, stayPoints, plan.entries.find((e) => e.date === stayView.checkIn)));
          }}
          onEdit={readOnly ? undefined : () => {
            setStayViewId(null);
            openStay(stayView.id, stayDraftFrom(stayView));
          }}
        />
      )}
      {scenarioEntryId && (() => {
        const idx = plan.entries.findIndex((x) => x.id === scenarioEntryId);
        const se = idx >= 0 ? plan.entries[idx] : undefined;
        if (!se) return null;
        return (
          <ScenarioSheet
            key={se.id}
            initialEdit={scenarioEdit}
            onEditMain={() => {
              setScenarioEntryId(null);
              setDetailTarget({ entryId: se.id, initialEdit: true });
            }}
            onFollowUp={(altIdx) => followAlternative(se.id, altIdx)}
            onReorder={(from, to) => reorderAlternatives(se.id, from, to)}
            onOpenApp={(altIdx) => openAppFor(se, altIdx, se.id)}
            entry={se}
            prevEntry={plan.entries[idx - 1]}
            nextEntry={plan.entries[idx + 1]}
            here={here}
            reach={reach}
            travelBy={travelBy}
            onTravelBy={setTravelBy}
            ratingSite={ratingSite}
            onRatingSite={setRatingSite}
            activeAltIndex={scenarioPreview?.entryId === se.id ? scenarioPreview.altIndex : null}
            readOnly={readOnly}
            onClose={() => setScenarioEntryId(null)}
            onPreview={(altIndex) => setScenarioPreview(altIndex === null ? null : { entryId: se.id, altIndex })}
            onShowOnMap={(altIndex) => showCandidate(se, altIndex, 'all', true)}
            onSelectForDetail={(altIndex) => {
              setScenarioPreview({ entryId: se.id, altIndex: altIndex ?? -1 });
              const pts = candidatePoints(se);
              if (pts.length) setFocusBounds({ pts, seq: Date.now() });
              setScenarioEntryId(null);
              setDetailTarget({ entryId: se.id, altIndex, fromScenario: true });
            }}
            onSaveAlternatives={(alts) => saveEntryAlternatives(se.id, alts)}
            onPromoteAlt={(altIdx) => promoteAlternative(se.id, altIdx)}
          />
        );
      })()}
      {detailTarget && (() => {
        const de = plan.entries.find((x) => x.id === detailTarget.entryId);
        if (!de) return null;
        const altIdx = detailTarget.altIndex;
        const alt = altIdx !== undefined ? de.alternatives?.[altIdx] : undefined;
        const badgeLabel =
          altIdx !== undefined
            ? planAltLabel(altIdx, alt?.label)
            : (de.alternatives?.length ?? 0) > 0
              ? 'Plan A'
              : undefined;
        // 옆이 교통편 일정이면 그것이 이동이다
        const slots = moveSlots(plan.entries, plan.stays, de.id);
        const hasUpperTransit = !slots.up || !!slots.up.move;
        const hasLowerTransit = !slots.down || !!slots.down.move;
        return (
          <EntryDetailSheet
            entry={de}
            altIndex={altIdx}
            badgeLabel={badgeLabel}
            checks={de.cancelled ? undefined : checkEntry(alt ? altTarget(de, alt) : de, { prev: prevOf(plan.entries, plan.stays ?? [], de), car: travelBy === 'car', wait: plan.basics?.survey?.wait })}
            reach={typeof alt?.lat === 'number' && typeof alt.lng === 'number' ? reach.get(reachKey({ lat: alt.lat, lng: alt.lng })) : undefined}
            overseas={de.scope ? de.scope === 'overseas' : !!abroad}
            abroad={abroad}
            split={inSplitAt(plan.entries, de.date, de.time ?? '', de.id)}
            readOnly={readOnly}
            initialEdit={detailTarget.initialEdit}
            hasUpperTransit={hasUpperTransit}
            hasLowerTransit={hasLowerTransit}
            onClose={() => setDetailTarget(null)}
            onMap={(t) => {
              setDetailTarget(null);
              setPlace({ id: de.id, ...t });
            }}
            onSaveEntry={readOnly || altIdx !== undefined ? undefined : (d, det) => saveEntryFromSheet(de.id, d, det)}
            onDeleteEntry={readOnly || altIdx !== undefined ? undefined : () => removeEntryDirect(de)}
            onToggleCancelled={readOnly || altIdx !== undefined || de.transport || de.name.includes(SPLIT_MARK) || de.name.includes(MERGE_MARK) ? undefined : () => toggleCancelled(de)}
            onQuickTransit={
              readOnly || altIdx !== undefined
                ? undefined
                : (dir) => {
                    setDetailTarget(null);
                    setSelected({ kind: 'entry', id: de.id });
                    setTrPop({ entryId: de.id, dir });
                  }
            }
            onSaveDetails={readOnly ? undefined : (d, p) => saveEntryDetails(de.id, altIdx, d, p)}
            onPromoteToMain={readOnly || altIdx === undefined ? undefined : () => promoteAlternative(de.id, altIdx)}
            onDeleteAlt={
              readOnly || altIdx === undefined
                ? undefined
                : async () => {
                    const next = (de.alternatives ?? []).filter((_, i) => i !== altIdx);
                    await saveEntryAlternatives(de.id, next);
                    if (scenarioPreview?.entryId === de.id && scenarioPreview.altIndex === altIdx) setScenarioPreview(null);
                    setDetailTarget(null);
                  }
            }
            onBackToScenarios={
              detailTarget.fromScenario
                ? () => {
                    setDetailTarget(null);
                    setScenarioEntryId(de.id);
                  }
                : undefined
            }
          />
        );
      })()}
      {trPop && !readOnly && (() => {
        const target = plan.entries.find((x) => x.id === trPop.entryId);
        if (!target) return null;
        const toEp = (x: PlanEntry | undefined): RouteEndpoint | null =>
          x ? { name: x.place?.trim() || x.name.trim(), address: x.address, lat: x.lat, lng: x.lng, time: x.time, end: x.end ?? x.transport?.arriveTime, date: x.date } : null;
        // 그날의 최초 이동은 어젯밤 숙소에서 시작하고, 사이에 숙소가 있으면 그 숙소가 출발 · 도착이 된다
        const { prev, next } = near(target.id);
        const travel = travelOf(plan.basics?.text);
        return (
          <TransportPopover
            entry={target}
            prevEndpoint={toEp(prev)}
            nextEndpoint={toEp(next)}
            preferredMode={travel === 'transit' ? 'bus' : travel}
            initialDir={trPop.dir}
            addOnly={trPop.add}
            savedMove={(dir) => savedMoveAt(target, dir)}
            onSave={(dir, pick) => saveQuickMove(target, dir, pick)}
            onPreviewMove={(dir, move) => previewQuickMove(target, dir, move)}
            onClose={() => {
              previewQuickMove(target, 'to', null);
              setTrPop(null);
            }}
          />
        );
      })()}
      {moveDetail && (() => {
        const curEntry = plan.entries.find((x) => x.id === moveDetail.entry.id);
        const mv = moveDetail.after ? curEntry?.moveAfter : curEntry?.move;
        if (!curEntry || !mv) return null;
        const { fromE: fromEntry, toE: toEntry } = moveEnds(curEntry, moveDetail.after);
        const { fromPt, toPt } = resolveMovePoints(mv, fromEntry, toEntry);
        const focusPts = collectMoveFocusPoints(
          fromPt ?? undefined,
          toPt ?? undefined,
          mv,
          viaOf(curEntry, moveDetail.after),
        );
        return (
          <MoveDetailSheet
            from={moveDetail.from}
            to={moveDetail.to}
            fromPoint={fromPt ? { name: moveDetail.from, lat: fromPt.lat, lng: fromPt.lng } : { name: moveDetail.from }}
            toPoint={toPt ? { name: moveDetail.to, lat: toPt.lat, lng: toPt.lng } : { name: moveDetail.to }}
            move={mv}
            overseas={curEntry.scope === 'overseas' || !!abroad}
            date={curEntry.date}
            onFocusMap={
              focusPts.length
                ? () => {
                    setFocusBounds({ pts: focusPts, seq: Date.now() });
                    setSelected({ kind: 'entry', id: curEntry.id });
                    setMoveDetail(null);
                    mapSlotRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                  }
                : undefined
            }
            onUpdateMove={
              readOnly
                ? undefined
                : (change) => {
                    void changeMove(uid, plan.id, curEntry.id, moveDetail.after ? 'moveAfter' : 'move', (cur) => cur && change(cur)).catch((err) => {
                      setError(`교통편을 저장하지 못했습니다: ${describeError(err)}`);
                    });
                  }
            }
            currency={curEntry.country?.toLowerCase() === 'jp' ? 'JPY' : 'KRW'}
            onAddOption={readOnly ? undefined : () => {
              setMoveDetail(null);
              setTrPop({ entryId: curEntry.id, dir: moveDetail.after ? 'from' : 'to', add: true });
            }}
            onEditMemo={readOnly ? undefined : () => {
              const dir: 'to' | 'from' = moveDetail.after ? 'from' : 'to';
              setMoveDetail(null);
              setSelected({ kind: 'entry', id: curEntry.id });
              setTrPop({ entryId: curEntry.id, dir });
            }}
            onDeleteMove={
              readOnly
                ? undefined
                : () => {
                    void changeMove(uid, plan.id, curEntry.id, moveDetail.after ? 'moveAfter' : 'move', (cur) => cur && removeSaved(cur, ADOPTED))
                      .then(() => {
                        setMoveDetail(null);
                        setFocusedMoveRef(null);
                        showToast('교통편을 삭제했습니다');
                      })
                      .catch((err) => {
                        setError(`교통편을 삭제하지 못했습니다: ${describeError(err)}`);
                      });
                  }
            }
            onClose={() => setMoveDetail(null)}
          />
        );
      })()}
      {moveEdit && (
        <MoveSheet
          from={moveEdit.from}
          to={moveEdit.to}
          move={plan.entries.find((x) => x.id === moveEdit.id)?.[moveEdit.field]}
          busy={moveBusy}
          error={moveError}
          onSave={saveMove}
          onClose={() => setMoveEdit(null)}
        />
      )}
      {place && <PlaceSheet key={place.id} target={place} autoParking={!!place.app || travelOf(plan.basics?.text) !== 'transit'} onClose={() => {
        setPlace(null);
        if (place.app && placeBack) setScenarioEntryId(placeBack);
        setPlaceBack(null);
      }} />}
      {trView && (
        <TransportView
          entry={trView}
          onClose={closeTrView}
          onEdit={readOnly ? undefined : () => {
            setTrViewId(null);
            openTransport(trView.id, transportDraftFrom(trView));
          }}
          onMemo={readOnly ? undefined : (where) => {
            // 서랍을 닫고 메모 서랍을 연다(서랍 둘을 겹치지 않는다)
            setTrViewId(null);
            openMove(trView, where);
          }}
        />
      )}

      <div
        ref={mapSlotRef}
        className={`${styles.mapSlot} ${drawerOpen ? styles.mapSlotDrawer : ''}`}
        style={
          isSplit
            ? ({
                gridColumn: settings.mapSplitSide === 'left' ? 1 : 2,
                gridRow: 1,
                '--map-h': `${splitH}px`,
              } as CSSProperties)
            : drawerOpen
              ? ({ '--drawer-h': `${drawerH}dvh` } as CSSProperties)
              : undefined
        }
      >
        <MapFullscreenHost full={mapFull.full}>{mapCard(mapFull.full)}</MapFullscreenHost>
        {drawerOpen && reviewParts && reviewEntry && (
          <ReviewDrawer
            label={reviewLabel}
            head={reviewParts.head}
            height={drawerH}
            onHeight={(h) => {
              setDrawerH(h);
              // 지도 높이가 바뀌므로 후보가 다시 다 보이게 맞춘다
              const pts = candidatePoints(reviewEntry);
              if (pts.length) setFocusBounds({ pts, seq: Date.now() });
              scrollToMap();
            }}
            onClose={closeReview}
          >
            <div className={styles.scenarioList}>{reviewParts.body}</div>
          </ReviewDrawer>
        )}
        {isSplit && !mapFull.full && (
          <div
            className={`${styles.cornerHandle} ${settings.mapSplitSide === 'left' ? styles.cornerRight : styles.cornerLeft}`}
            role="separator"
            aria-label="지도 폭과 높이 조절 (더블클릭으로 초기화)"
            title="드래그해 지도 크기 조절 · 더블클릭으로 초기화"
            onPointerDown={onCornerDown}
            onDoubleClick={() => patchSettings({ mapSplitW: null, mapSplitH: null })}
          />
        )}
      </div>
      </div>

      {editMode && !readOnly && (
        <div className={styles.dangerZone}>
          <div className={styles.dangerBtns}>
            <button type="button" className={page.btn} disabled={hideBusy} onClick={() => void toggleHidePlan()}>
              {hideBusy ? '처리 중…' : plan.hidden ? '일정 다시 보이기' : '일정 숨기기'}
            </button>
            <button
              type="button"
              className={page.btnDanger}
              onClick={() => {
                setDeleteOpen((v) => !v);
                setDeleteTyped('');
              }}
            >
              일정 삭제
            </button>
          </div>
          {deleteOpen && (
            <div className={styles.deleteConfirm} role="alertdialog" aria-label="일정 완전 삭제 확인">
              <p className={styles.deletePrompt}>
                이 일정(항목 {plan.entries.length}개)을 완전히 삭제하려면 아래 입력 칸에 일정 제목{' '}
                <strong>{plan.title}</strong>을(를) 그대로 입력해 주세요. 되돌릴 수 없습니다.
              </p>
              <div className={styles.deleteRow}>
                <input
                  type="text"
                  className={styles.deleteInput}
                  value={deleteTyped}
                  placeholder={plan.title}
                  aria-label="삭제할 일정 제목 확인 입력"
                  autoComplete="off"
                  onChange={(e) => setDeleteTyped(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && deleteTyped.trim() === plan.title.trim()) void confirmRemovePlan();
                  }}
                />
                <button
                  type="button"
                  className={page.btnDanger}
                  disabled={deleteTyped.trim() !== plan.title.trim() || deleteBusy}
                  onClick={() => void confirmRemovePlan()}
                >
                  {deleteBusy ? '삭제 중…' : '완전히 삭제'}
                </button>
                <button
                  type="button"
                  className={page.btn}
                  onClick={() => {
                    setDeleteOpen(false);
                    setDeleteTyped('');
                  }}
                >
                  취소
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
