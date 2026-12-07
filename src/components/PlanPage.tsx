import { useEffect, useRef, useState, type FormEvent } from 'react';
import { createPlan, deletePlan, describeError, removeEntry, removeStay, renamePlan, saveEntry, saveStay } from '../services/planStore';
import type { GeoResult } from '../services/geocode';
import { hasPoint, type EntryInput, type Plan, type PlanEntry, type Stay } from '../types/plan';
import { PROVINCES_GEO } from '../services/geo';
import { EntryForm, emptyDraft, resolveRegion, type Draft } from './EntryForm';
import { PlanMap, type LatLng } from './PlanMap';
import { PrismText } from './PrismText';
import { StayForm, emptyStay, stayDraftFrom, stayInputFrom, type StayDraft } from './StayForm';
import { PlanTimeline } from './PlanTimeline';
import { RegionMap, type RouteStop } from './RegionMap';
import { dayLabel, entryTitle, inFocus, sameFocus, stopInFocus, stopsOf, type Focus } from './planFocus';
import page from './Page.module.css';
import styles from './PlanPage.module.css';

/**
 * 행정경계 지도에 그릴 이동 경로: 국내 약속(이어진 일정은 한 약속)을 차례대로.
 * 번호는 거리 지도와 같게 모든 약속 중의 차례, 글은 장소 이름(없으면 일정 이름)만. 날짜는 지도 위 줄에 보인다.
 */
function routeOf(entries: PlanEntry[], focus: Focus): RouteStop[] {
  return stopsOf(entries)
    .map((s, i) => ({ s, n: i + 1 }))
    .filter(({ s }) => hasPoint(s.root) && s.root.scope === 'domestic')
    .map(({ s, n }) => {
      const e = s.root;
      const where = (e.place || e.name).trim();
      return {
        id: e.id,
        n,
        lat: e.lat!,
        lng: e.lng!,
        label: where.length > 12 ? `${where.slice(0, 12)}…` : where,
        title: `${entryTitle(e)} · ${s.members.map((m) => `${dayLabel(m.date)}${m.time ? ` ${m.time}` : ''}`).join(', ')}`,
        regionCode: e.regionCode,
        on: stopInFocus(s, focus),
      };
    });
}

/** 하루를 ms로 */
const DAY_MS = 86_400_000;
/** 재생할 때 약속 하나를 보여 주는 시간(ms) */
const STEP_MS = 2200;

/** 재생 빠르기(배) */
type Speed = 1 | 2 | 4;

/**
 * 재생 버튼 한 번 누를 때마다: 멈춤 → 재생(1배) → 2배 → 4배 → 멈춤 …
 * 버튼에는 누르면 될 다음 상태를 보인다(▶ → x2 → x4 → ⏸ → ▶).
 */
function nextPlay(p: { idx: number; paused: boolean; speed: Speed } | null) {
  if (!p) return { idx: 0, paused: false, speed: 1 as Speed };
  if (p.paused) return { ...p, paused: false, speed: 1 as Speed };
  if (p.speed === 1) return { ...p, speed: 2 as Speed };
  if (p.speed === 2) return { ...p, speed: 4 as Speed };
  return { ...p, paused: true };
}

/** 지도 위 줄의 기본 글: 「12/11(금) ~ 12/15(화) [5일]」 */
function rangeText(first?: string, last?: string) {
  if (!first || !last) return '일정 없음';
  const days = Math.round((Date.parse(last) - Date.parse(first)) / DAY_MS) + 1;
  return `${dayLabel(first)}${last !== first ? ` ~ ${dayLabel(last)}` : ''} [${days}일]`;
}

interface Props {
  uid: string;
  plans: Plan[];
  /** 'new'이면 새 플랜 만들기 */
  planId: string;
  /** 플랜 목록을 한 번이라도 받았는지 */
  loaded: boolean;
  onOpen: (planId: string, replace?: boolean) => void;
  onBack: () => void;
}

export function PlanPage({ uid, plans, planId, loaded, onOpen, onBack }: Props) {
  if (planId === 'new') return <NewPlan uid={uid} onCreated={(id) => onOpen(id, true)} />;
  const plan = plans.find((p) => p.id === planId);
  if (!plan) {
    return loaded ? (
      <div className={page.page}>
        <h2>플랜을 찾지 못했습니다</h2>
        <p className={page.muted}>지워졌거나 주소가 잘못되었을 수 있습니다.</p>
        <button className={page.btn} onClick={onBack}>목록으로</button>
      </div>
    ) : (
      <p className={page.muted}>불러오는 중…</p>
    );
  }
  return <PlanEditor key={plan.id} uid={uid} plan={plan} onBack={onBack} />;
}

