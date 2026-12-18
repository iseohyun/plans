import { useEffect, useRef, useState } from 'react';
import { watchAuth, type User } from './firebase';
import { describeError, subscribePlans } from './planStore';
import { buildShareCopy, shareHash, type ShareDoc } from './share';
import { deleteShare, subscribeMyShares, writeShareCopy } from './shareStore';
import type { Plan } from '../types/plan';

export function useAuthUser() {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(
    () =>
      watchAuth((u) => {
        setUser(u);
        setReady(true);
      }),
    [],
  );
  return { user, ready };
}

/** 로그인하기 전에는 아무것도 읽지 않는다. loaded는 첫 응답(또는 오류)을 받았는지. */
export function usePlans(uid: string | null) {
  const [plans, setPlans] = useState<Plan[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    setPlans([]);
    setError(null);
    setLoaded(false);
    if (!uid) return;
    return subscribePlans(
      uid,
      (p) => {
        setPlans(p);
        setError(null);
        setLoaded(true);
      },
      (err) => {
        console.error('[plans] 플랜 읽기 실패', err);
        setError(describeError(err));
        setLoaded(true);
      },
    );
  }, [uid]);
  return { plans, error, loaded };
}

/**
 * 내 공유 링크(모든 플랜)와 사본 맞추기: 플랜이 바뀌면 살아 있는 링크의 사본을 새로 쓰고(받은 사람도 최신을 봄),
 * 기한이 지난 링크는 지운다(규칙이 이미 막고 있어 목록만 정리).
 * ready: 플랜 목록을 오류 없이 받았을 때(주인). 받은 사람 · 로그인 전에는 읽지 않는다.
 * 지운 플랜의 링크는 플랜을 지울 때 함께 지운다(planStore.deletePlan). 여기서는 목록에 없는 플랜의 링크를 지우지 않는다:
 * 기기에 남은 사본(캐시)이 늦어 아직 안 보이는 플랜일 수 있다.
 */
export function useMyShares(uid: string | null, plans: Plan[], ready: boolean) {
  const [shares, setShares] = useState<ShareDoc[]>([]);
  useEffect(() => {
    setShares([]);
    if (!uid || !ready) return;
    return subscribeMyShares(uid, setShares, (err) => console.warn('[plans] 공유 링크 읽기 실패', err));
  }, [uid, ready]);
  /** 쓰는 중인 링크(같은 링크를 겹쳐 쓰지 않게) */
  const busy = useRef(new Set<string>());
  useEffect(() => {
    if (!uid || !ready) return;
    const now = Date.now();
    for (const s of shares) {
      if (busy.current.has(s.token)) continue;
      let job: Promise<void> | null = null;
      if (s.expiresAt <= now) job = deleteShare(s.token);
      else {
        const plan = plans.find((p) => p.id === s.planId);
        if (!plan) continue;
        const copy = buildShareCopy(plan, s.scope);
        const hash = shareHash(copy);
        if (hash !== s.hash) job = writeShareCopy(s.token, copy, hash);
      }
      if (!job) continue;
      const token = s.token;
      busy.current.add(token);
      job.catch((err) => console.warn('[plans] 공유 사본 맞추기 실패', err)).finally(() => busy.current.delete(token));
    }
  }, [uid, ready, plans, shares]);
  return shares;
}
