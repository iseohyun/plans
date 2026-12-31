import { useState } from 'react';
import { googlePopup } from '../services/firebase';
import { appLoginUrl } from '../services/appLogin';
import page from './Page.module.css';

const box = { minHeight: '100dvh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 16, padding: 24, textAlign: 'center' } as const;

/** 안드로이드 앱이 크롬에서 여는 로그인 화면(/?applogin=표) */
export function AppLoginPage({ nonce }: { nonce: string }) {
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const login = async () => {
    setBusy(true);
    setError('');
    try {
      const { idToken, accessToken } = await googlePopup();
      if (!idToken || !accessToken) throw new Error('구글에서 로그인 정보를 받지 못했습니다');
      const next = appLoginUrl({ nonce, id: idToken, access: accessToken });
      setUrl(next);
      location.href = next;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <main style={box}>
      <h1 style={{ fontSize: 20, margin: 0 }}>Plans 앱 로그인</h1>
      {url ? (
        <>
          <p style={{ margin: 0 }}>로그인했습니다. 앱으로 돌아가지 않으면 눌러 주세요.</p>
          <a className={page.btnPrimary} href={url}>앱으로 돌아가기</a>
        </>
      ) : (
        <>
          <p style={{ margin: 0 }}>Google 계정으로 로그인하면 Plans 앱에 연결됩니다.</p>
          <button type="button" className={page.btnPrimary} disabled={busy} onClick={() => void login()}>
            {busy ? '로그인하는 중…' : 'Google 계정으로 로그인'}
          </button>
        </>
      )}
      {error && <p role="alert" style={{ margin: 0, color: 'var(--alert)' }}>{error}</p>}
    </main>
  );
}
