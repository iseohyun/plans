import { useState, type FormEvent } from 'react';
import { BottomSheet } from './BottomSheet';
import { Icon } from './Icon';
import { openInMap } from '../services/mapApp';
import { MEAL_LABEL, entryPhoneOf, type EntryDetails, type MealKind, type PlanAlternative, type PlanEntry } from '../types/plan';
import page from './Page.module.css';
import s from './EntryDetailSheet.module.css';

interface Props {
  /** Plan A(현재 일정) 또는 Plan B/C/D 후보지 */
  entry: PlanEntry;
  /** undefined면 Plan A(현재 일정), 숫자(0=Plan B, 1=Plan C…)면 해당 후보지 */
  altIndex?: number;
  /** 배지 라벨 (예: 'Plan A', 'Plan B') */
  badgeLabel?: string;
  overseas?: boolean;
  readOnly?: boolean;
  onClose: () => void;
  /** 상세 정보 저장 (Plan A 또는 Plan B/C/D) */
  onSaveDetails?: (details: EntryDetails, patch?: { place?: string; address?: string; memo?: string }) => Promise<void> | void;
  /** Plan B/C/D일 때: 이 후보를 Plan A(대표 일정)로 확정(교체) */
  onPromoteToMain?: () => Promise<void> | void;
  /** Plan B/C/D일 때: 후보 삭제 */
  onDeleteAlt?: () => Promise<void> | void;
  /** Plan B/C/D일 때: 시나리오 목록으로 돌아가기 */
  onBackToScenarios?: () => void;
}

const KNOWN_KEYS = new Set([
  'menuName', '메뉴명',
  'menuDesc', '메뉴설명',
  'visitDate', '방문일',
  'meal', '끼니',
  'recommended', '추천여부',
  'shopName', '상호',
  'address', '주소',
  'hours', '운영시간',
  'closedDays', '휴무일',
  'phone', '전화번호', 'tel',
]);

function strOf(d: EntryDetails | undefined, ...keys: string[]): string {
  if (!d) return '';
  for (const k of keys) {
    const v = d[k];
    if (typeof v === 'string' && v.trim()) return v.trim();
    if (typeof v === 'number') return String(v);
  }
  return '';
}

function recOf(d: EntryDetails | undefined): string {
  if (!d) return '';
  const v = d.recommended ?? d['추천여부'];
  if (v === true) return '추천';
  if (v === false) return '보통';
  if (typeof v === 'string' && v.trim()) return v.trim();
  return '';
}

function mealText(raw: string): string {
  if (!raw) return '';
  return (MEAL_LABEL as Record<string, string>)[raw] ?? raw;
}

function formatExtraValue(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'boolean') return v ? '예' : '아니오';
  if (typeof v === 'string' || typeof v === 'number') return String(v);
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
}

