import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type DocumentData,
} from 'firebase/firestore';
import { db } from './firebase';
import { buildShareCopy, newShareToken, shareHash, type ShareAudience, type ShareDoc, type SharePlan, type ShareScope } from './share';
import type { Plan } from '../types/plan';

/**
 * 공유 링크 저장소: `planShares/{token}`(문서 id가 링크의 비밀 열쇠).
 * 주인은 자기 링크 목록을 읽고(owner로 거른 목록만) 만들고 끊는다(지움). 받은 사람은 열쇠로 그 문서 하나만 읽는다.
 * 기한 · 받는 사람은 보안 규칙이 막는다(firestore/plans.rules). 범위 고르기 · 사본 만들기는 share.ts.
 */
const SHARES = 'planShares';
const sharesCol = collection(db, SHARES);
const shareRef = (token: string) => doc(db, SHARES, token);

const ms = (v: unknown) => (v instanceof Timestamp ? v.toMillis() : undefined);

function fromData(token: string, d: DocumentData): ShareDoc {
  return {
    token,
    owner: d.owner,
    planId: d.planId,
    title: d.title ?? '',
    audience: d.audience === 'emails' ? 'emails' : 'anyone',
    emails: Array.isArray(d.emails) ? d.emails : [],
    scope: d.scope ?? { memo: false, seats: false, booking: false, actual: false },
    plan: d.plan ?? { title: d.title ?? '', entries: [], stays: [] },
    hash: d.hash ?? '',
    expiresAt: ms(d.expiresAt) ?? 0,
    createdAt: ms(d.createdAt),
    updatedAt: ms(d.updatedAt),
  };
}

/** 내가 만든 공유 링크(모든 플랜) */
export function subscribeMyShares(uid: string, onData: (shares: ShareDoc[]) => void, onError: (err: Error) => void) {
  return onSnapshot(
    query(sharesCol, where('owner', '==', uid)),
    (snap) => onData(snap.docs.map((d) => fromData(d.id, d.data())).sort((a, b) => (b.createdAt ?? Infinity) - (a.createdAt ?? Infinity))),
    onError,
  );
}

/** 받은 사람: 열쇠로 공유 문서 하나. 없으면(끊김) null. 기한이 지났거나 받는 사람이 아니면 규칙이 막아 onError(permission-denied) */
export function subscribeShare(token: string, onData: (share: ShareDoc | null) => void, onError: (err: Error) => void) {
  return onSnapshot(shareRef(token), (snap) => onData(snap.exists() ? fromData(snap.id, snap.data()) : null), onError);
}

export interface NewShare {
  scope: ShareScope;
  audience: ShareAudience;
  emails: string[];
  expiresAt: Date;
}

/** 링크를 만든다. 돌려주는 값이 열쇠(주소는 share.ts의 shareUrl) */
export async function createShare(uid: string, plan: Plan, o: NewShare): Promise<string> {
  const copy = buildShareCopy(plan, o.scope);
  const token = newShareToken();
  await setDoc(shareRef(token), {
    owner: uid,
    planId: plan.id,
    title: copy.title,
    audience: o.audience,
    emails: o.audience === 'emails' ? o.emails : [],
    scope: o.scope,
    plan: copy,
    hash: shareHash(copy),
    expiresAt: Timestamp.fromDate(o.expiresAt),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return token;
}

/** 원본 플랜이 바뀌었을 때 사본을 새로 쓴다(기한 · 범위 · 받는 사람은 그대로) */
export function writeShareCopy(token: string, copy: SharePlan, hash: string) {
  return updateDoc(shareRef(token), { title: copy.title, plan: copy, hash, updatedAt: serverTimestamp() });
}

/** 끊기: 문서를 지우면 그 링크는 바로 열리지 않는다 */
export function deleteShare(token: string) {
  return deleteDoc(shareRef(token));
}

/** 플랜을 지울 때 그 플랜의 링크도 모두 끊는다 */
export async function deleteSharesOfPlan(uid: string, planId: string) {
  const snap = await getDocs(query(sharesCol, where('owner', '==', uid), where('planId', '==', planId)));
  await Promise.all(snap.docs.map((d) => deleteDoc(d.ref)));
}
