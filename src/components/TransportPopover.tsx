import { useCallback, useEffect, useRef, useState } from 'react';
import type { Move, PlanEntry, TransitAccessMode, TransitDeparture } from '../types/plan';
import {
  TRANSIT_MODES,
  applyDepartureToMove,
  applyVehicleLabelToMove,
  formatMinutes,
  recalcMoveWithAccess,
  recommendTransitRoutes,
  withRo,
  type RouteEndpoint,
  type TransitMode,
  type TransitRecommendation,
} from '../services/transitRecommend';
import { BottomSheet } from './BottomSheet';
import { TransitDetailBlock } from './TransitDetailBlock';
import { searchPlace } from '../services/geocode';
import styles from './TransportPopover.module.css';

const stayGeoCache = new Map<string, { lat: number; lng: number } | null>();

async function ensureCoords(ep: RouteEndpoint): Promise<RouteEndpoint> {
  if (typeof ep.lat === 'number' && typeof ep.lng === 'number') return ep;
  const q = (ep.address || ep.name || '').trim();
  if (!q) return ep;
  if (stayGeoCache.has(q)) {
    const cached = stayGeoCache.get(q);
    return cached ? { ...ep, lat: cached.lat, lng: cached.lng } : ep;
  }
  try {
    const hits = await searchPlace(q);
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

interface Props {
  entry: PlanEntry;
  /** 이전 일정(「<장소>으로...」 방향의 출발지) */
  prevEndpoint: RouteEndpoint | null;
  /** 다음 일정 또는 그날 숙소(「<장소>에서...」 방향의 도착지) */
  nextEndpoint: RouteEndpoint | null;
  /** 방향이 이미 결정된 경우(↑ 교통편='to', ↓ 교통편='from'): 2단계(방향 선택)를 생략하고 수단 선택 직후 바로 추천을 조회한다 */
  initialDir?: 'from' | 'to';
  onSave: (dir: 'from' | 'to', move: Move) => Promise<void> | void;
  onPreviewMove?: (dir: 'from' | 'to', move: Move | null) => void;
  onClose: () => void;
}

/**
 * 일정 교통편 선택 · 추천 아래 서랍(BottomSheet, 표준: transit-sheet-6modes-and-walk-osrm).
 * - 1단계: 도보 · 자차 · 대중교통 · KTX/기차 · 비행기 · 선박 6개 선형 아이콘 선택
 * - 2단계: 방향 미지정 시 「이전→현재」 · 「현재→다음」 방향 선택 (`initialDir` 지정 시 생략)
 * - 3단계: OSRM(도보·자차) · iseohyun/transit · geo 기반 추천 경로 목록 선택 후 저장 · 취소
 */
export function TransportPopover({ entry, prevEndpoint, nextEndpoint, initialDir, onSave, onPreviewMove, onClose }: Props) {
  const reqIdRef = useRef(0);

  const [mode, setMode] = useState<TransitMode | null>(null);
  const [dir, setDir] = useState<'from' | 'to' | null>(initialDir ?? null);
  const [loading, setLoading] = useState(false);
  const [options, setOptions] = useState<TransitRecommendation[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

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
  }, [entry.id, initialDir]);

  // 편집 중인 이동 후보를 지도에 실시간 집중 프리뷰로 동기화한다
  useEffect(() => {
    if (!onPreviewMove || !dir || !mode) return;
    const picked = options.find((o) => o.id === selectedId);
    const draft: Move | null = picked
      ? { min: picked.min, by: picked.summary, mode: picked.mode, detail: picked.detail, info: picked.info }
      : { min: 0, by: mode, mode };
    onPreviewMove(dir, draft);
  }, [onPreviewMove, dir, mode, options, selectedId]);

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
      try {
        const [resolvedFrom, resolvedTo] = await Promise.all([ensureCoords(from), ensureCoords(to)]);
        if (rid !== reqIdRef.current) return;
        const list = await recommendTransitRoutes({ mode: nextMode, from: resolvedFrom, to: resolvedTo });
        if (rid !== reqIdRef.current) return;
        setOptions(list);
        setSelectedId(list[0]?.id ?? null);
      } finally {
        if (rid === reqIdRef.current) setLoading(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [entry.id, entry.name, entry.place, entry.lat, entry.lng, prevEndpoint?.name, prevEndpoint?.lat, prevEndpoint?.lng, nextEndpoint?.name, nextEndpoint?.lat, nextEndpoint?.lng],
  );

  const pickMode = (nextMode: TransitMode) => {
    setMode(nextMode);
    if (dir) {
      void runSearch(nextMode, dir);
    }
  };

  const pickDir = (nextDir: 'from' | 'to') => {
    if (!mode) return;
    setDir(nextDir);
    void runSearch(mode, nextDir);
  };

  const updateSelectedOption = (updater: (opt: TransitRecommendation) => TransitRecommendation) => {
    setOptions((prev) => prev.map((o) => (o.id === selectedId ? updater(o) : o)));
  };

  const handleSelectAccess = (role: 'access' | 'egress', nextMode: TransitAccessMode) => {
    updateSelectedOption((opt) => recalcMoveWithAccess(opt, role, nextMode));
  };

  const handleSelectDeparture = (dep: TransitDeparture) => {
    updateSelectedOption((opt) => applyDepartureToMove(opt, dep));
  };

  const handleChangeVehicleLabel = (label: string) => {
    updateSelectedOption((opt) => applyVehicleLabelToMove(opt, label));
  };

  const handleSave = async () => {
    if (!dir || !selectedId) return;
    const picked = options.find((o) => o.id === selectedId);
    if (!picked) return;
    setSaving(true);
    try {
      await onSave(dir, {
        min: picked.min,
        by: picked.summary,
        mode: picked.mode,
        detail: picked.detail,
        info: picked.info,
      });
      onClose();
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
            <h3 id={titleId} className={styles.sheetTitle}>교통편 선택</h3>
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

        {/* 3단계: 추천 경로 검색 결과 · 저장 / 취소 */}
        <div className={`${styles.expand} ${mode && dir ? styles.expandOpen : ''}`} aria-hidden={!(mode && dir)}>
          <div className={styles.expandInner}>
            <div className={styles.results} role="radiogroup" aria-label="추천 이동 경로">
              {loading ? (
                <div className={styles.statusMsg}>경로 및 교통편을 검색하는 중…</div>
              ) : !options.length ? (
                <div className={styles.statusMsg}>추천할 이동 경로가 없습니다.</div>
              ) : (
                options.map((opt) => {
                  const isSel = opt.id === selectedId;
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
                          <span className={styles.optTitle}>{opt.title}</span>
                          <em className={styles.optMin}>{formatMinutes(opt.min)}</em>
                        </span>
                        <span className={styles.optDetail}>{opt.detail}</span>
                      </button>
                      {isSel && opt.info && (
                        <div className={styles.optPanel}>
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
            <div className={styles.actions}>
              <button
                type="button"
                className={`${styles.actBtn} ${styles.actPrimary}`}
                disabled={!selectedId || loading || saving}
                onClick={() => void handleSave()}
              >
                {saving ? '저장 중…' : '저장'}
              </button>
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
