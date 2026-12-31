import { useEffect, useRef, useState } from 'react';
import type { Plan } from '../types/plan';
import { deleteAsk, subscribeAsks, type AskDoc } from './askStore';
import { localGetDoc } from './byosStorage';
import { askStep } from './companions';
import { useByosSyncState } from './hooks';
import { saveCompanionAnswer } from './planStore';
import { showToast } from './toast';

/** 문진 답이 오면 그 플랜에 적고, 플랜이 Drive에 올라간 뒤 수집함에서 지운다. 기한이 지난 부탁도 지운다 */
export function useAskInbox(uid: string | null, plans: Plan[], ready: boolean) {
  const [docs, setDocs] = useState<AskDoc[]>([]);
  const sync = useByosSyncState();
  const running = useRef(false);
  const [again, setAgain] = useState(0);

  useEffect(() => {
    setDocs([]);
    if (!uid) return;
    return subscribeAsks(uid, setDocs, (err) => console.warn('[plans] 문진 답 수집함을 읽지 못함', err));
  }, [uid]);

  useEffect(() => {
    if (!ready || !docs.length || running.current) return;
    running.current = true;
    let changed = false;
    void (async () => {
      for (const d of docs) {
        const plan = plans.find((p) => p.basics?.companions?.some((c) => c.id === d.ref));
        const who = plan?.basics?.companions?.find((c) => c.id === d.ref);
        const row = plan ? await localGetDoc(plan.id) : null;
        const step = askStep(d, who, !!row && !row.dirty && !!row.remoteFileId, Date.now());
        if (step === 'save') {
          await saveCompanionAnswer(plan!.id, d.ref, d.survey, new Date(d.answeredAt ?? Date.now()).toISOString());
          changed = true;
          showToast(`「${who!.name}」 문진 답을 받았습니다`);
        } else if (step === 'delete') await deleteAsk(d.token);
      }
    })()
      .catch((err) => console.warn('[plans] 문진 답을 옮기지 못함', err))
      .finally(() => {
        running.current = false;
        if (changed) setAgain((n) => n + 1);
      });
  }, [docs, plans, ready, sync.status, sync.pendingCount, again]);
}
