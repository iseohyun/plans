import { useEffect, useState, type FormEvent, type KeyboardEvent } from 'react';
import { GEOCODER_CREDIT, searchPlace, type GeoResult } from '../services/geocode';
import { lookupRegion, type RegionInfo } from '../services/regionLookup';
import { regionLabel } from '../constants/regions';
import { MEAL_LABEL, hasPoint, type Branch, type EntryInput, type MealKind, type PlanEntry } from '../types/plan';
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
  /** 나뉜 구간에서 가는 갈래('' 두 갈래가 같이) */
  branch: Branch | '';
  /** 앞 일정에서 여기까지 이동: 걸린 분 · 수단 */
  moveMin: string;
  moveBy: string;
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
}

export const emptyDraft = (date = ''): Draft => ({
  name: '', date, time: '', end: '', memo: '', place: '', area: '', meal: '', branch: '', moveMin: '', moveBy: '', address: '', point: null,
});

const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

/** 저장된 일정 → 상자 값 */
export function draftFrom(e: PlanEntry): Draft {
  return {
    name: e.name,
    date: e.date,
    time: e.time ?? '',
    end: e.end ?? '',
    memo: e.memo ?? '',
    place: e.place ?? '',
    area: e.area ?? '',
    meal: e.meal ?? '',
    branch: e.branch ?? '',
    moveMin: e.move?.min != null ? String(e.move.min) : '',
    moveBy: e.move?.by ?? '',
    address: e.address ?? '',
    point: hasPoint(e) ? { lat: e.lat, lng: e.lng } : null,
    country: e.country,
    // 저장해 둔 지역을 그대로 쓴다. 국외인데 지역 코드가 없으면(일본 경계 자료 전에 저장한 일정) 저장할 때 다시 정한다
    region: hasPoint(e) && e.scope && (e.scope === 'domestic' || e.regionCode)
      ? { scope: e.scope, regionCode: e.regionCode, sigunguCode: e.sigunguCode }
      : undefined,
  };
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
    branch: draft.branch || undefined,
    move: draft.moveMin.trim() || draft.moveBy.trim()
      ? { ...(draft.moveMin.trim() ? { min: Number(draft.moveMin) } : {}), ...(draft.moveBy.trim() ? { by: draft.moveBy.trim() } : {}) }
      : undefined,
    address: draft.address.trim() || undefined,
    lat: p ? round6(p.lat) : undefined,
    lng: p ? round6(p.lng) : undefined,
    scope: region?.scope,
    regionCode: region?.regionCode,
    sigunguCode: region?.sigunguCode,
    country: region?.scope === 'overseas' ? draft.country || region.country || undefined : undefined,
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
  onSubmit: () => void;
  /** 상자 닫기(고치던 것은 버림) */
  onClose: () => void;
  /** 고칠 때만: 이 일정 지우기(한 번 더 묻는다) */
  onRemove?: () => void;
  /** 다른 곳(출처)에서 가져온 일정을 고칠 때 */
  sourced?: boolean;
  /** 해외 여행 플랜이면 그 쪽('jp' 일본 · 'world' 그 밖): 위치 찾기에 현지어 · 영어 이름 안내를 붙인다 */
  abroad?: 'jp' | 'world' | null;
  /** 이 일정의 날짜 · 시각이 나뉜 구간(「[일정 분리]」 ~ 「[일정 합체]」) 안이면: 갈래를 고르게 한다 */
  split?: boolean;
}

/** 해외 장소 찾기 예시: 한국어 이름은 지도 자료에 없는 곳이 많아 현지어 · 영어 이름 + 도시 이름으로 찾게 한다 */
const ABROAD_EXAMPLE = {
  jp: { names: '小倉駅 · Kokura Station', withCity: 'Nanzoin Sasaguri' },
  world: { names: 'Sagrada Família · Gare de Lyon', withCity: 'Gare de Lyon Paris' },
} as const;

