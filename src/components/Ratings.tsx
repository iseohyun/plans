import type { MapApp } from '../services/settings';
import { isOverseasTarget, openInMap, type MapTarget } from '../services/mapApp';
import { AVERAGE, ratingSites, shownRating, type Rating } from '../services/ratings';
import styles from './Ratings.module.css';

/** 보일 평점 고르기: 전체 평균과, 후보들에 적힌 플랫폼마다 하나 */
export function RatingPicker({ lists, site, onChange }: { lists: Rating[][]; site: string; onChange: (site: string) => void }) {
  const sites = ratingSites(lists);
  if (!sites.length) return <p className={styles.none}>평점: 적어 둔 것이 없습니다</p>;
  return (
    <div className={styles.picker} role="group" aria-label="보일 평점">
      <span>평점</span>
      {[AVERAGE, ...sites].map((s) => (
        <button key={s} type="button" aria-pressed={siteIn(site, lists) === s} onClick={() => onChange(s)}>
          {s === AVERAGE ? '전체 평균' : s}
        </button>
      ))}
    </div>
  );
}

/** 고른 플랫폼이 이 후보들에 없으면 전체 평균 */
export const siteIn = (site: string, lists: Rating[][]) => (ratingSites(lists).includes(site) ? site : AVERAGE);

/** 평점 막대(5점 만점). 없으면 「평점 없음」 */
export function RatingBar({ list, site }: { list: Rating[]; site: string }) {
  const r = shownRating(list, site);
  return (
    <span className={styles.rating}>
      <span className={styles.track} aria-hidden="true">{r && <span style={{ width: `${(r.five / 5) * 100}%` }} />}</span>
      <span className={r ? styles.score : styles.noScore}>{r ? r.text : '평점 없음'}</span>
    </span>
  );
}

const APPS: { id: MapApp; text: string }[] = [
  { id: 'naver', text: '네이버' },
  { id: 'kakao', text: '카카오' },
  { id: 'google', text: '구글' },
];

/** 지도 앱으로 여는 단추들. 해외는 구글 지도만 */
export function MapAppButtons({ target, label }: { target: MapTarget; label: string }) {
  if (typeof target.lat !== 'number' && !target.address) return null;
  return (
    <div className={styles.apps} role="group" aria-label={`${label} 지도 앱으로 열기`}>
      {APPS.filter((a) => a.id === 'google' || !isOverseasTarget(target)).map((a) => (
        <button key={a.id} type="button" title={`${a.text} 지도로 열기`} aria-label={`${label} ${a.text} 지도로 열기`} onClick={() => openInMap(target, a.id)}>
          {a.text}
        </button>
      ))}
    </div>
  );
}
