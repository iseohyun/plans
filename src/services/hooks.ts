import { useEffect, useState } from 'react';
import { watchAuth, type User } from './firebase';
import { describeError, subscribePlans } from './planStore';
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
