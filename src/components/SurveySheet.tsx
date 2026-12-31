import { useState } from 'react';
import { itemsOf, SURVEY_PARTS, SURVEY_WHO, surveyOf, toggleItem, toggleWho, type PlanSurvey } from '../services/planSurvey';
import { describeError } from '../services/planStore';
import { BottomSheet } from './BottomSheet';
import page from './Page.module.css';
import styles from './SurveySheet.module.css';

/** 여행 문진표 서랍: 동행 단추로 한꺼번에 고르고, 관광 · 식사 · 숙소를 체크로 다듬는다 */
export function SurveySheet({ survey, onSave, onClose }: { survey?: PlanSurvey; onSave: (s: PlanSurvey | undefined) => Promise<void>; onClose: () => void }) {
  const [draft, setDraft] = useState<PlanSurvey>(survey ?? {});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const who = [...SURVEY_WHO.map((w) => w.id), ...(survey?.who ?? []).filter((x) => !SURVEY_WHO.some((w) => w.id === x))];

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
        <fieldset className={styles.part} disabled={busy}>
          <legend>동행</legend>
          <p className={styles.hint}>누르면 어울리는 항목이 아래에 함께 체크됩니다.</p>
          <div className={styles.who}>
            {who.map((w) => (
              <button key={w} type="button" aria-pressed={!!draft.who?.includes(w)} onClick={() => setDraft((s) => toggleWho(s, w))}>{w}</button>
            ))}
          </div>
        </fieldset>
        {SURVEY_PARTS.map((p) => (
          <fieldset key={p.id} className={styles.part} disabled={busy}>
            <legend>{p.label}{draft[p.id]?.length ? ` ${draft[p.id]!.length}` : ''}</legend>
            <div className={styles.items}>
              {itemsOf(p.id, { [p.id]: [...(survey?.[p.id] ?? []), ...(draft[p.id] ?? [])].filter((x, i, l) => l.indexOf(x) === i) }).map((x) => (
                <label key={x}><input type="checkbox" checked={!!draft[p.id]?.includes(x)} onChange={() => setDraft((s) => toggleItem(s, p.id, x))} />{x}</label>
              ))}
            </div>
          </fieldset>
        ))}
        {error && <p className={page.error} role="alert">{error}</p>}
      </div>
      <div className={styles.btns}>
        <button type="button" className={page.btnPrimary} disabled={busy} onClick={() => void save()}>{busy ? '저장 중…' : '저장'}</button>
        <button type="button" className={page.btn} disabled={busy} onClick={onClose}>취소</button>
      </div>
    </BottomSheet>
  );
}