export function EntryDetailSheet({
  entry,
  altIndex,
  badgeLabel,
  overseas = false,
  readOnly = false,
  onClose,
  onSaveDetails,
  onPromoteToMain,
  onDeleteAlt,
  onBackToScenarios,
}: Props) {
  const alt: PlanAlternative | undefined = altIndex !== undefined ? entry.alternatives?.[altIndex] : undefined;
  const targetName = alt ? alt.name : entry.name;
  const targetPlace = alt ? alt.place : entry.place;
  const targetAddress = alt ? alt.address : entry.address;
  const targetLat = alt ? alt.lat : entry.lat;
  const targetLng = alt ? alt.lng : entry.lng;
  const targetMemo = alt ? alt.memo : entry.memo;
  const details = alt ? alt.details : entry.details;

  const shopName = strOf(details, 'shopName', '상호') || targetPlace || '';
  const menuName = strOf(details, 'menuName', '메뉴명');
  const menuDesc = strOf(details, 'menuDesc', '메뉴설명');
  const visitDate = strOf(details, 'visitDate', '방문일') || entry.date;
  const meal = mealText(strOf(details, 'meal', '끼니') || (entry.meal ?? ''));
  const recommended = recOf(details);
  const address = strOf(details, 'address', '주소') || targetAddress || '';
  const hours = strOf(details, 'hours', '운영시간');
  const closedDays = strOf(details, 'closedDays', '휴무일');
  const phone = entryPhoneOf(details) || '';

  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [fShop, setFShop] = useState(shopName);
  const [fMenu, setFMenu] = useState(menuName);
  const [fMenuDesc, setFMenuDesc] = useState(menuDesc);
  const [fVisitDate, setFVisitDate] = useState(visitDate);
  const [fMeal, setFMeal] = useState<string>(strOf(details, 'meal', '끼니') || (entry.meal ?? ''));
  const [fRec, setFRec] = useState<string>(recommended);
  const [fAddress, setFAddress] = useState(address);
  const [fHours, setFHours] = useState(hours);
  const [fClosed, setFClosed] = useState(closedDays);
  const [fPhone, setFPhone] = useState(phone);
  const [fMemo, setFMemo] = useState(targetMemo ?? '');

  const extraPairs: Array<[string, string]> = [];
  if (details) {
    for (const [k, v] of Object.entries(details)) {
      if (KNOWN_KEYS.has(k)) continue;
      const txt = formatExtraValue(v);
      if (txt) extraPairs.push([k, txt]);
    }
  }

  const rows: Array<{ label: string; value: string; isPhone?: boolean; isRec?: boolean }> = [
    ...(recommended ? [{ label: '추천여부', value: recommended, isRec: true }] : []),
    ...(shopName ? [{ label: '상호', value: shopName }] : []),
    ...(menuName ? [{ label: '메뉴명', value: menuName }] : []),
    ...(menuDesc ? [{ label: '메뉴설명', value: menuDesc }] : []),
    ...(visitDate ? [{ label: '방문일', value: visitDate }] : []),
    ...(meal ? [{ label: '끼니', value: meal }] : []),
    ...(address ? [{ label: '주소', value: address }] : []),
    ...(hours ? [{ label: '운영시간', value: hours }] : []),
    ...(closedDays ? [{ label: '휴무일', value: closedDays }] : []),
    ...(phone ? [{ label: '전화번호', value: phone, isPhone: true }] : []),
    ...(targetMemo ? [{ label: '메모', value: targetMemo }] : []),
    ...extraPairs.map(([label, value]) => ({ label, value })),
  ];

  const hasMap = (typeof targetLat === 'number' && typeof targetLng === 'number') || !!address;

  const submitEdit = async (ev: FormEvent) => {
    ev.preventDefault();
    if (!onSaveDetails || busy) return;
    setBusy(true);
    try {
      const next: EntryDetails = {};
      if (details) {
        for (const [k, v] of Object.entries(details)) {
          if (!KNOWN_KEYS.has(k)) next[k] = v;
        }
      }
      if (fShop.trim()) next.shopName = fShop.trim();
      if (fMenu.trim()) next.menuName = fMenu.trim();
      if (fMenuDesc.trim()) next.menuDesc = fMenuDesc.trim();
      if (fVisitDate.trim()) next.visitDate = fVisitDate.trim();
      if (fMeal.trim()) next.meal = fMeal.trim();
      if (fRec.trim()) next.recommended = fRec.trim() === '추천' ? true : fRec.trim();
      if (fAddress.trim()) next.address = fAddress.trim();
      if (fHours.trim()) next.hours = fHours.trim();
      if (fClosed.trim()) next.closedDays = fClosed.trim();
      if (fPhone.trim()) next.phone = fPhone.trim();
      await onSaveDetails(next, {
        place: fShop.trim() || undefined,
        address: fAddress.trim() || undefined,
        memo: fMemo.trim() || undefined,
      });
      setEditing(false);
    } finally {
      setBusy(false);
    }
  };

  const titleId = `entry-detail-${entry.id}-${altIndex ?? 'main'}`;

  return (
    <BottomSheet
      labelledBy={titleId}
      resetKey={titleId}
      startFull
      onClose={onClose}
      head={
        <div className={s.head}>
          <div className={s.headTitleWrap}>
            {onBackToScenarios && (
              <button type="button" className="cg-icon-btn" title="시나리오 목록으로" aria-label="시나리오 목록으로" onClick={onBackToScenarios}>
                <Icon name="back" />
              </button>
            )}
            {badgeLabel && <span className={s.badge}>{badgeLabel}</span>}
            <h3 id={titleId} className={s.title}>{targetName}</h3>
          </div>
          <div className={s.headActions}>
            {hasMap && (
              <button
                type="button"
                className="cg-icon-btn"
                title="지도 앱으로 열기"
                aria-label="지도 앱으로 열기"
                onClick={() => openInMap({ name: shopName || targetName, lat: targetLat, lng: targetLng, address, overseas })}
              >
                <Icon name="pin" />
              </button>
            )}
            {phone && (
              <a className="cg-icon-btn" href={`tel:${phone.replace(/[^0-9+*#]/g, '')}`} title={`전화 걸기 (${phone})`} aria-label={`전화 걸기 ${phone}`}>
                <Icon name="phone" />
              </a>
            )}
            {!readOnly && onSaveDetails && (
              <button
                type="button"
                className={`cg-icon-btn ${editing ? s.editOn : ''}`}
                title={editing ? '편집 닫기' : '상세 정보 편집'}
                aria-label="상세 정보 편집"
                aria-pressed={editing}
                onClick={() => setEditing((v) => !v)}
              >
                <Icon name="edit" />
              </button>
            )}
            <button type="button" className="cg-icon-btn" title="닫기" aria-label="닫기" onClick={onClose}>
              <Icon name="x" />
            </button>
          </div>
        </div>
      }
    >
      {editing ? (
        <form className={s.form} onSubmit={submitEdit}>
          <div className={s.grid}>
            <label className={s.field}>
              <span>상호</span>
              <input value={fShop} onChange={(e) => setFShop(e.target.value)} placeholder="식당 · 장소 상호" />
            </label>
            <label className={s.field}>
              <span>추천여부</span>
              <input value={fRec} onChange={(e) => setFRec(e.target.value)} placeholder="예: 추천 / 필수" />
            </label>
            <label className={s.field}>
              <span>메뉴명</span>
              <input value={fMenu} onChange={(e) => setFMenu(e.target.value)} placeholder="대표 메뉴" />
            </label>
            <label className={s.field}>
              <span>끼니</span>
              <select value={fMeal} onChange={(e) => setFMeal(e.target.value)}>
                <option value="">선택 안 함</option>
                {(['breakfast', 'lunch', 'dinner', 'snack'] as MealKind[]).map((m) => (
                  <option key={m} value={m}>{MEAL_LABEL[m]}</option>
                ))}
              </select>
            </label>
            <label className={`${s.field} ${s.full}`}>
              <span>메뉴설명</span>
              <textarea rows={2} value={fMenuDesc} onChange={(e) => setFMenuDesc(e.target.value)} placeholder="메뉴 특징 · 가격 등" />
            </label>
            <label className={s.field}>
              <span>방문일</span>
              <input value={fVisitDate} onChange={(e) => setFVisitDate(e.target.value)} placeholder="YYYY-MM-DD" />
            </label>
            <label className={s.field}>
              <span>전화번호</span>
              <input value={fPhone} onChange={(e) => setFPhone(e.target.value)} placeholder="051-000-0000" />
            </label>
            <label className={s.field}>
              <span>운영시간</span>
              <input value={fHours} onChange={(e) => setFHours(e.target.value)} placeholder="11:00 ~ 21:00" />
            </label>
            <label className={s.field}>
              <span>휴무일</span>
              <input value={fClosed} onChange={(e) => setFClosed(e.target.value)} placeholder="매주 월요일" />
            </label>
            <label className={`${s.field} ${s.full}`}>
              <span>주소</span>
              <input value={fAddress} onChange={(e) => setFAddress(e.target.value)} placeholder="도로명 또는 지번 주소" />
            </label>
            <label className={`${s.field} ${s.full}`}>
              <span>메모</span>
              <textarea rows={2} value={fMemo} onChange={(e) => setFMemo(e.target.value)} placeholder="기타 참고 메모" />
            </label>
          </div>
          <div className={s.footRow}>
            <button type="submit" className={page.btnPrimary} disabled={busy}>{busy ? '저장 중…' : '저장'}</button>
            <button type="button" className={page.btn} onClick={() => setEditing(false)}>취소</button>
          </div>
        </form>
      ) : (
        <div className={s.body}>
          {rows.length === 0 ? (
            <p className={page.muted}>등록된 상세 정보가 없습니다.{!readOnly && ' 오른쪽 위 연필 아이콘으로 입력할 수 있습니다.'}</p>
          ) : (
            <dl className={s.kv}>
              {rows.map((row) => (
                <div key={row.label} className={s.kvRow}>
                  <dt>{row.label}</dt>
                  <dd>
                    {row.isPhone ? (
                      <a href={`tel:${row.value.replace(/[^0-9+*#]/g, '')}`} className={s.phoneLink}>{row.value}</a>
                    ) : row.isRec ? (
                      <span className={s.recBadge}>{row.value}</span>
                    ) : (
                      row.value
                    )}
                  </dd>
                </div>
              ))}
            </dl>
          )}
          {alt && !readOnly && (onPromoteToMain || onDeleteAlt) && (
            <div className={s.footRow}>
              {onPromoteToMain && (
                <button
                  type="button"
                  className={page.btnPrimary}
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    try { await onPromoteToMain(); } finally { setBusy(false); }
                  }}
                >
                  이 후보로 확정 (Plan A와 교체)
                </button>
              )}
              {onDeleteAlt && (
                <button
                  type="button"
                  className={s.dangerBtn}
                  disabled={busy}
                  onClick={async () => {
                    if (!confirm(`「${targetName}」 후보를 삭제할까요?`)) return;
                    setBusy(true);
                    try { await onDeleteAlt(); } finally { setBusy(false); }
                  }}
                >
                  삭제
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </BottomSheet>
  );
}
