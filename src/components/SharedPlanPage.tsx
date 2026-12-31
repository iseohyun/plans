import { useEffect, useMemo, useState } from 'react';
import { PlanReadOnly } from './PlanPage';
import { BYOS_GDRIVE_PROXY_URL, GDRIVE_PUBLIC_API_KEY, connectGoogleDrive, getDriveAccessToken, onDriveTokenChange, signInWithGoogle, signOutUser, type User } from '../services/firebase';
import { createPlanFromData, describeError, upsertLinkedPlanFromShare } from '../services/planStore';
import { subscribeShare } from '../services/shareStore';
import { leftText, sharedPlan, untilText, type ShareDoc } from '../services/share';
import {
  ShByos,
  byosRefLabel,
  exportPlanAsByosFile,
  hydrateByosPlan,
  parseByosShareToken,
} from '../services/byosPlan';
import type { ByosPlanData, ByosShareRef } from '../services/byos';
import { showToast } from '../services/toast';
import { loadJapaneseFont } from '../services/fonts';
import { isJapanRegion } from '../constants/regions';
import type { PlanView } from '../services/settings';
import { formatPlanHeaderMeta, type Plan } from '../types/plan';
import page from './Page.module.css';
import s from './SharedPlanPage.module.css';

type State =
  | { kind: 'loading' }
  | { kind: 'ok'; share: ShareDoc }
  | { kind: 'byos'; ref: ByosShareRef; plan: Plan; hydratedCount: number; linkedPlanId?: string }
  /** 링크가 없거나(끊김) 규칙이 막음(기한 지남 · 정한 계정이 아님) */
  | { kind: 'closed' }
  | { kind: 'error'; message: string };

