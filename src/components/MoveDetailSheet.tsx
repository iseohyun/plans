import { useState } from 'react';
import type { Move, TransitAccessMode, TransitDeparture } from '../types/plan';
import {
  applyDepartureToMove,
  applyVehicleLabelToMove,
  buildMoveSteps,
  formatDurationHHMM,
  recalcMoveWithAccess,
} from '../services/transitRecommend';
import { openInMap } from '../services/mapApp';
import { BottomSheet } from './BottomSheet';
import { TransitDetailBlock } from './TransitDetailBlock';
import page from './Page.module.css';
import stayStyles from './StayView.module.css';

interface EndpointRef {
  name?: string;
  lat?: number;
  lng?: number;
}

interface Props {
  from: string;
  to: string;
  fromPoint?: EndpointRef;
  toPoint?: EndpointRef;
  move: Move;
  overseas?: boolean;
  onFocusMap?: () => void;
  onUpdateMove?: (next: Move) => void;
  onEditMemo?: () => void;
  onDeleteMove?: () => void;
  onClose: () => void;
}

/**
 * 타임라인의 이동 줄 클릭 시 열리는 교통편 상세 서랍(BottomSheet).
 * 표준 헤더: 왼쪽 `{start} - {end} hh:mm`, 양쪽 정렬로 오른쪽에 `{지도정렬 아이콘}` `{닫기 아이콘}`(테두리 없는 원형).
 * 본문: 구간별 이동 목록(교통수단 · 도착지 · 시간 <---> 지도 앱 아이콘) + 접이식(연계 전환 · 시간표 · 차편).
 */
export function MoveDetailSheet({
  from,
  to,
  fromPoint,
  toPoint,
  move,
  overseas = false,
  onFocusMap,
  onUpdateMove,
  onEditMemo,
  onDeleteMove,
  onClose,
}: Props) {
  const [extraOpen, setExtraOpen] = useState(false);
  const hhmm = formatDurationHHMM(move.min);
  const steps = buildMoveSteps(
    fromPoint ?? { name: from },
    toPoint ?? { name: to },
    move,
  );

  const handleSelectAccess = onUpdateMove
    ? (role: 'access' | 'egress', mode: TransitAccessMode) => {
        setExtraOpen(true);
        onUpdateMove(recalcMoveWithAccess(move, role, mode));
      }
    : undefined;

  const handleSelectDeparture = onUpdateMove
    ? (dep: TransitDeparture) => {
        setExtraOpen(true);
        onUpdateMove(applyDepartureToMove(move, dep));
      }
    : undefined;

  const handleChangeVehicleLabel = onUpdateMove
    ? (label: string) => {
        onUpdateMove(applyVehicleLabelToMove(move, label));
      }
    : undefined;

  return (
    <BottomSheet
      labelledBy="move-detail-sheet"
      onClose={onClose}
      resetKey={`${from}>${to}:${move.by ?? ''}`}
      startFull
      head={
        <div className={stayStyles.head}>
          <h3 id="move-detail-sheet" className={stayStyles.moveTitle}>
            <span className={stayStyles.moveRoute}>
              {from || '앞'} - {to || '다음'}
            </span>
            {hhmm && <span className={stayStyles.moveDur}>{hhmm}</span>}
          </h3>
          <div className={stayStyles.headActions}>
            {onFocusMap && (
              <button
                type="button"
                className={stayStyles.iconBtn}
                onClick={onFocusMap}
                title="이 이동을 중심으로 지도 정렬"
                aria-label="이 이동을 중심으로 지도 정렬"
              >
                <svg className="ico" aria-hidden="true">
                  <use href="/icons.svg#i-map" />
                </svg>
              </button>
            )}
            <button
              type="button"
              className={stayStyles.iconBtn}
              onClick={onClose}
              title="닫기"
              aria-label="교통편 상세 닫기"
            >
              <svg className="ico" aria-hidden="true">
                <use href="/icons.svg#i-x" />
              </svg>
            </button>
          </div>
        </div>
      }
    >
      <div className={stayStyles.moveBody}>
        <div className={stayStyles.stepHead} aria-hidden="true">
          <span>교통수단</span>
          <span>도착지</span>
          <span>시간</span>
          <span />
        </div>
        <ul className={stayStyles.stepList} aria-label="구간별 이동 상세">
          {steps.map((st, idx) => (
            <li key={`${st.kind}-${idx}-${st.destName}`} className={stayStyles.stepRow}>
              <span className={stayStyles.stepMode}>
                <i className={stayStyles.stepDot} style={{ background: st.color || '#64748b' }} aria-hidden="true" />
                <span>{st.transport}</span>
              </span>
              <span className={stayStyles.stepDest}>{st.destName}</span>
              <span className={stayStyles.stepTime}>{st.timeText}</span>
              <button
                type="button"
                className={stayStyles.stepMapBtn}
                title={`${st.destName} 지도 앱에서 열기`}
                aria-label={`${st.destName} 지도 앱에서 열기`}
                onClick={() =>
                  openInMap({
                    name: st.destName,
                    lat: st.destLat ?? toPoint?.lat,
                    lng: st.destLng ?? toPoint?.lng,
                    overseas,
                  })
                }
              >
                <svg className="ico ico-14" aria-hidden="true">
                  <use href="/icons.svg#i-pin" />
                </svg>
              </button>
            </li>
          ))}
        </ul>

        {move.info ? (
          <details
            className={stayStyles.extraDetails}
            open={extraOpen}
            onToggle={(e) => setExtraOpen((e.currentTarget as HTMLDetailsElement).open)}
          >
            <summary>연계 전환 · 시간표 · 차편</summary>
            <div className={stayStyles.extraBody}>
              <TransitDetailBlock
                info={move.info}
                overseas={overseas}
                onSelectAccess={handleSelectAccess}
                onSelectDeparture={handleSelectDeparture}
                onChangeVehicleLabel={handleChangeVehicleLabel}
              />
            </div>
          </details>
        ) : move.detail ? (
          <p className={stayStyles.moveDetailNote}>{move.detail}</p>
        ) : null}

        <div
          className={stayStyles.moveFooter}
          style={{ gridTemplateColumns: onEditMemo && onDeleteMove ? '1.3fr 0.8fr 0.8fr' : onEditMemo ? '1fr 1fr' : '1fr' }}
        >
          {onEditMemo && (
            <button type="button" className={page.btnPrimary} onClick={onEditMemo}>
              교통편 다시 고르기
            </button>
          )}
          {onDeleteMove && (
            <button
              type="button"
              className={page.btnDanger}
              onClick={() => {
                if (!confirm('이 이동 교통편을 삭제할까요?')) return;
                onDeleteMove();
              }}
            >
              삭제
            </button>
          )}
          <button type="button" className={page.btn} onClick={onClose}>
            닫기
          </button>
        </div>
      </div>
    </BottomSheet>
  );
}
