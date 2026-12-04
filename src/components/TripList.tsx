import { useState, type FormEvent } from 'react';
import type { Trip, TripInput, TripScope } from '../types/trip';
import { PROVINCES, SEOUL_GU } from '../constants/regions';
import { addTrip, deleteTrip } from '../services/firebase';
import page from './Page.module.css';
import styles from './TripList.module.css';

const PROVINCE_NAME = Object.fromEntries(PROVINCES);
const GU_NAME = Object.fromEntries(SEOUL_GU);

function where(t: Trip) {
  if (t.scope === 'overseas') return [t.country, t.place].filter(Boolean).join(' · ') || '국외';
  const parts = [PROVINCE_NAME[t.regionCode ?? ''], GU_NAME[t.sigunguCode ?? ''], t.place];
  return parts.filter(Boolean).join(' · ') || '국내';
}

const EMPTY = { title: '', startDate: '', endDate: '', scope: 'domestic' as TripScope, regionCode: '', sigunguCode: '', country: '', place: '', lat: '', lng: '', memo: '' };

/** 일정 목록과 추가 양식. 로그인한 사용자 본인의 문서에만 쓴다. */
export function TripList({ uid, trips }: { uid: string; trips: Trip[] }) {
  const [f, setF] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof EMPTY) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!f.title.trim() || !f.startDate) return setError('제목과 시작일은 꼭 적어 주세요.');
    const end = f.endDate || f.startDate;
    if (end < f.startDate) return setError('끝나는 날이 시작일보다 앞입니다.');
    const num = (v: string) => (v.trim() === '' || Number.isNaN(Number(v)) ? undefined : Number(v));
    const trip: TripInput = {
      title: f.title.trim(),
      startDate: f.startDate,
      endDate: end,
      scope: f.scope,
      regionCode: f.scope === 'domestic' ? f.regionCode || undefined : undefined,
      sigunguCode: f.scope === 'domestic' && f.regionCode === '11' ? f.sigunguCode || undefined : undefined,
      country: f.scope === 'overseas' ? f.country.trim() || undefined : undefined,
      place: f.place.trim() || undefined,
      lat: num(f.lat),
      lng: num(f.lng),
      memo: f.memo.trim() || undefined,
    };
    setBusy(true);
    try {
      await addTrip(uid, trip);
      setF(EMPTY);
    } catch (err) {
      console.error('[plans] 일정 저장 실패', err);
      setError(`저장하지 못했습니다: ${(err as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (t: Trip) => {
    if (!confirm(`「${t.title}」 일정을 지울까요?`)) return;
    try {
      await deleteTrip(uid, t.id);
    } catch (err) {
      console.error('[plans] 일정 삭제 실패', err);
      setError(`지우지 못했습니다: ${(err as Error).message}`);
    }
  };

  return (
    <>
      <form className={page.card} onSubmit={submit}>
        <div className={styles.form}>
          <label>제목<input value={f.title} onChange={set('title')} placeholder="예: 출장" /></label>
          <label>시작일<input type="date" value={f.startDate} onChange={set('startDate')} /></label>
          <label>끝나는 날<input type="date" value={f.endDate} onChange={set('endDate')} /></label>
          <label>
            국내 / 국외
            <select value={f.scope} onChange={set('scope')}>
              <option value="domestic">국내</option>
              <option value="overseas">국외</option>
            </select>
          </label>
          {f.scope === 'domestic' ? (
            <>
              <label>
                시도
                <select value={f.regionCode} onChange={set('regionCode')}>
                  <option value="">(고르지 않음)</option>
                  {PROVINCES.map(([c, n]) => <option key={c} value={c}>{n}</option>)}
                </select>
              </label>
              {f.regionCode === '11' && (
                <label>
                  자치구
                  <select value={f.sigunguCode} onChange={set('sigunguCode')}>
                    <option value="">(고르지 않음)</option>
                    {SEOUL_GU.map(([c, n]) => <option key={c} value={c}>{n}</option>)}
                  </select>
                </label>
              )}
            </>
          ) : (
            <label>나라<input value={f.country} onChange={set('country')} placeholder="예: 일본" /></label>
          )}
          <label>장소<input value={f.place} onChange={set('place')} /></label>
          <label>위도<input inputMode="decimal" value={f.lat} onChange={set('lat')} placeholder="선택" /></label>
          <label>경도<input inputMode="decimal" value={f.lng} onChange={set('lng')} placeholder="선택" /></label>
          <label className={styles.wide}>메모<input value={f.memo} onChange={set('memo')} /></label>
        </div>
        <div className={page.row}>
          <button className={page.btnPrimary} disabled={busy}>{busy ? '저장 중…' : '일정 추가'}</button>
          {error && <span className={page.error}>{error}</span>}
        </div>
      </form>

      {trips.length === 0 ? (
        <p className={page.muted}>이 보기에 해당하는 일정이 없습니다.</p>
      ) : (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr><th>기간</th><th>제목</th><th>위치</th><th>메모</th><th aria-label="지우기" /></tr>
            </thead>
            <tbody>
              {trips.map((t) => (
                <tr key={t.id}>
                  <td className={styles.nowrap}>{t.startDate === t.endDate ? t.startDate : `${t.startDate} ~ ${t.endDate}`}</td>
                  <td>{t.title}</td>
                  <td>{where(t)}</td>
                  <td className={styles.memo}>{t.memo}</td>
                  <td>
                    <button className={styles.del} title="지우기" aria-label={`${t.title} 지우기`} onClick={() => remove(t)}>
                      <svg className="ico ico-14" aria-hidden="true"><use href="/icons.svg#i-x" /></svg>
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
