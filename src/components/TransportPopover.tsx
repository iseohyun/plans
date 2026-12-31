import { useCallback, useEffect, useRef, useState } from 'react';
import type { Move, MoveFare, PlanEntry, TransitAccessMode, TransitDeparture } from '../types/plan';
import {
  TRANSIT_MODES,
  applyDepartureToMove,
  applyVehicleLabelToMove,
  formatMinutes,
  moveFromRecommendation,
  recalcMoveWithAccess,
  recommendTransitRoutes,
  withRo,
  type RouteEndpoint,
  type TransitMode,
  type TransitRecommendation,
} from '../services/transitRecommend';
import { BottomSheet } from './BottomSheet';
import { TransitDetailBlock } from './TransitDetailBlock';
import { fareText, withoutExpress } from '../services/japanFare';
import { MoveFareBox } from './MoveFareBox';
import { MoveManualForm } from './MoveManualForm';
import { moveFacts } from './SavedMoveList';
import { CRITERIA, MoveLimitError, bestLabels, compareMoves, isOnlyRoute, moveScore, sameMove, type MoveCriterion } from '../services/moveOptions';
import { movePlanLabel, rideFacts } from '../services/moveSummary';
import { searchPlace } from '../services/geocode';
import { TRANSIT_MEANS, recommendPublicTransit, type TransitMeans } from '../services/cityTransit';
import { transitCountryAt } from '../services/transit';
import styles from './TransportPopover.module.css';

const stayGeoCache = new Map<string, { lat: number; lng: number } | null>();

async function ensureCoords(ep: RouteEndpoint, abroad: boolean): Promise<RouteEndpoint> {
  if (typeof ep.lat === 'number' && typeof ep.lng === 'number') return ep;
  const q = (ep.address || ep.name || '').trim();
  if (!q) return ep;
  if (stayGeoCache.has(q)) {
    const cached = stayGeoCache.get(q);
    return cached ? { ...ep, lat: cached.lat, lng: cached.lng } : ep;
  }
  try {
    const hits = await searchPlace(q, abroad);
    const first = hits[0];
    if (first) {
      stayGeoCache.set(q, { lat: first.lat, lng: first.lng });
      return { ...ep, lat: first.lat, lng: first.lng };
    }
    stayGeoCache.set(q, null);
  } catch {
    // 오프라인 등 지오코딩 실패 시 이름만으로 폴백
  }
  return ep;
}

const isRailList = (list: TransitRecommendation[]) => list.some((o) => o.info.railLegs?.length);
const sortOptions = (list: TransitRecommendation[], by: MoveCriterion) =>
  list.slice().sort((a, b) => compareMoves(by, moveFromRecommendation(a), moveFromRecommendation(b)));
/** 요금 · 걷는 시간(걸리는 시간과 환승은 제목에 있다) */
const railFacts = (m: Move) => {
  const { walk } = moveScore(m);
  const slow = withoutExpress(m.info?.fare);
  return [fareText(m.info?.fare) + (slow && m.info?.fare?.manual === undefined ? `(보통열차만 타면 ${fareText(slow).replace('예상 ', '')})` : ''), walk ? `걷기 ${walk}분` : ''].filter(Boolean).join(' · ');
};

