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
import { initializeFirestore } from 'firebase/firestore';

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
export const db = initializeFirestore(app, { ignoreUndefinedProperties: true });

export type { User };

export function watchAuth(cb: (user: User | null) => void) {
  return onAuthStateChanged(auth, cb);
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

export function signOutUser() {
  return signOut(auth);
}
