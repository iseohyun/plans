import { useState } from 'react';
import type { MapApp } from '../services/settings';
import { isOverseasTarget, openInMap, type MapTarget } from '../services/mapApp';
import { AVERAGE, REFUSED, ratingSites, shownRating, type Rating } from '../services/ratings';
import { parkingLine } from '../services/planCandidates';
import type { EntryDetails } from '../types/plan';
import styles from './Ratings.module.css';

/** 보일 평점 고르기: 전체 평균과, 후보들에 적힌 플랫폼마다 하나. 국내는 수집이 거부된 네이버를 흐리게 두고, 누르면 까닭을 펼친다 */
export function RatingPicker({ lists, site, overseas, refused, onChange }: { lists: Rating[][]; site: string; overseas: boolean; /** 거부된 날 */ refused?: string; onChange: (site: string) => void }) {
  const [why, setWhy] = useState(false);
  const sites = ratingSites(lists);
  const blocked = !overseas && !sites.includes(REFUSED);
  if (!sites.length && !blocked) return <p className={styles.none}>평점: 적어 둔 것이 없습니다</p>;
  return (
    <>
    <div className={styles.picker} role="group" aria-label="보일 평점">
      <span>평점</span>
      {(sites.length ? [AVERAGE, ...sites] : []).map((s) => (
        <button key={s} type="button" aria-pressed={siteIn(site, lists) === s} onClick={() => onChange(s)}>
          {s === AVERAGE ? '전체 평균' : s}
        </button>
      ))}
      {!sites.length && <span>적어 둔 것이 없습니다</span>}
      {blocked && (
        <button type="button" className={styles.refused} aria-expanded={why} title={`${REFUSED} 평점이 없는 까닭`} onClick={() => setWhy(!why)}>
          {REFUSED}
        </button>
      )}
    </div>
    {blocked && why && (
      <div className={styles.why}>
        <p><b>{REFUSED} 평점은 {refused ? `${refused}에 ` : ''}AI 수집이 거부되어 담지 못했습니다.</b></p>
        <p>{REFUSED}에 정성껏 쓴 리뷰는 이 앱으로 여행을 계획하는 다른 사람에게 쓰이지 못합니다. 카카오맵 · 구글 지도에 남긴 평점은 이곳에 모여 도움이 됩니다.</p>
      </div>
    )}
    </>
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

export const MAP_APP_TEXT: Record<MapApp, string> = { naver: '네이버', kakao: '카카오', google: '구글', apple: '애플' };

/** 주차가 되는지 한 줄. 적어 둔 것이 없으면 블로그에서 찾아보는 링크 */
export function ParkingNote({ place, overseas }: { place: { name: string; place?: string; memo?: string; details?: EntryDetails }; overseas: boolean }) {
  const p = parkingLine(place);
  if (p) return <span className={p.ok ? styles.parkOk : styles.park} title={p.text}>{p.text}</span>;
  const q = encodeURIComponent(`${place.place || place.name} ${overseas ? 'parking' : '주차'}`);
  return (
    <a
      className={styles.parkFind}
      data-no-hold
      href={overseas ? `https://www.google.com/search?q=${q}` : `https://search.naver.com/search.naver?ssc=tab.blog.all&query=${q}`}
      target="_blank"
      rel="noopener noreferrer"
    >
      주차 모름 · {overseas ? '구글' : '블로그'}에서 찾기
    </a>
  );
}

/** 지도 앱으로 여는 단추들. 해외는 구글 지도만. onOpen을 주면 바로 열지 않고 넘긴다(주차장 먼저 보이기) */
export function MapAppButtons({ target, label, onOpen }: { target: MapTarget; label: string; onOpen?: (app: MapApp) => void }) {
  if (typeof target.lat !== 'number' && !target.address) return null;
  return (
    <div className={styles.apps} role="group" aria-label={`${label} 지도 앱으로 열기`}>
      {APPS.filter((a) => a.id === 'google' || !isOverseasTarget(target)).map((a) => (
        <button key={a.id} type="button" title={`${a.text} 지도로 열기`} aria-label={`${label} ${a.text} 지도로 열기`} onClick={() => (onOpen ? onOpen(a.id) : openInMap(target, a.id))}>
          {a.text}
        </button>
      ))}
    </div>
  );
}