interface Props {
  entry: PlanEntry;
  /** 나와 다른 데서 오는 사람의 이동이면 그 이름 */
  who?: string;
  /** 이전 일정(「<장소>으로...」 방향의 출발지) */
  prevEndpoint: RouteEndpoint | null;
  /** 다음 일정 또는 그날 숙소(「<장소>에서...」 방향의 도착지) */
  nextEndpoint: RouteEndpoint | null;
  /** 방향이 이미 결정된 경우(↑ 교통편='to', ↓ 교통편='from'): 2단계(방향 선택)를 생략하고 수단 선택 직후 바로 추천을 조회한다 */
  initialDir?: 'from' | 'to';
  /** 이 여행의 기본 수단(플랜 기본정보). 방향이 정해진 채 열면 이 수단으로 바로 찾는다 */
  preferredMode?: TransitMode;
  /** 「+」로 열었다: 고른 것을 Plan A를 바꾸지 않고 Plan B … Z로 넣는다 */
  addOnly?: boolean;
  /** 이 방향에 이미 저장한 이동 */
  savedMove?: (dir: 'from' | 'to') => Move | undefined;
  /** adopt: 채택할 이동(없으면 후보만 담음), add: 함께 담을 후보. 너무 많으면 MoveLimitError */
  onSave: (dir: 'from' | 'to', pick: { adopt?: Move; add: Move[] }) => Promise<void> | void;
  onPreviewMove?: (dir: 'from' | 'to', move: Move | null) => void;
  onClose: () => void;
}

/**
 * 일정 교통편 선택 · 추천 아래 서랍(BottomSheet, 표준: transit-sheet-6modes-and-walk-osrm).
 * - 1단계: 도보 · 자차 · 대중교통 · KTX/기차 · 비행기 · 선박 6개 선형 아이콘 선택
 * - 2단계: 방향 미지정 시 「이전→현재」 · 「현재→다음」 방향 선택 (`initialDir` 지정 시 생략)
 * - 3단계: OSRM(도보·자차) · iseohyun/transit · geo 기반 추천 경로 목록 선택 후 저장 · 취소
 * - 고른 것은 「채택」으로, 「후보로 담기」를 켠 것은 후보로 함께 저장한다(수단을 바꿔 찾아도 담은 것은 남음)
 * - 국내 대중교통은 지하철 · 지하철+버스 · 버스 가운데 골라 최소시간 · 최소환승 · 최소비용을 추천한다(cityTransit.ts)
 * - 일본 철도 편은 시간 · 편의 · 가격으로 순서를 바꿔 견준다
 */
