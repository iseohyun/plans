import { initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  getAuth,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from 'firebase/auth';
import {
  clearIndexedDbPersistence,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  terminate,
} from 'firebase/firestore';
import { clearOffline } from './offline';

// iseohyun.com과 같은 Firebase 프로젝트. 웹용 설정값이라 공개되어도 된다.
// 데이터 보호는 Firestore 보안 규칙(firestore/plans.rules)이 맡는다. 서비스 계정 키는 이 저장소에 두지 않는다.
const firebaseConfig = {
  apiKey: 'AIzaSyBu8rZQ_E_LKiGXu9jeIWn5FCPU7cWu734',
  authDomain: 'iseohyun.firebaseapp.com',
  projectId: 'iseohyun',
  messagingSenderId: '480884385518',
  appId: '1:480884385518:web:e624e46512c8c3834675ff',
};

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
// 일정의 빈 칸(undefined)은 저장하지 않고 넘어간다.
// 받은 플랜은 브라우저 DB(IndexedDB)에 남겨 두고, 다음에 열 때는 그것부터 보여 준 뒤 바뀐 것만 받는다.
// 여러 탭이 같은 저장소를 나눠 쓴다. IndexedDB를 못 쓰는 환경에서는 메모리 캐시로 넘어간다.
export const db = initializeFirestore(app, {
  ignoreUndefinedProperties: true,
  localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
});

export type { User };

// 이 기기에 사본을 남긴 마지막 계정. 다른 계정이 들어오면 앞 계정의 사본을 지운다.
// 세션이 저절로 끊긴 경우는 지우지 않는다. 같은 계정으로 다시 들어오면 사본을 그대로 쓴다.
const LAST_UID_KEY = 'plans_last_uid';

async function clearLocalCache() {
  try {
    await terminate(db);
    await clearIndexedDbPersistence(db);
  } catch (err) {
    // 다른 탭이 저장소를 쓰는 중이면 지우지 못한다.
    console.warn('local cache not cleared', err);
  }
}

export function watchAuth(cb: (user: User | null) => void) {
  return onAuthStateChanged(auth, async (user) => {
    if (user) {
      const last = localStorage.getItem(LAST_UID_KEY);
      localStorage.setItem(LAST_UID_KEY, user.uid);
      if (last && last !== user.uid) {
        // 지운 뒤 Firestore를 다시 열어야 하므로 페이지를 새로 연다.
        await clearLocalCache();
        location.reload();
        return;
      }
    }
    cb(user);
  });
}

export async function signInWithGoogle(): Promise<void> {
  const provider = new GoogleAuthProvider();
  try {
    await signInWithPopup(auth, provider);
  } catch (err) {
    const code = (err as { code?: string }).code;
    // 팝업이 막힌 환경에서는 화면 이동 방식으로 바꾼다.
    if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
      await signInWithRedirect(auth, provider);
      return;
    }
    throw err;
  }
}

// 로그아웃하면 이 기기에 남은 플랜 사본도 지운다.
// 지우려면 Firestore를 먼저 닫아야 하므로, 끝나면 페이지를 새로 연다.
export async function signOutUser() {
  await signOut(auth);
  localStorage.removeItem(LAST_UID_KEY);
  await clearLocalCache();
  await clearOffline(); // 지도 받기(오프라인)로 받아 둔 묶음(받은 기록 · 화면 파일). 지도 자료는 남김
  location.reload();
}
