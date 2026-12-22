import { useState } from 'react';
import { BUILD_TAG, SEMVER } from '../version';
import { checkUpdate, type UpdateResult } from '../services/update';
import page from './Page.module.css';
import styles from './AboutPage.module.css';

/**
 * 사이트 소개 (WebApp Common GUI 정보 서랍 › 사이트 소개).
 * 보조 페이지 제목은 헤더에 표시되므로 본문 상단에 중복 h2를 두지 않는다.
 * 지도 출처·라이선스는 「사용된 오픈소스」 페이지에 모아 노출한다.
 */
export function AboutPage() {
  /** 「새 업데이트 확인」 결과(누르기 전 null) */
  const [result, setResult] = useState<UpdateResult | { kind: 'error'; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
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
        <span className={styles.title}>개인 이동 일정과 위치를 지도·타임라인·히스토리로 요약합니다.</span>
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
        <p>개인 이동 일정과 위치를 지도와 1년 히스토리 그래프로 정리합니다. 일정은 로그인한 본인만 읽고 쓸 수 있습니다.</p>
        <dl className={page.kv}>
          <dt>정식 버전</dt><dd>v{SEMVER}</dd>
          <dt>빌드 표시</dt><dd>{BUILD_TAG}</dd>
          <dt>화면 표준</dt><dd>WebApp Common GUI (Plans 계열)</dd>
          <dt>저작권</dt><dd>© iseohyun</dd>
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
