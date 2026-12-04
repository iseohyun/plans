import { useEffect, useState } from 'react';
import { subscribeTrips, watchAuth, type User } from './firebase';
import type { Trip } from '../types/trip';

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

/** 로그인하기 전에는 아무것도 읽지 않는다. */
export function useTrips(uid: string | null) {
  const [trips, setTrips] = useState<Trip[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    setTrips([]);
    setError(null);
    if (!uid) return;
    setLoading(true);
    return subscribeTrips(
      uid,
      (t) => {
        setTrips(t);
        setLoading(false);
      },
      (err) => {
        console.error('[plans] 일정 읽기 실패', err);
        setError(err.message);
        setLoading(false);
      },
    );
  }, [uid]);
  return { trips, error, loading };
}
