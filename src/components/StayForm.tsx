import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { shrinkImage } from '../services/image';
import { safeUrl } from '../constants/platforms';
import { Icon } from './Icon';
import { CURRENCIES, nightsOf, parkingOf, type ParkingInfo, type Plan, type Stay, type StayInput, type StayPayment, type StayVisit, type Traveler } from '../types/plan';
import { WhoPicker } from './WhoPicker';
import { onByosFavoritesSynced } from '../services/byosSettings';
import { collectStayPresets, loadFavoriteStays, matchesStayQuery, toggleFavoriteStay } from '../services/stayHistory';
import { openKoreanAddressSearch, searchGlobalAddress, type GlobalAddressResult, type KoreanAddressPick } from '../services/addressSearch';
import { GEOCODER_CREDIT } from '../services/geocode';
import { checkInAt, isHomeName, stayTodo, withVisits } from '../services/stayOrder';
import { isStayCategory } from '../services/categories';
import { useSettings } from '../services/settings';
import { dayLabel } from './planFocus';
import page from './Page.module.css';
import { AssetImg } from './AssetImg';
import styles from './PlanPage.module.css';
import s from './StayForm.module.css';

/** 입력 중인 숙박. 숫자 · 선택 값도 입력 칸 그대로 글로 둔다 */
export interface StayDraft {
  name: string;
  address: string;
  addressEn: string;
  checkIn: string;
  checkInFrom: string;
  checkInTo: string;
  checkOut: string;
  checkOutBy: string;
  price: string;
  currency: string;
  vatIncluded: boolean;
  payment: StayPayment | '';
  site: string;
  bookingUrl: string;
  capture: string;
  bookingNo: string;
  pin: string;
  guestName: string;
  guestNameEn: string;
  email: string;
  phone: string;
  room: string;
  breakfast: boolean;
  cancelPolicy: string;
  memo: string;
  parking?: ParkingInfo;
  rating?: string;
  /** 숙소 좌표. 주소를 그대로 둔 동안만 저장한다 */
  point?: { lat: number; lng: number; address: string };
  /** 들르는 때를 따로 정했으면. 없으면 체크인(귀가)할 때 한 번 */
  visits?: StayVisit[];
  /** 묵는 사람(없으면 모두) */
  who?: string[];
}

/** 날짜 사이 줄의 「+ 숙박」에서 열 때: 그 밤의 체크인 · 체크아웃 날짜를 채워 둔다 */
export function emptyStay(checkIn: string, checkOut: string): StayDraft {
  return {
    name: '', address: '', addressEn: '',
    checkIn, checkInFrom: '15:00', checkInTo: '', checkOut, checkOutBy: '11:00',
    price: '', currency: CURRENCIES[0], vatIncluded: false, payment: '',
    site: '', bookingUrl: '', capture: '', bookingNo: '', pin: '', guestName: '', guestNameEn: '', email: '', phone: '',
    room: '', breakfast: false, cancelPolicy: '', memo: '',
  };
}

export function stayDraftFrom(s: StayInput): StayDraft {
  return {
    ...emptyStay(s.checkIn, s.checkOut),
    ...Object.fromEntries(Object.entries(s).filter(([, v]) => v !== undefined)),
    price: s.price === undefined ? '' : String(s.price),
    payment: s.payment ?? '',
    vatIncluded: !!s.vatIncluded,
    breakfast: !!s.breakfast,
  } as StayDraft;
}

/** 전에 쓴 숙소의 이름 · 주소 · 위치와 예약자 같은 값을 채운다. 날짜 · 가격 · 예약번호는 물려받지 않는다 */
export function withKnownStay(draft: StayDraft, st: Stay): StayDraft {
  return {
    ...draft,
    name: st.name,
    address: st.address ?? draft.address,
    addressEn: st.addressEn ?? draft.addressEn,
    // 집의 귀가 시각은 날마다 다르므로 물려받지 않는다
    checkInFrom: isHomeName(st.name) ? '' : st.checkInFrom ?? draft.checkInFrom,
    checkInTo: st.checkInTo ?? draft.checkInTo,
    checkOutBy: st.checkOutBy ?? draft.checkOutBy,
    currency: st.currency ?? draft.currency,
    vatIncluded: st.vatIncluded ?? draft.vatIncluded,
    payment: st.payment ?? draft.payment,
    site: st.site ?? draft.site,
    bookingUrl: st.bookingUrl ?? draft.bookingUrl,
    guestName: st.guestName ?? draft.guestName,
    guestNameEn: st.guestNameEn ?? draft.guestNameEn,
    email: st.email ?? draft.email,
    phone: st.phone ?? draft.phone,
    room: st.room ?? draft.room,
    breakfast: st.breakfast ?? draft.breakfast,
    cancelPolicy: st.cancelPolicy ?? draft.cancelPolicy,
    parking: st.parking ?? draft.parking,
    rating: st.rating ?? draft.rating,
    point: typeof st.lat === 'number' && typeof st.lng === 'number' ? { lat: st.lat, lng: st.lng, address: st.address ?? draft.address } : undefined,
  };
}

