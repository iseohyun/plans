import { checkOf } from '../services/feasibility';
import { useEffect, useState, type FormEvent, type KeyboardEvent } from 'react';
import { creditOf, searchPlace, type GeoResult } from '../services/geocode';
import { openKoreanAddressSearch, type KoreanAddressPick } from '../services/addressSearch';
import { lookupRegion, type RegionInfo } from '../services/regionLookup';
import { regionLabel } from '../constants/regions';
import { entryPhoneOf, parkingOf, hasPoint, isPosterLink, type Branch, type EntryDetails, type EntryInput, type EntryLink, type MealKind, type PlanEntry, type Traveler } from '../types/plan';
import { WhoPicker } from './WhoPicker';
import { safeUrl } from '../constants/platforms';
import { usePatchSettings, useSettings } from '../services/settings';
import { MISUSE_HINT, entryMisuse } from '../services/entryRules';
import { UNIPALETTE_7X3, findCategory, isStayCategory, pickNextCategoryColor } from '../services/categories';
import { MERGE_MARK, SPLIT_MARK } from './branches';
import type { LatLng } from './PlanMap';
import page from './Page.module.css';
import styles from './PlanPage.module.css';

/** 입력 중인 일정 */
export interface Draft {
  name: string;
  date: string;
  time: string;
  /** 끝 시각(선택). 타임라인 시각 칸 둘째 줄에 「~11:30」 */
  end: string;
  /** 메모(선택). 타임라인 이름 아래 흐린 줄 */
  memo: string;
  /** 장소 이름(예: 광화문역). 타임라인에 「이름(장소 이름)」으로 보인다 */
  place: string;
  /** 타임라인에 세로로 적는 지역 이름(예: 종로, 서현). 비우면 주소에서 정한다 */
  area: string;
  /** 식사면 끼니('' = 식사 아님) */
  meal: MealKind | '';
  /** 일정 카테고리 id('' = 없음) */
  category: string;
  /** 나뉜 구간에서 가는 갈래('' 두 갈래가 같이) */
  branch: Branch | '';
  /** 이 일정을 하는 사람(없으면 모두)과 성격(없으면 자동). 일행을 적은 플랜에서만 */
  who?: string[];
  turn?: PlanEntry['turn'];
  /** 자세한 주소나 검색할 글자. 「찾기」로 검색하고, 일정에도 그대로 남긴다 */
  address: string;
  point: LatLng | null;
  /** 검색 결과에서 고른 경우의 나라 */
  countryCode?: string;
  country?: string;
  /** 검색 결과에서 고른 경우 그 주소를 이루는 이름들(시도 · 자치구). 핀을 옮기면 지운다 */
  adminNames?: string[];
  /** 고치는 일정에 저장해 둔 지역. 핀을 옮기지 않으면 그대로 쓴다 */
  region?: RegionInfo;
  /** 관련 URL · 포스터 목록 */
  links: EntryLink[];
  /** 전화번호 · 운영시간 · 휴무일 (details JSON에 저장) */
  phone: string;
  hours: string;
  closedDays: string;
  /** 일정 검증에 쓰는 값(details.check) */
  entryBy: string;
  breakTime: string;
  lastOrder: string;
  /** 선착순: 예 · 아니오 · 모름('') */
  firstCome: '' | 'yes' | 'no';
  /** 이곳에 주차공간이 있음(details.parking.onsite) */
  parking: boolean;
}

export const emptyDraft = (date = ''): Draft => ({
  name: '', date, time: '', end: '', memo: '', place: '', area: '', meal: '', category: '', branch: '', address: '', point: null, links: [], phone: '', hours: '', closedDays: '', entryBy: '', breakTime: '', lastOrder: '', firstCome: '', parking: false,
});

const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

function detailStr(d: EntryDetails | undefined, ...keys: string[]): string {
  if (!d) return '';
  for (const k of keys) {
    const v = d[k];
    if (typeof v === 'string' && v.trim()) return v.trim();
    if (typeof v === 'number') return String(v);
  }
  return '';
}

