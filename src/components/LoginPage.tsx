import { useState } from 'react';
import { signInWithGoogle, signOutUser, type User } from '../services/firebase';
import { SampleButton } from './SampleButton';
import page from './Page.module.css';

/**
 * 로그인 페이지. Google 계정만 지원하며, 추가 서비스(문의)는 <hr> 아래에 둔다(WebApp Common GUI 「로그인」).
 * 보조 페이지 제목은 헤더에 표시되므로 본문 상단에 중복 h2를 두지 않는다.
 */
export function LoginPage({ user, onDone }: { user: User | null; onDone: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const login = async () => {
    setError(null);
    setBusy(true);
    try {
      await signInWithGoogle();
      onDone();
    } catch (err) {
      const code = (err as { code?: string }).code ?? '';
      if (code !== 'auth/popup-closed-by-user' && code !== 'auth/cancelled-popup-request') {
        console.error('[plans] 로그인 실패', err);
        setError(`로그인하지 못했습니다 (${code || (err as Error).message}). 잠시 뒤 다시 시도해 주세요.`);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={page.page}>
      {user ? (
        <div className={page.card}>
          <dl className={page.kv}>
            <dt>이름</dt><dd>{user.displayName ?? '(이름 없음)'}</dd>
            <dt>메일</dt><dd>{user.email}</dd>
          </dl>
          <div className={page.row}>
            <button className={page.btn} onClick={() => signOutUser()}>로그아웃</button>
          </div>
          <hr style={{ border: 0, borderTop: '1px solid var(--line)', margin: '14px 0' }} />
          <div className={page.row}>
            <a className={page.btn} href="mailto:iseohyun@naver.com?subject=%5BPlans%5D%20%EB%AC%B8%EC%9D%98">메일 문의</a>
          </div>
        </div>
      ) : (
        <div className={page.card}>
          <p className={page.muted}>일정과 위치는 로그인한 본인에게만 보입니다.</p>
          <div className={page.row}>
            <button className={page.btnPrimary} onClick={login} disabled={busy}>Google 계정으로 로그인</button>
          </div>
          {error && <p className={page.error}>{error}</p>}
          <SampleButton />
          <hr style={{ border: 0, borderTop: '1px solid var(--line)', margin: '14px 0' }} />
          <div className={page.row}>
            <a className={page.btn} href="mailto:iseohyun@naver.com?subject=%5BPlans%5D%20%EB%AC%B8%EC%9D%98">메일 문의</a>
          </div>
        </div>
      )}
    </div>
  );
}
