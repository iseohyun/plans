import { useEffect } from 'react';
import { JAPAN_GEO_CREDIT, KOREA_GEO_CREDIT } from '../services/geo';
import { ROADS_CREDIT } from '../services/roads';
import { loadJapaneseFont } from '../services/fonts';
import page from './Page.module.css';

/**
 * 사용된 오픈소스 · 지도 출처(WebApp Common GUI 「지도」 · 「화면」 정보 서랍).
 * 보조 페이지 제목은 헤더에 표시되므로 본문 상단에 중복 h2를 두지 않는다.
 */
export function OpenSourcePage() {
  useEffect(() => loadJapaneseFont(), []);
  return (
    <div className={page.page}>
      <div className={page.card}>
        <h3>지도 자료 · 출처</h3>
        <dl className={page.kv}>
          <dt>지도 저장소</dt>
          <dd>
            <a href="https://github.com/iseohyun/geo" target="_blank" rel="noreferrer">iseohyun/geo</a> (행정경계 · 세계지도 · 큰길 그래프)
          </dd>
          <dt>국내 경계</dt>
          <dd>{KOREA_GEO_CREDIT}</dd>
          <dt>일본 경계</dt>
          <dd><span lang="ja">{JAPAN_GEO_CREDIT}</span> (CC BY 4.0)</dd>
          <dt>세계지도</dt>
          <dd>Made with Natural Earth (Public Domain)</dd>
          <dt>도로 · 거리 지도</dt>
          <dd>
            {ROADS_CREDIT} · 거리 지도 타일{' '}
            <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap 기여자</a> (ODbL)
          </dd>
          <dt>주소 검색</dt>
          <dd>
            Nominatim (OpenStreetMap). 「찾기」를 눌렀을 때만 검색어를 보냅니다.{' '}
            <a href="https://operations.osmfoundation.org/policies/nominatim/" target="_blank" rel="noreferrer">이용 규칙</a>
          </dd>
        </dl>
      </div>
      <div className={page.card}>
        <h3>라이브러리 · 아이콘 · 글꼴</h3>
        <dl className={page.kv}>
          <dt>React / Vite</dt>
          <dd>React 18 (MIT) · Vite 5 (MIT) · TypeScript (Apache-2.0)</dd>
          <dt>Leaflet</dt>
          <dd>Leaflet 1.9 (BSD-2-Clause) — 거리 지도 렌더링</dd>
          <dt>Firebase</dt>
          <dd>Firebase Web SDK (Apache-2.0) — Google 로그인 · Firestore</dd>
          <dt>아이콘</dt>
          <dd>Lucide Icons 기반 선형 SVG 아이콘 (ISC)</dd>
          <dt>글꼴</dt>
          <dd>IBM Plex Sans KR · Noto Serif KR · Noto Sans JP (SIL OFL 1.1)</dd>
          <dt>화면 표준</dt>
          <dd>WebApp Common GUI (Plans 계열)</dd>
        </dl>
      </div>
    </div>
  );
}
