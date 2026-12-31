import {
  Timestamp, collection, deleteDoc, doc, getDocFromServer, onSnapshot, query, runTransaction, serverTimestamp, setDoc, where,
} from 'firebase/firestore';
import { db } from './firebase';
import { newShareToken } from './share';
import { ASK_DAYS } from './companions';
import type { PlanSurvey } from './planSurvey';

/**
 * 문진 답 수집함: `planAsks/{token}`(문서 id가 링크의 비밀 열쇠).
 *   = { owner, ref: 일행 id, status: 'open' | 'answered', expiresAt, createdAt, survey?, answeredAt? }
 * 링크를 받은 사람은 로그인 없이 한 번만 답을 적고, 적은 뒤에는 주인만 읽는다(firestore/plans.rules 12번).
 * 이름 · 플랜 제목 · 일정은 올리지 않는다. 답은 주인의 플랜으로 옮기고 지운다(services/useAskInbox.ts).
 */
const asks = collection(db, 'planAsks');
const askRef = (token: string) => doc(asks, token);

export interface AskDoc {
  token: string;
  ref: string;
  status: string;
  expiresAt: number;
  survey?: unknown;
  answeredAt?: number;
}

export const askUrl = (token: string, origin = location.origin) => `${origin}/#ask/${token}`;
const denied = (err: unknown) => (err as { code?: string }).code === 'permission-denied';

export async function createAsk(uid: string, ref: string): Promise<{ token: string; expiresAt: string }> {
  const token = newShareToken();
  const expires = new Date(Date.now() + ASK_DAYS * 864e5);
  await setDoc(askRef(token), { owner: uid, ref, status: 'open', expiresAt: Timestamp.fromDate(expires), createdAt: serverTimestamp() });
  return { token, expiresAt: expires.toISOString() };
}

export const deleteAsk = (token: string) => deleteDoc(askRef(token));

/** 내가 부탁한 문진 모두 */
export function subscribeAsks(uid: string, onData: (asks: AskDoc[]) => void, onError: (err: Error) => void) {
  const ms = (v: unknown) => (v instanceof Timestamp ? v.toMillis() : undefined);
  return onSnapshot(
    query(asks, where('owner', '==', uid)),
    (snap) => onData(snap.docs.map((d) => {
      const x = d.data();
      return { token: d.id, ref: String(x.ref ?? ''), status: String(x.status ?? ''), expiresAt: ms(x.expiresAt) ?? Infinity, survey: x.survey, answeredAt: ms(x.answeredAt) };
    })),
    onError,
  );
}

/** 받은 사람: 답할 수 있는 링크인가. 답했거나 기한이 지났거나 취소했으면 규칙이 막는다 */
export async function askIsOpen(token: string): Promise<boolean> {
  try {
    const snap = await getDocFromServer(askRef(token));
    return snap.exists() && snap.data().status === 'open';
  } catch (err) {
    if (denied(err)) return false;
    throw err;
  }
}

/** 답을 보낸다. 통신이 없으면 미뤄 두지 않고 바로 실패하도록 트랜잭션으로 적는다. 닫힌 링크면 false */
export async function sendAnswer(token: string, survey: PlanSurvey): Promise<boolean> {
  try {
    return await runTransaction(db, async (tx) => {
      const snap = await tx.get(askRef(token));
      if (!snap.exists() || snap.data().status !== 'open') return false;
      tx.update(askRef(token), { survey, status: 'answered', answeredAt: serverTimestamp() });
      return true;
    });
  } catch (err) {
    if (denied(err)) return false;
    throw err;
  }
}
