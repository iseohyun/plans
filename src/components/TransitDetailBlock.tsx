import type {
  TransitAccessLeg,
  TransitAccessMode,
  TransitDeparture,
  TransitInfo,
  TransitStopInfo,
} from '../types/plan';
import { ACCESS_MODE_LABELS, formatMinutes, selectedAccessOption } from '../services/transitRecommend';
import { openInMap } from '../services/mapApp';
import styles from './TransitDetailBlock.module.css';

interface Props {
  info: TransitInfo;
  compact?: boolean;
  overseas?: boolean;
  onSelectAccess?: (role: 'access' | 'egress', mode: TransitAccessMode) => void;
  onSelectDeparture?: (dep: TransitDeparture) => void;
  onChangeVehicleLabel?: (label: string) => void;
}

/**
 * 승차 · 하차 정류장 위치(지도 앱 열기), 출발지↔터미널/역 연계 이동(지하철·시내버스·택시·도보 전환),
 * 이용 수단 · 등급 · 요금, 경로 표시 수단/차편 입력, 배차 간격,
 * 기준 시각 이후 다음 출발 시각 및 전체 시간표를 표시하는 공통 상세 카드.
 */
export function TransitDetailBlock({
  info,
  compact = false,
  overseas = false,
  onSelectAccess,
  onSelectDeparture,
  onChangeVehicleLabel,
}: Props) {
  const renderStop = (roleLabel: string, st?: TransitStopInfo) => {
    if (!st?.name) return null;
    const hasPt = typeof st.lat === 'number' && typeof st.lng === 'number';
    const meta = [st.region, st.accessNote].filter(Boolean).join(' · ');
    return (
      <div className={styles.stopRow}>
        <span className={styles.stopBadge}>{roleLabel}</span>
        <div className={styles.stopMain}>
          <strong>{st.name}</strong>
          {meta && <span>{meta}</span>}
        </div>
        {hasPt && (
          <button
            type="button"
            className={styles.pinBtn}
            title={`${st.name} 지도 앱에서 열기`}
            onClick={() => openInMap({ name: st.name, lat: st.lat, lng: st.lng, overseas })}
          >
            <svg className="ico ico-14" aria-hidden="true">
              <use href="/icons.svg#i-pin" />
            </svg>
            <span>지도</span>
          </button>
        )}
      </div>
    );
  };

  const renderAccessLeg = (leg?: TransitAccessLeg) => {
    if (!leg?.options?.length) return null;
    const cur = selectedAccessOption(leg);
    const title = leg.role === 'access' ? '승차지 연계' : '도착지 연계';
    return (
      <div className={styles.accessBox} data-access-role={leg.role}>
        <div className={styles.accessHead}>
          <span className={styles.accessTag}>{title}</span>
          <span className={styles.accessRoute}>
            {leg.fromName} → {leg.toName} ({leg.distanceKm.toFixed(1)}km)
          </span>
        </div>
        <div className={styles.accessChips} role="radiogroup" aria-label={`${title} 수단 선택`}>
          {leg.options.map((opt) => {
            const on = opt.mode === leg.selectedMode;
            const modeLabel = ACCESS_MODE_LABELS[opt.mode];
            return (
              <button
                key={opt.mode}
                type="button"
                role="radio"
                aria-checked={on}
                className={`${styles.accessChip} ${on ? styles.accessChipOn : ''}`}
                disabled={!onSelectAccess}
                onClick={() => onSelectAccess?.(leg.role, opt.mode)}
              >
                <span className={styles.accessDot} style={{ background: opt.lineColor || 'var(--accent)' }} />
                <span>
                  {modeLabel}
                  {opt.recommended ? '(추천)' : ''} · {formatMinutes(opt.min)}
                  {opt.fare ? ` · ${opt.fare.toLocaleString()}원` : ''}
                </span>
              </button>
            );
          })}
        </div>
        {cur && (
          <p className={styles.accessNote}>
            <strong>{cur.label}</strong>
            {cur.note ? ` · ${cur.note}` : ''}
            {cur.headwayText ? ` · ${cur.headwayText}` : ''}
          </p>
        )}
      </div>
    );
  };

  const gradesStr = info.grades?.length ? ` (${info.grades.join(' · ')})` : '';
  // 일본 철도 편은 걷기 · 열차를 한 경로로 차례대로 보인다(걷기를 따로 떼면 갈아타는 것처럼 보인다)
  const isRail = !!info.railLegs?.length;
  const renderWalk = (leg?: TransitAccessLeg) => {
    const opt = leg && selectedAccessOption(leg);
    if (!leg || !opt) return null;
    return (
      <li className={styles.railRow} data-access-role={leg.role}>
        <i className={`${styles.railDot} ${styles.railDotWalk}`} aria-hidden="true" />
        <span className={styles.railTime}>{opt.min}분</span>
        <span className={styles.railMain}>
          <strong>걷기 · {leg.distanceKm.toFixed(1)}km</strong>
          <span>{leg.fromName} → {leg.toName}</span>
        </span>
      </li>
    );
  };
  const nextList = info.nextDepartures ?? [];
  const allDeps = info.departures ?? [];
  const selDep = info.selectedDeparture;
  const isSameDep = (a: TransitDeparture, b?: TransitDeparture) =>
    !!b && a.dep === b.dep && (a.label ?? '') === (b.label ?? '');

  return (
    <div className={styles.card}>
      {!isRail && renderAccessLeg(info.accessFrom)}

      {!isRail && (info.board || info.alight) && (
        <div className={styles.stops}>
          {renderStop('승차', info.board)}
          {renderStop('하차', info.alight)}
        </div>
      )}

      {!isRail && renderAccessLeg(info.accessTo)}

      <dl className={styles.kv}>
        {(info.serviceKind || info.lineName) && (
          <>
            <dt>이용 수단</dt>
            <dd>
              {info.serviceKind}
              {info.lineName ? ` · ${info.lineName}` : ''}
              {gradesStr}
            </dd>
          </>
        )}
        {info.headwayText ? (
          <>
            <dt>배차 · 횟수</dt>
            <dd>
              <strong>{info.headwayText}</strong>
              {info.serviceHours && (
                <>
                  <br />
                  <span className={styles.sub}>{info.serviceHours}</span>
                </>
              )}
            </dd>
          </>
        ) : info.serviceHours ? (
          <>
            <dt>운행 시간</dt>
            <dd>{info.serviceHours}</dd>
          </>
        ) : null}
        {(info.durationText || info.fareText) && (
          <>
            <dt>소요 · 요금</dt>
            <dd>{[info.durationText, info.fareText].filter(Boolean).join(' · ')}</dd>
          </>
        )}
      </dl>

      {!!info.railLegs?.length && (
        <ol className={styles.railList} aria-label="가는 차례">
          {renderWalk(info.accessFrom)}
          {info.railLegs.map((l, i) => (
            <li key={`${l.dep}-${i}`} className={styles.railRow}>
              <i className={styles.railDot} style={{ background: l.color || 'var(--accent)' }} aria-hidden="true" />
              <span className={styles.railTime}>
                {l.dep}
                <br />
                {l.arr}
              </span>
              <span className={styles.railMain}>
                <strong>
                  {l.name}
                  {l.headsign ? ` · ${l.headsign}행` : ''}
                </strong>
                <span>
                  {l.fromName}
                  {l.fromLocal && <span lang="ja">({l.fromLocal})</span>} → {l.toName}
                  {l.toLocal && <span lang="ja">({l.toLocal})</span>}
                </span>
              </span>
              <button
                type="button"
                className={styles.pinBtn}
                title={`타는 역 ${l.fromName} 지도 앱에서 열기`}
                onClick={() => openInMap({ name: l.fromName, lat: l.fromLat, lng: l.fromLng, overseas })}
              >
                <svg className="ico ico-14" aria-hidden="true">
                  <use href="/icons.svg#i-pin" />
                </svg>
                <span>지도</span>
              </button>
            </li>
          ))}
          {renderWalk(info.accessTo)}
        </ol>
      )}

      {/* 열차별 구간이 있으면 이름은 열차마다 정해져 있어 고치지 않는다 */}
      {onChangeVehicleLabel && !info.railLegs?.length && (
        <label className={styles.vehicleRow}>
          <span>경로 표시 수단</span>
          <input
            type="text"
            className={styles.vehicleInput}
            value={info.vehicleLabel ?? ''}
            maxLength={32}
            placeholder="버스 번호 · KTX 차편 · 항공편"
            onChange={(e) => onChangeVehicleLabel(e.target.value)}
          />
        </label>
      )}

      {nextList.length > 0 && (
        <div className={styles.nextBlock}>
          <div className={styles.nextHead}>
            {info.refTime ? `${info.refTime} 기준 ` : ''}
            {info.nextDay ? '익일 첫차' : '다음 출발'}
            {info.isReverseRef ? ' (왕복 참고)' : ''}
            {onSelectDeparture ? ' · 눌러서 차편 지정' : ''}
          </div>
          <div className={styles.depChips}>
            {nextList.map((d, i) => {
              const active = isSameDep(d, selDep);
              return (
                <button
                  key={`${d.dep}-${i}`}
                  type="button"
                  className={`${styles.depChip} ${active ? styles.depChipOn : ''}`}
                  aria-pressed={active}
                  disabled={!onSelectDeparture}
                  onClick={() => onSelectDeparture?.(d)}
                >
                  <strong>
                    {d.dep}
                    {d.arr ? ` → ${d.arr}` : ''}
                  </strong>
                  <span>{[d.label, d.fare ? `${d.fare.toLocaleString()}원` : '', d.note].filter(Boolean).join(' · ')}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {allDeps.length > 0 && (
        <details className={styles.ttDetails} open={!compact && allDeps.length <= 12}>
          <summary>
            전체 시간표 보기 ({allDeps.length}편{info.isReverseRef ? ' · 왕복 참고' : ''})
          </summary>
          <ul className={styles.ttList}>
            {allDeps.map((d, i) => {
              const active = isSameDep(d, selDep);
              return (
                <li key={`${d.dep}-${i}`} className={active ? styles.ttItemOn : undefined}>
                  <button
                    type="button"
                    className={styles.ttRowBtn}
                    disabled={!onSelectDeparture}
                    onClick={() => onSelectDeparture?.(d)}
                  >
                    <span className={styles.ttTime}>
                      {d.dep}
                      {d.arr ? ` → ${d.arr}` : ''}
                    </span>
                    <span className={styles.ttMeta}>
                      {[d.label, d.fare ? `${d.fare.toLocaleString()}원` : '', d.note].filter(Boolean).join(' · ')}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </details>
      )}

      {info.guidance && <p className={styles.guidance}>{info.guidance}</p>}

      {(info.lookupUrl || info.routeUrl || info.sourceUrl) && (
        <div className={styles.extLinks}>
          {info.lookupUrl && (
            <a className={styles.extLink} href={info.lookupUrl} target="_blank" rel="noopener noreferrer">
              {info.lookupLabel || '실시간 시간표 · 예매 확인'} ↗
            </a>
          )}
          {info.routeUrl && info.routeUrl !== info.lookupUrl && (
            <a className={styles.extLink} href={info.routeUrl} target="_blank" rel="noopener noreferrer">
              지도 길찾기 ↗
            </a>
          )}
          {info.sourceUrl && (
            <a className={styles.extLink} href={info.sourceUrl} target="_blank" rel="noopener noreferrer">
              {info.sourceLabel || '자료 출처'} ↗
            </a>
          )}
        </div>
      )}
    </div>
  );
}