/** 빈 칸은 빼고 저장할 모양으로. 맞지 않으면 까닭을 던진다 */
export function stayInputFrom(d: StayDraft): StayInput {
  const t = (v: string) => v.trim() || undefined;
  if (!d.name.trim()) throw new Error('상호명(별명)을 적어 주세요.');
  // 집은 귀가 시각만 있다. 체크인 마감 · 체크아웃 시각은 저장하지 않는다
  const home = isHomeName(d.name.trim());
  if (!d.checkIn) throw new Error(home ? '귀가 날짜를 골라 주세요.' : '체크인 날짜를 골라 주세요.');
  // 같은 날이면 대실. 체크아웃을 비우면 대실로 적는다
  const checkOut = d.checkOut || d.checkIn;
  if (checkOut < d.checkIn) throw new Error(home ? '나서는 날이 귀가 날짜보다 빠릅니다.' : '체크아웃이 체크인보다 빠릅니다.');
  const price = d.price.trim() ? Number(d.price.replace(/,/g, '')) : undefined;
  if (price !== undefined && !(price >= 0)) throw new Error('가격은 숫자로 적어 주세요.');
  const out: StayInput = {
    name: d.name.trim(),
    address: t(d.address),
    addressEn: t(d.addressEn),
    checkIn: d.checkIn,
    checkInFrom: home ? checkInAt({ ...d, name: d.name.trim() }) : t(d.checkInFrom),
    checkInTo: home ? undefined : t(d.checkInTo),
    checkOut,
    checkOutBy: home ? undefined : t(d.checkOutBy),
    price,
    currency: price === undefined ? undefined : d.currency,
    vatIncluded: price === undefined ? undefined : d.vatIncluded,
    payment: d.payment || undefined,
    site: t(d.site),
    bookingUrl: safeUrl(d.bookingUrl) ?? undefined,
    capture: d.capture || undefined,
    bookingNo: t(d.bookingNo),
    pin: t(d.pin),
    guestName: t(d.guestName),
    guestNameEn: t(d.guestNameEn),
    email: t(d.email),
    phone: t(d.phone),
    room: t(d.room),
    breakfast: d.breakfast || undefined,
    cancelPolicy: t(d.cancelPolicy),
    memo: t(d.memo.replace(/\r\n?/g, '\n')),
    parking: d.parking,
    rating: d.rating,
    ...(d.point && d.point.address.trim() === d.address.trim() ? { lat: d.point.lat, lng: d.point.lng } : {}),
    who: d.who,
  };
  return d.visits ? withVisits(out, d.visits.filter((v) => v.date).map((v) => ({ date: v.date, ...(v.time ? { time: v.time } : {}) }))) : out;
}

interface Props {
  draft: StayDraft;
  onChange: (d: StayDraft) => void;
  editing: boolean;
  busy: boolean;
  error: string | null;
  onSubmit: () => void;
  onRemove?: () => void;
  onClose: () => void;
  /** 이전 숙박 자동 완성 · 초성 검색 · 즐겨찾기 추천용 전체 플랜 목록 */
  allPlans?: Plan[];
  titleId?: string;
  /** 일정 상자의 분류에서 「숙박」을 골라 왔을 때: 다른 분류를 고르면 다시 일정 상자로 */
  onBackToEntry?: (category: string) => void;
  /** 숙박으로 바꾸는 일정의 이름. 저장하면 그 일정은 없어진다 */
  replaces?: string;
  /** 그 밤에 이미 있는 숙박과 그것을 고치러 가기 */
  sameNight?: { name: string; onOpen: () => void; /** 예약은 그대로 두고 들르기만 더하기 */ onVisit?: () => void };
  travelers?: Traveler[];
}