/** 저장된 일정 → 상자 값 */
export function draftFrom(e: PlanEntry): Draft {
  const check = checkOf(e.details);
  return {
    name: e.name,
    date: e.date,
    time: e.time ?? '',
    end: e.end ?? '',
    memo: e.memo ?? '',
    place: e.place ?? '',
    area: e.area ?? '',
    meal: e.meal ?? '',
    category: e.category ?? '',
    branch: e.branch ?? '',
    who: e.who,
    turn: e.turn,
    address: e.address ?? '',
    point: hasPoint(e) ? { lat: e.lat, lng: e.lng } : null,
    country: e.country,
    // 저장해 둔 지역을 그대로 쓴다. 국외인데 지역 코드가 없으면(일본 경계 자료 전에 저장한 일정) 저장할 때 다시 정한다
    region: hasPoint(e) && e.scope && (e.scope === 'domestic' || e.regionCode)
      ? { scope: e.scope, regionCode: e.regionCode, sigunguCode: e.sigunguCode }
      : undefined,
    links: e.links ? e.links.map((l) => ({ ...l })) : [],
    phone: entryPhoneOf(e.details) ?? '',
    hours: detailStr(e.details, 'hours', '운영시간'),
    closedDays: detailStr(e.details, 'closedDays', '휴무일'),
    entryBy: check.entryBy ?? '',
    breakTime: check.breakTime ?? '',
    lastOrder: check.lastOrder ?? '',
    firstCome: check.firstCome === undefined ? '' : check.firstCome ? 'yes' : 'no',
    parking: !!parkingOf(e.details?.parking)?.onsite,
  };
}

/** Draft의 전화번호 · 운영시간 · 휴무일을 기존 details JSON과 합쳐 반환한다 */
export function detailsFromDraft(draft: Draft, prev?: EntryDetails): EntryDetails | undefined {
  const next: EntryDetails = { ...(prev ?? {}) };
  delete next.phone;
  delete next['전화번호'];
  delete next.tel;
  delete next.hours;
  delete next['운영시간'];
  delete next.closedDays;
  delete next['휴무일'];
  if (draft.phone.trim()) next.phone = draft.phone.trim();
  if (draft.hours.trim()) next.hours = draft.hours.trim();
  if (draft.closedDays.trim()) next.closedDays = draft.closedDays.trim();
  const { entryBy: _by, breakTime: _rest, lastOrder: _last, firstCome: _first, ...others } = (prev?.check ?? {}) as Record<string, unknown>;
  const check = {
    ...others,
    ...(draft.entryBy.trim() ? { entryBy: draft.entryBy.trim() } : {}),
    ...(draft.breakTime.trim() ? { breakTime: draft.breakTime.trim() } : {}),
    ...(draft.lastOrder.trim() ? { lastOrder: draft.lastOrder.trim() } : {}),
    ...(draft.firstCome ? { firstCome: draft.firstCome === 'yes' } : {}),
  };
  if (Object.keys(check).length) next.check = check;
  else delete next.check;
  const park = parkingOf(prev?.parking);
  if (!!park?.onsite !== draft.parking) {
    const { onsite: _onsite, ...rest } = park ?? {};
    const parking = parkingOf({ ...rest, onsite: draft.parking });
    if (parking) next.parking = parking;
    else delete next.parking;
  }
  return Object.keys(next).length ? next : undefined;
}

/**
 * 상자 값 → 저장할 일정. 빈 칸도 undefined로 늘 보낸다(보내지 않은 칸은 saveEntry가 예전 값을 지킨다).
 * region은 resolveRegion의 결과. 가져온 일정은 이 다듬기(앞뒤 빈칸 · 좌표 6자리)와 같게 만들어 둔다(services/feedMap.ts).
 */
export function entryInputFrom(draft: Draft, region: RegionInfo | null): EntryInput {
  const p = draft.point;
  return {
    name: draft.name.trim(),
    date: draft.date,
    time: draft.time || undefined,
    // 끝 시각은 시작 시각이 있고 다를 때만
    end: draft.time && draft.end && draft.end !== draft.time ? draft.end : undefined,
    memo: draft.memo.replace(/\r\n?/g, '\n').trim() || undefined,
    place: draft.place.trim() || undefined,
    area: draft.area.trim() || undefined,
    meal: draft.meal || undefined,
    category: draft.category || undefined,
    branch: draft.branch || undefined,
    who: draft.who,
    turn: draft.turn,
    // 이동(move)은 이 상자에서 고치지 않는다. 넣지 않으면 저장할 때 있던 것이 그대로 남는다(planStore.ts KEEP_KEYS)
    address: draft.address.trim() || undefined,
    lat: p ? round6(p.lat) : undefined,
    lng: p ? round6(p.lng) : undefined,
    scope: region?.scope,
    regionCode: region?.regionCode,
    sigunguCode: region?.sigunguCode,
    country: region?.scope === 'overseas' ? draft.country || region.country || undefined : undefined,
    links: (() => {
      const cleaned = draft.links
        .map((l) => {
          const u = safeUrl(l.url);
          if (!u) return null;
          return {
            url: u,
            ...(l.label?.trim() ? { label: l.label.trim() } : {}),
            ...(l.poster ? { poster: true } : {}),
          } as EntryLink;
        })
        .filter((x): x is EntryLink => !!x);
      return cleaned.length ? cleaned : undefined;
    })(),
  };
}

