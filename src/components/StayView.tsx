import { useEffect, useState } from 'react';
import { nightsOf, type Stay } from '../types/plan';
import { platformUrl, safeUrl } from '../constants/platforms';
import { openInMap } from '../services/mapApp';
import { BottomSheet } from './BottomSheet';
import { AssetImg } from './AssetImg';
import { dayLabel } from './planFocus';
import styles from './StayView.module.css';

/**
 * 숙박 예약 읽기(편집 모드가 아닐 때 숙박 줄을 누르면): 화면 아래에서 올라오는 서랍.
 * 상호는 줄여 쓰지 않고 다 보인다. 먼저 플랫폼 · 전화번호 · 예약자 · 예약번호(비어 있어도 칸은 보인다),
 * 서랍을 끌어 올리면 나머지(사용자 결정, 2026-12-10).
 * 플랫폼을 누르면 예약 화면 주소 → 없으면 예약 화면 캡처 → 없으면 그 플랫폼. 전화번호를 누르면 전화 걸기.
 */
export function StayView({ stay, onClose, onEdit, overseas }: { stay: Stay; onClose: () => void; /** 연필: 숙박 상자로 고치기 */ onEdit?: () => void; /** 해외 숙소면 지도 앱을 구글 지도로 연다 */ overseas?: boolean }) {
  const [showPin, setShowPin] = useState(false);
  const [showCapture, setShowCapture] = useState(false);
  const s = stay;

  useEffect(() => {
    setShowPin(false);
    setShowCapture(false);
  }, [s.id]);

  const range = (a?: string, b?: string) => (a || b ? `${a ?? ''} ~ ${b ?? ''}` : '');
  const price =
    s.price != null ? `${s.price.toLocaleString()} ${s.currency ?? ''}${s.vatIncluded ? ' (VAT 포함)' : ''}`.trim() : '';
  const payment = s.payment === 'prepaid' ? '선결제' : s.payment === 'onsite' ? '현장결제' : '';

  // 예약 화면 주소는 http · https만 링크로(javascript: 등은 버림)
  const goUrl = safeUrl(s.bookingUrl) || (!s.capture ? platformUrl(s.site) : null);
  const siteLabel = s.site || (goUrl || s.capture ? '예약 화면' : '');
  const platform = !siteLabel ? '' : goUrl || s.capture ? (
    goUrl ? (
      <a className={styles.platform} href={goUrl} target="_blank" rel="noopener noreferrer">{siteLabel}</a>
    ) : (
      <button type="button" className={styles.platform} onClick={() => setShowCapture((v) => !v)} aria-expanded={showCapture}>
        {siteLabel}
      </button>
    )
  ) : s.site;
  const tel = s.phone?.replace(/[^\d+]/g, '');

  const main: [string, React.ReactNode][] = [
    ['플랫폼', platform],
    ['전화번호', s.phone && (tel ? <a className={styles.tel} href={`tel:${tel}`}>{s.phone}</a> : s.phone)],
    ['예약자', [s.guestName, s.guestNameEn].filter(Boolean).join(' · ')],
    ['예약번호', s.bookingNo],
  ];
  const detail: [string, React.ReactNode][] = [
    [
      'PIN',
      s.pin && (
        <span className={styles.pin}>
          <span>{showPin ? s.pin : '••••'}</span>
          <button type="button" className={styles.link} onClick={() => setShowPin((v) => !v)}>
            {showPin ? '가리기' : '보기'}
          </button>
        </span>
      ),
    ],
    ['체크인', `${dayLabel(s.checkIn)}${s.checkInFrom || s.checkInTo ? ` ${range(s.checkInFrom, s.checkInTo)}` : ''}`],
    ['체크아웃', `${dayLabel(s.checkOut)}${s.checkOutBy ? ` ${s.checkOutBy}까지` : ''}`],
    ['박 수', `${nightsOf(s)}박`],
    ['주소', s.address && (
      <button type="button" className={styles.link} onClick={() => openInMap({ name: s.name, address: s.address, overseas })}
        title="지도 앱으로 열기">
        {s.address}
      </button>
    )],
    ['영문 주소', s.addressEn],
    ['가격', price],
    ['결제', payment],
    ['이메일', s.email],
    ['객실', s.room],
    ['조식', s.breakfast ? '포함' : ''],
    ['취소 · 환불', s.cancelPolicy],
  ];
  const row = ([k, v]: [string, React.ReactNode]) => (
    <div key={k} className={styles.kvRow}>
      <dt>{k}</dt>
      <dd>{v || null}</dd>
    </div>
  );

  return (
    <BottomSheet
      labelledBy={`stay-${s.id}`}
      onClose={onClose}
      resetKey={s.id}
      head={
        <div className={styles.head}>
          <h3 id={`stay-${s.id}`} className={styles.name}>{s.name}</h3>
          <button type="button" className={styles.iconBtn} title="지도 앱으로 열기" aria-label="숙소를 지도 앱으로 열기"
            onClick={() => openInMap({ name: s.name, address: s.address || s.name, overseas })}>
            <svg className="ico" aria-hidden="true"><use href="/icons.svg#i-pin" /></svg>
          </button>
          {onEdit && (
            <button type="button" className={styles.iconBtn} onClick={onEdit} title="고치기" aria-label="고치기">
              <svg className="ico" aria-hidden="true"><use href="/icons.svg#i-edit" /></svg>
            </button>
          )}
          <button type="button" className={styles.iconBtn} onClick={onClose} title="닫기" aria-label="숙박 서랍 닫기">
            <svg className="ico" aria-hidden="true"><use href="/icons.svg#i-x" /></svg>
          </button>
        </div>
      }
      detail={<dl className={styles.kv}>{detail.filter(([, v]) => v).map(row)}</dl>}
    >
      {/* 먼저 볼 네 칸은 비어 있어도 자리를 둔다 */}
      <dl className={styles.kv}>{main.map(row)}</dl>
      {showCapture && s.capture && <AssetImg className={styles.capture} src={s.capture} alt="예약 화면 캡처" />}
    </BottomSheet>
  );
}
