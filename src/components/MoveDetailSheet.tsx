import { useState } from 'react';
import type { Move, MoveFare, TransitAccessMode, TransitDeparture } from '../types/plan';
import {
  applyDepartureToMove,
  applyVehicleLabelToMove,
  buildMoveSteps,
  formatDurationHHMM,
  recalcMoveWithAccess,
} from '../services/transitRecommend';
import { ADOPTED, adoptSaved, removeSaved, savedMoves, setShown, updateSaved } from '../services/moveOptions';
import { openInMap } from '../services/mapApp';
import { BottomSheet } from './BottomSheet';
import { MoveFareBox } from './MoveFareBox';
import { MoveSummary } from './MoveSummary';
import { SavedMoveList } from './SavedMoveList';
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
  /** 채택한 이동(다른 후보는 others에) */
  move: Move;
  overseas?: boolean;
  /** 출발 날짜(요금 확인 주소에 쓴다) */
  date?: string;
  onFocusMap?: () => void;
  /** 저장된 이동(채택 + 후보)을 고치는 방법 */
  onUpdateMove?: (change: (cur: Move) => Move) => void;
  onEditMemo?: () => void;
  /** Plan B … Z로 교통편 더 넣기 */
  onAddOption?: () => void;
  /** 비용을 적을 화폐 */
  currency?: 'KRW' | 'JPY';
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
  move: saved,
  overseas = false,
  date,
  onFocusMap,
  onUpdateMove,
  onEditMemo,
  onAddOption,
  currency = 'KRW',
  onDeleteMove,
  onClose,
}: Props) {
  const [extraOpen, setExtraOpen] = useState(false);
  const [viewing, setViewing] = useState(ADOPTED);
  const list = savedMoves(saved);
  const current = list.find((m) => m.id === viewing) ?? list[0];
  const move = current.move;
  const update = (next: Move) => onUpdateMove?.((cur) => updateSaved(cur, current.id, next));
  const hhmm = formatDurationHHMM(move.min);
  const steps = buildMoveSteps(
    fromPoint ?? { name: from },
    toPoint ?? { name: to },
    move,
  );

  const handleSelectAccess = onUpdateMove
    ? (role: 'access' | 'egress', mode: TransitAccessMode) => {
        setExtraOpen(true);
        update(recalcMoveWithAccess(move, role, mode));
      }
    : undefined;

  const handleSelectDeparture = onUpdateMove
    ? (dep: TransitDeparture) => {
        setExtraOpen(true);
        update(applyDepartureToMove(move, dep));
      }
    : undefined;

  const handleChangeVehicleLabel = onUpdateMove
    ? (label: string) => {
        update(applyVehicleLabelToMove(move, label));
      }
    : undefined;

  const handleFare = onUpdateMove && move.info
    ? (fare: MoveFare) => update({ ...move, info: { ...move.info!, fare } })
    : undefined;

  return (
    <BottomSheet
      labelledBy="move-detail-sheet"
      onClose={onClose}
      resetKey={`${from}>${to}`}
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
            {onFocusMap && current.adopted && (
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
        {(list.length > 1 || onAddOption) && (
          <SavedMoveList
            moves={list}
            viewing={current.id}
            onView={setViewing}
            onAdd={onAddOption}
            onAdopt={onUpdateMove && ((id) => { onUpdateMove((cur) => adoptSaved(cur, id)); setViewing(ADOPTED); })}
            onShow={onUpdateMove && ((id, shown) => onUpdateMove((cur) => setShown(cur, id, shown)))}
            onRemove={onUpdateMove && ((id) => {
              if (confirm('이 후보를 지울까요?')) onUpdateMove((cur) => removeSaved(cur, id) ?? cur);
            })}
          />
        )}
        <MoveSummary key={current.id} move={move} currency={currency} onChange={onUpdateMove && update} />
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

        {move.info && <MoveFareBox key={`${current.id}:${move.by ?? ''}`} info={move.info} date={date} onChange={handleFare} />}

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
              다른 이동 찾기
            </button>
          )}
          {onDeleteMove && (
            <button
              type="button"
              className={page.btnDanger}
              onClick={() => {
                if (!confirm(list.length > 1 ? 'Plan A를 삭제할까요? Plan B가 Plan A가 됩니다.' : '이 이동 교통편을 삭제할까요?')) return;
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
