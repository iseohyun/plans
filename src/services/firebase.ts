import { initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  getAuth,
  onAuthStateChanged,
  signInWithCredential,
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
import { askAppLogin, takeAppLogin, type AppLogin } from './appLogin';
import { isNative } from './native';
import { clearOffline } from './offline';

// iseohyun.com과 같은 Firebase 프로젝트. 웹용 설정값이라 공개되어도 된다.
// 데이터 보호는 Firestore 보안 규칙(firestore/plans.rules)과 사용자 Google Drive(drive.file)가 맡는다.
const firebaseConfig = {
  apiKey: 'AIzaSyBu8rZQ_E_LKiGXu9jeIWn5FCPU7cWu734',
  authDomain: 'iseohyun.firebaseapp.com',
  projectId: 'iseohyun',
  messagingSenderId: '480884385518',
  appId: '1:480884385518:web:e624e46512c8c3834675ff',
};

/** Google Drive 공개 링크(#s/gd/) 조회용 공개 API Key (환경 변수 우선, 없으면 프로젝트 웹 키) */
export const GDRIVE_PUBLIC_API_KEY: string =
  (import.meta.env.VITE_GDRIVE_API_KEY as string | undefined) || firebaseConfig.apiKey;

/** Google Drive 공개 공유 무상태 CDN 중계 프록시 URL (Cloudflare Workers · 데이터 미저장 · 60초 Edge 캐시) */
export const BYOS_GDRIVE_PROXY_URL: string =
  (import.meta.env.VITE_BYOS_PROXY_URL as string | undefined) || 'https://sh-byos-proxy.iseohyun.workers.dev';

/** Google Drive OAuth 액세스 토큰(localStorage · 55분 유효 · 같은 출처 탭 간 공유). 만료 시 connectGoogleDrive()로 재발급 */
const DRIVE_TOKEN_KEY = 'plans_gdrive_token_v1';
const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const driveListeners = new Set<() => void>();
const notifyDrive = () => driveListeners.forEach((fn) => fn());

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key === DRIVE_TOKEN_KEY) notifyDrive();
  });
}

export function getDriveAccessToken(): string | null {
  try {
    const raw = localStorage.getItem(DRIVE_TOKEN_KEY) ?? sessionStorage.getItem(DRIVE_TOKEN_KEY);
    if (!raw) return null;
    const { token, exp, uid } = JSON.parse(raw) as { token?: string; exp?: number; uid?: string };
    const curUid = auth.currentUser?.uid;
    if (!token || !exp || Date.now() >= exp || (uid && curUid && uid !== curUid)) {
      localStorage.removeItem(DRIVE_TOKEN_KEY);
      sessionStorage.removeItem(DRIVE_TOKEN_KEY);
      return null;
    }
    return token;
  } catch {
    return null;
  }
}

export function setDriveAccessToken(token: string | null, ttlMs = 55 * 60_000, uid?: string) {
  try {
    sessionStorage.removeItem(DRIVE_TOKEN_KEY);
    if (!token) {
      localStorage.removeItem(DRIVE_TOKEN_KEY);
    } else {
      const owner = uid ?? auth.currentUser?.uid;
      localStorage.setItem(DRIVE_TOKEN_KEY, JSON.stringify({ token, exp: Date.now() + ttlMs, ...(owner ? { uid: owner } : {}) }));
    }
  } catch {
    // localStorage 불가 환경 무시
  }
  notifyDrive();
}

export function onDriveTokenChange(cb: () => void) {
  driveListeners.add(cb);
  return () => {
    driveListeners.delete(cb);
  };
}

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
        setDriveAccessToken(null);
        await clearLocalCache();
        location.reload();
        return;
      }
    }
    cb(user);
  });
}

/** 안드로이드 앱: 크롬에서 받은 로그인으로 들어간다 */
async function enterWithAppLogin(r: AppLogin): Promise<string> {
  const res = await signInWithCredential(auth, GoogleAuthProvider.credential(r.id, r.access));
  setDriveAccessToken(r.access, 55 * 60_000, res.user.uid);
  return r.access;
}
if (isNative) {
  void takeAppLogin()
    .then((r) => (r ? enterWithAppLogin(r) : null))
    .catch((err) => console.warn('[plans] 앱 로그인을 잇지 못함', err));
}

/** 크롬에서 연 앱 로그인 화면이 쓴다. 앱에 넘길 구글 로그인 정보만 받는다 */
export async function googlePopup() {
  const provider = new GoogleAuthProvider();
  provider.addScope(DRIVE_SCOPE);
  const cred = GoogleAuthProvider.credentialFromResult(await signInWithPopup(auth, provider));
  return { idToken: cred?.idToken, accessToken: cred?.accessToken };
}

export async function signInWithGoogle(withDrive = true): Promise<string | null> {
  if (isNative) {
    const r = await askAppLogin();
    if (r) return enterWithAppLogin(r);
    throw Object.assign(new Error('로그인을 마치지 않았습니다'), { code: 'auth/popup-closed-by-user' });
  }
  const provider = new GoogleAuthProvider();
  if (withDrive) provider.addScope(DRIVE_SCOPE);
  try {
    const res = await signInWithPopup(auth, provider);
    const cred = GoogleAuthProvider.credentialFromResult(res);
    if (cred?.accessToken) {
      setDriveAccessToken(cred.accessToken, 55 * 60_000, res.user.uid);
      return cred.accessToken;
    }
    return null;
  } catch (err) {
    const code = (err as { code?: string }).code;
    // 팝업이 막힌 환경에서는 화면 이동 방식으로 바꾼다.
    if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
      await signInWithRedirect(auth, provider);
      return null;
    }
    throw err;
  }
}

/** 만료되었거나 권한이 없는 Google Drive(drive.file) 액세스 토큰을 다시 연결한다 */
export async function connectGoogleDrive(): Promise<string | null> {
  return signInWithGoogle(true);
}

// 로그아웃하면 Drive 토큰과 Firestore 로컬 캐시 · 오프라인 묶음을 정리한다.
export async function signOutUser() {
  setDriveAccessToken(null);
  await signOut(auth);
  localStorage.removeItem(LAST_UID_KEY);
  await clearLocalCache();
  await clearOffline(); // 지도 받기(오프라인)로 받아 둔 묶음(받은 기록 · 화면 파일). 지도 자료는 남김
  location.reload();
}