/** 위치를 지운 양식 */
export const withoutPoint = (d: Draft): Draft => ({
  ...d, point: null, countryCode: undefined, country: undefined, adminNames: undefined, region: undefined,
});

/** 고른 위치의 지역: 저장해 둔 값이 있으면 그것, 없으면 좌표와 검색 결과로 정한다. */
export function resolveRegion(d: Pick<Draft, 'point' | 'countryCode' | 'adminNames' | 'region'>): Promise<RegionInfo | null> {
  if (!d.point) return Promise.resolve(null);
  if (d.region) return Promise.resolve(d.region);
  return lookupRegion(d.point.lat, d.point.lng, { countryCode: d.countryCode, adminNames: d.adminNames });
}

interface Props {
  draft: Draft;
  onChange: (d: Draft) => void;
  /** 검색 결과를 골랐을 때. 지도를 그 자리로 옮긴다 */
  onChooseResult: (r: GeoResult) => void;
  editing: boolean;
  busy: boolean;
  error: string | null;
  onSubmit: (draftOverride?: Draft) => void;
  /** 상자 닫기(고치던 것은 버림) */
  onClose: () => void;
  /** 고칠 때만: 이 일정 지우기(한 번 더 묻는다) */
  onRemove?: () => void;
  /** 고칠 때만: 참여 취소 · 다시 참여 */
  onToggleCancelled?: () => void;
  cancelled?: boolean;
  /** 분류에서 「숙박」을 고르면: 적던 값을 넘기고 숙박 상자로 바꾼다 */
  onPickStay?: (draft: Draft) => void;
  /** 다른 곳(출처)에서 가져온 일정을 고칠 때 */
  sourced?: boolean;
  /** 해외 여행 플랜이면 그 쪽('jp' 일본 · 'world' 그 밖): 위치 찾기에 현지어 · 영어 이름 안내를 붙인다 */
  abroad?: 'jp' | 'world' | null;
  /** 이 일정의 날짜 · 시각이 나뉜 구간(「[일정 분리]」 ~ 「[일정 합체]」) 안이면: 갈래를 고르게 한다 */
  split?: boolean;
  /** 일행. 두 사람부터 갈래 대신 「누구」를 고른다 */
  travelers?: Traveler[];
  /** 아래에서 올라오는 서랍(BottomSheet) 안에 들어갈 때 카드 테두리/여백을 뺀다 */
  embedded?: boolean;
  /** 서랍 aria-labelledby 연결용 제목 id */
  titleId?: string;
}

/** 해외 장소 찾기 예시: 한국어 이름은 지도 자료에 없는 곳이 많아 현지어 · 영어 이름 + 도시 이름으로 찾게 한다 */
const ABROAD_EXAMPLE = {
  jp: { names: '小倉駅 · Kokura Station', withCity: 'Nanzoin Sasaguri' },
  world: { names: 'Sagrada Família · Gare de Lyon', withCity: 'Gare de Lyon Paris' },
} as const;