/** 헤더의 + 로 여는 화면: 플랜 제목만 받아 만든다. 일정은 만든 뒤에 넣는다. */
function NewPlan({ uid, onCreated }: { uid: string; onCreated: (id: string) => void }) {
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
      <h2>새 플랜</h2>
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
          {error && <span className={page.error}>{error}</span>}
        </div>
      </form>
    </div>
  );
}

const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

function draftFrom(e: PlanEntry): Draft {
  return {
    name: e.name,
    date: e.date,
    time: e.time ?? '',
    place: e.place ?? '',
    address: e.address ?? '',
    point: hasPoint(e) ? { lat: e.lat, lng: e.lng } : null,
    country: e.country,
    region: hasPoint(e) && e.scope ? { scope: e.scope, regionCode: e.regionCode, sigunguCode: e.sigunguCode } : undefined,
  };
}

type MapMode = 'street' | 'region';

/**
 * 플랜 한 개. 왼쪽은 타임라인, 오른쪽 위에는 + (일정 상자)와 지도 아이콘.
 * 일정 상자를 열면 오른쪽 지도가 아래로 밀린다. 지도는 거리 지도 ↔ 행정경계로 바꾸고, 크게 보기는 따로 넓은 칸에 그린다.
 * 타임라인 · 지도에서 일정이나 날짜에 마우스를 올리거나 고르면 양쪽에서 같이 진하게 보인다.
 */
