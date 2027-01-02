import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLayer } from '../services/layers';
import { describeError, setPlanHidden } from '../services/planStore';
import { showToast } from '../services/toast';
import type { Plan } from '../types/plan';
import { PlanManageSheet } from './PlanManageSheet';
import { useBackToClose } from './touchList';
import styles from './PlanHoldSheet.module.css';

/** 모바일 목록에서 일정을 길게 누르면 아래에서 올라오는 메뉴. 같은 일은 연 일정의 「…」 → 「플랜 관리」에도 있다 */
export function PlanHoldSheet({ uid, plan, onClose }: { uid: string; plan: Plan; onClose: () => void }) {
  const [manage, setManage] = useState<'rename' | 'delete' | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  useBackToClose(onClose);
  useLayer(!manage, onClose, ref);
  if (manage) return <PlanManageSheet uid={uid} plan={plan} startDeleting={manage === 'delete'} onGone={onClose} onClose={onClose} />;
  const toggle = async () => {
    onClose();
    try {
      await setPlanHidden(uid, plan.id, !plan.hidden);
      showToast(plan.hidden ? '다시 보입니다' : '숨겼습니다 (맨 아래 「숨긴 일정」)');
    } catch (err) {
      showToast(`바꾸지 못했습니다: ${describeError(err)}`);
    }
  };
  return createPortal(
    <>
      <div className={styles.back} onClick={onClose} />
      <div ref={ref} className={styles.sheet} role="dialog" aria-modal="true" aria-labelledby="plan-hold" tabIndex={-1}>
        <div className={styles.group}>
          <h3 id="plan-hold" className={styles.title} translate="no">{plan.title || '(제목 없음)'}</h3>
          <button type="button" onClick={() => setManage('rename')}>이름 바꾸기</button>
          <button type="button" onClick={() => void toggle()}>{plan.hidden ? '다시 보이기' : '숨기기'}</button>
          <button type="button" className={styles.danger} onClick={() => setManage('delete')}>삭제</button>
        </div>
        <button type="button" className={styles.cancel} onClick={onClose}>취소</button>
      </div>
    </>,
    document.body,
  );
}
