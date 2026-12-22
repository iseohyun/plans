import { BottomSheet } from './BottomSheet';
import { TRANSPORT_LABEL, type PlanEntry } from '../types/plan';
import { Icon } from './Icon';
import { AssetImg } from './AssetImg';
import { dayLabel } from './planFocus';
import styles from './StayView.module.css';

/**
 * 교통편 읽기(편집 모드가 아닐 때 교통편 줄을 누르면): 아래에서 올라오는 서랍.
 * 먼저 출발 · 도착 · 좌석 · 승차권 번호 · 이용자, 서랍을 끌어 올리면 그 아래에 예매처 · 결제 · 영수증 사진 등.
 */
export function TransportView({ entry, onClose, onEdit, onMemo }: {
  entry: PlanEntry;
  onClose: () => void;
  /** 연필: 교통편 상자로 고치기 */
  onEdit?: () => void;
  /** ↑ · ↓ 메모: 이 교통편 위 · 아래의 이동 메모 쓰기(사용자 결정, 2026-12-11) */
  onMemo?: (where: 'above' | 'below') => void;
}) {
  const t = entry.transport!;
  const L = TRANSPORT_LABEL[t.kind];

  const when = (date: string, time?: string) => `${dayLabel(date)}${time ? ` ${time}` : ''}`;
  const seats = (t.seats ?? []).map((s, i) => {
    const where = [s.car && `${s.car}호차`, s.seat].filter(Boolean).join(' ');
    return i === 0 ? where : `${s.from || '?'}부터 ${where}`;
  });
  const paidAt = t.paidAt ? `${dayLabel(t.paidAt.slice(0, 10))} ${t.paidAt.slice(11, 16)}` : '';

  const main: [string, React.ReactNode][] = [
    ['출발', [when(entry.date, entry.time), t.from].filter(Boolean).join(' · ')],
    ['경유', t.via?.length ? t.via.map((v) => (typeof v === 'string' ? v : `${v.place}${v.time ? ` ${v.time}` : ''}`)).join('\n') : ''],
    ['도착', t.arriveDate || t.arriveTime || t.to ? [t.arriveDate ? when(t.arriveDate, t.arriveTime) : t.arriveTime, t.to].filter(Boolean).join(' · ') : ''],
    ['좌석', seats.length ? seats.join('\n') : ''],
    [L.ticket, t.ticketNo],
    ['이용자', t.passengers],
    ['좌석 등급', t.seatClass],
  ];
  const detail: [string, React.ReactNode][] = [
    [L.terminal || '터미널', t.terminal],
    ['예매처', t.site],
    ['결제 금액', t.price != null ? `${t.price.toLocaleString()} ${t.currency ?? ''}`.trim() : ''],
    ['결제 수단', (t.payments ?? []).map((p) => `${p.method}${p.amount != null ? ` ${p.amount.toLocaleString()}` : ''}`).join('\n')],
    ['결제 일시', paidAt],
    ['메모', t.memo],
  ];
  const list = (rows: [string, React.ReactNode][]) =>
    rows.filter(([, v]) => v).map(([k, v]) => (
      <div key={k} className={styles.kvRow}>
        <dt>{k}</dt>
        <dd>{v}</dd>
      </div>
    ));

  const detailRows = list(detail);
  return (
    <BottomSheet
      labelledBy={`tr-${entry.id}`}
      onClose={onClose}
      resetKey={entry.id}
      head={
        <div className={styles.head}>
          <span className={styles.kindIcon} title={L.name}><Icon name={L.icon} /></span>
          <h3 id={`tr-${entry.id}`} className={styles.name}>{entry.name}</h3>
          {onEdit && (
            <button type="button" className={styles.iconBtn} onClick={onEdit} title="고치기" aria-label="고치기">
              <svg className="ico" aria-hidden="true"><use href="/icons.svg#i-edit" /></svg>
            </button>
          )}
          <button type="button" className={styles.iconBtn} onClick={onClose} title="닫기" aria-label="교통편 서랍 닫기">
            <Icon name="x" />
          </button>
        </div>
      }
      detail={detailRows.length || t.receipt ? (
        <>
          <dl className={styles.kv}>{detailRows}</dl>
          {t.receipt && <AssetImg className={styles.receipt} src={t.receipt} alt="영수증" />}
        </>
      ) : undefined}
    >
      <dl className={styles.kv}>{list(main)}</dl>
      {onMemo && (
        <div className={styles.memoRow}>
          <button type="button" className={styles.memoBtn} onClick={() => onMemo('above')} aria-label="위 메모">↑ 메모</button>
          <button type="button" className={styles.memoBtn} onClick={() => onMemo('below')} aria-label="아래 메모">↓ 메모</button>
        </div>
      )}
    </BottomSheet>
  );
}
