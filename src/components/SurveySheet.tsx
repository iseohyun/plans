import { useState } from 'react';
import { surveyOf, type PlanSurvey } from '../services/planSurvey';
import { describeError } from '../services/planStore';
import { BottomSheet } from './BottomSheet';
import { SurveyFields } from './SurveyFields';
import page from './Page.module.css';
import styles from './SurveySheet.module.css';

/** 여행 문진표 서랍: 동행 단추로 한꺼번에 고르고, 관광 · 식사 · 숙소를 체크로 다듬는다 */
export function SurveySheet({ survey, onSave, onClose }: { survey?: PlanSurvey; onSave: (s: PlanSurvey | undefined) => Promise<void>; onClose: () => void }) {
  const [draft, setDraft] = useState<PlanSurvey>(survey ?? {});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await onSave(surveyOf(draft));
      onClose();
    } catch (err) {
      setError(`문진표를 저장하지 못했습니다: ${describeError(err)}`);
      setBusy(false);
    }
  };

  return (
    <BottomSheet labelledBy="survey-title" startFull onClose={onClose} head={<h3 id="survey-title" className={styles.title}>여행 문진표</h3>}>
      <div className={styles.body}>
        <SurveyFields survey={survey} draft={draft} setDraft={setDraft} busy={busy} />
        {error && <p className={page.error} role="alert">{error}</p>}
      </div>
      <div className={styles.btns}>
        <button type="button" className={page.btnPrimary} disabled={busy} onClick={() => void save()}>{busy ? '저장 중…' : '저장'}</button>
        <button type="button" className={page.btn} disabled={busy} onClick={onClose}>취소</button>
      </div>
    </BottomSheet>
  );
}
