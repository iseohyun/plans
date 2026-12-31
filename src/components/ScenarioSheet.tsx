import { useEffect, useState, type FormEvent } from 'react';
import { BottomSheet } from './BottomSheet';
import { Icon } from './Icon';
import { creditOf, searchPlace, type GeoResult } from '../services/geocode';
import { openKoreanAddressSearch } from '../services/addressSearch';
import { lookupRegion } from '../services/regionLookup';
import { distanceText, type Here } from '../services/here';
import { reachKey, type Reach, type TravelBy } from '../services/reach';
import { useLayer } from '../services/layers';
import { isOverseasTarget, mapTargetOf } from '../services/mapApp';
import { ratingsOf, refusedOn } from '../services/ratings';
import { MapAppButton, ParkingNote, RatingBar, RatingPicker, siteIn } from './Ratings';
import { useHoldDrag } from './useHoldDrag';
import { TravelSeg } from './TravelSeg';
import { newId } from '../services/planStore';
import { entryPhoneOf, hasPoint, planAltLabel, type EntryDetails, type PlanAlternative, type PlanEntry } from '../types/plan';
import page from './Page.module.css';
import s from './ScenarioSheet.module.css';

interface Props {
  entry: PlanEntry;
  prevEntry?: PlanEntry;
  nextEntry?: PlanEntry;
  /** 현재 지도에서 검토 중인 후보(-1 = Plan A, 0 = Plan B, 1 = Plan C …, null = 없음) */
  activeAltIndex: number | null;
  readOnly?: boolean;
  /** 현재 위치(알 때만)와 거기서 후보까지의 안내(열쇠: reachKey) */
  here?: Here | null;
  reach?: Map<string, Reach>;
  travelBy: TravelBy;
  onTravelBy: (by: TravelBy) => void;
  /** 막대로 보일 평점(전체 평균 또는 플랫폼 이름) */
  ratingSite: string;
  onRatingSite: (site: string) => void;
  onClose: () => void;
  /** 지도에서 [이전 → 선택한 후보 → 다음] 검토만 반영 */
  onPreview: (altIndex: number | null) => void;
  /** 지도 아이콘: 서랍을 닫고 그 후보를 지도에 기호 · 이름과 함께 보인다 */
  onShowOnMap: (altIndex: number) => void;
  /** 후보 클릭 시 지도 검토 + 해당 후보 상세 서랍 열기 */
  onSelectForDetail: (altIndex: number | undefined) => void;
  /** 후보 목록 전체 저장 (추가 · 수정 · 삭제) */
  onSaveAlternatives: (alts: PlanAlternative[]) => Promise<void> | void;
  /** 특정 후보를 Plan A(현재 일정)와 교체 */
  onPromoteAlt: (altIndex: number) => Promise<void> | void;
  /** 처음부터 이 후보의 편집 칸을 연다 */
  initialEdit?: number;
  /** Plan A를 길게 누르면: 일정 편집 */
  onEditMain: () => void;
  /** 후보를 다음 일정으로 넣고 남은 후보를 그리로 옮긴다 */
  onFollowUp: (altIndex: number) => Promise<void> | void;
  /** 후보 순서 바꾸기 */
  onReorder: (from: number, to: number) => Promise<void> | void;
  /** 지도 앱 단추: 바로 열지 않고 주차장부터 보인다 */
  onOpenApp: (altIndex: number) => void;
}

interface AltDraft {
  id: string;
  name: string;
  place: string;
  address: string;
  lat?: number;
  lng?: number;
  menuName: string;
  menuDesc: string;
  hours: string;
  closedDays: string;
  phone: string;
  recommended: string;
  memo: string;
  countryCode?: string;
  adminNames?: string[];
}

const emptyAltDraft = (): AltDraft => ({
  id: newId(),
  name: '',
  place: '',
  address: '',
  menuName: '',
  menuDesc: '',
  hours: '',
  closedDays: '',
  phone: '',
  recommended: '',
  memo: '',
});

