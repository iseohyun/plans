import { useState } from 'react';
import { deletePlan, describeError, detachSource, renamePlan, setPlanHidden } from '../services/planStore';
import { showToast } from '../services/toast';
import type { Plan } from '../types/plan';
import { BottomSheet } from './BottomSheet';
import { FeedImport } from './FeedImport';
import { Icon } from './Icon';
import page from './Page.module.css';
import sheet from './StayView.module.css';
import styles from './PlanManageSheet.module.css';

/** 헤더 「…」의 「플랜 관리」: 제목 고치기 · 다른 곳 일정 가져오기 · 실제 동선 · 숨기기 · 삭제 */
export function PlanManageSheet({ uid, plan, onActualFile, onDropActual, onGone, onClose, startDeleting = false }: {
  uid: string;
  plan: Plan;
  /** 안 주면(목록에서 길게 눌러 열 때) 실제 동선 · 가져오기 줄을 뺀다 */
  onActualFile?: (file: File | undefined) => void;
  onDropActual?: () => void;
  /** 숨기거나 지운 뒤: 목록으로 */
  onGone: () => void;
  onClose: () => void;
  /** 삭제 확인 칸을 펼친 채로 연다 */
  startDeleting?: boolean;
}) {
  const [title, setTitle] = useState(plan.title);
  const [importing, setImporting] = useState(false);
  const [deleting, setDeleting] = useState(startDeleting);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const newTitle = title.trim();
  const canDelete = typed.trim() === plan.title.trim() && !busy;

  const run = async (fail: (why: string) => string, work: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (err) {
      console.error('[plans] 플랜 관리', err);
      setError(fail(describeError(err)));
    } finally {
      setBusy(false);
    }
  };
  const saveTitle = () => {
    if (!newTitle || newTitle === plan.title) return;
    void run((why) => `제목을 저장하지 못했습니다: ${why}`, async () => {
      await renamePlan(uid, plan.id, newTitle);
      showToast('제목을 저장했습니다');
    });
  };
  const toggleHidden = () =>
    run((why) => `숨기기 상태를 바꾸지 못했습니다: ${why}`, async () => {
      const hide = !plan.hidden;
      await setPlanHidden(uid, plan.id, hide);
      showToast(hide ? '일정을 목록에서 숨겼습니다 (목록의 「숨긴 일정」에서 복원 가능)' : '숨긴 일정을 다시 표시합니다');
      if (hide) onGone();
    });
  const removePlan = () => {
    if (!canDelete) return;
    void run((why) => `일정을 삭제하지 못했습니다: ${why}`, async () => {
      await deletePlan(uid, plan.id, !!plan.source);
      showToast(`「${plan.title}」 일정을 완전히 삭제했습니다`);
      onGone();
    });
  };
  const detach = () => {
    if (!confirm('출처 연결을 끊을까요? 일정은 그대로 남고, 원본이 바뀌어도 더는 가져오지 않습니다. 읽기 주소도 지웁니다.')) return;
    void run((why) => `연결을 끊지 못했습니다: ${why}`, () => detachSource(uid, plan.id));
  };

  return (
    <BottomSheet
      labelledBy="plan-manage"
      startFull
      onClose={onClose}
      head={
        <div className={sheet.head}>
          <h3 id="plan-manage" className={sheet.name}>플랜 관리</h3>
          <button type="button" className={sheet.iconBtn} onClick={onClose} title="닫기" aria-label="닫기"><Icon name="x" /></button>
        </div>
      }
    >
      <div className={styles.body}>
        {error && <p className={page.error}>{error}</p>}
        <form className={styles.row} onSubmit={(e) => { e.preventDefault(); saveTitle(); }}>
          <input className={styles.input} value={title} maxLength={200} aria-label="플랜 제목" onChange={(e) => setTitle(e.target.value)} />
          <button className={page.btn} disabled={busy || !newTitle || newTitle === plan.title}>제목 저장</button>
        </form>

        {onActualFile && <div className={styles.row}>
          {/* 실제 동선: myLore 위치 기록으로 만든 파일(scripts/actual-from-mylore.mjs). 계획은 바꾸지 않는다 */}
          <label className={`${page.btn} ${styles.file}`}
            title={plan.actual ? `실제 동선 바꾸기(지금: ${plan.actual.from} ~ ${plan.actual.to})` : '실제 동선 넣기(위치 기록 파일)'}>
            {plan.actual ? '실제 동선 ↻' : '+ 실제 동선'}
            <input type="file" accept=".json,application/json" className={styles.fileInput}
              onChange={(e) => { onActualFile(e.target.files?.[0]); e.target.value = ''; }} />
          </label>
          {plan.actual && <button type="button" className={page.btn} onClick={onDropActual} title="실제 동선 빼기(계획은 그대로)">실제 동선 빼기</button>}
          {plan.source ? (
            <button type="button" className={page.btn} onClick={detach} disabled={busy} title="출처 정보만 지우고 일정은 남기기">연결 끊기</button>
          ) : (
            <button type="button" className={page.btn} onClick={() => setImporting((v) => !v)} aria-expanded={importing} title="다른 곳 일정 가져오기(읽기 주소)">+ 가져오기</button>
          )}
        </div>}
        {importing && !plan.source && <FeedImport uid={uid} target={{ planId: plan.id }} onDone={onClose} onClose={() => setImporting(false)} />}

        <div className={`${styles.row} ${styles.danger}`}>
          <button type="button" className={page.btn} disabled={busy} onClick={() => void toggleHidden()}>{plan.hidden ? '일정 다시 보이기' : '일정 숨기기'}</button>
          <button type="button" className={page.btnDanger} aria-expanded={deleting} onClick={() => { setDeleting((v) => !v); setTyped(''); }}>일정 삭제</button>
        </div>
        {deleting && (
          <div className={styles.confirm} role="alertdialog" aria-label="일정 완전 삭제 확인">
            <p>
              이 일정(항목 {plan.entries.length}개)을 완전히 삭제하려면 아래 입력 칸에 일정 제목{' '}
              <strong>{plan.title}</strong>을(를) 그대로 입력해 주세요. 되돌릴 수 없습니다.
            </p>
            <div className={styles.row}>
              <input className={styles.input} value={typed} placeholder={plan.title} aria-label="삭제할 일정 제목 확인 입력" autoComplete="off"
                onChange={(e) => setTyped(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && removePlan()} />
              <button type="button" className={page.btnDanger} disabled={!canDelete} onClick={removePlan}>{busy ? '삭제 중…' : '완전히 삭제'}</button>
              <button type="button" className={page.btn} onClick={() => setDeleting(false)}>취소</button>
            </div>
          </div>
        )}
      </div>
    </BottomSheet>
  );
}
