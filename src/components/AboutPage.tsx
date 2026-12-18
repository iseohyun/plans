import { useEffect, useState } from 'react';
import { BUILD_TAG, SEMVER } from '../version';
import { checkUpdate, type UpdateResult } from '../services/update';
import { JAPAN_GEO_CREDIT, KOREA_GEO_CREDIT } from '../services/geo';
import { ROADS_CREDIT } from '../services/roads';
import { loadJapaneseFont } from '../services/fonts';
import page from './Page.module.css';
import styles from './AboutPage.module.css';

export function AboutPage() {
  /** 「새 업데이트 확인」 결과(누르기 전 null) */
  const [result, setResult] = useState<UpdateResult | { kind: 'error'; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  // 일본 경계 출처(数 · 値 …)가 네모로 보이지 않게 일본어 글꼴을 붙인다
  useEffect(() => loadJapaneseFont(), []);
  const check = async () => {
    setBusy(true);
    try {
      setResult(await checkUpdate());
    } catch (err) {
      console.warn('[plans] 새 판 확인 실패', err);
      setResult({ kind: 'error', message: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={page.page}>
      <div className={styles.head}>
        <h2 className={styles.title}>문서 정보</h2>
        <button className={`${page.btn} ${styles.checkBtn}`} onClick={check} disabled={busy}>
          {busy ? '확인 중…' : '새 업데이트 확인'}
        </button>
      </div>
      {result && (
        <div className={styles.status} role="status">
          {result.kind === 'newer' ? (
            <>
              <span className={styles.newer}>새 버전({result.tag})이 있습니다.</span>
              <button className={`${page.btnPrimary} ${styles.reloadBtn}`} onClick={() => location.reload()}>새로 고침</button>
            </>
          ) : result.kind === 'latest' ? (
            <span className={page.muted}>최신 버전입니다({result.tag}).</span>
          ) : result.kind === 'older' ? (
            <span className={page.muted}>지금 판({BUILD_TAG})이 서버 판({result.tag})보다 새것입니다.</span>
          ) : result.kind === 'unknown' ? (
            <span className={page.muted}>개발 서버에서는 확인할 수 없습니다(배포한 사이트에서 확인해 주세요).</span>
          ) : (
            <span className={styles.fail}>확인하지 못했습니다: {result.message}</span>
          )}
        </div>
      )}
      <div className={page.card}>
        <p>개인 이동 일정과 위치를 지도와 히스토리 그래프로 요약합니다. 일정은 로그인한 본인만 읽고 쓸 수 있습니다.</p>
        <dl className={page.kv}>
          <dt>정식 버전</dt><dd>v{SEMVER}</dd>
          <dt>빌드 표시</dt><dd>{BUILD_TAG}</dd>
          <dt>화면 틀</dt><dd>WebApp Common GUI v0.6.5</dd>
          <dt>지도</dt>
          <dd>
            지도 자료 저장소{' '}
            <a href="https://github.com/iseohyun/geo" target="_blank" rel="noreferrer">iseohyun/geo</a>에서 받습니다.
            <br />국내 {KOREA_GEO_CREDIT}
            <br />일본 행정구역: <span lang="ja">{JAPAN_GEO_CREDIT}</span>
            <br />이웃 나라 땅: Made with Natural Earth
            <br />{ROADS_CREDIT} · 거리 지도 © OpenStreetMap 기여자
          </dd>
          <dt>주소 검색</dt>
          <dd>
            Nominatim(OpenStreetMap). 「찾기」를 눌렀을 때만 검색어를 보냅니다.{' '}
            <a href="https://operations.osmfoundation.org/policies/nominatim/" target="_blank" rel="noreferrer">이용 규칙</a>
          </dd>
        </dl>
      </div>
      <div className={page.card}>
        <strong>변경 이력</strong>
        <p className={page.muted}>v0.2.0 · 2026-12-19 · 추가: 지도 미리 받기(설정 「지도 미리 받기」 · 「저장한 지도 자료」, 「지금 받기」), 플랜마다 「지도 받기(오프라인)」, 좁은 화면 home의 「지도 붙이기」. 바꿈: 통신이 없어도 저장해 둔 화면으로 열림, 앱 아이콘(이미 설치했다면 앱을 지우고 다시 설치해야 새 아이콘이 보입니다)</p>
        <p className={page.muted}>v0.1.0 · 2026-12-04 · 추가: 화면 틀, 위치로 보기 · 날짜로 보기, 지도, 히스토리 그래프, Google 로그인</p>
      </div>
    </div>
  );
}
