import { useState } from 'react';
import { signInWithGoogle, signOutUser, type User } from '../services/firebase';
import page from './Page.module.css';

/** 로그인 페이지. Google 계정만 지원한다. 사용자가 창을 닫은 경우에는 아무 말도 하지 않는다. */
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
      <h2>{user ? '계정' : '로그인'}</h2>
      {user ? (
        <div className={page.card}>
          <dl className={page.kv}>
            <dt>이름</dt><dd>{user.displayName ?? '(이름 없음)'}</dd>
            <dt>메일</dt><dd>{user.email}</dd>
          </dl>
          <div className={page.row}>
            <button className={page.btn} onClick={() => signOutUser()}>로그아웃</button>
          </div>
        </div>
      ) : (
        <div className={page.card}>
          <p className={page.muted}>일정과 위치는 로그인한 본인에게만 보입니다.</p>
          <div className={page.row}>
            <button className={page.btnPrimary} onClick={login} disabled={busy}>Google 계정으로 로그인</button>
          </div>
          {error && <p className={page.error}>{error}</p>}
        </div>
      )}
    </div>
  );
}
