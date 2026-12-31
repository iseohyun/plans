/**
 * 안드로이드 앱의 구글 로그인. 구글은 앱 안에 띄운 웹 화면(WebView)에서의 로그인을 막으므로,
 * 크롬에서 이 사이트의 /?applogin=표 를 열어 로그인하고 결과를 앱에 넘겨받는다.
 * - 넘기는 주소는 받을 앱(com.iseohyun.plans)을 못박는다. 다른 앱은 받지 못한다.
 * - 표(nonce)는 앱이 만들어 두었다가 맞춰 본다. 다른 곳에서 보낸 로그인 결과는 버린다.
 */
import { callNative } from './native';

const PACKAGE = 'com.iseohyun.plans';
const NONCE_KEY = 'plans_app_login';

export interface AppLogin {
  nonce: string;
  id: string;
  access: string;
}

/** 크롬에서 연 로그인 화면이면 앱이 보낸 표 */
export function appLoginNonce(search = location.search): string | null {
  const n = new URLSearchParams(search).get('applogin') ?? '';
  return /^[0-9a-f]{32}$/.test(n) ? n : null;
}

/** 로그인 결과를 앱에 넘기는 주소 */
export const appLoginUrl = (r: AppLogin) =>
  `intent://login#Intent;scheme=${PACKAGE};package=${PACKAGE};S.nonce=${encodeURIComponent(r.nonce)};S.id=${encodeURIComponent(r.id)};S.access=${encodeURIComponent(r.access)};end`;

const check = (r: AppLogin | null): AppLogin | null => {
  const want = localStorage.getItem(NONCE_KEY);
  if (!r || !want || r.nonce !== want) return null;
  localStorage.removeItem(NONCE_KEY);
  return r;
};

/** 앱: 크롬을 열어 로그인하고 결과를 받는다. 로그인하지 않고 돌아오면 null */
export async function askAppLogin(): Promise<AppLogin | null> {
  const nonce = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
  localStorage.setItem(NONCE_KEY, nonce);
  return check(await callNative<AppLogin | null>('login', { nonce }));
}

/** 앱: 로그인하는 동안 앱이 꺼졌다가 결과와 함께 다시 열렸으면 그 결과 */
export const takeAppLogin = async () => check(await callNative<AppLogin | null>('takeLogin'));
