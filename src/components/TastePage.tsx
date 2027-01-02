import { useEffect, useRef, useState } from 'react';
import { onByosTasteSynced } from '../services/byosSettings';
import { surveyOf, type PlanSurvey } from '../services/planSurvey';
import { isTripItem, loadTaste, saveTaste, TASTE_WHO } from '../services/taste';
import { SurveyFields } from './SurveyFields';
import page from './Page.module.css';
import styles from './SurveySheet.module.css';

/** 더보기의 「내 성향」: 고르는 대로 바로 저장한다 */
export function TastePage() {
  const [first, setFirst] = useState(loadTaste);
  const [draft, setDraft] = useState<PlanSurvey>(first ?? {});
  const saved = useRef(JSON.stringify(surveyOf(first)));

  useEffect(() => {
    const now = JSON.stringify(surveyOf(draft));
    if (now === saved.current) return;
    saved.current = now;
    saveTaste(draft);
  }, [draft]);
  // 다른 기기에서 고친 것이 Drive로 들어오면 그것으로 바꾼다
  useEffect(() => onByosTasteSynced((t) => {
    saved.current = JSON.stringify(t);
    setFirst(t);
    setDraft(t ?? {});
  }), []);

  return (
    <div className={`${page.page} ${styles.taste}`}>
      <p className={styles.hint}>한 번만 골라 두면 새 일정에 저절로 들어갑니다. 이번 여행만 다른 점은 그 일정의 문진표에서 고치세요.</p>
      <SurveyFields survey={first} draft={draft} setDraft={setDraft} busy={false} mine={{ who: TASTE_WHO, hide: isTripItem }} />
      <p className={styles.hint}>고르는 대로 저장됩니다. 내 기기와 내 Google Drive에만 두고, 일정을 링크로 공유해도 보내지 않습니다. 이미 만든 일정은 바뀌지 않습니다.</p>
    </div>
  );
}