export function TransportPopover({ entry, who, prevEndpoint, nextEndpoint, initialDir, preferredMode, addOnly, savedMove, onSave, onPreviewMove, onClose }: Props) {
  const reqIdRef = useRef(0);
  const runSearchRef = useRef<((mode: TransitMode, dir: 'from' | 'to') => Promise<void>) | null>(null);
  const sortByRef = useRef<MoveCriterion>('time');

  /** 이 방향에 같은 이동이 이미 있는지 */
  const isSaved = (m: Move, d: 'from' | 'to') => {
    const cur = savedMove?.(d);
    return !!cur && [cur, ...(cur.others ?? [])].some((x) => sameMove(x, m));
  };
  const isSavedRef = useRef(isSaved);
  isSavedRef.current = isSaved;

  const [mode, setMode] = useState<TransitMode | null>(null);
  const [dir, setDir] = useState<'from' | 'to' | null>(initialDir ?? null);
  const [loading, setLoading] = useState(false);
  const [options, setOptions] = useState<TransitRecommendation[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [basket, setBasket] = useState<Move[]>([]);
  /** 철도 후보는 견주기 쉽게 접어 두고, 고른 편만 눌러 펼친다 */
  const [detailOpen, setDetailOpen] = useState(false);
  const [sortBy, setSortBy] = useState<MoveCriterion>('time');
  /** 국내 대중교통에 쓸 수단 */
  const [means, setMeans] = useState<TransitMeans>('both');
  const meansRef = useRef(means);
  const [note, setNote] = useState('');

  const placeLabel = entry.place?.trim() || entry.name.trim() || '일정';
  const currentEndpoint: RouteEndpoint = { name: placeLabel, lat: entry.lat, lng: entry.lng, time: entry.time, end: entry.end ?? entry.transport?.arriveTime, date: entry.date };

  // 다른 일정이나 방향 프리셋으로 바뀌면 단계 초기화
  useEffect(() => {
    reqIdRef.current++;
    setMode(null);
    setDir(initialDir ?? null);
    setLoading(false);
    setOptions([]);
    setSelectedId(null);
    setBasket([]);
    setSaveError(null);
    if (preferredMode && initialDir && !savedMove?.(initialDir)) {
      setMode(preferredMode);
      void runSearchRef.current?.(preferredMode, initialDir);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entry.id, initialDir]);

  // 편집 중인 이동 후보를 지도에 실시간 집중 프리뷰로 동기화한다.
  // 부모가 그릴 때마다 새 함수를 주므로 함수는 ref로 받는다(바뀔 때마다 부르면 끝없이 다시 그린다)
  const previewRef = useRef(onPreviewMove);
  previewRef.current = onPreviewMove;
  useEffect(() => {
    if (!dir || !mode) return;
    const picked = options.find((o) => o.id === selectedId);
    const draft: Move | null = picked
      ? moveFromRecommendation(picked)
      : { min: 0, by: mode, mode };
    previewRef.current?.(dir, draft);
  }, [dir, mode, options, selectedId]);

  const runSearch = useCallback(
    async (nextMode: TransitMode, nextDir: 'from' | 'to') => {
      const from = nextDir === 'from' ? currentEndpoint : prevEndpoint;
      const to = nextDir === 'from' ? nextEndpoint : currentEndpoint;
      if (!from || !to) {
        setOptions([]);
        setSelectedId(null);
        setLoading(false);
        return;
      }
      const rid = ++reqIdRef.current;
      setLoading(true);
      setOptions([]);
      setSelectedId(null);
      setNote('');
      try {
        const [resolvedFrom, resolvedTo] = await Promise.all([ensureCoords(from, entry.scope === 'overseas'), ensureCoords(to, entry.scope === 'overseas')]);
        if (rid !== reqIdRef.current) return;
        const city = nextMode === 'bus' ? await recommendPublicTransit(resolvedFrom, resolvedTo, meansRef.current) : null;
        const list = city?.list ?? (await recommendTransitRoutes({ mode: nextMode, from: resolvedFrom, to: resolvedTo }));
        if (rid !== reqIdRef.current) return;
        setNote(city?.note ?? '');
        const sorted = isRailList(list) ? sortOptions(list, sortByRef.current) : list;
        setOptions(sorted);
        // 더 넣는 중이면 아직 넣지 않은 첫 경로를 고른다
        setSelectedId((sorted.find((o) => !addOnly || !isSavedRef.current(moveFromRecommendation(o), nextDir)) ?? sorted[0])?.id ?? null);
      } finally {
        if (rid === reqIdRef.current) setLoading(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [entry.id, entry.name, entry.place, entry.lat, entry.lng, prevEndpoint?.name, prevEndpoint?.lat, prevEndpoint?.lng, nextEndpoint?.name, nextEndpoint?.lat, nextEndpoint?.lng],
  );

  runSearchRef.current = runSearch;

  const pickMode = (nextMode: TransitMode) => {
    setMode(nextMode);
    if (dir) {
      void runSearch(nextMode, dir);
    }
  };

  const pickMeans = (next: TransitMeans) => {
    setMeans(next);
    meansRef.current = next;
    if (dir) void runSearch('bus', dir);
  };

  const pickDir = (nextDir: 'from' | 'to') => {
    if (!mode) return;
    setDir(nextDir);
    setBasket([]);
    void runSearch(mode, nextDir);
  };

  const updateSelectedOption = (updater: (opt: TransitRecommendation) => TransitRecommendation) => {
    const opt = options.find((o) => o.id === selectedId);
    if (!opt) return;
    const next = updater(opt);
    setOptions((prev) => prev.map((o) => (o.id === selectedId ? next : o)));
    const before = moveFromRecommendation(opt);
    setBasket((prev) => prev.map((m) => (sameMove(m, before) ? moveFromRecommendation(next) : m)));
  };

  const handleFare = (fare: MoveFare) => {
    updateSelectedOption((opt) => ({ ...opt, info: { ...opt.info, fare } }));
  };

  /** 순서를 바꾸면 그 기준의 첫 후보를 고른다 */
  const pickSort = (by: MoveCriterion) => {
    setSortBy(by);
    sortByRef.current = by;
    const sorted = sortOptions(options, by);
    setOptions(sorted);
    setSelectedId(sorted[0]?.id ?? null);
  };

  const toggleBasket = (move: Move) => {
    setSaveError(null);
    setBasket((prev) => (prev.some((m) => sameMove(m, move)) ? prev.filter((m) => !sameMove(m, move)) : [...prev, move]));
  };

  const handleSelectAccess = (role: 'access' | 'egress', nextMode: TransitAccessMode) => {
    updateSelectedOption((opt) => ({ ...recalcMoveWithAccess(opt, role, nextMode), badges: undefined }));
  };

  const handleSelectDeparture = (dep: TransitDeparture) => {
    updateSelectedOption((opt) => applyDepartureToMove(opt, dep));
  };

  const handleChangeVehicleLabel = (label: string) => {
    updateSelectedOption((opt) => applyVehicleLabelToMove(opt, label));
  };

  /** adopt: Plan A로, add: 고른 것과 담은 것을 후보로, basket: 담은 것만 후보로. manual이 있으면 고른 것 대신 직접 적은 이동 */
  const handleSave = async (how: 'adopt' | 'add' | 'basket', manual?: Move) => {
    if (!dir) return;
    const found = options.find((o) => o.id === selectedId);
    const picked = manual ?? (found && moveFromRecommendation(found));
    if (how !== 'basket' && !picked) return;
    if (how === 'add' && !basket.length && isSaved(picked!, dir)) {
      setSaveError('이미 넣은 교통편입니다. 이름이나 메모를 다르게 적으세요.');
      return;
    }
    setSaving(true);
    setSaveError(null);
    try {
      await onSave(dir, how === 'adopt' ? { adopt: picked, add: basket } : { add: how === 'add' ? [picked!, ...basket] : basket });
      onClose();
    } catch (err) {
      if (!(err instanceof MoveLimitError)) throw err;
      setSaveError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const routeSubtitle =
    dir === 'to'
      ? prevEndpoint
        ? `${prevEndpoint.name} → ${placeLabel}`
        : `${placeLabel} (이전 일정 없음)`
      : dir === 'from'
        ? nextEndpoint
          ? `${placeLabel} → ${nextEndpoint.name}`
          : `${placeLabel} (다음 일정 없음)`
        : placeLabel;

  const railList = isRailList(options);
  /** 견주는 목록: 자세한 내용은 접어 둔다 */
  const compare = railList || options.some((o) => o.id.startsWith('city-'));
  const labels = railList ? bestLabels(options.map(moveFromRecommendation)) : [];
  const only = railList && isOnlyRoute(options.map(moveFromRecommendation));
  const savedNow = dir ? savedMove?.(dir) : undefined;
  const hasSaved = !!savedNow;
  const inKorea = typeof entry.lat !== 'number' || typeof entry.lng !== 'number' || transitCountryAt([entry.lat, entry.lng]) === 'kr';
  const adding = !!addOnly && hasSaved;
  const pickedOpt = options.find((o) => o.id === selectedId);
  const already = adding && !!pickedOpt && !basket.length && isSaved(moveFromRecommendation(pickedOpt), dir!);
  const nextPlan = movePlanLabel(1 + (savedNow?.others?.length ?? 0));

  const titleId = `transit-sheet-${entry.id}-${initialDir ?? 'any'}`;

  return (
    <BottomSheet
      labelledBy={titleId}
      resetKey={titleId}
      startFull
      onClose={onClose}
      head={
        <div className={styles.sheetHead}>
          <div className={styles.sheetTitleWrap}>
            <h3 id={titleId} className={styles.sheetTitle}>{`${who ? `${who} ` : ''}${adding ? `교통편 ${nextPlan} 넣기` : '교통편 선택'}`}</h3>
            <span className={styles.sheetSub}>{routeSubtitle}</span>
          </div>
          <button type="button" className={styles.closeBtn} onClick={onClose} title="닫기" aria-label="교통편 선택 닫기">
            <svg className="ico ico-14" aria-hidden="true">
              <use href="/icons.svg#i-x" />
            </svg>
          </button>
        </div>
      }
    >
      <div className={styles.sheetBody}>
        {/* 1단계: 교통수단 6개 선형 아이콘 (도보 · 자차 · 대중교통 · KTX·기차 · 비행기 · 선박) */}
        <div className={styles.modes} role="group" aria-label="교통수단 선택">
          {TRANSIT_MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              className={styles.modeBtn}
              aria-pressed={mode === m.id}
              title={m.label}
              onClick={() => pickMode(m.id)}
            >
              <svg className="ico" aria-hidden="true">
                <use href={`/icons.svg#i-${m.icon}`} />
              </svg>
              <span>{m.label}</span>
            </button>
          ))}
        </div>

        {/* 2단계: 방향 선택 (initialDir가 지정되면 방향이 이미 결정되어 있으므로 생략) */}
        {!initialDir && (
          <div className={`${styles.expand} ${mode ? styles.expandOpen : ''}`} aria-hidden={!mode}>
            <div className={styles.expandInner}>
              <div className={styles.dirs} role="group" aria-label="이동 방향 선택">
                <button
                  type="button"
                  className={styles.dirBtn}
                  disabled={!prevEndpoint}
                  aria-pressed={dir === 'to'}
                  onClick={() => pickDir('to')}
                >
                  <strong>{prevEndpoint ? `${prevEndpoint.name} → ${placeLabel}` : withRo(placeLabel)}</strong>
                  <span>{prevEndpoint ? withRo(placeLabel) : '이전 일정 없음'}</span>
                </button>
                <button
                  type="button"
                  className={styles.dirBtn}
                  disabled={!nextEndpoint}
                  aria-pressed={dir === 'from'}
                  onClick={() => pickDir('from')}
                >
                  <strong>{nextEndpoint ? `${placeLabel} → ${nextEndpoint.name}` : `${placeLabel}에서...`}</strong>
                  <span>{nextEndpoint ? `${placeLabel}에서...` : '다음 일정 없음'}</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {dir && (
          <MoveManualForm mode={mode ?? 'bus'} currency={entry.country?.toLowerCase() === 'jp' ? 'JPY' : 'KRW'} busy={saving}
            saveLabel={adding ? `${nextPlan}로 넣기` : hasSaved ? 'Plan A로 저장' : '저장'}
            onSave={(m) => void handleSave(adding ? 'add' : 'adopt', m)} />
        )}

        {saveError && <p className={styles.saveError} role="alert">{saveError}</p>}

        {/* 3단계: 추천 경로 검색 결과 · 저장 / 취소 */}
        <div className={`${styles.expand} ${mode && dir ? styles.expandOpen : ''}`} aria-hidden={!(mode && dir)}>
          <div className={styles.expandInner}>
            {mode === 'bus' && inKorea && (
              <div className={styles.sorts} role="group" aria-label="탈 것">
                {TRANSIT_MEANS.map((m) => (
                  <button key={m.id} type="button" aria-pressed={means === m.id} title={m.hint} onClick={() => pickMeans(m.id)}>{m.label}</button>
                ))}
                {note && <span>{note}</span>}
              </div>
            )}
            {railList && options.length > 1 && (
              <div className={styles.sorts} role="group" aria-label="견주는 기준">
                {CRITERIA.map((c) => (
                  <button key={c.id} type="button" aria-pressed={sortBy === c.id} title={c.hint} onClick={() => pickSort(c.id)}>{c.label}</button>
                ))}
                <span>{CRITERIA.find((c) => c.id === sortBy)?.hint}</span>
              </div>
            )}
            <div className={`${styles.results} ${compare ? styles.resultsRail : ''}`} role="radiogroup" aria-label="추천 이동 경로">
              {loading ? (
                <div className={styles.statusMsg}>경로 및 교통편을 검색하는 중…</div>
              ) : !options.length ? (
                <div className={styles.statusMsg}>추천할 이동 경로가 없습니다.</div>
              ) : (
                options.map((opt, i) => {
                  const isSel = opt.id === selectedId;
                  const move = moveFromRecommendation(opt);
                  const inBasket = basket.some((m) => sameMove(m, move));
                  return (
                    <div key={opt.id} className={`${styles.optItem} ${isSel ? styles.optItemSelected : ''}`}>
                      <button
                        type="button"
                        role="radio"
                        aria-checked={isSel}
                        className={`${styles.opt} ${isSel ? styles.optSelected : ''}`}
                        onClick={() => setSelectedId(opt.id)}
                      >
                        <span className={styles.optTop}>
                          <span className={styles.optTitle}>
                            {opt.title}
                            {only && isSel && <em className={styles.only} title="찾은 철도 경로가 이것뿐입니다(버스는 찾지 않음)">only</em>}
                          </span>
                          <em className={styles.optMin}>{formatMinutes(opt.min)}</em>
                        </span>
                        <span className={styles.optDetail}>{opt.detail}</span>
                        {!railList && (rideFacts(move) || opt.badges) && (
                          <span className={styles.optFacts}>
                            <span>{rideFacts(move)}</span>
                            {opt.badges?.map((b) => <em key={b}>{b}</em>)}
                          </span>
                        )}
                        {railList && (
                          <span className={styles.optFacts}>
                            <span>{railFacts(move)}</span>
                            {labels[i].map((l) => <em key={l}>{l}</em>)}
                          </span>
                        )}
                      </button>
                      {!isSel && (
                        <label className={styles.optKeep}>
                          <input type="checkbox" checked={inBasket} onChange={() => toggleBasket(move)} />
                          후보로 담기
                        </label>
                      )}
                      {isSel && compare && (
                        <button type="button" className={styles.optMore} aria-expanded={detailOpen} onClick={() => setDetailOpen((v) => !v)}>
                          {railList ? '요금 내역 · 타는 열차' : '타는 곳 · 연계 · 요금'} {detailOpen ? '접기 ▴' : '보기 ▾'}
                        </button>
                      )}
                      {isSel && opt.info && (!compare || detailOpen) && (
                        <div className={styles.optPanel}>
                          <MoveFareBox info={opt.info} date={entry.date} onChange={handleFare} />
                          <TransitDetailBlock
                            info={opt.info}
                            compact
                            overseas={entry.scope === 'overseas'}
                            onSelectAccess={handleSelectAccess}
                            onSelectDeparture={handleSelectDeparture}
                            onChangeVehicleLabel={handleChangeVehicleLabel}
                          />
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
            {basket.length > 0 && (
              <p className={styles.basket}>담은 후보: {basket.map((m) => `${m.by ?? '이동'}(${moveFacts(m)})`).join(', ')}</p>
            )}
            <div className={styles.actions}>
              <button
                type="button"
                className={`${styles.actBtn} ${styles.actPrimary}`}
                disabled={!selectedId || loading || saving || already}
                onClick={() => void handleSave(adding ? 'add' : 'adopt')}
              >
                {saving ? '저장 중…' : already ? '이미 넣은 교통편' : adding ? `${nextPlan}로 넣기` : hasSaved || basket.length ? 'Plan A로 저장' : '저장'}
              </button>
              {adding && (
                <button type="button" className={styles.actBtn} disabled={!selectedId || loading || saving} onClick={() => void handleSave('adopt')}>
                  Plan A로
                </button>
              )}
              {!adding && hasSaved && basket.length > 0 && (
                <button type="button" className={styles.actBtn} disabled={saving} onClick={() => void handleSave('basket')}>
                  후보만 담기
                </button>
              )}
              <button type="button" className={styles.actBtn} disabled={saving} onClick={onClose}>
                취소
              </button>
            </div>
          </div>
        </div>
      </div>
    </BottomSheet>
  );
}