const md = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`;

/**
 * 공유받은 플랜(#s/{열쇠} 또는 BYOS #s/z/... · #s/url/... · #s/gd/... · #s/od/...):
 * - 기존 Firestore 링크: 로그인 없이(정한 계정이면 그 계정으로) 링크의 사본을 읽기만 한다.
 * - BYOS 공유 링크: 표준 JSON을 불러와 파생 지역 정보를 자동 보강(Auto-Hydration)해 읽기 전용으로 표시한다.
 * - 로그인한 사용자는 「내 플랜으로 복사」로 본인 저장소에 바로 복제할 수 있다.
 */
export function SharedPlanPage({
  token,
  user,
  onTitle,
  onMeta,
  onImported,
}: {
  token: string;
  user: User | null;
  onTitle: (title: string) => void;
  onMeta?: (meta: string) => void;
  onImported?: (planId: string) => void;
}) {
  const byosRef = useMemo(() => parseByosShareToken(token), [token]);
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [now, setNow] = useState(() => Date.now());
  const [view, setView] = useState<PlanView>('plan');
  const [copyBusy, setCopyBusy] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [retryTick, setRetryTick] = useState(0);

  useEffect(() => onDriveTokenChange(() => setRetryTick((n) => n + 1)), []);

  // BYOS 공유 링크 또는 기존 Firestore 공유 링크 로드
  useEffect(() => {
    if (byosRef) {
      let alive = true;
      setState({ kind: 'loading' });
      (async () => {
        try {
          const doc = await ShByos.loadSharedJson<ByosPlanData>(byosRef, {
            expectedKind: 'plan',
            gdriveApiKey: GDRIVE_PUBLIC_API_KEY,
            gdriveProxyUrl: BYOS_GDRIVE_PROXY_URL || undefined,
            accessToken: getDriveAccessToken() ?? undefined,
          });
          const { plan, hydratedCount } = await hydrateByosPlan(doc);
          if (!alive) return;
          // SH BYOS 표준: 실시간 공유 링크(#s/gd/ · #s/od/ · #s/gh/ · #s/url/) 접속 시
          // 비로그인 포함 로컬 저장소(사이드바 목록)에 자동 연동 저장 · 최신화한다.
          let linkedPlanId: string | undefined;
          if (byosRef.type !== 'z') {
            try {
              const saved = await upsertLinkedPlanFromShare(user?.uid ?? 'local', `#s/${token}`, doc, plan);
              linkedPlanId = saved.planId;
              if (saved.created) {
                showToast('일정 목록에 자동 저장·연동되었습니다 (사이드바에서 새로고침으로 최신화 가능)');
              } else if (saved.updated) {
                showToast('연동된 원본 일정의 최신 내용을 반영했습니다');
              }
            } catch (saveErr) {
              console.warn('[plans] 공유 플랜 자동 연동 저장 실패', saveErr);
            }
          }
          if (!alive) return;
          setState({ kind: 'byos', ref: byosRef, plan, hydratedCount, linkedPlanId });
        } catch (err) {
          if (!alive) return;
          console.error('[plans] BYOS 공유 플랜 읽기 실패', err);
          setState({
            kind: 'error',
            message: err instanceof Error ? err.message : String(err),
          });
        }
      })();
      return () => {
        alive = false;
      };
    }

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
  }, [token, byosRef, user?.uid, retryTick]);

  useEffect(() => {
    if (byosRef) return;
    const t = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(t);
  }, [byosRef]);

  const share = state.kind === 'ok' ? state.share : null;
  const live = share && share.expiresAt > now ? share : null;
  const firestorePlan = useMemo(() => (live ? sharedPlan(live) : null), [live?.token, live?.hash]); // eslint-disable-line react-hooks/exhaustive-deps
  const plan = state.kind === 'byos' ? state.plan : firestorePlan;

  useEffect(() => onTitle(plan?.title ?? ''), [plan?.title, onTitle]);
  useEffect(() => {
    onMeta?.(plan ? formatPlanHeaderMeta(plan.owner?.name, plan.updatedAt) ?? '' : '');
  }, [plan, onMeta]);
  // 일본 일정이 있으면 일본어 글꼴(일본 한자가 네모로 보이지 않게)
  useEffect(() => {
    if (plan?.entries.some((e) => isJapanRegion(e.regionCode))) loadJapaneseFont();
  }, [plan]);

  const copyToMyPlans = async (target: Plan) => {
    setCopyBusy(true);
    try {
      const nowIso = new Date().toISOString();
      const isLiveByos = state.kind === 'byos' && state.ref.type !== 'z';
      const id = await createPlanFromData(user?.uid ?? 'local', {
        title: target.title,
        travelers: target.travelers,
        entries: target.entries,
        stays: target.stays,
        actual: target.actual,
        ...(isLiveByos
          ? {
              importedFrom: {
                ref: `#s/${token}`,
                title: target.title,
                rev: target.rev ?? 1,
                remoteRev: target.rev ?? 1,
                importedAt: nowIso,
                lastCheckedAt: nowIso,
                status: 'linked' as const,
              },
            }
          : {}),
      });
      showToast(
        isLiveByos
          ? '내 플랜으로 복사했습니다 (링크 연동됨 · 추후 원본 업데이트 감지)'
          : '내 플랜으로 복사했습니다 (스냅샷 사본 · 추후 원본 변경은 자동 반영되지 않음)',
      );
      onImported?.(id);
    } catch (err) {
      console.error('[plans] 공유 플랜 복사 실패', err);
      showToast(`복사하지 못했습니다: ${describeError(err)}`);
    } finally {
      setCopyBusy(false);
    }
  };

  const downloadJson = (target: Plan) => {
    const { filename } = exportPlanAsByosFile(target);
    showToast(`${filename} 저장됨`);
  };

  const retryWithGoogle = async () => {
    setAuthBusy(true);
    try {
      await connectGoogleDrive();
      setRetryTick((n) => n + 1);
    } catch (err) {
      const code = (err as { code?: string }).code ?? '';
      if (code !== 'auth/popup-closed-by-user' && code !== 'auth/cancelled-popup-request') {
        showToast(`Google 연결 실패: ${describeError(err)}`);
      }
    } finally {
      setAuthBusy(false);
    }
  };

  if (state.kind === 'loading') return <p className={page.muted}>불러오는 중…</p>;
  if (state.kind === 'error') {
    const isGd = byosRef?.type === 'gd';
    return (
      <div className={page.gate}>
        <h2>플랜을 읽지 못했습니다</h2>
        <p>{state.message}</p>
        {isGd && (
          <>
            <p className={page.muted}>
              본인 또는 공유 권한이 있는 Google 계정으로 연결하면 열 수 있습니다. (카카오톡 등 인앱 브라우저에서는 외부 브라우저로 열기 후 로그인해 주세요.)
            </p>
            <button type="button" className={page.btnPrimary} disabled={authBusy} onClick={() => void retryWithGoogle()}>
              {authBusy ? '연결 중…' : 'Google 계정으로 다시 열기'}
            </button>
          </>
        )}
      </div>
    );
  }

  if (state.kind === 'byos' && plan) {
    const isLinkedLive = state.ref.type !== 'z' && !!state.linkedPlanId;
    return (
      <>
        <div className={s.bar}>
          <span className={s.tag}>{isLinkedLive ? '연동된 BYOS' : '공유받은 BYOS'}</span>
          <span className={s.info}>
            읽기 전용 · {byosRefLabel(state.ref.type)} · 일정 {plan.entries.length}개
            {state.hydratedCount > 0 ? ` · 지역 ${state.hydratedCount}건 자동 보강` : ''}
          </span>
          <div className={s.actions}>
            <button type="button" className={s.actionBtn} onClick={() => downloadJson(plan)}>
              .plan.json 저장
            </button>
            {isLinkedLive ? (
              <>
                <button
                  type="button"
                  className={s.actionBtn}
                  onClick={() => setRetryTick((n) => n + 1)}
                >
                  새로고침
                </button>
                <button
                  type="button"
                  className={`${s.actionBtn} ${s.actionPrimary}`}
                  onClick={() => onImported?.(state.linkedPlanId!)}
                >
                  내 목록에서 열기
                </button>
              </>
            ) : (
              <button
                type="button"
                className={`${s.actionBtn} ${s.actionPrimary}`}
                disabled={copyBusy}
                onClick={() => void copyToMyPlans(plan)}
              >
                {copyBusy ? '복사 중…' : '내 플랜으로 복사'}
              </button>
            )}
            {plan.actual && (
              <div className={s.seg} role="group" aria-label="계획 · 실제 보기">
                <button type="button" aria-pressed={view === 'plan'} onClick={() => setView('plan')}>계획</button>
                <button type="button" aria-pressed={view === 'actual'} onClick={() => setView('actual')}>실제</button>
              </div>
            )}
          </div>
        </div>
        <PlanReadOnly plan={plan} view={plan.actual ? view : 'plan'} />
      </>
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
        <div className={s.actions}>
          <button type="button" className={s.actionBtn} onClick={() => downloadJson(plan)}>
            .plan.json
          </button>
          <button
            type="button"
            className={s.actionBtn}
            disabled={copyBusy}
            onClick={() => void copyToMyPlans(plan)}
          >
            {copyBusy ? '복사 중…' : '내 플랜으로 복사'}
          </button>
          {plan.actual && (
            <div className={s.seg} role="group" aria-label="계획 · 실제 보기">
              <button type="button" aria-pressed={view === 'plan'} onClick={() => setView('plan')}>계획</button>
              <button type="button" aria-pressed={view === 'actual'} onClick={() => setView('actual')}>실제</button>
            </div>
          )}
        </div>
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