/** 일정 한 개의 양식: 날짜 · 시간 · 이름 · 위치. 위치는 주소로 찾거나 지도를 눌러 정한다. */
export function EntryForm({ draft, onChange, onChooseResult, editing, busy, error, onSubmit, onClose, onRemove, onToggleCancelled, cancelled, onPickStay, sourced, abroad, split, travelers, embedded, titleId }: Props) {
  const { categories } = useSettings();
  const patchSettings = usePatchSettings();
  const [customMode, setCustomMode] = useState(false);
  const [customName, setCustomName] = useState('');
  const [customColor, setCustomColor] = useState(() => pickNextCategoryColor(categories));
  const [paletteOpen, setPaletteOpen] = useState(false);
  // 플랜이 해외 여행이거나, 고른 위치가 해외면 현지어 · 영어 이름 안내를 보인다
  const abroadKind = abroad ?? (draft.countryCode && draft.countryCode !== 'kr' ? (draft.countryCode === 'jp' ? 'jp' : 'world') : null);
  const example = abroadKind ? ABROAD_EXAMPLE[abroadKind] : null;
  const [results, setResults] = useState<GeoResult[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [where, setWhere] = useState('');

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => onChange({ ...draft, [k]: v });

  // 고른 위치가 어느 지역인지 미리 보여 준다. 저장할 때도 같은 방법(resolveRegion)으로 정한다.
  const { point, countryCode, country, adminNames, region } = draft;
  useEffect(() => {
    if (!point) return setWhere('');
    let alive = true;
    resolveRegion({ point, countryCode, adminNames, region })
      .then((info) => {
        if (!alive || !info) return;
        setWhere(regionLabel({ ...info, country: country || info.country }));
      })
      .catch((err) => {
        console.warn('[plans] 지역 판정 실패', err);
        if (alive) setWhere('');
      });
    return () => {
      alive = false;
    };
  }, [point, countryCode, country, adminNames, region]);

  // 다른 일정을 고치기 시작하면 앞의 검색 결과를 치운다.
  useEffect(() => {
    setResults(null);
    setSearchError(null);
  }, [editing]);

  /** 「찾기」를 눌렀을 때만 검색한다(자동완성 금지). */
  const [pickedAddr, setPickedAddr] = useState<KoreanAddressPick | null>(null);
  /** abroad: 해외 장소로 찾기. pick: 번지까지 하나로 찾았으면 바로 고른다 */
  const search = async (overrideQuery?: string, opts: { abroad?: boolean; pick?: boolean } = {}) => {
    const q = (overrideQuery ?? draft.address).trim();
    if (!q || searching) return;
    setSearching(true);
    setSearchError(null);
    try {
      const found = await searchPlace(q, opts.abroad ?? !!abroad);
      if (opts.pick && found.length === 1 && !found[0].rough) {
        onChooseResult(found[0]);
        setResults(null);
      } else setResults(found);
    } catch (err) {
      console.error('[plans] 주소 검색 실패', err);
      setSearchError((err as Error).message);
      setResults(null);
    } finally {
      setSearching(false);
    }
  };

  const searchKoreanAddr = async () => {
    if (searching) return;
    setSearchError(null);
    try {
      const picked = await openKoreanAddressSearch(draft.address || draft.place || draft.name);
      if (!picked) return;
      setPickedAddr(picked);
      onChange({
        ...draft,
        place: draft.place.trim() ? draft.place : picked.buildingName ?? '',
        address: picked.address,
      });
      void search(picked.roadAddress || picked.address, { abroad: false, pick: true });
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : String(err));
    }
  };

  const switchPickedAddr = (type: 'R' | 'J') => {
    if (!pickedAddr) return;
    const address = type === 'R' ? pickedAddr.roadAddress || pickedAddr.jibunAddress : pickedAddr.jibunAddress || pickedAddr.roadAddress;
    setPickedAddr({ ...pickedAddr, selectedType: type, address });
    onChange({ ...draft, address });
  };

  const onAddressKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      void search();
    }
  };

  const activeCat = !customMode ? findCategory(categories, draft.category) : undefined;
  // 이동 · 귀가를 일정으로 넣으려 하면 알맞은 입력 자리를 알려 준다(막지는 않음)
  const misuse = entryMisuse(draft.name, activeCat?.name);
  const activeColor = customMode ? customColor : activeCat?.color ?? pickNextCategoryColor(categories);

  const pickCategoryColor = (hex: string) => {
    const upper = hex.toUpperCase();
    if (customMode) {
      setCustomColor(upper);
      return;
    }
    if (!activeCat) return;
    const next = categories.map((c) => (c.id === activeCat.id ? { ...c, color: upper } : c));
    patchSettings({ categories: next });
  };

  const commitCustomCategory = (): string | null => {
    const name = customName.trim();
    if (!name) return null;
    if (onPickStay && isStayCategory({ id: '', name })) {
      onPickStay(draft);
      return null;
    }
    const existing = categories.find((c) => c.name === name);
    if (existing) {
      if (existing.color.toUpperCase() !== customColor.toUpperCase()) {
        patchSettings({
          categories: categories.map((c) => (c.id === existing.id ? { ...c, color: customColor.toUpperCase() } : c)),
        });
      }
      onChange({ ...draft, category: existing.id });
      setCustomMode(false);
      setCustomName('');
      return existing.id;
    }
    const id = `cat-${Date.now().toString(36)}`;
    patchSettings({ categories: [...categories, { id, name, color: customColor.toUpperCase() }] });
    onChange({ ...draft, category: id });
    setCustomMode(false);
    setCustomName('');
    return id;
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (customMode && customName.trim()) {
      const catId = commitCustomCategory();
      if (catId) onSubmit({ ...draft, category: catId });
      return;
    }
    onSubmit();
  };

  return (
    <form className={embedded ? undefined : page.card} onSubmit={submit} aria-label={editing ? '일정 편집' : '새 일정'}>
      <div className={styles.formHead}>
        <h3 id={titleId} className={styles.formTitle}>{editing ? '일정 편집' : '새 일정'}</h3>
        <div className={styles.headActRow}>
          <button type="submit" className={`${page.btnPrimary} ${styles.headBtn}`} disabled={busy}>
            {busy ? '적용 중…' : '적용'}
          </button>
          <button type="button" className={`${page.btn} ${styles.headBtn}`} onClick={onClose} disabled={busy}>
            취소
          </button>
          {editing && onToggleCancelled && (
            <button
              type="button"
              className={`${page.btn} ${styles.headBtn}`}
              disabled={busy}
              title={cancelled ? '취소를 되돌립니다' : '취소선으로 남기고, 이동은 앞 일정에서 다음 일정으로 바로 잇습니다'}
              onClick={onToggleCancelled}
            >
              {cancelled ? '다시 참여' : '참여 취소'}
            </button>
          )}
          {editing && onRemove && (
            <button
              type="button"
              className={`${styles.dangerBtn} ${styles.headBtn}`}
              disabled={busy}
              onClick={() => {
                if (!confirm(`「${draft.name.trim() || '이 일정'}」을(를) 삭제할까요?`)) return;
                onRemove();
              }}
            >
              삭제
            </button>
          )}
        </div>
      </div>
      {error && <p className={page.error} style={{ margin: '0 0 8px' }}>{error}</p>}
      <div className={styles.form}>
        {/* 1. 제목* */}
        <label className={styles.wide}>
          <span>제목<span className={styles.req}>*</span></span>
          <input value={draft.name} onChange={(e) => set('name', e.target.value)} placeholder="예: 해운대 점심, KTX 출발" required />
        </label>
        {misuse && <p className={`${styles.wide} ${styles.note}`} role="status"><b>{MISUSE_HINT[misuse]}</b></p>}

        {/* 2. 분류: 숙박을 고르면 아래 칸이 숙박 상자로 바뀌므로 제목 바로 다음에 둔다 (관광 · 식사 · 업무 · 활동 · 직접입력 + 오른쪽 정렬 색상 pair 선택) */}
        <div className={`${styles.wide} ${styles.catField}`}>
          <span className={styles.placeLabel}>분류</span>
          <div className={styles.catPickRow}>
            <div className={styles.catChips} role="radiogroup" aria-label="분류">
              {[...categories, ...(onPickStay && !categories.some(isStayCategory) ? [{ id: 'stay', name: '숙박', color: '' }] : [])].map((cat) => {
                const toStay = !!onPickStay && isStayCategory(cat);
                const on = !customMode && (draft.category === cat.id || draft.category === cat.name);
                return (
                  <button
                    key={cat.id}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    className={`${styles.catChipBtn} ${on ? styles.catChipBtnOn : ''}`}
                    title={toStay ? '숙박 입력으로 바꿉니다' : undefined}
                    onClick={() => {
                      setCustomMode(false);
                      if (toStay) return onPickStay(draft);
                      set('category', on ? '' : cat.id);
                    }}
                  >
                    {toStay
                      ? <svg className="ico ico-14" aria-hidden="true"><use href="/icons.svg#i-bed" /></svg>
                      : <span className={styles.catChipDot} style={{ backgroundColor: cat.color }} aria-hidden="true" />}
                    {cat.name}
                  </button>
                );
              })}
              <button
                type="button"
                role="radio"
                aria-checked={customMode}
                className={`${styles.catChipBtn} ${customMode ? styles.catChipBtnOn : ''}`}
                onClick={() => {
                  setCustomMode(true);
                  setCustomColor(pickNextCategoryColor(categories));
                }}
              >
                직접입력
              </button>
            </div>
            <button
              type="button"
              className={styles.catColorBtn}
              disabled={!activeCat && !customMode}
              title={activeCat || customMode ? `분류 색상 변경 (${activeColor})` : '분류를 먼저 선택해 주세요'}
              aria-label="분류 색상 선택"
              aria-expanded={paletteOpen}
              onClick={() => setPaletteOpen((v) => !v)}
            >
              <span className={styles.catColorSwatch} style={{ backgroundColor: activeColor }} aria-hidden="true" />
            </button>
          </div>
          {customMode && (
            <div className={styles.catCustomRow}>
              <input
                value={customName}
                maxLength={24}
                placeholder="새 분류 이름 입력 (예: 쇼핑, 휴식)"
                onChange={(e) => setCustomName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    commitCustomCategory();
                  }
                }}
              />
              <button type="button" className={page.btn} disabled={!customName.trim()} onClick={() => commitCustomCategory()}>
                추가
              </button>
            </div>
          )}
          {paletteOpen && (activeCat || customMode) && (
            <div className={styles.catPaletteBox}>
              <div className={styles.catPaletteGrid} role="group" aria-label="UniPalette 7×3 팔레트">
                {UNIPALETTE_7X3.map((row, rIdx) =>
                  row.map((hex, cIdx) => (
                    <button
                      key={`${rIdx}-${cIdx}`}
                      type="button"
                      className={`${styles.catPalCell} ${activeColor.toUpperCase() === hex.toUpperCase() ? styles.catPalOn : ''}`}
                      style={{ backgroundColor: hex }}
                      title={hex}
                      aria-label={`색상 ${hex}`}
                      onClick={() => pickCategoryColor(hex)}
                    />
                  )),
                )}
              </div>
              <label className={styles.catCustomColor}>
                <span>직접 선택</span>
                <input type="color" value={activeColor} onChange={(e) => pickCategoryColor(e.target.value)} />
                <code>{activeColor}</code>
              </label>
            </div>
          )}
        </div>

        <WhoPicker travelers={travelers} who={draft.who} onChange={(who) => onChange({ ...draft, who })} turn={draft.turn} onTurn={(turn) => onChange({ ...draft, turn })} />
        {split && !(travelers && travelers.length > 1) && !draft.name.includes(SPLIT_MARK) && !draft.name.includes(MERGE_MARK) && (
          <div className={`${styles.wide} ${styles.seg}`} role="radiogroup" aria-label="갈래" title="일행이 나뉜 동안 이 일정을 하는 쪽">
            {([['', '같이'], ['L', '왼쪽 갈래'], ['R', '오른쪽 갈래']] as const).map(([b, label]) => (
              <button key={b || 'both'} type="button" role="radio" aria-checked={draft.branch === b}
                className={draft.branch === b ? styles.segOn : ''} onClick={() => onChange({ ...draft, branch: b })}>
                {label}
              </button>
            ))}
          </div>
        )}
        {sourced && (
          <p className={`${styles.wide} ${styles.note}`}>
            다른 곳에서 가져온 일정입니다. 여기서 고치면 원본이 바뀌어도 덮지 않고, 그때 어느 값을 쓸지 고르게 합니다.
          </p>
        )}

        {/* 3. 주소 · 위치 찾기 */}
        <div className={`${styles.wide} ${styles.locField}`}>
          <label htmlFor="entry-address">주소 · 위치 찾기</label>
          <div className={styles.searchRow}>
            <input
              id="entry-address"
              value={draft.address}
              onChange={(e) => set('address', e.target.value)}
              onKeyDown={onAddressKey}
              placeholder={example ? `장소 이름. 예: ${example.names}` : '주소나 장소. 예: 서울특별시 중구 세종대로 110'}
            />
            <button type="button" className={page.btn} onClick={() => void search()} disabled={searching || !draft.address.trim()}>
              <svg className="ico ico-14" aria-hidden="true"><use href="/icons.svg#i-search" /></svg> {searching ? '찾는 중…' : '찾기'}
            </button>
          </div>
          <div className={styles.addrSubLinks}>
            <button type="button" className={styles.linkBtn} onClick={() => void searchKoreanAddr()} disabled={searching}>
              도로명 · 지번 주소로 찾기
            </button>
          </div>
          {pickedAddr && pickedAddr.roadAddress && pickedAddr.jibunAddress && (
            <div className={styles.catChips} role="radiogroup" aria-label="주소 형식 선택">
              <button
                type="button"
                role="radio"
                aria-checked={pickedAddr.selectedType === 'R'}
                className={`${styles.catChipBtn} ${pickedAddr.selectedType === 'R' ? styles.catChipBtnOn : ''}`}
                onClick={() => switchPickedAddr('R')}
              >
                도로명
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={pickedAddr.selectedType === 'J'}
                className={`${styles.catChipBtn} ${pickedAddr.selectedType === 'J' ? styles.catChipBtnOn : ''}`}
                onClick={() => switchPickedAddr('J')}
              >
                지번
              </button>
            </div>
          )}
          {example && (
            <p className={styles.note}>
              해외 장소는 현지어나 영어 이름으로 찾아야 잘 나옵니다(예: {example.names}). 같은 이름이 여러 곳이면 도시 이름을 붙이고
              (예: {example.withCity}), 결과에 적힌 지역을 보고 고르세요.
            </p>
          )}
          {searchError && <p className={page.error}>{searchError}</p>}
          {results && (
            <div className={styles.results}>
              {results.length === 0 ? (
                <p className={styles.note}>
                  {example
                    ? `찾지 못했습니다. 현지어나 영어 이름에 도시 이름을 붙여 다시 찾거나(예: ${example.withCity}), 지도에서 직접 눌러 주세요.`
                    : '찾지 못했습니다. 번지를 빼고 도로 이름까지만 적거나, 장소 이름으로 찾거나, 지도에서 직접 눌러 주세요. 해외 장소라면 현지어나 영어 이름으로 찾아 보세요.'}
                </p>
              ) : (
                <>
                {results.every((r) => r.rough) && <p className={styles.note}>번지를 못 찾아 길이나 동까지만 찾았습니다. 고른 뒤 지도에서 정확한 자리를 눌러 맞춰 주세요.</p>}
                <ul>
                  {results.map((r, i) => (
                    <li key={`${r.lat},${r.lng},${i}`}>
                      <button
                        type="button"
                        className={styles.result}
                        onClick={() => {
                          onChooseResult(r);
                          setResults(null);
                        }}
                      >
                        {r.label}
                      </button>
                    </li>
                  ))}
                </ul>
                </>
              )}
              {results[0]?.source === 'kakao' && (
                <button type="button" className={styles.linkBtn} onClick={() => void search(undefined, { abroad: true })} disabled={searching}>해외 장소로 찾기</button>
              )}
              <a className={styles.credit} href={creditOf(results).href} target="_blank" rel="noreferrer">
                {creditOf(results).text}
              </a>
            </div>
          )}
          <div className={styles.picked}>
            {draft.point ? (
              <>
                <svg className="ico ico-14" aria-hidden="true"><use href="/icons.svg#i-pin" /></svg>
                <span>
                  {where && <strong>{where}</strong>} {draft.point.lat.toFixed(5)}, {draft.point.lng.toFixed(5)}
                </span>
                <button type="button" className={styles.linkBtn} onClick={() => onChange(withoutPoint(draft))}>
                  위치 지우기
                </button>
              </>
            ) : (
              <span className={styles.note}>위치를 고르지 않았습니다. 찾은 결과를 고르거나 지도를 눌러 정합니다. 핀은 끌어서 옮길 수 있습니다.</span>
            )}
          </div>
        </div>

        {/* 4. 날짜 · 5. 시간 */}
        <label>
          <span>날짜<span className={styles.req}>*</span></span>
          <input type="date" value={draft.date} onChange={(e) => set('date', e.target.value)} required />
        </label>
        <div className={styles.timeRange}>
          <span>시간 <span className={styles.req}>(~ 끝은 선택)</span></span>
          <div>
            <input type="time" value={draft.time} onChange={(e) => set('time', e.target.value)} aria-label="시작 시각" />
            ~
            <input type="time" value={draft.end} onChange={(e) => set('end', e.target.value)} aria-label="끝 시각" />
          </div>
        </div>

        {/* 6. 전화번호 · 7. 운영시간 · 8. 휴무일 */}
        <label className={styles.wide}>
          <span>전화번호</span>
          <input type="tel" value={draft.phone} onChange={(e) => set('phone', e.target.value)} maxLength={60} placeholder="예: 051-000-0000" />
        </label>
        <label>
          <span>운영시간</span>
          <input value={draft.hours} onChange={(e) => set('hours', e.target.value)} maxLength={120} placeholder="예: 11:00 ~ 21:00" />
        </label>
        <label>
          <span>휴무일</span>
          <input value={draft.closedDays} onChange={(e) => set('closedDays', e.target.value)} maxLength={120} placeholder="예: 매주 월요일" />
        </label>
        {/* 일정 검증에 쓰는 값: 확인해서 없으면 「없음」이라고 적는다 */}
        <label>
          <span>입장 마감</span>
          <input value={draft.entryBy} onChange={(e) => set('entryBy', e.target.value)} maxLength={60} placeholder="예: 20:30 (없으면 없음)" />
        </label>
        <label>
          <span>선착순</span>
          <select value={draft.firstCome} onChange={(e) => set('firstCome', e.target.value as Draft['firstCome'])}>
            <option value="">모름</option>
            <option value="yes">선착순 · 인원 제한 있음</option>
            <option value="no">선착순 아님</option>
          </select>
        </label>
        <label>
          <span>브레이크타임</span>
          <input value={draft.breakTime} onChange={(e) => set('breakTime', e.target.value)} maxLength={60} placeholder="예: 15:00~17:00" />
        </label>
        <label>
          <span>라스트오더</span>
          <input value={draft.lastOrder} onChange={(e) => set('lastOrder', e.target.value)} maxLength={60} placeholder="예: 20:30" />
        </label>

        <label className={`${styles.wide} ${styles.check}`}>
          <input type="checkbox" checked={draft.parking} onChange={(e) => set('parking', e.target.checked)} />
          <span>주차공간 있음</span>
        </label>

        {/* 9. URL · 포스터 (여러 개 추가 가능) */}
        <div className={`${styles.wide} ${styles.linksField}`}>
          <div className={styles.labelHead}>
            <span className={styles.placeLabel}>URL <span className={styles.req}>(여러 개 추가 가능 · 포스터 이미지 바로 표시)</span></span>
            <button
              type="button"
              className={styles.linkBtn}
              onClick={() => set('links', [...draft.links, { url: '', label: '', poster: false }])}
            >
              + URL 추가
            </button>
          </div>
          {draft.links.map((link, idx) => {
            const safe = safeUrl(link.url);
            const showPreview = !!safe && isPosterLink(link);
            return (
              <div key={idx} className={styles.urlItem}>
                <div className={styles.urlRow}>
                  <input
                    type="url"
                    value={link.url}
                    placeholder="https://… (포스터 이미지 또는 웹사이트 URL)"
                    maxLength={1000}
                    onChange={(e) => {
                      const next = draft.links.slice();
                      next[idx] = { ...link, url: e.target.value };
                      set('links', next);
                    }}
                  />
                  <button
                    type="button"
                    className={styles.iconBtn}
                    title="URL 삭제"
                    aria-label="URL 삭제"
                    onClick={() => set('links', draft.links.filter((_, i) => i !== idx))}
                  >
                    <svg className="ico ico-14" aria-hidden="true"><use href="/icons.svg#i-x" /></svg>
                  </button>
                </div>
                <div className={styles.urlMetaRow}>
                  <input
                    value={link.label ?? ''}
                    placeholder="표시 이름 (선택)"
                    maxLength={120}
                    onChange={(e) => {
                      const next = draft.links.slice();
                      next[idx] = { ...link, label: e.target.value };
                      set('links', next);
                    }}
                  />
                  <label className={styles.check}>
                    <input
                      type="checkbox"
                      checked={!!link.poster}
                      onChange={(e) => {
                        const next = draft.links.slice();
                        next[idx] = { ...link, poster: e.target.checked };
                        set('links', next);
                      }}
                    />
                    포스터(이미지)
                  </label>
                </div>
                {showPreview && (
                  <img src={safe} alt={link.label || '포스터 미리보기'} className={styles.urlPreviewImg} referrerPolicy="no-referrer" />
                )}
              </div>
            );
          })}
        </div>

        {/* 10. 메모 (추천여부 · 대표 메뉴 · 메뉴 설명 등 자유 입력 유도) */}
        <label className={styles.wide}>
          <span>메모</span>
          <textarea
            rows={3}
            value={draft.memo}
            onChange={(e) => set('memo', e.target.value)}
            maxLength={1000}
            placeholder="추천 여부, 대표 메뉴, 메뉴 설명, 입장권 등 자유롭게 적어 주세요"
          />
        </label>
      </div>
    </form>
  );
}
