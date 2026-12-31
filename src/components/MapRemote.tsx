import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { MAP_ROAD_LEVELS, usePatchSettings, useSettings } from '../services/settings';
import { isLegendShown } from './SettingsParts';
import { LockButton } from './MapLockParts';

/** 후보(Plan B)를 지도에서 견주는 동안의 단추 */
export interface MapReview {
  /** 이름표에 짧은 설명을 덧붙였는지 */
  notes: boolean;
  onToggleNotes: () => void;
}

interface Props {
  locked: boolean;
  onToggleLock: () => void;
  /** 크게보기 (없으면 버튼 숨김) */
  fullscreen?: boolean;
  onToggleFullscreen?: () => void;
  /** 초기화: 이동 · 확대 · 재생을 처음으로 되돌림 */
  onReset: (e: MouseEvent<HTMLButtonElement>) => void;
  /** 후보를 견주는 중이면: 초기화 자리가 「전체 일정으로 돌아오기」가 되고 「?」가 생긴다 */
  review?: MapReview;
  /** 내 위치 표시 · 이동 토글 (초기화 바로 아래 배치, 표준 map-remote-my-location) */
  located?: boolean;
  locating?: boolean;
  onToggleLocate?: () => void;
  /** 레이어 즉시 전환 (행정구역도 ↔ 거리 지도). 주지 않으면 숨김 */
  layerMode?: 'region' | 'street';
  onToggleLayer?: () => void;
  /** 도로 표시 단계 팝오버 표시 여부 (행정구역 지도에서 사용) */
  showRoadSetting?: boolean;
  /** 범례 켜기/끄기 팝오버 표시 여부 */
  showLegendSetting?: boolean;
}

/**
 * WebApp Common GUI 표준 지도 리모컨 (map-display-standard · map-remote-my-location · map-titlebar-play-hud-and-mode-mover):
 * 현재 지도 잠금(i-lock/i-unlock) → 크게보기(i-maximize/i-minimize) → 구분선
 * → 초기화(i-reset) → 내 위치(i-locate) → 레이어 표시(i-layers, 즉시 전환) → 설정(i-gear: 도로 0/1/2 원형 버튼 · 범례).
 * 확대 · 축소 버튼과 재생 버튼은 리모컨에 두지 않는다(재생은 지도 타이틀바 맨 오른쪽 `|` 뒤에 배치).
 */
export function MapRemote({
  locked,
  onToggleLock,
  fullscreen,
  onToggleFullscreen,
  onReset,
  review,
  located = false,
  locating = false,
  onToggleLocate,
  layerMode,
  onToggleLayer,
  showRoadSetting = true,
  showLegendSetting = true,
}: Props) {
  const settings = useSettings();
  const patchSettings = usePatchSettings();
  const [popOpen, setPopOpen] = useState(false);
  const popRef = useRef<HTMLDivElement | null>(null);
  const gearRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!popOpen) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node | null;
      if (popRef.current?.contains(t) || gearRef.current?.contains(t)) return;
      setPopOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPopOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [popOpen]);

  const hasPop = showRoadSetting || showLegendSetting;
  const legendOn = isLegendShown(settings.mapShowLegend);
  const isStreet = layerMode === 'street';

  return (
    <>
      <div className="cg-map-controls" role="toolbar" aria-label="지도 조작">
        <LockButton locked={locked} onToggle={onToggleLock} />
        {onToggleFullscreen && (
          <button
            type="button"
            className="cg-map-ctl"
            onClick={onToggleFullscreen}
            title={fullscreen ? '원래 크기로' : '크게보기'}
            aria-label={fullscreen ? '지도 원래 크기로' : '지도 크게보기'}
            aria-pressed={!!fullscreen}
          >
            <svg className="ico" aria-hidden="true">
              <use href={`/icons.svg#${fullscreen ? 'i-minimize' : 'i-maximize'}`} />
            </svg>
          </button>
        )}
        <hr className="cg-map-ctl-sep" />
        <button
          type="button"
          className="cg-map-ctl"
          title={review ? '전체 일정으로 돌아오기' : '초기화'}
          aria-label={review ? '전체 일정으로 돌아오기' : '지도 초기화'}
          onClick={onReset}
        >
          <svg className="ico" aria-hidden="true"><use href={`/icons.svg#${review ? 'i-undo' : 'i-reset'}`} /></svg>
        </button>
        {review && (
          <button
            type="button"
            className={`cg-map-ctl ${review.notes ? 'is-on' : ''}`}
            onClick={review.onToggleNotes}
            aria-pressed={review.notes}
            title={review.notes ? '후보 설명 숨기기' : '후보 설명 보기'}
            aria-label={review.notes ? '후보 설명 숨기기' : '후보 설명 보기'}
          >
            <b aria-hidden="true" style={{ fontSize: '1.1rem', lineHeight: 1 }}>?</b>
          </button>
        )}
        {onToggleLocate && (
          <button
            type="button"
            className={`cg-map-ctl ${located ? 'is-on' : ''}`}
            disabled={locating}
            onClick={onToggleLocate}
            aria-pressed={located}
            title={locating ? '내 위치 확인 중…' : located ? '내 위치 끄기' : '내 위치 보기'}
            aria-label={locating ? '내 위치 확인 중' : located ? '내 위치 끄기' : '내 위치 보기'}
          >
            <svg className="ico" aria-hidden="true"><use href="/icons.svg#i-locate" /></svg>
          </button>
        )}
        {onToggleLayer && (
          <button
            type="button"
            className={`cg-map-ctl ${isStreet ? 'is-on' : ''}`}
            onClick={onToggleLayer}
            aria-pressed={isStreet}
            title={isStreet ? '행정구역도로 전환' : '거리 지도로 전환'}
            aria-label={isStreet ? '행정구역도로 전환' : '거리 지도로 전환'}
          >
            <svg className="ico" aria-hidden="true"><use href="/icons.svg#i-layers" /></svg>
          </button>
        )}
        {hasPop && (
          <button
            ref={gearRef}
            type="button"
            className={`cg-map-ctl ${popOpen ? 'is-on' : ''}`}
            onClick={() => setPopOpen((v) => !v)}
            aria-expanded={popOpen}
            title="지도 설정"
            aria-label="지도 설정"
          >
            <svg className="ico" aria-hidden="true"><use href="/icons.svg#i-gear" /></svg>
          </button>
        )}
      </div>
      {hasPop && (
        <div ref={popRef} className="cg-map-pop" hidden={!popOpen} role="dialog" aria-label="지도 설정">
          {showRoadSetting && (
            <div className="cg-map-pop-group">
              <span className="cg-map-pop-title">도로 표시</span>
              <div className="cg-map-pop-seg" role="group" aria-label="도로 표시 단계">
                {MAP_ROAD_LEVELS.map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    className="cg-map-pop-circle"
                    aria-pressed={settings.mapRoadLevel === o.id}
                    title={o.title}
                    aria-label={o.title}
                    onClick={() => patchSettings({ mapRoadLevel: o.id })}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
            </div>
          )}
          {showLegendSetting && (
            <label className="cg-map-pop-chk">
              <input
                type="checkbox"
                checked={legendOn}
                onChange={(e) => patchSettings({ mapShowLegend: e.target.checked ? 'true' : 'false' })}
              />
              <span>범례 표시</span>
            </label>
          )}
        </div>
      )}
    </>
  );
}