function draftFromAlt(alt: PlanAlternative): AltDraft {
  const d = alt.details;
  const pick = (...keys: string[]) => {
    for (const k of keys) {
      const v = d?.[k];
      if (typeof v === 'string' && v.trim()) return v.trim();
    }
    return '';
  };
  const rec = d?.recommended ?? d?.['추천여부'];
  return {
    id: alt.id,
    name: alt.name,
    place: alt.place ?? pick('shopName', '상호'),
    address: alt.address ?? pick('address', '주소'),
    lat: alt.lat,
    lng: alt.lng,
    menuName: pick('menuName', '메뉴명'),
    menuDesc: pick('menuDesc', '메뉴설명'),
    hours: pick('hours', '운영시간'),
    closedDays: pick('closedDays', '휴무일'),
    phone: entryPhoneOf(d) ?? '',
    recommended: rec === true ? '추천' : typeof rec === 'string' ? rec : '',
    memo: alt.memo ?? '',
  };
}

export function ScenarioSheet({
  entry,
  prevEntry,
  nextEntry,
  here = null,
  reach,
  travelBy,
  onTravelBy,
  ratingSite,
  onRatingSite,
  activeAltIndex,
  readOnly = false,
  onClose,
  onPreview,
  onShowOnMap,
  onSelectForDetail,
  onSaveAlternatives,
  onPromoteAlt,
  initialEdit,
  onEditMain,
  onFollowUp,
  onReorder,
  onOpenApp,
}: Props) {
  const alts = entry.alternatives ?? [];
  const firstEdit = !readOnly && initialEdit !== undefined ? alts[initialEdit] : undefined;
  const [editingIdx, setEditingIdx] = useState<number | 'new' | null>(firstEdit ? initialEdit! : null);
  const [draft, setDraft] = useState<AltDraft>(() => (firstEdit ? draftFromAlt(firstEdit) : emptyAltDraft()));
  const [searchBusy, setSearchBusy] = useState(false);
  const [results, setResults] = useState<GeoResult[]>([]);
  const [searchErr, setSearchErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** 「…」 말풍선을 연 후보 id */
  const [moreId, setMoreId] = useState<string | null>(null);
  useLayer(moreId !== null, () => setMoreId(null));
  useEffect(() => {
    if (!moreId) return;
    const onDown = (e: PointerEvent) => {
      if (!(e.target as Element).closest?.('[data-alt-more]')) setMoreId(null);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [moreId]);

  const openNew = () => {
    setDraft(emptyAltDraft());
    setResults([]);
    setSearchErr(null);
    setEditingIdx('new');
  };

  const openEdit = (idx: number) => {
    setDraft(draftFromAlt(alts[idx]));
    setResults([]);
    setSearchErr(null);
    setEditingIdx(idx);
  };

  const hold = useHoldDrag({
    enabled: !readOnly && !busy,
    onHold: (i) => (i < 0 ? onEditMain() : openEdit(i)),
    onMove: (from, to) => void run(() => onReorder(from, to)),
  });
  const run = async (job: () => Promise<void> | void) => {
    setBusy(true);
    try {
      await job();
    } finally {
      setBusy(false);
    }
  };

  const doSearch = async (overrideQuery?: string, abroad = entry.scope === 'overseas', pick = false) => {
    const q = (overrideQuery ?? (draft.address || draft.place || draft.name)).trim();
    if (!q || searchBusy) return;
    setSearchBusy(true);
    setSearchErr(null);
    try {
      const list = await searchPlace(q, abroad);
      if (pick && list.length === 1 && !list[0].rough) return pickResult(list[0]);
      setResults(list);
      if (list.length && list.every((r) => r.rough)) setSearchErr('번지를 못 찾아 길이나 동까지만 찾았습니다.');
      if (!list.length) setSearchErr('검색 결과가 없습니다.');
    } catch (err) {
      setSearchErr(err instanceof Error ? err.message : String(err));
    } finally {
      setSearchBusy(false);
    }
  };

  const doKoreanAddr = async () => {
    if (searchBusy) return;
    setSearchErr(null);
    try {
      const picked = await openKoreanAddressSearch(draft.address || draft.place || draft.name);
      if (!picked) return;
      setDraft((d) => ({
        ...d,
        name: d.name.trim() ? d.name : picked.buildingName ?? '',
        place: d.place.trim() ? d.place : picked.buildingName ?? '',
        address: picked.address,
      }));
      void doSearch(picked.roadAddress || picked.address, false, true);
    } catch (err) {
      setSearchErr(err instanceof Error ? err.message : String(err));
    }
  };

  const pickResult = (r: GeoResult) => {
    setDraft((d) => ({
      ...d,
      name: d.name || r.label.split(',')[0].trim(),
      place: d.place || r.label.split(',')[0].trim(),
      address: r.label,
      lat: Math.round(r.lat * 1e6) / 1e6,
      lng: Math.round(r.lng * 1e6) / 1e6,
      countryCode: r.countryCode,
      adminNames: r.adminNames,
    }));
    setResults([]);
  };

  const submitForm = async (ev: FormEvent) => {
    ev.preventDefault();
    const name = draft.name.trim() || draft.place.trim();
    if (!name || busy) return;
    setBusy(true);
    try {
      let region = undefined;
      if (typeof draft.lat === 'number' && typeof draft.lng === 'number') {
        region = await lookupRegion(draft.lat, draft.lng, {
          countryCode: draft.countryCode,
          adminNames: draft.adminNames,
        }).catch(() => undefined);
      }
      const details: EntryDetails = {};
      if (draft.place.trim()) details.shopName = draft.place.trim();
      if (draft.menuName.trim()) details.menuName = draft.menuName.trim();
      if (draft.menuDesc.trim()) details.menuDesc = draft.menuDesc.trim();
      if (draft.hours.trim()) details.hours = draft.hours.trim();
      if (draft.closedDays.trim()) details.closedDays = draft.closedDays.trim();
      if (draft.phone.trim()) details.phone = draft.phone.trim();
      if (draft.address.trim()) details.address = draft.address.trim();
      if (draft.recommended.trim()) details.recommended = draft.recommended.trim() === '추천' ? true : draft.recommended.trim();
      if (entry.date) details.visitDate = entry.date;
      if (entry.meal) details.meal = entry.meal;

      const built: PlanAlternative = {
        id: draft.id || newId(),
        name,
        ...(draft.place.trim() ? { place: draft.place.trim() } : {}),
        ...(draft.address.trim() ? { address: draft.address.trim() } : {}),
        ...(typeof draft.lat === 'number' && typeof draft.lng === 'number' ? { lat: draft.lat, lng: draft.lng } : {}),
        ...(region?.scope ? { scope: region.scope } : {}),
        ...(region?.regionCode ? { regionCode: region.regionCode } : {}),
        ...(region?.sigunguCode ? { sigunguCode: region.sigunguCode } : {}),
        ...(region?.country ? { country: region.country } : {}),
        ...(draft.memo.trim() ? { memo: draft.memo.trim() } : {}),
        ...(Object.keys(details).length ? { details } : {}),
      };

      const next = alts.slice();
      if (editingIdx === 'new') next.push(built);
      else if (typeof editingIdx === 'number') next[editingIdx] = built;
      await onSaveAlternatives(next);
      setEditingIdx(null);
    } finally {
      setBusy(false);
    }
  };

  const removeAlt = async (idx: number) => {
    const target = alts[idx];
    if (!target || !confirm(`「${planAltLabel(idx, target.label)} · ${target.name}」 후보를 삭제할까요?`)) return;
    setBusy(true);
    try {
      const next = alts.filter((_, i) => i !== idx);
      await onSaveAlternatives(next);
      if (activeAltIndex === idx) onPreview(null);
    } finally {
      setBusy(false);
    }
  };

  const renderDist = (pt: { lat?: number; lng?: number }) => {
    const dPrev = prevEntry && hasPoint(prevEntry) ? distanceText(prevEntry, pt) : null;
    const dNext = nextEntry && hasPoint(nextEntry) ? distanceText(pt, nextEntry) : null;
    // 현재 위치를 알면 거기서 가는 길(자가용은 주차장까지 거리, 대중교통은 시간)만, 모르면 앞뒤 일정과의 거리
    if (here && typeof pt.lat === 'number' && typeof pt.lng === 'number') {
      return <span className={s.dist}>{reach?.get(reachKey({ lat: pt.lat, lng: pt.lng }))?.long ?? '가는 길 찾는 중…'}</span>;
    }
    if (!dPrev && !dNext) return null;
    return (
      <span className={s.dist} title="직선 거리">
        {dPrev ? `이전 ${dPrev}` : ''}
        {dPrev && dNext ? ' · ' : ''}
        {dNext ? `다음 ${dNext}` : ''}
      </span>
    );
  };

  const ratingLists = [entry, ...alts].map(ratingsOf);
  const shownSite = siteIn(ratingSite, ratingLists);
  /** 카드 아래 줄: 주차와 지도 앱 아이콘 */
  const renderFoot = (p: PlanEntry | PlanAlternative, i: number, label: string) => (
    <div className={s.cardFoot}>
      <ParkingNote place={p} overseas={isOverseasTarget(mapTargetOf(p))} />
      <MapAppButton target={mapTargetOf(p)} label={label} onOpen={() => onOpenApp(i - 1)} />
    </div>
  );

  const titleId = `scenario-sheet-${entry.id}`;

  return (
    <BottomSheet
      labelledBy={titleId}
      resetKey={titleId}
      startFull
      onClose={onClose}
      head={
        <div className={s.head}>
          <div className={s.headLeft}>
            <span className={s.headBadge}>Plan B</span>
            <h3 id={titleId} className={s.title}>시나리오 검토 · {entry.name}</h3>
          </div>
          <div className={s.headRight}>
            {!readOnly && editingIdx === null && (
              <button type="button" className={s.addBtn} onClick={openNew}>
                + {planAltLabel(alts.length)} 추가
              </button>
            )}
            <button type="button" className="cg-icon-btn" title="닫기" aria-label="닫기" onClick={onClose}>
              <Icon name="x" />
            </button>
          </div>
        </div>
      }
    >
      {editingIdx !== null ? (
        <form className={s.form} onSubmit={submitForm}>
          <div className={s.formHead}>
            <strong>{editingIdx === 'new' ? `${planAltLabel(alts.length)} 추가` : `${planAltLabel(editingIdx)} 편집`}</strong>
          </div>
          <div className={s.grid}>
            <label className={s.field}>
              <span>후보 이름 *</span>
              <input required value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="예: 해운대 암소갈비집" />
            </label>
            <label className={s.field}>
              <span>상호</span>
              <input value={draft.place} onChange={(e) => setDraft({ ...draft, place: e.target.value })} placeholder="장소 · 식당 상호" />
            </label>
            <label className={`${s.field} ${s.full}`}>
              <span>주소 / 위치 검색</span>
              <div className={s.searchRow}>
                <input
                  value={draft.address}
                  onChange={(e) => setDraft({ ...draft, address: e.target.value })}
                  placeholder="주소 또는 장소명 입력 후 찾기"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void doSearch();
                    }
                  }}
                />
                <button type="button" className={page.btn} onClick={() => void doSearch()} disabled={searchBusy}>
                  {searchBusy ? '검색…' : '찾기'}
                </button>
              </div>
              <div className={s.addrSubLinks}>
                <button type="button" className={s.addrLinkBtn} onClick={() => void doKoreanAddr()} disabled={searchBusy}>
                  도로명 · 지번 주소로 찾기
                </button>
              </div>
              {typeof draft.lat === 'number' && typeof draft.lng === 'number' && (
                <span className={s.coordHint}>좌표 지정됨 ({draft.lat.toFixed(4)}, {draft.lng.toFixed(4)})</span>
              )}
              {searchErr && <span className={s.errText}>{searchErr}</span>}
              {results.length > 0 && (
                <ul className={s.results}>
                  {results.map((r, i) => (
                    <li key={i}>
                      <button type="button" className={s.resultBtn} onClick={() => pickResult(r)}>
                        <strong>{r.label.split(',')[0].trim()}</strong>
                        <span>{r.label}</span>
                      </button>
                    </li>
                  ))}
                  <li className={s.credit}>{creditOf(results).text}</li>
                </ul>
              )}
            </label>
            <label className={s.field}>
              <span>메뉴명</span>
              <input value={draft.menuName} onChange={(e) => setDraft({ ...draft, menuName: e.target.value })} placeholder="대표 메뉴" />
            </label>
            <label className={s.field}>
              <span>추천여부</span>
              <input value={draft.recommended} onChange={(e) => setDraft({ ...draft, recommended: e.target.value })} placeholder="예: 추천" />
            </label>
            <label className={`${s.field} ${s.full}`}>
              <span>메뉴설명</span>
              <input value={draft.menuDesc} onChange={(e) => setDraft({ ...draft, menuDesc: e.target.value })} placeholder="메뉴 특징 · 가격 등" />
            </label>
            <label className={s.field}>
              <span>운영시간</span>
              <input value={draft.hours} onChange={(e) => setDraft({ ...draft, hours: e.target.value })} placeholder="11:00 ~ 21:00" />
            </label>
            <label className={s.field}>
              <span>휴무일</span>
              <input value={draft.closedDays} onChange={(e) => setDraft({ ...draft, closedDays: e.target.value })} placeholder="매주 월요일" />
            </label>
            <label className={s.field}>
              <span>전화번호</span>
              <input value={draft.phone} onChange={(e) => setDraft({ ...draft, phone: e.target.value })} placeholder="051-000-0000" />
            </label>
            <label className={s.field}>
              <span>메모</span>
              <input value={draft.memo} onChange={(e) => setDraft({ ...draft, memo: e.target.value })} placeholder="참고 메모" />
            </label>
          </div>
          <div className={s.footRow}>
            <button type="submit" className={page.btnPrimary} disabled={busy}>{busy ? '저장 중…' : '저장'}</button>
            <button type="button" className={page.btn} onClick={() => setEditingIdx(null)}>취소</button>
          </div>
        </form>
      ) : (
        <div className={s.listWrap}>
          <div className={s.travelRow}>
            <span>{here ? '현재 위치에서' : '이동 기준'}</span>
            <TravelSeg by={travelBy} onChange={onTravelBy} />
          </div>
          <RatingPicker lists={ratingLists} site={shownSite} overseas={entry.scope === 'overseas' || isOverseasTarget(mapTargetOf(entry))} refused={refusedOn([entry, ...alts])} onChange={onRatingSite} />
          <p className={s.contextLine}>
            {prevEntry ? `이전: ${prevEntry.place || prevEntry.name}` : '이전 일정 없음'}
            {' → '}
            <strong>후보 선택</strong>
            {' → '}
            {nextEntry ? `다음: ${nextEntry.place || nextEntry.name}` : '다음 일정 없음'}
          </p>

          {!readOnly && alts.length > 0 && <p className={s.holdHint}>길게 누르면 편집, 누른 채 끌면 순서 바꾸기</p>}
          <ul className={s.cards} {...hold.list}>
            {/* Plan A (현재 확정 일정) */}
            <li className={`${s.card} ${activeAltIndex === -1 ? s.cardOn : ''}`} {...hold.item(-1)}>
              <button
                type="button"
                className={s.cardMain}
                onClick={() => {
                  onPreview(-1);
                  onSelectForDetail(undefined);
                }}
              >
                <span className={`${s.tag} ${s.tagA}`}>Plan A</span>
                <span className={s.cardInfo}>
                  <strong className={s.cardTitleRow}>
                    <span>{entry.name}{entry.place && entry.place !== entry.name ? ` (${entry.place})` : ''}</span>
                    <RatingBar list={ratingLists[0]} site={shownSite} />
                  </strong>
                  <span className={s.cardSub}>
                    {(entry.details?.menuName || entry.details?.['메뉴명'] || entry.memo || '현재 대표 일정') as string}
                  </span>
                  {renderDist(entry)}
                </span>
              </button>
              <div className={s.cardActs}>
                <button
                  type="button"
                  className="cg-icon-btn"
                  title="지도에서 보기"
                  aria-label="Plan A 지도에서 보기"
                  onClick={() => onShowOnMap(-1)}
                >
                  <Icon name="map" />
                </button>
              </div>
              {renderFoot(entry, 0, 'Plan A')}
            </li>

            {/* Plan B, C, D ... */}
            {alts.map((alt, idx) => {
              const label = planAltLabel(idx, alt.label);
              const menu = (alt.details?.menuName || alt.details?.['메뉴명'] || alt.memo || '') as string;
              const rec = alt.details?.recommended ?? alt.details?.['추천여부'];
              const isOn = activeAltIndex === idx;
              return (
                <li key={alt.id} className={`${s.card} ${isOn ? s.cardOn : ''}`} {...hold.item(idx)}>
                  <button
                    type="button"
                    className={s.cardMain}
                    onClick={() => {
                      onPreview(idx);
                      onSelectForDetail(idx);
                    }}
                  >
                    <span className={s.tag}>{label}</span>
                    <span className={s.cardInfo}>
                      <strong className={s.cardTitleRow}>
                        <span>{alt.name}{alt.place && alt.place !== alt.name ? ` (${alt.place})` : ''}</span>
                        {Boolean(rec) && <span className={s.recChip}>{rec === true ? '추천' : String(rec)}</span>}
                        <RatingBar list={ratingLists[idx + 1]} site={shownSite} />
                      </strong>
                      {menu && <span className={s.cardSub}>{menu}</span>}
                      {renderDist(alt)}
                    </span>
                  </button>
                  <div className={s.cardActs}>
                    <button
                      type="button"
                      className="cg-icon-btn"
                      title="지도에서 보기"
                      aria-label={`${label} 지도에서 보기`}
                      onClick={() => onShowOnMap(idx)}
                    >
                      <Icon name="map" />
                    </button>
                    {!readOnly && (
                      <button
                        type="button"
                        className="cg-icon-btn"
                        title="다음 일정으로 넣기 (남은 후보도 그 일정으로 옮김)"
                        aria-label={`${label} 다음 일정으로 넣기`}
                        disabled={busy}
                        onClick={() => void run(() => onFollowUp(idx))}
                      >
                        <Icon name="plus" />
                      </button>
                    )}
                    {!readOnly && (
                      <div className={s.moreWrap} data-alt-more data-no-hold>
                        <button
                          type="button"
                          className="cg-icon-btn"
                          title="더보기"
                          aria-label={`${label} 더보기`}
                          aria-expanded={moreId === alt.id}
                          onClick={() => setMoreId((v) => (v === alt.id ? null : alt.id))}
                        >
                          <Icon name="more" />
                        </button>
                        {moreId === alt.id && (
                          <div className={s.moreBubble} role="group" aria-label={`${label} 동작`}>
                            <button
                              type="button"
                              className="cg-icon-btn"
                              title="이 후보로 확정 (Plan A와 교체)"
                              aria-label={`${label} 확정`}
                              disabled={busy}
                              onClick={() => {
                                setMoreId(null);
                                void onPromoteAlt(idx);
                              }}
                            >
                              <Icon name="check" />
                            </button>
                            <button
                              type="button"
                              className="cg-icon-btn"
                              title="편집"
                              aria-label={`${label} 편집`}
                              onClick={() => {
                                setMoreId(null);
                                openEdit(idx);
                              }}
                            >
                              <Icon name="edit" />
                            </button>
                            <button
                              type="button"
                              className="cg-icon-btn"
                              title="삭제"
                              aria-label={`${label} 삭제`}
                              onClick={() => {
                                setMoreId(null);
                                void removeAlt(idx);
                              }}
                            >
                              <Icon name="trash" />
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                  {renderFoot(alt, idx + 1, label)}
                </li>
              );
            })}
          </ul>

          {alts.length === 0 && (
            <p className={page.muted}>
              아직 추가된 후보지(Plan B, C, D…)가 없습니다. 오른쪽 위 「+ Plan B 추가」로 대안 후보를 등록해 보세요.
            </p>
          )}
        </div>
      )}
    </BottomSheet>
  );
}
