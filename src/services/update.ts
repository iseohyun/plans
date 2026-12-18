/**
 * 새 판 확인(문서 정보의 「새 업데이트 확인」).
 * 서버의 index.html을 캐시를 거치지 않고 새로 받아, 진입 스크립트 이름에 든 빌드 표시
 * (vite.config.ts가 넣음: assets/index-20261218v2-해시.js)를 지금 판의 BUILD_TAG와 견준다.
 * 새로 받은 index.html은 브라우저 캐시에도 넣으므로(cache: 'reload'), 이어서 새로 고치면 새 판이 열린다.
 */
import { BUILD_TAG } from '../version';

export type UpdateResult =
  /** 서버에 더 새 판이 있다 */
  | { kind: 'newer'; tag: string }
  /** 지금 판이 최신이다 */
  | { kind: 'latest'; tag: string }
  /** 서버 판이 더 오래되었다(배포 전에 로컬에서 띄운 판 등) */
  | { kind: 'older'; tag: string }
  /** 빌드 표시를 찾지 못했다(개발 서버: 진입 스크립트가 /src/main.tsx) */
  | { kind: 'unknown' };

/** 20261218v2 → [20261218, 2]. 모양이 다르면 null */
function parseTag(tag: string): [number, number] | null {
  const m = /^(\d{8})v(\d+)$/.exec(tag);
  return m ? [Number(m[1]), Number(m[2])] : null;
}

/** a가 b보다 새것이면 양수 */
function compareTags(a: string, b: string) {
  const x = parseTag(a);
  const y = parseTag(b);
  if (!x || !y) return a.localeCompare(b);
  return x[0] - y[0] || x[1] - y[1];
}

export async function checkUpdate(): Promise<UpdateResult> {
  const res = await fetch('/', { cache: 'reload' });
  if (!res.ok) throw new Error(`서버 응답 ${res.status}`);
  const tag = /\/assets\/index-(\d{8}v\d+)-[\w-]+\.js/.exec(await res.text())?.[1];
  if (!tag) return { kind: 'unknown' };
  const d = compareTags(tag, BUILD_TAG);
  return d > 0 ? { kind: 'newer', tag } : d < 0 ? { kind: 'older', tag } : { kind: 'latest', tag };
}
