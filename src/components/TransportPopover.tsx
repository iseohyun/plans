import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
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
import { TransitDetailBlock } from './TransitDetailBlock';
import styles from './TransportPopover.module.css';

interface Props {
  anchorEl: HTMLElement;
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
 * 일정 타임라인 교통편 선택 · 추천 확장 말풍선 (표준: timeline-transport-popover).
 * - 1단계: 자차 · 대중교통 · KTX/기차 · 비행기 4개 선형 아이콘 선택
 * - 2단계: 말풍선 확장 애니메이션 → 「<장소>에서...」 · 「<장소>으로...」 방향 선택
 * - 3단계: 말풍선 추가 확장 → iseohyun/transit · geo 기반 추천 경로 목록 선택 후 저장 · 취소
 * - 기본으로 일정 아랫쪽에 노출하고, 아래 공간이 부족하면 자동으로 위쪽(.isAbove)으로 뒤집는다.
 */
export function TransportPopover({ anchorEl, entry, prevEndpoint, nextEndpoint, initialDir, onSave, onPreviewMove, onClose }: Props) {
  const popRef = useRef<HTMLDivElement | null>(null);
  const reqIdRef = useRef(0);

  const [mode, setMode] = useState<TransitMode | null>(null);
  const [dir, setDir] = useState<'from' | 'to' | null>(initialDir ?? null);
  const [loading, setLoading] = useState(false);
  const [options, setOptions] = useState<TransitRecommendation[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [pos, setPos] = useState<{ left: number; top: number; width: number; tailX: number; above: boolean }>({
    left: 12,
    top: 12,
    width: 320,
    tailX: 40,
    above: false,
  });

  const placeLabel = (entry.place?.trim() || entry.name.trim() || '일정');
  const currentEndpoint: RouteEndpoint = { name: placeLabel, lat: entry.lat, lng: entry.lng, time: entry.time };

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

  const reposition = useCallback(() => {
    const pop = popRef.current;
    if (!pop || !anchorEl.isConnected) return;
    const rect = anchorEl.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 10;
    const popW = Math.min(384, Math.max(268, vw - margin * 2));
    const popH = pop.offsetHeight || 72;
    const spaceBelow = vh - rect.bottom - margin;
    const spaceAbove = rect.top - margin;
    const needH = Math.max(popH + 10, 220);
    const above = spaceBelow < needH && spaceAbove > spaceBelow;

    let left = rect.left + Math.min(48, rect.width * 0.2);
    left = Math.max(margin, Math.min(left, vw - popW - margin));
    let top = above ? rect.top - popH - 10 : rect.bottom + 10;
    top = Math.max(margin, Math.min(top, vh - popH - margin));

    const anchorCenter = rect.left + Math.min(rect.width * 0.35, 110);
    const tailX = Math.max(22, Math.min(popW - 22, anchorCenter - left));
    setPos({ left, top, width: popW, tailX, above });
  }, [anchorEl]);

  useLayoutEffect(() => {
    reposition();
    const pop = popRef.current;
    const ro = pop && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(reposition) : null;
    if (pop && ro) ro.observe(pop);
    window.addEventListener('resize', reposition);
    window.addEventListener('scroll', reposition, true);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', reposition);
      window.removeEventListener('scroll', reposition, true);
    };
  }, [reposition, mode, dir, loading, options.length]);

  // 바깥 클릭 · Esc로 닫기
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') onClose();
    };
    const onPointerDown = (ev: PointerEvent) => {
      const target = ev.target as Node | null;
      if (!target) return;
      if (popRef.current?.contains(target)) return;
      if (anchorEl.contains(target)) return;
      onClose();
    };
    window.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, [anchorEl, onClose]);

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
        const list = await recommendTransitRoutes({ mode: nextMode, from, to });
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

  const popStyle: CSSProperties = {
    left: `${pos.left}px`,
    top: `${pos.top}px`,
    width: `${pos.width}px`,
    ['--tail-x' as string]: `${pos.tailX}px`,
  };

  return createPortal(
    <div
      ref={popRef}
      className={`${styles.pop} ${pos.above ? styles.isAbove : ''}`}
      style={popStyle}
      role="dialog"
      aria-label={`${placeLabel} 교통편 선택`}
    >
      {/* 1단계: 교통수단 4개 선형 아이콘 */}
      <div className={styles.head}>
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
        <button type="button" className={styles.closeBtn} onClick={onClose} title="닫기" aria-label="교통편 말풍선 닫기">
          <svg className="ico ico-14" aria-hidden="true">
            <use href="/icons.svg#i-x" />
          </svg>
        </button>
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

      {/* 3단계: 추천 경로 검색 결과 · 저장 / 취소 (확장 애니메이션) */}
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
    </div>,
    document.body,
  );
}