/** 일정 한 개의 양식: 날짜 · 시간 · 이름 · 위치. 위치는 주소로 찾거나 지도를 눌러 정한다. */
export function EntryForm({ draft, onChange, onChooseResult, editing, busy, error, onSubmit, onClose, onRemove, sourced, abroad, split }: Props) {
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
  const search = async () => {
    if (!draft.address.trim() || searching) return;
    setSearching(true);
    setSearchError(null);
    try {
      setResults(await searchPlace(draft.address));
    } catch (err) {
      console.error('[plans] 주소 검색 실패', err);
      setSearchError((err as Error).message);
      setResults(null);
    } finally {
      setSearching(false);
    }
  };

  const onAddressKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      void search();
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSubmit();
  };

  return (
    <form className={page.card} onSubmit={submit} aria-label={editing ? '일정 고치기' : '새 일정'}>
      <div className={styles.formHead}>
        <h3 className={styles.formTitle}>{editing ? '일정 고치기' : '새 일정'}</h3>
        <button type="button" className={styles.iconBtn} onClick={onClose} title="닫기" aria-label="일정 상자 닫기">
          <svg className="ico" aria-hidden="true"><use href="/icons.svg#i-x" /></svg>
        </button>
      </div>
      <div className={styles.form}>
        <label>
          <span>날짜 <span className={styles.req}>(꼭)</span></span>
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
        <div className={`${styles.wide} ${styles.seg}`} role="radiogroup" aria-label="식사">
          {(['', 'breakfast', 'lunch', 'dinner', 'snack'] as const).map((m) => (
            <button
              key={m || 'none'}
              type="button"
              role="radio"
              aria-checked={draft.meal === m}
              className={draft.meal === m ? styles.segOn : ''}
              onClick={() => {
                // 끼니를 고르면, 이름이 비었거나 끼니 이름 그대로면 끼니 이름으로
                const names = Object.values(MEAL_LABEL);
                const name = m && (!draft.name.trim() || names.includes(draft.name.trim())) ? MEAL_LABEL[m] : draft.name;
                onChange({ ...draft, meal: m, name });
              }}
            >
              {m ? MEAL_LABEL[m] : '일정'}
            </button>
          ))}
        </div>
        <label className={styles.wide}>
          <span>이름 <span className={styles.req}>(꼭)</span></span>
          <input value={draft.name} onChange={(e) => set('name', e.target.value)} placeholder="예: 친구 만남, KTX 출발" required />
        </label>
        {split && !draft.name.includes(SPLIT_MARK) && !draft.name.includes(MERGE_MARK) && (
          <div className={`${styles.wide} ${styles.seg}`} role="radiogroup" aria-label="갈래" title="일행이 나뉜 동안 이 일정을 하는 쪽">
            {([['', '같이'], ['L', '왼쪽 갈래'], ['R', '오른쪽 갈래']] as const).map(([b, label]) => (
              <button key={b || 'both'} type="button" role="radio" aria-checked={draft.branch === b}
                className={draft.branch === b ? styles.segOn : ''} onClick={() => onChange({ ...draft, branch: b })}>
                {label}
              </button>
            ))}
          </div>
        )}
        <label className={styles.wide}>
          장소 이름
          <input value={draft.place} onChange={(e) => set('place', e.target.value)} placeholder="예: 광화문역, 숙소" maxLength={100} />
        </label>
        <label className={styles.wide}>
          <span>메모 <span className={styles.req}>(선택 · 이름 아래 흐린 줄)</span></span>
          <textarea rows={2} value={draft.memo} onChange={(e) => set('memo', e.target.value)} maxLength={1000} placeholder="예: 입장권은 현장 구매" />
        </label>
        {sourced && (
          <p className={`${styles.wide} ${styles.note}`}>
            다른 곳에서 가져온 일정입니다. 여기서 고치면 원본이 바뀌어도 덮지 않고, 그때 어느 값을 쓸지 고르게 합니다.
          </p>
        )}
        {/* 앞 일정에서 여기까지 오는 길: 타임라인에서 두 일정 사이에 「21분 3호선」 한 줄 */}
        <div className={`${styles.wide} ${styles.placeField}`}>
          <span className={styles.placeLabel}>여기까지 이동 <span className={styles.req}>(선택 · 앞 일정과 사이에 한 줄)</span></span>
          <div className={styles.placeLine}>
            <input value={draft.moveBy} onChange={(e) => set('moveBy', e.target.value)} maxLength={40} placeholder="수단(예: 3호선, 버스 146, 도보)" aria-label="이동 수단" />
            <input inputMode="numeric" className={styles.viaTime} value={draft.moveMin} onChange={(e) => set('moveMin', e.target.value.replace(/[^\d]/g, ''))} placeholder="분" aria-label="이동 시간(분)" />
          </div>
        </div>
        <label className={styles.wide}>
          <span>지역명 <span className={styles.req}>(선택 · 타임라인에 세로로)</span></span>
          <input value={draft.area} onChange={(e) => set('area', e.target.value)} placeholder="비우면 주소에서: 서울은 구(종로), 그 밖은 동(서현)" maxLength={20} />
        </label>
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
            <button type="button" className={page.btn} onClick={search} disabled={searching || !draft.address.trim()}>
              <svg className="ico ico-14" aria-hidden="true"><use href="/icons.svg#i-search" /></svg> {searching ? '찾는 중…' : '찾기'}
            </button>
          </div>
          {example && (
            <p className={styles.note}>
              해외 장소는 현지어나 영어 이름으로 찾아야 잘 나옵니다(예: {example.names}). 같은 이름이 여러 곳이면 도시 이름을 붙이고
              (예: {example.withCity}), 결과에 적힌 지역을 보고 고르세요.
            </p>
          )}
          <p className={styles.note}>
            「찾기」를 누르면 적은 글자를 OpenStreetMap 검색 서버로 보냅니다. 집 주소처럼 개인적인 곳은 찾지 말고 지도에서 직접 눌러 주세요.
          </p>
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
              )}
              <a className={styles.credit} href={GEOCODER_CREDIT.href} target="_blank" rel="noreferrer">
                {GEOCODER_CREDIT.text}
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
      </div>
      <div className={page.row}>
        <button className={page.btnPrimary} disabled={busy}>
          {busy ? '저장 중…' : editing ? '고친 내용 저장' : '일정 넣기'}
        </button>
        {editing && (
          <button type="button" className={page.btn} onClick={onClose} disabled={busy}>
            그만 고치기
          </button>
        )}
        {editing && onRemove && (
          <button type="button" className={page.btn} onClick={onRemove} disabled={busy}>
            일정 지우기
          </button>
        )}
        {error && <span className={page.error}>{error}</span>}
      </div>
    </form>
  );
}