function PlanEditor({ uid, plan, onBack }: { uid: string; plan: Plan; onBack: () => void }) {
  const [title, setTitle] = useState(plan.title);
  const [titleBusy, setTitleBusy] = useState(false);
  const lastDate = plan.entries[plan.entries.length - 1]?.date ?? '';
  const [draft, setDraft] = useState<Draft>(() => emptyDraft(lastDate));
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(plan.entries.length === 0);
  const [showMap, setShowMap] = useState(true);
  const [mapLarge, setMapLarge] = useState(false);
  const [mapMode, setMapMode] = useState<MapMode>('region');
  const [hover, setHover] = useState<Focus>(null);
  const [selected, setSelected] = useState<Focus>(null);
  const [focusKey, setFocusKey] = useState(0);
  /** 지도 재생: 위치 있는 약속을 차례로 붉게 보인다. idx는 그 약속들 중의 차례 */
  const [play, setPlay] = useState<{ idx: number; paused: boolean; speed: Speed } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** 숙박 상자: id가 null이면 새 숙박 */
  const [stayForm, setStayForm] = useState<{ id: string | null; draft: StayDraft } | null>(null);
  const [stayBusy, setStayBusy] = useState(false);
  const [stayError, setStayError] = useState<string | null>(null);
  const playStops = stopsOf(plan.entries).filter((s) => hasPoint(s.root));
  const playStop = play ? playStops[Math.min(play.idx, playStops.length - 1)] : undefined;
  // 재생 중에는 지금 약속만 강조한다(마우스를 올려도 바뀌지 않게).
  const focus: Focus = playStop ? { kind: 'entry', id: playStop.root.id } : (hover ?? selected);

  // 재생: 약속마다 STEP_MS 뒤 다음으로, 마지막 다음에는 끝내고 기간 글로 돌아간다.
  useEffect(() => {
    if (!play || play.paused) return;
    const t = window.setTimeout(
      () => setPlay((p) => (!p ? p : p.idx + 1 >= playStops.length ? null : { ...p, idx: p.idx + 1 })),
      STEP_MS / play.speed,
    );
    return () => window.clearTimeout(t);
  }, [play, playStops.length]);

  // 다른 기기에서 제목을 바꾸면 따라간다.
  useEffect(() => setTitle(plan.title), [plan.title]);
  // 고른 일정이 지워지면 고르기를 푼다.
  useEffect(() => {
    if (selected?.kind === 'entry' && !plan.entries.some((e) => e.id === selected.id)) setSelected(null);
  }, [plan.entries, selected]);

  const first = plan.entries[0]?.date;
  const last = plan.entries[plan.entries.length - 1]?.date;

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

  const removePlan = async () => {
    if (!confirm(`「${plan.title}」 플랜과 일정 ${plan.entries.length}개를 모두 지울까요? 되돌릴 수 없습니다.`)) return;
    onBack();
    try {
      await deletePlan(uid, plan.id);
    } catch (err) {
      console.error('[plans] 플랜 지우기 실패', err);
      alert(`플랜을 지우지 못했습니다: ${describeError(err)}`);
    }
  };

  /** 위치를 고르려면 거리 지도가 보여야 한다. */
  const revealStreetMap = () => {
    setShowMap(true);
    setMapMode('street');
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
    setFormReveal((n) => n + 1);
    setEditingId(null);
    setDraft(emptyDraft(draft.date || lastDate));
    setError(null);
    setFormOpen(true);
    revealStreetMap();
  };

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
    setStayForm(null);
    setEditingId(e.id);
    setFormReveal((n) => n + 1);
    setDraft(draftFrom(e));
    setError(null);
    setFormOpen(true);
    revealStreetMap();
    if (hasPoint(e)) setFocusKey((k) => k + 1);
  };

  const submit = async () => {
    setError(null);
    if (!draft.date) return setError('날짜를 골라 주세요.');
    if (!draft.name.trim()) return setError('이름을 적어 주세요.');
    setBusy(true);
    try {
      const p = draft.point;
      const region = await resolveRegion(draft);
      const input: EntryInput = {
        name: draft.name.trim(),
        date: draft.date,
        time: draft.time || undefined,
        place: draft.place.trim() || undefined,
        address: draft.address.trim() || undefined,
        lat: p ? round6(p.lat) : undefined,
        lng: p ? round6(p.lng) : undefined,
        scope: region?.scope,
        regionCode: region?.regionCode,
        sigunguCode: region?.sigunguCode,
        country: region?.scope === 'overseas' ? draft.country || undefined : undefined,
      };
      await saveEntry(uid, plan.id, input, editingId ?? undefined);
      // 고친 뒤에는 상자를 닫고, 새로 넣은 뒤에는 같은 날짜로 다음 일정을 받는다.
      if (editingId) closeForm();
      else setDraft(emptyDraft(draft.date));
    } catch (err) {
      console.error('[plans] 일정 저장 실패', err);
      setError(`저장하지 못했습니다: ${describeError(err)}`);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (e: PlanEntry) => {
    if (!confirm(`「${e.name}」 일정을 지울까요?`)) return;
    try {
      await removeEntry(uid, plan.id, e.id);
      if (editingId === e.id) closeForm();
    } catch (err) {
      console.error('[plans] 일정 지우기 실패', err);
      setError(`지우지 못했습니다: ${describeError(err)}`);
    }
  };

  /** 숙박 상자 열기(일정 상자는 닫는다). 좁은 화면에서는 상자로 굴려 보인다 */
  const openStay = (id: string | null, draft: StayDraft) => {
    if (formOpen) closeForm();
    setStayError(null);
    setStayForm({ id, draft });
    setFormReveal((n) => n + 1);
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
    } catch (err) {
      console.error('[plans] 숙박 지우기 실패', err);
      setStayError(`지우지 못했습니다: ${describeError(err)}`);
    } finally {
      setStayBusy(false);
    }
  };

  const select = (f: Focus) => setSelected((s) => (sameFocus(s, f) ? null : f));

  const mapCard = (large: boolean) => {
    const counts: Record<string, number> = {};
    for (const e of plan.entries) if (e.scope === 'domestic' && e.regionCode) counts[e.regionCode] = (counts[e.regionCode] ?? 0) + 1;
    const marked = plan.entries.filter((e) => inFocus(e, focus) && e.regionCode).map((e) => e.regionCode!);
    const overseas = plan.entries.filter((e) => e.scope === 'overseas').length;
    const route = routeOf(plan.entries, focus);
    return (
      <div className={styles.mapCard}>
        <div className={styles.mapBar}>
          <div className={styles.seg} role="group" aria-label="지도 종류">
            <button className={mapMode === 'street' ? styles.segOn : ''} aria-pressed={mapMode === 'street'} onClick={() => setMapMode('street')}>
              거리 지도
            </button>
            <button className={mapMode === 'region' ? styles.segOn : ''} aria-pressed={mapMode === 'region'} onClick={() => setMapMode('region')}>
              행정경계
            </button>
          </div>
          <div className={styles.tools}>
          {play && (
            <button className={styles.iconBtn} onClick={() => setPlay(null)} title="재생 끝내기" aria-label="재생 끝내기">
              <svg className="ico" aria-hidden="true"><use href="/icons.svg#i-stop" /></svg>
            </button>
          )}
          {(() => {
            const running = play && !play.paused;
            const now = !play ? '멈춤' : play.paused ? '일시정지' : `${play.speed}배 재생 중`;
            const next = !running ? '재생' : play.speed === 1 ? '2배로' : play.speed === 2 ? '4배로' : '일시정지';
            return (
              <button
                className={`${styles.iconBtn} ${running ? styles.iconOn : ''}`}
                onClick={() => setPlay(nextPlay)}
                disabled={!playStops.length}
                title={`${now} · 누르면 ${next}`}
                aria-label={`일정 재생: ${now}. 누르면 ${next}`}
              >
                {running && play.speed < 4 ? (
                  <span className={styles.speed}>x{play.speed * 2}</span>
                ) : (
                  <svg className="ico" aria-hidden="true"><use href={`/icons.svg#${running ? 'i-pause' : 'i-play'}`} /></svg>
                )}
              </button>
            );
          })()}
          <button
            className={styles.iconBtn}
            onClick={() => setMapLarge((v) => !v)}
            title={large ? '작게 보기' : '크게 보기'}
            aria-label={large ? '지도 작게 보기' : '지도 크게 보기'}
            aria-pressed={large}
          >
            <svg className="ico" aria-hidden="true"><use href="/icons.svg#i-frame" /></svg>
          </button>
          </div>
        </div>
        <PrismText
          stepMs={play ? STEP_MS / play.speed : STEP_MS}
          text={playStop ? `${dayLabel(playStop.root.date)} ${playStop.root.name}` : rangeText(first, last)}
          label={playStop ? '재생 중인 약속' : '일정 기간'}
        />
        {mapMode === 'street' ? (
          <PlanMap
            entries={plan.entries}
            pick={formOpen ? draft.point : null}
            focusKey={focusKey}
            onPick={formOpen ? onPick : undefined}
            focus={focus}
            selected={selected}
            onHover={setHover}
            onSelect={select}
            large={large}
            playId={playStop?.root.id ?? null}
          />
        ) : (
          <div className={styles.regionWrap}>
            <RegionMap
              geoUrl={PROVINCES_GEO}
              counts={counts}
              marked={marked}
              route={route}
              focused={!!focus && !play}
              playId={playStop?.root.id ?? null}
              onRouteHover={(id) => setHover(id ? { kind: 'entry', id } : null)}
              onRouteSelect={(id) => select({ kind: 'entry', id })}
            />
            {formOpen && <p className={styles.mapNote}>위치를 고르려면 「거리 지도」로 바꿔 주세요.</p>}
            {overseas > 0 && <p className={styles.mapNote}>국외 일정 {overseas}개는 거리 지도에서 보입니다.</p>}
          </div>
        )}
      </div>
    );
  };

  const sideOpen = formOpen || !!stayForm || (showMap && !mapLarge);

  return (
    <div>
      <div className={styles.titleBar}>
        <button className={styles.back} onClick={onBack} title="목록으로" aria-label="목록으로">
          <svg className="ico" aria-hidden="true"><use href="/icons.svg#i-back" /></svg>
        </button>
        <input
          className={styles.titleInput}
          value={title}
          maxLength={200}
          aria-label="플랜 제목"
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && saveTitle()}
        />
        {title.trim() !== plan.title && (
          <button className={page.btn} onClick={saveTitle} disabled={titleBusy || !title.trim()}>제목 저장</button>
        )}
        <button className={page.btn} onClick={removePlan}>플랜 지우기</button>
      </div>
      <p className={page.muted}>
        {first ? `${first}${last && last !== first ? ` ~ ${last}` : ''} · ` : ''}일정 {plan.entries.length}개
      </p>
      {error && !formOpen && <p className={page.error}>{error}</p>}

      {showMap && mapLarge && <div className={styles.bigMap}>{mapCard(true)}</div>}

      <div className={`${styles.layout} ${sideOpen ? styles.layoutSide : ''}`}>
        <section className={styles.timelineCard} aria-label="타임라인">
          <div className={styles.cardBar}>
            <h3 className={styles.cardTitle}>타임라인</h3>
            <div className={styles.tools}>
              <button
                className={`${styles.iconBtn} ${formOpen && !editingId ? styles.iconOn : ''}`}
                onClick={openNew}
                title="새 일정 넣기"
                aria-label="새 일정 넣기"
                aria-pressed={formOpen && !editingId}
              >
                <svg className="ico" aria-hidden="true"><use href="/icons.svg#i-plus" /></svg>
              </button>
              <button
                className={`${styles.iconBtn} ${showMap ? styles.iconOn : ''}`}
                onClick={() => setShowMap((v) => !v)}
                title={showMap ? '지도 숨기기' : '지도 보기'}
                aria-label={showMap ? '지도 숨기기' : '지도 보기'}
                aria-pressed={showMap}
              >
                <svg className="ico" aria-hidden="true"><use href="/icons.svg#i-map" /></svg>
              </button>
            </div>
          </div>
          <PlanTimeline
            entries={plan.entries}
            focus={focus}
            selected={selected}
            editingId={editingId}
            onHover={setHover}
            onSelect={setSelected}
            onEdit={startEdit}
            onRemove={remove}
            stays={plan.stays}
            editingStayId={stayForm?.id ?? null}
            onNewStay={(checkIn, checkOut) => openStay(null, emptyStay(checkIn, checkOut))}
            onEditStay={(st) => openStay(st.id, stayDraftFrom(st))}
          />
        </section>

        {sideOpen && (
          <aside className={styles.side}>
            {formOpen && (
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
              />
              </div>
            )}
            {stayForm && (
              <div ref={formRef} className={styles.formWrap}>
                <StayForm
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
                />
              </div>
            )}
            {showMap && !mapLarge && mapCard(false)}
          </aside>
        )}
      </div>
    </div>
  );
}