/** 날짜 칸 옆에 붙이는 요일: 2026-12-11 → (금) */
const weekday = (date: string) => (date ? dayLabel(date).slice(5) : '');

/**
 * 숙박 예약 상자: 상호 · 주소 · 체크인/아웃 · 가격 · 예약번호 · 예약자 · 기타.
 * 예약번호 PIN은 가려 두고 「보기」로 보인다. 모든 값은 본인만 읽는 플랜 문서에만 저장한다.
 */
export function StayForm({ draft, onChange, editing, busy, error, onSubmit, onRemove, onClose, allPlans = [], titleId, onBackToEntry, replaces, sameNight, travelers }: Props) {
  const { categories } = useSettings();
  const [showPin, setShowPin] = useState(false);
  const [imgBusy, setImgBusy] = useState(false);
  const [imgError, setImgError] = useState<string | null>(null);
  const [favs, setFavs] = useState<Set<string>>(() => loadFavoriteStays());
  useEffect(() => onByosFavoritesSynced(setFavs), []);
  const [dropOpen, setDropOpen] = useState(false);
  const [hiIdx, setHiIdx] = useState(0);
  const [addrBusy, setAddrBusy] = useState(false);
  const [addrErr, setAddrErr] = useState<string | null>(null);
  const [pickedAddr, setPickedAddr] = useState<KoreanAddressPick | null>(null);
  const [globalResults, setGlobalResults] = useState<GlobalAddressResult[]>([]);
  const nameBoxRef = useRef<HTMLDivElement | null>(null);

  const onSearchKoreanAddr = async () => {
    if (addrBusy) return;
    setAddrBusy(true);
    setAddrErr(null);
    setGlobalResults([]);
    try {
      const picked = await openKoreanAddressSearch(draft.address || draft.name);
      if (!picked || !alive.current) return;
      setPickedAddr(picked);
      onChange({
        ...draftRef.current,
        name: draftRef.current.name.trim() ? draftRef.current.name : picked.buildingName ?? '',
        address: picked.address,
        addressEn: picked.addressEn || draftRef.current.addressEn,
      });
    } catch (err) {
      if (alive.current) setAddrErr(err instanceof Error ? err.message : String(err));
    } finally {
      if (alive.current) setAddrBusy(false);
    }
  };

  const onSwitchAddrType = (type: 'R' | 'J') => {
    if (!pickedAddr) return;
    const address = type === 'R' ? pickedAddr.roadAddress || pickedAddr.jibunAddress : pickedAddr.jibunAddress || pickedAddr.roadAddress;
    const addressEn =
      type === 'R'
        ? pickedAddr.roadAddressEnglish || pickedAddr.jibunAddressEnglish
        : pickedAddr.jibunAddressEnglish || pickedAddr.roadAddressEnglish;
    setPickedAddr({ ...pickedAddr, selectedType: type, address, addressEn });
    onChange({ ...draft, address, addressEn: addressEn || draft.addressEn });
  };

  const onSearchGlobalAddr = async () => {
    const q = (draft.address || draft.name).trim();
    if (!q || addrBusy) return;
    setAddrBusy(true);
    setAddrErr(null);
    setPickedAddr(null);
    try {
      const list = await searchGlobalAddress(q);
      if (!alive.current) return;
      setGlobalResults(list);
      if (!list.length) setAddrErr('해외 주소 검색 결과가 없습니다.');
    } catch (err) {
      if (alive.current) setAddrErr(err instanceof Error ? err.message : String(err));
    } finally {
      if (alive.current) setAddrBusy(false);
    }
  };
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);

  const presets = useMemo(() => collectStayPresets(allPlans, favs), [allPlans, favs]);
  const filteredPresets = useMemo(
    () => presets.filter((p) => matchesStayQuery(`${p.name} ${p.stay.address ?? ''}`, draft.name)),
    [presets, draft.name],
  );
  const trimmedName = draft.name.trim();
  const isCurrentFav = !!trimmedName && favs.has(trimmedName);

  useEffect(() => {
    setHiIdx(0);
  }, [draft.name, dropOpen]);

  useEffect(() => {
    if (!dropOpen) return;
    const onDown = (ev: MouseEvent) => {
      if (nameBoxRef.current?.contains(ev.target as Node)) return;
      setDropOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [dropOpen]);

  const applyPreset = (st: Stay) => {
    onChange(withKnownStay(draft, st));
    setDropOpen(false);
  };

  const onToggleFav = (name: string) => {
    if (!name.trim()) return;
    setFavs(toggleFavoriteStay(name));
  };

  const onNameKeyDown = (ev: KeyboardEvent<HTMLInputElement>) => {
    if (!dropOpen || !filteredPresets.length) return;
    if (ev.key === 'ArrowDown') {
      ev.preventDefault();
      setHiIdx((i) => (i + 1) % filteredPresets.length);
    } else if (ev.key === 'ArrowUp') {
      ev.preventDefault();
      setHiIdx((i) => (i - 1 + filteredPresets.length) % filteredPresets.length);
    } else if (ev.key === 'Enter') {
      const picked = filteredPresets[hiIdx];
      if (picked && picked.name !== draft.name.trim()) {
        ev.preventDefault();
        applyPreset(picked.stay);
      }
    } else if (ev.key === 'Escape') {
      ev.preventDefault();
      setDropOpen(false);
    }
  };
  const pickCapture = async (file: File | undefined) => {
    if (!file) return;
    setImgBusy(true);
    setImgError(null);
    try {
      const img = await shrinkImage(file);
      // 줄이는 동안 고친 칸을 덮지 않게 가장 새 값에, 그사이 상자가 닫혔으면 버린다
      if (alive.current) onChange({ ...draftRef.current, capture: img });
    } catch (err) {
      setImgError((err as Error).message);
    } finally {
      setImgBusy(false);
    }
  };
  const visits = draft.visits ?? (draft.checkIn ? [{ date: draft.checkIn, ...(checkInAt(draft) ? { time: checkInAt(draft) } : {}) }] : []);
  const setVisits = (v: StayVisit[]) => onChange({ ...draft, visits: v });
  /** 예약 날짜를 옮기면 따로 정한 들르는 때도 같은 날 수만큼 옮긴다 */
  const setCheckIn = (date: string) => {
    const by = date && draft.checkIn ? Date.parse(date) - Date.parse(draft.checkIn) : 0;
    onChange({ ...draft, checkIn: date, ...(draft.visits && by ? { visits: draft.visits.map((v) => ({ ...v, date: new Date(Date.parse(v.date) + by).toISOString().slice(0, 10) })) } : {}) });
  };
  const todo = stayTodo({ ...draft, visits });
  const set = <K extends keyof StayDraft>(k: K, v: StayDraft[K]) => onChange({ ...draft, [k]: v });
  const home = isHomeName(draft.name.trim());
  const nights = draft.checkIn && draft.checkOut ? nightsOf(draft) : 0;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSubmit();
  };

  return (
    <form onSubmit={submit} aria-label={editing ? '숙박 예약 고치기' : '새 숙박 예약'}>
      <div className={styles.formHead}>
        <h3 id={titleId} className={styles.formTitle}>{editing ? '숙박 예약 고치기' : '새 숙박 예약'}</h3>
        <button type="button" className={styles.iconBtn} onClick={onClose} title="닫기" aria-label="숙박 상자 닫기">
          <svg className="ico" aria-hidden="true"><use href="/icons.svg#i-x" /></svg>
        </button>
      </div>
      <div className={styles.form}>
        {replaces && (
          <p className={`${styles.wide} ${styles.note}`}>저장하면 일정 <b translate="no">「{replaces}」</b> 대신 숙박으로 들어갑니다. 그 일정의 링크와 Plan B는 옮기지 않습니다.</p>
        )}
        {sameNight && (
          <p className={`${styles.wide} ${styles.note}`} role="status">
            이 밤에는 이미 숙박이 있습니다: <b translate="no">{sameNight.name}</b>{' '}
            <button type="button" className={styles.linkBtn} onClick={sameNight.onOpen}>그 숙박 고치기</button>
            {sameNight.onVisit && <>{' · '}<button type="button" className={styles.linkBtn} onClick={sameNight.onVisit}>그 숙소에 들르기로 넣기</button></>}
          </p>
        )}
        <WhoPicker travelers={travelers} who={draft.who} onChange={(who) => set('who', who)} />
        <div ref={nameBoxRef} className={`${styles.wide} ${s.nameField}`}>
          <label>
            <span>상호명(별명) <span className={styles.req}>(꼭)</span></span>
            <div className={s.nameRow}>
              <input
                className={s.nameInput}
                value={draft.name}
                onChange={(e) => {
                  set('name', e.target.value);
                  if (presets.length > 0) setDropOpen(true);
                }}
                onFocus={() => {
                  if (presets.length > 0) setDropOpen(true);
                }}
                onKeyDown={onNameKeyDown}
                maxLength={120}
                placeholder="숙소 이름 · 별명 또는 초성(예: ㅅㄹ) 입력"
                autoComplete="off"
                required
              />
              <button
                type="button"
                className={`${s.starBtn} ${isCurrentFav ? s.starOn : ''}`}
                disabled={!trimmedName}
                title={isCurrentFav ? '즐겨찾기 해제' : '즐겨찾기 추가 (다음 입력 시 상단 우선 노출)'}
                aria-label={isCurrentFav ? '즐겨찾기 해제' : '즐겨찾기 추가'}
                aria-pressed={isCurrentFav}
                onClick={() => onToggleFav(draft.name)}
              >
                {isCurrentFav ? '★' : '☆'}
              </button>
              {presets.length > 0 && (
                <button
                  type="button"
                  className={s.dropBtn}
                  title="이전 숙박 목록 열기/닫기"
                  aria-label="이전 숙박 목록"
                  aria-expanded={dropOpen}
                  onClick={() => setDropOpen((v) => !v)}
                >
                  {dropOpen ? '▴' : '▾'}
                </button>
              )}
            </div>
          </label>
          {dropOpen && presets.length > 0 && (
            <ul className={s.dropdown} role="listbox" aria-label="이전 숙박 추천 목록">
              {filteredPresets.length === 0 ? (
                <li className={s.dropEmpty}>일치하는 이전 숙소가 없습니다.</li>
              ) : (
                filteredPresets.map((item, idx) => (
                  <li
                    key={item.name}
                    role="option"
                    aria-selected={idx === hiIdx}
                    className={`${s.dropItem} ${idx === hiIdx ? s.dropItemOn : ''}`}
                    onMouseEnter={() => setHiIdx(idx)}
                  >
                    <button
                      type="button"
                      className={`${s.dropStar} ${item.favorite ? s.dropStarOn : ''}`}
                      title={item.favorite ? '즐겨찾기 해제' : '즐겨찾기 추가'}
                      aria-label={`${item.name} 즐겨찾기 ${item.favorite ? '해제' : '추가'}`}
                      onClick={(ev) => {
                        ev.stopPropagation();
                        onToggleFav(item.name);
                      }}
                    >
                      {item.favorite ? '★' : '☆'}
                    </button>
                    <button
                      type="button"
                      className={s.dropMain}
                      onClick={() => applyPreset(item.stay)}
                    >
                      <span className={s.dropText}>
                        <span className={s.dropName}>{item.name}</span>
                        {(item.stay.address || item.stay.site) && (
                          <span className={s.dropSub}>
                            {[item.stay.address, item.stay.site].filter(Boolean).join(' · ')}
                          </span>
                        )}
                      </span>
                      {item.stay.checkIn && (
                        <span className={s.dropDate}>{item.stay.checkIn.slice(2, 7).replace('-', '/')}</span>
                      )}
                    </button>
                  </li>
                ))
              )}
            </ul>
          )}
        </div>
        {onBackToEntry && (
          <div className={`${styles.wide} ${styles.catField}`}>
            <span className={styles.placeLabel}>분류</span>
            <div className={styles.catChips} role="radiogroup" aria-label="분류">
              {[...categories, ...(categories.some(isStayCategory) ? [] : [{ id: 'stay', name: '숙박', color: '' }])].map((cat) => {
                const on = isStayCategory(cat);
                return (
                  <button key={cat.id} type="button" role="radio" aria-checked={on} disabled={busy}
                    className={`${styles.catChipBtn} ${on ? styles.catChipBtnOn : ''}`}
                    title={on ? undefined : '일정 입력으로 돌아갑니다'}
                    onClick={() => { if (!on) onBackToEntry(cat.id); }}>
                    {on
                      ? <svg className="ico ico-14" aria-hidden="true"><use href="/icons.svg#i-bed" /></svg>
                      : <span className={styles.catChipDot} style={{ backgroundColor: cat.color }} aria-hidden="true" />}
                    {cat.name}
                  </button>
                );
              })}
            </div>
            {presets.length > 0 && (
              <>
                <span className={styles.placeLabel}>전에 쓴 숙소</span>
                <div className={styles.catChips} role="group" aria-label="전에 쓴 숙소">
                  {presets.slice(0, 6).map((p) => (
                    <button key={p.name} type="button" translate="no" disabled={busy} aria-pressed={p.name === trimmedName}
                      className={`${styles.catChipBtn} ${p.name === trimmedName ? styles.catChipBtnOn : ''}`}
                      // 일정에 적은 시각은 그대로 둔다
                      onClick={() => { onChange({ ...withKnownStay(draft, p.stay), checkInFrom: draft.checkInFrom }); setDropOpen(false); }}>
                      {p.name}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        )}
        <div className={`${styles.wide} ${s.addrField}`}>
          <label>
            <span>주소</span>
            <div className={s.addrRow}>
              <input
                className={s.nameInput}
                value={draft.address}
                onChange={(e) => set('address', e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void onSearchKoreanAddr();
                  }
                }}
                maxLength={200}
                placeholder="주소 입력 또는 「주소 검색」으로 도로명 · 지번 선택"
              />
              <button type="button" className={s.addrBtn} onClick={() => void onSearchKoreanAddr()} disabled={addrBusy}>
                {addrBusy ? '검색…' : '주소 검색'}
              </button>
            </div>
          </label>
          <div className={s.addrSubLinks}>
            <button
              type="button"
              className={s.addrLinkBtn}
              title="해외 숙소 영문 주소 검색 (Nominatim)"
              onClick={() => void onSearchGlobalAddr()}
              disabled={addrBusy}
            >
              해외 주소 검색
            </button>
          </div>
          {pickedAddr && pickedAddr.roadAddress && pickedAddr.jibunAddress && (
            <div className={s.addrTypeRow} role="radiogroup" aria-label="주소 형식 선택">
              <button
                type="button"
                className={`${s.addrChip} ${pickedAddr.selectedType === 'R' ? s.addrChipOn : ''}`}
                aria-pressed={pickedAddr.selectedType === 'R'}
                onClick={() => onSwitchAddrType('R')}
              >
                도로명
              </button>
              <button
                type="button"
                className={`${s.addrChip} ${pickedAddr.selectedType === 'J' ? s.addrChipOn : ''}`}
                aria-pressed={pickedAddr.selectedType === 'J'}
                onClick={() => onSwitchAddrType('J')}
              >
                지번
              </button>
              <span className={s.addrHint}>선택한 형식에 맞춰 영문 주소가 자동 입력됩니다</span>
            </div>
          )}
          {addrErr && <span className={s.addrErr}>{addrErr}</span>}
          {globalResults.length > 0 && (
            <ul className={s.addrResults}>
              {globalResults.map((r, i) => (
                <li key={i}>
                  <button
                    type="button"
                    className={s.addrResultBtn}
                    onClick={() => {
                      onChange({ ...draft, address: r.address, addressEn: r.addressEn });
                      setGlobalResults([]);
                    }}
                  >
                    {r.address}
                  </button>
                </li>
              ))}
              <li className={s.addrCredit}>{GEOCODER_CREDIT.text}</li>
            </ul>
          )}
        </div>
        <label className={styles.wide}>
          <span>영문 주소 <span className={styles.req}>(자동 입력 · 수정 가능)</span></span>
          <input value={draft.addressEn} onChange={(e) => set('addressEn', e.target.value)} maxLength={240} lang="en" />
        </label>

        <h4 className={styles.group}>{home ? '귀가' : '예약일'} {draft.checkIn && draft.checkOut && <span className={styles.req}>· {nights > 0 ? `${nights}박` : home ? '당일' : '대실'}</span>}</h4>
        <label>
          <span>{home ? '귀가 날짜' : '체크인'} <span className={styles.req}>{weekday(draft.checkIn)}</span></span>
          <input type="date" value={draft.checkIn} onChange={(e) => setCheckIn(e.target.value)} required />
        </label>
        <label>
          <span>{home ? '나서는 날짜' : '체크아웃'} <span className={styles.req}>{weekday(draft.checkOut)}</span></span>
          <input type="date" value={draft.checkOut} min={draft.checkIn || undefined} onChange={(e) => set('checkOut', e.target.value)} />
        </label>
        <div className={`${styles.wide} ${s.visits}`} role="group" aria-label="들르는 때">
          <span>들르는 때 <span className={styles.req}>(일정처럼 놓이는 자리 · 여러 번 가능 · 시각은 비워도 됨)</span></span>
          {visits.map((v, i) => (
            <div key={i} className={s.visitRow}>
              <input type="date" aria-label="들르는 날짜" value={v.date} onChange={(e) => e.target.value && setVisits(visits.map((x, k) => (k === i ? { ...x, date: e.target.value } : x)))} />
              <input type="time" aria-label="들르는 시각" value={v.time ?? ''} onChange={(e) => setVisits(visits.map((x, k) => (k === i ? { date: x.date, ...(e.target.value ? { time: e.target.value } : {}) } : x)))} />
              <button type="button" className={page.btn} onClick={() => setVisits(visits.filter((_, k) => k !== i))} aria-label="이 들르기 빼기" title="이 들르기 빼기">✕</button>
            </div>
          ))}
          {!visits.length && <span className={styles.note}>예약만 하고 들르지 않음</span>}
          <button type="button" className={page.btn} style={{ justifySelf: 'start' }} disabled={!draft.checkIn}
            onClick={() => setVisits([...visits, { date: visits[visits.length - 1]?.date ?? draft.checkIn }])}>+ 들르기 추가</button>
        </div>
        {todo.length > 0 && (
          <p className={`${styles.wide} ${styles.note}`}>아직 없는 것: {todo.map((x, i) => <span key={x}>{i > 0 && ' · '}<span>{x}</span></span>)}</p>
        )}
        <label className={styles.wide}>
          <span>메모 <span className={styles.req}>(타임라인 둘째 줄에 보임)</span></span>
          <textarea rows={2} value={draft.memo} onChange={(e) => set('memo', e.target.value)} maxLength={1000}
            placeholder={home ? '예: 밤샘 일정 전 낮잠, 핫팩 챙기기' : '예: 짐 보관 가능, 늦게 도착한다고 전화하기'} />
        </label>

        {/* 집은 예약이 아니므로 아래 칸을 묻지 않는다 */}
        {!home && <>
        <div className={`${styles.wide} ${styles.timeRange}`}>
          <span>체크인 시각</span>
          <div>
            <input type="time" value={draft.checkInFrom} onChange={(e) => set('checkInFrom', e.target.value)} aria-label="체크인 시작 시각" />
            ~
            <input type="time" value={draft.checkInTo} onChange={(e) => set('checkInTo', e.target.value)} aria-label="체크인 마감 시각" />
          </div>
        </div>
        <label>
          체크아웃 마감(까지)
          <input type="time" value={draft.checkOutBy} onChange={(e) => set('checkOutBy', e.target.value)} />
        </label>

        <h4 className={styles.group}>가격</h4>
        <div className={styles.priceRow}>
          <input
            inputMode="decimal"
            value={draft.price}
            onChange={(e) => set('price', e.target.value)}
            placeholder="예: 180000"
            aria-label="가격"
          />
          <select value={draft.currency} onChange={(e) => set('currency', e.target.value)} aria-label="화폐">
            {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <label className={styles.check}>
            <input type="checkbox" checked={draft.vatIncluded} onChange={(e) => set('vatIncluded', e.target.checked)} />
            VAT 포함
          </label>
        </div>
        <div className={`${styles.wide} ${styles.radios}`} role="radiogroup" aria-label="결제 방식">
          {([['prepaid', '선결제'], ['onsite', '현장결제']] as const).map(([v, label]) => (
            <label key={v} className={styles.check}>
              <input type="radio" name="stay-payment" checked={draft.payment === v} onChange={() => set('payment', v)} />
              {label}
            </label>
          ))}
          {draft.payment && (
            <button type="button" className={styles.linkBtn} onClick={() => set('payment', '')}>고르지 않음</button>
          )}
        </div>

        <h4 className={styles.group}>예약번호</h4>
        <label className={styles.wide}>
          예약 플랫폼
          <input value={draft.site} onChange={(e) => set('site', e.target.value)} maxLength={80} placeholder="예: Booking.com, Agoda, 야놀자, 전화" />
        </label>
        <label className={styles.wide}>
          <span>예약 화면 주소 <span className={styles.req}>(선택 · 플랫폼을 누르면 열림)</span></span>
          <input type="url" value={draft.bookingUrl} onChange={(e) => set('bookingUrl', e.target.value)} maxLength={1000} placeholder="https://…" />
        </label>
        <div className={`${styles.wide} ${styles.receipt}`}>
          <span className={styles.receiptLabel}>예약 화면 캡처 <span className={styles.req}>(선택 · 주소가 없을 때 보임)</span></span>
          {draft.capture ? (
            <div className={styles.receiptBox}>
              <AssetImg src={draft.capture} alt="예약 화면 캡처" />
              <button type="button" className={page.btn} onClick={() => set('capture', '')}>캡처 빼기</button>
            </div>
          ) : (
            <label className={`${page.btn} ${styles.fileBtn}`}>
              <Icon name="image" /> {imgBusy ? '줄이는 중…' : '캡처 고르기'}
              <input type="file" accept="image/*" hidden disabled={imgBusy}
                onChange={(e) => { void pickCapture(e.target.files?.[0]); e.target.value = ''; }} />
            </label>
          )}
          {imgError && <span className={page.error}>{imgError}</span>}
        </div>
        <label>
          예약번호
          <input value={draft.bookingNo} onChange={(e) => set('bookingNo', e.target.value)} maxLength={80} />
        </label>
        <label>
          <span>PIN 코드 <span className={styles.req}>(선택)</span></span>
          <span className={styles.pinRow}>
            <input
              type={showPin ? 'text' : 'password'}
              value={draft.pin}
              onChange={(e) => set('pin', e.target.value)}
              maxLength={40}
              autoComplete="off"
            />
            <button type="button" className={styles.linkBtn} onClick={() => setShowPin((v) => !v)}>
              {showPin ? '가리기' : '보기'}
            </button>
          </span>
        </label>

        <h4 className={styles.group}>예약자</h4>
        <label>
          이름
          <input value={draft.guestName} onChange={(e) => set('guestName', e.target.value)} maxLength={80} autoComplete="off" />
        </label>
        <label>
          <span>영문 이름 <span className={styles.req}>(선택)</span></span>
          <input value={draft.guestNameEn} onChange={(e) => set('guestNameEn', e.target.value)} maxLength={80} lang="en" autoComplete="off" />
        </label>
        <label>
          이메일
          <input type="email" value={draft.email} onChange={(e) => set('email', e.target.value)} maxLength={120} autoComplete="off" />
        </label>
        <label>
          전화번호
          <input type="tel" value={draft.phone} onChange={(e) => set('phone', e.target.value)} maxLength={40} autoComplete="off" />
        </label>

        <h4 className={styles.group}>기타 정보</h4>
        <label className={styles.wide}>
          객실 정보
          <textarea rows={2} value={draft.room} onChange={(e) => set('room', e.target.value)} maxLength={500} placeholder="예: 디럭스 더블, 금연, 2인" />
        </label>
        <label className={`${styles.wide} ${styles.check}`}>
          <input type="checkbox" checked={!!draft.parking?.onsite}
            onChange={(e) => {
              const { onsite: _onsite, ...rest } = draft.parking ?? {};
              set('parking', parkingOf({ ...rest, onsite: e.target.checked }));
            }} />
          <span>주차공간 있음</span>
        </label>
        <label className={styles.check}>
          <input type="checkbox" checked={draft.breakfast} onChange={(e) => set('breakfast', e.target.checked)} />
          조식 포함
        </label>
        <label className={styles.wide}>
          취소 · 환불 규정
          <textarea rows={3} value={draft.cancelPolicy} onChange={(e) => set('cancelPolicy', e.target.value)} maxLength={2000} />
        </label>
        </>}
        <p className={`${styles.wide} ${styles.note}`}>예약자 연락처 · 예약번호는 본인만 읽는 플랜에만 저장합니다.</p>
      </div>
      <div className={page.row}>
        <button className={page.btnPrimary} disabled={busy || imgBusy}>
          {busy ? '저장 중…' : editing ? '고친 내용 저장' : '숙박 넣기'}
        </button>
        {editing && onRemove && (
          <button type="button" className={page.btn} onClick={onRemove} disabled={busy}>
            숙박 지우기
          </button>
        )}
        {error && <span className={page.error}>{error}</span>}
      </div>
    </form>
  );
}
