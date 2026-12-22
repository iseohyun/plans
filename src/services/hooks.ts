import { useEffect, useState } from 'react';
import { getDriveAccessToken, onDriveTokenChange, watchAuth, type User } from './firebase';
import { describeError, subscribePlans } from './planStore';
import {
  getSyncState,
  setLocalOnlySyncState,
  subscribeSyncState,
  syncWithGoogleDrive,
  type SyncState,
} from './byosStorage';
import { hydrateByosPlan, planToByos } from './byosPlan';
import { showToast } from './toast';
import type { ShareDoc } from './share';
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

/**
 * BYOS 주 저장소 구독:
 * - 비로그인(uid === null)이어도 로컬 IndexedDB(sh-byos-plans-v1)에서 즉시 플랜을 읽는다.
 * - Google 로그인 + drive.file 토큰이 있으면 자동으로 Google Drive(iseohyun-data/)와 양방향 동기화한다.
 */
export function usePlans(uid: string | null) {
  const [plans, setPlans] = useState<Plan[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    setError(null);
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

  // Google 로그인 상태 및 Drive 토큰 변화에 따라 자동 동기화
  useEffect(() => {
    const runSync = async () => {
      if (!uid) {
        setLocalOnlySyncState();
        return;
      }
      if (!getDriveAccessToken()) {
        // 토큰 만료 또는 미연결 상태 표시만 갱신
        await syncWithGoogleDrive();
        return;
      }
      const res = await syncWithGoogleDrive({
        onHydrate: async (doc) => {
          const { plan } = await hydrateByosPlan(doc);
          return planToByos(plan, { rev: doc.meta.rev, updatedBy: doc.meta.updatedBy }).doc;
        },
      });
      if (res.llmUpdated.length > 0) {
        showToast(`외부(LLM)에서 변경된 내용을 불러왔습니다 (${res.llmUpdated[0]})`);
      }
    };
    void runSync();
    return onDriveTokenChange(() => {
      void runSync();
    });
  }, [uid]);

  return { plans, error, loaded };
}

/** BYOS 동기화 상태(local-only · need-auth · syncing · synced · error) 구독 */
export function useByosSyncState(): SyncState {
  const [state, setState] = useState<SyncState>(getSyncState);
  useEffect(() => subscribeSyncState(() => setState(getSyncState())), []);
  return state;
}

/**
 * 기존 Firestore 공유 호환 훅.
 * BYOS 3단계 일원화로 공유 사본은 각 플랜의 plan.byosShares에서 관리하므로 빈 목록을 반환한다.
 */
export function useMyShares(_uid: string | null, _plans: Plan[], _ready: boolean): ShareDoc[] {
  return [];
}
