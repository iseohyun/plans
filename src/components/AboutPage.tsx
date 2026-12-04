import { BUILD_TAG, SEMVER } from '../version';
import page from './Page.module.css';

export function AboutPage() {
  return (
    <div className={page.page}>
      <h2>문서 정보</h2>
      <div className={page.card}>
        <p>개인 이동 일정과 위치를 지도와 히스토리 그래프로 요약합니다. 일정은 로그인한 본인만 읽고 쓸 수 있습니다.</p>
        <dl className={page.kv}>
          <dt>정식 버전</dt><dd>v{SEMVER}</dd>
          <dt>빌드 표시</dt><dd>{BUILD_TAG}</dd>
          <dt>화면 틀</dt><dd>WebApp Common GUI v0.5.9</dd>
          <dt>지도</dt><dd>행정경계 자료(Korea Events와 같은 자료), © OpenStreetMap 기여자</dd>
          <dt>주소 검색</dt>
          <dd>
            Nominatim(OpenStreetMap). 「찾기」를 눌렀을 때만 검색어를 보냅니다.{' '}
            <a href="https://operations.osmfoundation.org/policies/nominatim/" target="_blank" rel="noreferrer">이용 규칙</a>
          </dd>
        </dl>
      </div>
      <div className={page.card}>
        <strong>변경 이력</strong>
        <p className={page.muted}>v0.1.0 · 2026-12-04 · 추가: 화면 틀, 위치로 보기 · 날짜로 보기, 지도, 히스토리 그래프, Google 로그인</p>
      </div>
    </div>
  );
}
