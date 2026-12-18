import { useEffect, useMemo, useState } from 'react';
import { PlanReadOnly } from './PlanPage';
import { signInWithGoogle, signOutUser, type User } from '../services/firebase';
import { describeError } from '../services/planStore';
import { subscribeShare } from '../services/shareStore';
import { leftText, sharedPlan, untilText, type ShareDoc } from '../services/share';
import { loadJapaneseFont } from '../services/fonts';
import { isJapanRegion } from '../constants/regions';
import type { PlanView } from '../services/settings';
import page from './Page.module.css';
import s from './SharedPlanPage.module.css';

type State =
  | { kind: 'loading' }
  | { kind: 'ok'; share: ShareDoc }
  /** 링크가 없거나(끊김) 규칙이 막음(기한 지남 · 정한 계정이 아님) */
  | { kind: 'closed' }
  | { kind: 'error'; message: string };

const md = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`;

/**
 * 공유받은 플랜(주소 #s/{열쇠}): 로그인 없이(정한 계정이면 그 계정으로) 링크의 사본을 읽기만 한다.
 * 주인이 플랜을 고치면 사본이 바뀌어 여기도 따라 바뀐다. 기한이 지나면 규칙이 막고, 화면을 열어 둔 채여도 닫는다.
 */
export function SharedPlanPage({ token, user, onTitle }: { token: string; user: User | null; onTitle: (title: string) => void }) {
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [now, setNow] = useState(() => Date.now());
  const [view, setView] = useState<PlanView>('plan');

  // 로그인 상태가 바뀌면(정한 계정으로 로그인) 다시 읽는다
  useEffect(() => {
    setState({ kind: 'loading' });
    return subscribeShare(
      token,
      (share) => setState(share ? { kind: 'ok', share } : { kind: 'closed' }),
      (err) => {
        const code = (err as { code?: string }).code ?? '';
        if (code === 'permission-denied' || code === 'firestore/permission-denied') {
          setState({ kind: 'closed' });
          return;
        }
        console.error('[plans] 공유 플랜 읽기 실패', err);
        setState({ kind: 'error', message: describeError(err) });
      },
    );
  }, [token, user?.uid]);
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(t);
  }, []);

  const share = state.kind === 'ok' ? state.share : null;
  const live = share && share.expiresAt > now ? share : null;
  const plan = useMemo(() => (live ? sharedPlan(live) : null), [live?.token, live?.hash]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => onTitle(plan?.title ?? ''), [plan?.title, onTitle]);
  // 일본 일정이 있으면 일본어 글꼴(일본 한자가 네모로 보이지 않게)
  useEffect(() => {
    if (plan?.entries.some((e) => isJapanRegion(e.regionCode))) loadJapaneseFont();
  }, [plan]);

  if (state.kind === 'loading') return <p className={page.muted}>불러오는 중…</p>;
  if (state.kind === 'error') {
    return (
      <div className={page.gate}>
        <h2>플랜을 읽지 못했습니다</h2>
        <p>{state.message}</p>
      </div>
    );
  }
  if (!live || !plan) return <Closed user={user} expired={!!share} />;

  const sc = live.scope;
  return (
    <>
      <div className={s.bar}>
        <span className={s.tag}>공유받은 플랜</span>
        <span className={s.info}>
          읽기 전용 · {untilText(live.expiresAt)} 볼 수 있음({leftText(live.expiresAt, now)})
          {sc.from && sc.to ? ` · ${sc.from === sc.to ? md(sc.from) : `${md(sc.from)}~${md(sc.to)}`}만` : ''}
        </span>
        {plan.actual && (
          <div className={s.seg} role="group" aria-label="계획 · 실제 보기">
            <button type="button" aria-pressed={view === 'plan'} onClick={() => setView('plan')}>계획</button>
            <button type="button" aria-pressed={view === 'actual'} onClick={() => setView('actual')}>실제</button>
          </div>
        )}
      </div>
      <PlanReadOnly plan={plan} view={plan.actual ? view : 'plan'} />
    </>
  );
}

/** 열 수 없는 링크: 기한 지남 · 끊김 · 정한 계정이 아님(규칙은 셋을 구별해 알려 주지 않는다) */
function Closed({ user, expired }: { user: User | null; expired: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const login = async () => {
    setError(null);
    setBusy(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      const code = (err as { code?: string }).code ?? '';
      if (code !== 'auth/popup-closed-by-user' && code !== 'auth/cancelled-popup-request') {
        console.error('[plans] 로그인 실패', err);
        setError(`로그인하지 못했습니다 (${code || (err as Error).message}).`);
      }
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className={page.gate}>
      <h2>이 링크로는 플랜을 열 수 없습니다</h2>
      <p>
        {expired ? '링크의 기한이 지났습니다.' : '기한이 지났거나, 링크를 만든 사람이 끊었을 수 있습니다.'} 필요하면 보낸 사람에게 새 링크를 받아 주세요.
      </p>
      {!expired && (user ? (
        <>
          <p className={page.muted}>지금 로그인한 계정({user.email})으로는 열 수 없습니다. 정한 계정에만 열린 링크라면 그 계정으로 다시 로그인해 주세요.</p>
          <button className={page.btn} onClick={() => void signOutUser()}>로그아웃</button>
        </>
      ) : (
        <>
          <p className={page.muted}>정한 구글 계정에만 열린 링크라면 그 계정으로 로그인하면 열립니다.</p>
          <button className={page.btnPrimary} onClick={() => void login()} disabled={busy}>Google 계정으로 로그인</button>
        </>
      ))}
      {error && <p className={page.error}>{error}</p>}
    </div>
  );
}
