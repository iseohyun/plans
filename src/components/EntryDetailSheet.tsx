import { REFUSED, refusedOn } from '../services/ratings';
import { useState, type FormEvent } from 'react';
import type { Reach } from '../services/reach';
import type { CheckItem } from '../services/feasibility';
import { CheckSection } from './CheckParts';
import { BottomSheet } from './BottomSheet';
import { Icon } from './Icon';
import { EntryForm, detailsFromDraft, draftFrom, type Draft } from './EntryForm';
import type { GeoResult } from '../services/geocode';
import type { PlaceTarget } from './PlaceSheet';
import { MEAL_LABEL, entryPhoneOf, isPosterLink, parkingOf, type EntryDetails, type EntryLink, type PlanAlternative, type PlanEntry, type Traveler } from '../types/plan';
import { safeUrl } from '../constants/platforms';
import { useSettings } from '../services/settings';
import { findCategory } from '../services/categories';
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
  /** 해외 여행 플랜 종류('jp' | 'world' | null) */
  abroad?: 'jp' | 'world' | null;
  /** 나뉜 구간 안의 일정인지 */
  split?: boolean;
  /** 일행과 이 일정을 하는 사람 · 성격(갈라진 일정만) */
  travelers?: Traveler[];
  whoText?: string;
  /** 나와 다른 데서 오는 사람들의 이동 */
  others?: { key: string; label: string; value: string; onOpen?: () => void; onRemove?: () => void }[];
  readOnly?: boolean;
  /** true이면 서랍을 열자마자 편집 모드로 시작 */
  initialEdit?: boolean;
  /** 현재 위치에서 이 후보까지의 안내(알 때만). 후보 상세의 첫 줄 */
  reach?: Reach;
  /** 이 일정(후보)이 소화되는지 살핀 결과 */
  checks?: CheckItem[];
  onClose: () => void;
  /** 지도 아이콘: 행선지 지도 · 주차장 서랍 */
  onMap: (target: Omit<PlaceTarget, 'id'>) => void;
  /** Plan A 전체 일정 저장 (EntryForm 통합 편집) */
  onSaveEntry?: (draft: Draft, details?: EntryDetails) => Promise<void> | void;
  /** Plan A 일정 삭제 (확인은 EntryForm 내부에서 수행) */
  onDeleteEntry?: () => Promise<void> | void;
  /** Plan A: 참여 취소 · 다시 참여 */
  onToggleCancelled?: () => Promise<void> | void;
  /** Plan A: 분류에서 「숙박」을 고르면 숙박 상자로 */
  onPickStay?: (draft: Draft) => void;
  /** 숙박 상자에서 돌아왔을 때 적던 값 */
  initialDraft?: Draft;
  /** Plan A: 헤더의 ↑ 교통편('to') · ↓ 교통편('from') 버튼 클릭 시 */
  onQuickTransit?: (dir: 'to' | 'from') => void;
  /** 위쪽 / 아래쪽에 이미 교통편이 등록되어 있으면 해당 방향 버튼을 숨긴다 */
  hasUpperTransit?: boolean;
  hasLowerTransit?: boolean;
  /** 상세 정보 저장 (Plan B/C/D 후보지 등) */
  onSaveDetails?: (details: EntryDetails, patch?: { place?: string; address?: string; memo?: string; category?: string; links?: EntryLink[] }) => Promise<void> | void;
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
  'rating', '평점', 'ratingRefused', 'check',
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
  abroad = null,
  split = false,
  travelers,
  whoText,
  others = [],
  readOnly = false,
  initialEdit = false,
  reach,
  checks,
  onClose,
  onMap,
  onSaveEntry,
  onDeleteEntry,
  onToggleCancelled,
  onPickStay,
  initialDraft,
  onQuickTransit,
  hasUpperTransit = false,
  hasLowerTransit = false,
  onSaveDetails,
  onPromoteToMain,
  onDeleteAlt,
  onBackToScenarios,
}: Props) {
  const { categories } = useSettings();
  const alt: PlanAlternative | undefined = altIndex !== undefined ? entry.alternatives?.[altIndex] : undefined;
  const targetName = alt ? alt.name : entry.name;
  const targetPlace = alt ? alt.place : entry.place;
  const targetAddress = alt ? alt.address : entry.address;
  const targetLat = alt ? alt.lat : entry.lat;
  const targetLng = alt ? alt.lng : entry.lng;
  const targetMemo = alt ? alt.memo : entry.memo;
  const details = alt ? alt.details : entry.details;
  const currentCat = findCategory(categories, alt ? (strOf(details, 'category', '카테고리') || entry.category) : entry.category);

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
  const parking = parkingOf(details?.parking);
  const rating = strOf(details, 'rating', '평점');
  const refused = refusedOn([{ details }]);

  const [editing, setEditing] = useState(initialEdit && !readOnly);
  const [busy, setBusy] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>(() => initialDraft ?? draftFrom(entry));
  const [fCategory, setFCategory] = useState<string>(currentCat?.id ?? '');
  const [fAddress, setFAddress] = useState(address);
  const [fHours, setFHours] = useState(hours);
  const [fClosed, setFClosed] = useState(closedDays);
  const [fPhone, setFPhone] = useState(phone);
  const [fMemo, setFMemo] = useState(targetMemo ?? '');
  const [brokenPosters, setBrokenPosters] = useState<Set<string>>(() => new Set());

  const validLinks = (!alt ? entry.links ?? [] : [])
    .map((l) => {
      const u = safeUrl(l.url);
      return u ? { ...l, url: u } : null;
    })
    .filter((x): x is EntryLink => !!x);
  const posterLinks = validLinks.filter((l) => isPosterLink(l) && !brokenPosters.has(l.url));
  const normalLinks = validLinks.filter((l) => !isPosterLink(l) || brokenPosters.has(l.url));

  const extraPairs: Array<[string, string]> = [];
  if (details) {
    for (const [k, v] of Object.entries(details)) {
      if (KNOWN_KEYS.has(k) || (k === 'parking' && parking)) continue;
      const txt = formatExtraValue(v);
      if (txt) extraPairs.push([k, txt]);
    }
  }

  const whenText = !alt
    ? `${entry.date}${entry.time ? ` ${entry.time}${entry.end ? ` ~ ${entry.end}` : ''}` : ''}`
    : visitDate;

  type KvRow = { label: string; value: string; isPhone?: boolean; isRec?: boolean; colorDot?: string };

  // 1차 노출(최초 i 클릭): 전화번호 · 운영시간 · 휴무일 (이후 URL 링크 · 메모가 바로 이어짐)
  const primaryTopRows: KvRow[] = [
    ...(!alt && whoText ? [{ label: '누구', value: whoText }] : []),
    ...(alt && reach ? [{ label: '가는 길', value: reach.long }] : []),
    ...(phone ? [{ label: '전화번호', value: phone, isPhone: true }] : []),
    ...(hours ? [{ label: '운영시간', value: hours }] : []),
    ...(closedDays ? [{ label: '휴무일', value: closedDays }] : []),
    ...(rating ? [{ label: '평점', value: rating }] : []),
    ...(refused && !rating.includes(REFUSED) ? [{ label: `${REFUSED} 평점`, value: `AI 수집이 거부됨 (${refused})` }] : []),
    ...(parking?.onsite ? [{ label: '주차', value: ['주차공간 있음', parking.note].filter(Boolean).join(' · ') }] : []),
  ];

  // 2차 노출(위로 스크롤 또는 잡아 올리면 출력): 일시 · 분류 · 주소 · 레거시 상세 JSON
  const detailRows: KvRow[] = [
    ...(whenText ? [{ label: !alt ? '일시' : '방문일', value: whenText }] : []),
    ...(currentCat ? [{ label: '분류', value: currentCat.name, colorDot: currentCat.color }] : []),
    ...(address ? [{ label: '주소', value: address }] : []),
    ...(recommended ? [{ label: '추천여부', value: recommended, isRec: true }] : []),
    ...(menuName ? [{ label: '메뉴명', value: menuName }] : []),
    ...(menuDesc ? [{ label: '메뉴설명', value: menuDesc }] : []),
    ...(meal && alt ? [{ label: '끼니', value: meal }] : []),
    ...extraPairs.map(([label, value]) => ({ label, value })),
  ];

  const hasPrimary = primaryTopRows.length > 0 || validLinks.length > 0 || !!targetMemo;
  const hasMap = (typeof targetLat === 'number' && typeof targetLng === 'number') || !!address;

  const handleChooseResult = (r: GeoResult) => {
    setDraft((d) => ({
      ...d,
      place: d.place || r.label.split(',')[0].trim(),
      point: { lat: r.lat, lng: r.lng },
      countryCode: r.countryCode,
      country: r.country,
      adminNames: r.adminNames,
      region: undefined,
    }));
  };

  const submitMainEdit = async (draftOverride?: Draft) => {
    if (!onSaveEntry || busy) return;
    const cur = draftOverride ?? draft;
    setEditError(null);
    if (!cur.date) return setEditError('날짜를 골라 주세요.');
    if (!cur.name.trim()) return setEditError('제목을 적어 주세요.');
    if (cur.end && !cur.time) return setEditError('끝 시각을 넣으려면 시작 시각도 적어 주세요.');
    setBusy(true);
    try {
      const nextDetails = detailsFromDraft(cur, entry.details);
      await onSaveEntry(cur, nextDetails);
      onClose();
    } catch (err) {
      setEditError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const submitAltEdit = async (ev: FormEvent) => {
    ev.preventDefault();
    if (!onSaveDetails || busy) return;
    setBusy(true);
    try {
      const next: EntryDetails = { ...(details ?? {}) };
      delete next.phone;
      delete next['전화번호'];
      delete next.tel;
      delete next.hours;
      delete next['운영시간'];
      delete next.closedDays;
      delete next['휴무일'];
      delete next.address;
      delete next['주소'];
      if (fPhone.trim()) next.phone = fPhone.trim();
      if (fHours.trim()) next.hours = fHours.trim();
      if (fClosed.trim()) next.closedDays = fClosed.trim();
      if (fAddress.trim()) next.address = fAddress.trim();
      await onSaveDetails(next, {
        address: fAddress.trim() || undefined,
        memo: fMemo.trim() || undefined,
        category: fCategory || undefined,
      });
      setEditing(false);
    } finally {
      setBusy(false);
    }
  };

  const renderKv = (list: KvRow[]) => (
    <dl className={s.kv}>
      {list.map((row) => (
        <div key={row.label} className={s.kvRow}>
          <dt>{row.label}</dt>
          <dd>
            {row.isPhone ? (
              <a href={`tel:${row.value.replace(/[^0-9+*#]/g, '')}`} className={s.phoneLink}>{row.value}</a>
            ) : row.isRec ? (
              <span className={s.recBadge}>{row.value}</span>
            ) : row.colorDot ? (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <span style={{ width: 9, height: 9, borderRadius: '999px', backgroundColor: row.colorDot, display: 'inline-block' }} aria-hidden="true" />
                {row.value}
              </span>
            ) : (
              row.value
            )}
          </dd>
        </div>
      ))}
    </dl>
  );

  const titleId = `entry-detail-${entry.id}-${altIndex ?? 'main'}`;
  const isMainEdit = editing && !alt && !!onSaveEntry;
  const canEdit = !readOnly && (!alt ? !!onSaveEntry : !!onSaveDetails);

  return (
    <BottomSheet
      labelledBy={titleId}
      resetKey={`${titleId}-${editing ? 'edit' : 'view'}`}
      startFull={editing}
      onClose={onClose}
      detail={
        !editing && detailRows.length > 0 ? (
          <div className={s.moreDetail}>
            <span className={s.moreDetailTitle}>자세한 정보</span>
            {renderKv(detailRows)}
          </div>
        ) : undefined
      }
      head={
        isMainEdit ? null : (
          <div className={s.head}>
            <div className={s.headTitleWrap}>
              {onBackToScenarios && (
                <button type="button" className="cg-icon-btn" title="시나리오 목록으로" aria-label="시나리오 목록으로" onClick={onBackToScenarios}>
                  <Icon name="back" />
                </button>
              )}
              {badgeLabel && <span className={s.badge}>{badgeLabel}</span>}
              <h3 id={titleId} className={s.title}>{!alt && entry.cancelled ? <del>{targetName}</del> : targetName}</h3>
            </div>
            <div className={s.headActions}>
              {!alt && !readOnly && !entry.transport && onQuickTransit && (
                <>
                  {!hasUpperTransit && (
                    <button
                      type="button"
                      className={s.transitBtn}
                      title="이 일정 위(앞 일정에서 오는 교통편)"
                      aria-label="위 교통편 입력"
                      onClick={() => onQuickTransit('to')}
                    >
                      <svg className="ico ico-14" aria-hidden="true"><use href="/icons.svg#i-up" /></svg>교통편
                    </button>
                  )}
                  {!hasLowerTransit && (
                    <button
                      type="button"
                      className={s.transitBtn}
                      title="이 일정 아래(다음으로 가는 교통편)"
                      aria-label="아래 교통편 입력"
                      onClick={() => onQuickTransit('from')}
                    >
                      <svg className="ico ico-14" aria-hidden="true"><use href="/icons.svg#i-down" /></svg>교통편
                    </button>
                  )}
                </>
              )}
              {hasMap && (
                <button
                  type="button"
                  className="cg-icon-btn"
                  title="지도 · 주차장"
                  aria-label="지도와 주차장 보기"
                  onClick={() => onMap({ name: shopName || targetName, lat: targetLat, lng: targetLng, address, overseas, parking })}
                >
                  <Icon name="pin" />
                </button>
              )}
              {phone && (
                <a className="cg-icon-btn" href={`tel:${phone.replace(/[^0-9+*#]/g, '')}`} title={`전화 걸기 (${phone})`} aria-label={`전화 걸기 ${phone}`}>
                  <Icon name="phone" />
                </a>
              )}
              {canEdit && (
                <button
                  type="button"
                  className={`cg-icon-btn ${editing ? s.editOn : ''}`}
                  title={editing ? '편집 닫기' : '일정 편집'}
                  aria-label="일정 편집"
                  aria-pressed={editing}
                  onClick={() => {
                    if (!editing && !alt) setDraft(draftFrom(entry));
                    setEditing((v) => !v);
                  }}
                >
                  <Icon name="edit" />
                </button>
              )}
              <button type="button" className="cg-icon-btn" title="닫기" aria-label="닫기" onClick={onClose}>
                <Icon name="x" />
              </button>
            </div>
          </div>
        )
      }
    >
      {isMainEdit ? (
        <EntryForm
          embedded
          titleId={titleId}
          draft={draft}
          onChange={setDraft}
          onChooseResult={handleChooseResult}
          editing
          busy={busy}
          error={editError}
          onSubmit={(override) => void submitMainEdit(override)}
          onClose={onClose}
          onPickStay={onPickStay}
          onRemove={
            onDeleteEntry
              ? async () => {
                  setBusy(true);
                  try {
                    await onDeleteEntry();
                    onClose();
                  } finally {
                    setBusy(false);
                  }
                }
              : undefined
          }
          onToggleCancelled={
            onToggleCancelled
              ? async () => {
                  setBusy(true);
                  try {
                    await onToggleCancelled();
                  } finally {
                    setBusy(false);
                  }
                }
              : undefined
          }
          cancelled={entry.cancelled}
          sourced={!!entry.src}
          abroad={abroad}
          split={split}
          travelers={travelers}
        />
      ) : editing ? (
        <form className={s.form} onSubmit={submitAltEdit}>
          <div className={s.grid}>
            <label className={`${s.field} ${s.full}`}>
              <span>주소</span>
              <input value={fAddress} onChange={(e) => setFAddress(e.target.value)} placeholder="도로명 또는 지번 주소" />
            </label>
            <label className={s.field}>
              <span>분류</span>
              <select value={fCategory} onChange={(e) => setFCategory(e.target.value)}>
                <option value="">분류 없음</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </label>
            <label className={s.field}>
              <span>전화번호</span>
              <input type="tel" value={fPhone} onChange={(e) => setFPhone(e.target.value)} placeholder="051-000-0000" />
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
              <span>메모</span>
              <textarea
                rows={3}
                value={fMemo}
                onChange={(e) => setFMemo(e.target.value)}
                placeholder="추천 여부, 대표 메뉴, 메뉴 설명, 입장권 등 자유롭게 적어 주세요"
              />
            </label>
          </div>
          <div className={s.footRow}>
            <button type="submit" className={page.btnPrimary} disabled={busy}>{busy ? '저장 중…' : '적용'}</button>
            <button type="button" className={page.btn} onClick={() => setEditing(false)}>취소</button>
          </div>
        </form>
      ) : (
        <div className={s.body}>
          {!alt && others.length > 0 && (
            <ul className={s.others} aria-label="다른 일행이 오는 교통편">
              {others.map((o) => (
                <li key={o.key}>
                  <button type="button" disabled={!o.onOpen} onClick={o.onOpen}><strong>{o.label}</strong><span>{o.value}</span></button>
                  {o.onRemove && <button type="button" className="cg-icon-btn" title="이 교통편 지우기" aria-label={`${o.label} 교통편 지우기`} onClick={o.onRemove}><Icon name="x" /></button>}
                </li>
              ))}
            </ul>
          )}
          <CheckSection items={checks ?? []} details={details} />
          {!hasPrimary ? (
            <p className={page.muted}>
              {detailRows.length > 0
                ? '등록된 전화번호 · 운영시간 · URL · 메모가 없습니다. 위로 올리면 더 자세한 정보를 볼 수 있습니다.'
                : `등록된 정보가 없습니다.${!readOnly ? ' 오른쪽 위 연필 아이콘으로 입력할 수 있습니다.' : ''}`}
            </p>
          ) : (
            <>
              {/* 1. 전화번호 · 2. 운영시간 · 3. 휴무일 */}
              {primaryTopRows.length > 0 && renderKv(primaryTopRows)}

              {/* 4. URL 링크 · 포스터 이미지 */}
              {posterLinks.length > 0 && (
                <div className={s.posterGrid}>
                  {posterLinks.map((lk, idx) => (
                    <a
                      key={`${lk.url}-${idx}`}
                      href={lk.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={s.posterCard}
                      title={lk.label || lk.url}
                    >
                      <img
                        src={lk.url}
                        alt={lk.label || `${targetName} 포스터`}
                        referrerPolicy="no-referrer"
                        onError={() =>
                          setBrokenPosters((prev) => {
                            const next = new Set(prev);
                            next.add(lk.url);
                            return next;
                          })
                        }
                      />
                      {lk.label && <span className={s.posterCaption}>{lk.label}</span>}
                    </a>
                  ))}
                </div>
              )}
              {normalLinks.length > 0 && (
                <div className={s.linkSection}>
                  <span className={s.linkSectionTitle}>URL</span>
                  <ul className={s.linkList}>
                    {normalLinks.map((lk, idx) => (
                      <li key={`${lk.url}-${idx}`}>
                        <a href={lk.url} target="_blank" rel="noopener noreferrer" className={s.extLink}>
                          <Icon name="link" size={14} />
                          <span>{lk.label || lk.url}</span>
                        </a>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* 5. 메모 */}
              {targetMemo && renderKv([{ label: '메모', value: targetMemo }])}
            </>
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
