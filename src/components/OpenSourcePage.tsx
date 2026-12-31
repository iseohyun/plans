import { FARE_SOURCES } from '../services/japanFare';
import { useEffect } from 'react';
import { JAPAN_GEO_CREDIT, KOREA_GEO_CREDIT } from '../services/geo';
import { ROADS_CREDIT } from '../services/roads';
import { loadJapaneseFont } from '../services/fonts';
import page from './Page.module.css';

/**
 * 사용된 오픈소스 · 지도/교통 자료 출처(WebApp Common GUI 「화면」 · 「지도 자료」 표준).
 * 카테고리별 2열 표(| 항목 | 내용(출처+버전)+라이선스 |) 형식을 따른다.
 * 보조 페이지 제목은 헤더에 표시되므로 본문 상단에 중복 h2를 두지 않는다.
 */
export function OpenSourcePage() {
  useEffect(() => loadJapaneseFont(), []);
  return (
    <div className={page.page}>
      <div className={page.card}>
        <h3>지도 자료 · 출처</h3>
        <table className={page.kvTable}>
          <thead>
            <tr>
              <th>항목</th>
              <th>내용</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>지도 저장소</td>
              <td>
                <a href="https://github.com/iseohyun/geo" target="_blank" rel="noreferrer">iseohyun/geo</a>{' '}
                (<code>catalog.json 2026-12-22</code>, 행정경계 · 세계지도 · 큰길 그래프) · 코드 MIT
              </td>
            </tr>
            <tr>
              <td>국내 경계</td>
              <td>{KOREA_GEO_CREDIT} (<code>ver20261001</code>)</td>
            </tr>
            <tr>
              <td>일본 경계</td>
              <td>
                <span lang="ja">{JAPAN_GEO_CREDIT}</span> (N03 <code>2026-01-01</code> 기준) · CC BY 4.0
              </td>
            </tr>
            <tr>
              <td>세계 · 나라별 경계</td>
              <td>
                Made with <a href="https://www.naturalearthdata.com/" target="_blank" rel="noreferrer">Natural Earth</a>{' '}
                (<code>5.1.1</code>, Public Domain) ·{' '}
                <a href="https://www.geoboundaries.org/" target="_blank" rel="noreferrer">geoBoundaries gbOpen</a>{' '}
                (<code>current</code>, 단계별 CC BY / CC BY-SA / ODbL) · Wikidata (CC0 1.0)
              </td>
            </tr>
            <tr>
              <td>도로 · 거리 지도</td>
              <td>
                {ROADS_CREDIT} (Geofabrik 매일 갱신) · 거리 지도 타일{' '}
                <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap 기여자</a>{' '}
                (ODbL 1.0)
              </td>
            </tr>
            <tr>
              <td>주소 검색</td>
              <td>
                국내: 카카오맵 주소 · 장소 검색(키를 넣은 판만). 해외이거나 못 찾으면{' '}
                Nominatim (OpenStreetMap, ODbL 1.0) — 「찾기」를 눌렀을 때만 검색어 전송 ·{' '}
                <a href="https://operations.osmfoundation.org/policies/nominatim/" target="_blank" rel="noreferrer">이용 규칙</a>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <div className={page.card}>
        <h3>교통 자료 · 출처</h3>
        <table className={page.kvTable}>
          <thead>
            <tr>
              <th>항목</th>
              <th>내용</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>교통 저장소</td>
              <td>
                <a href="https://github.com/iseohyun/transit" target="_blank" rel="noreferrer">iseohyun/transit</a>{' '}
                (<code>catalog.json 2026-12-22</code>, 전 세계 공항 · 한국/일본/대만/태국 철도·도시철도·버스·주차장) · 코드 MIT
              </td>
            </tr>
            <tr>
              <td>공항 목록</td>
              <td>
                <a href="https://ourairports.com/data/" target="_blank" rel="noreferrer">OurAirports Open Data</a>{' '}
                (<code>rolling</code>, 전 세계 민간 공항 5,275곳) · Public Domain
              </td>
            </tr>
            <tr>
              <td>철도 · 도시철도 · 터미널 · 해외 주차장</td>
              <td>
                <a href="https://download.geofabrik.de/" target="_blank" rel="noreferrer">Geofabrik OpenStreetMap</a>{' '}
                나라별 추출본 (매일 갱신, © OpenStreetMap contributors) · ODbL 1.0
              </td>
            </tr>
            <tr>
              <td>한국 열차 · 고속/시외버스 · 국내항공 · 정류장</td>
              <td>
                국토교통부 TAGO (<code>2026-12</code> 스냅샷) · 전국 버스정류장 위치정보 (<code>2026-11-09</code> CSV) · 공공누리 제1유형 (KOGL Type 1)
              </td>
            </tr>
            <tr>
              <td>한국 도시철도 · 국제선 스케줄 · 공항버스</td>
              <td>
                국토교통부 · 국가철도공단 도시철도 표준데이터 (<code>2026-06-30</code> XLSX) · 인천국제공항공사 (<code>2026 동계 시즌</code>) · 한국공항공사 (<code>2026-09-16</code> CSV / <code>2026-12</code> 스냅샷) · 공공누리 제1유형 (KOGL Type 1)
              </td>
            </tr>
            <tr>
              <td>일본 철도 편 찾기</td>
              <td>
                <a href="https://transitous.org/sources/" target="_blank" rel="noreferrer">Transitous</a>{' '}
                (공개 길찾기, 자료마다 이용 조건이 다름) ·{' '}
                <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a>{' '}
                — 일본 구간에서 「대중교통」 · 「KTX · 기차」를 골랐을 때만 두 지점의 좌표와 시각 전송
              </td>
            </tr>
            <tr>
              <td>일본 예상 요금</td>
              <td>
                {Object.values(FARE_SOURCES).map((s, i) => (
                  <span key={s.url}>
                    {i > 0 && ' · '}
                    <a href={s.url} target="_blank" rel="noreferrer">{s.name}</a>({s.since} 요금, {s.checkedOn} 확인)
                  </span>
                ))}{' '}
                — 공개된 숫자로 앱이 셈한 예상값이며 두 회사가 낸 값이 아님
              </td>
            </tr>
            <tr>
              <td>한국 주차장</td>
              <td>
                행정안전부 전국주차장정보표준데이터 (<code>2026-12</code> CSV) · 공공누리 제1유형 (KOGL Type 1)
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <div className={page.card}>
        <h3>라이브러리 · 아이콘 · 글꼴</h3>
        <table className={page.kvTable}>
          <thead>
            <tr>
              <th>항목</th>
              <th>내용</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>React / Vite</td>
              <td>React 18.3 (MIT) · Vite 5.4 (MIT) · TypeScript 5.6 (Apache-2.0)</td>
            </tr>
            <tr>
              <td>Leaflet</td>
              <td>Leaflet 1.9.4 (BSD-2-Clause) — 거리 지도 렌더링</td>
            </tr>
            <tr>
              <td>Firebase</td>
              <td>Firebase Web SDK 13.4 (Apache-2.0) — Google 로그인 · Firestore</td>
            </tr>
            <tr>
              <td>아이콘</td>
              <td>Lucide Icons 기반 선형 SVG 아이콘 (ISC)</td>
            </tr>
            <tr>
              <td>글꼴</td>
              <td>IBM Plex Sans KR · Noto Serif KR · Noto Sans JP (SIL OFL 1.1)</td>
            </tr>
            <tr>
              <td>화면 · 데이터 표준</td>
              <td>WebApp Common GUI (Plans 계열) · SH BYOS (sh-byos/1.0)</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}
