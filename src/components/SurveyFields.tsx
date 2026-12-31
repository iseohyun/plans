import type { Dispatch, SetStateAction } from 'react';
import { itemsOf, SURVEY_PARTS, SURVEY_WHO, WAIT_MAX, WAIT_STEP, setWait, toggleItem, toggleWho, waitClock, waitText, type PlanSurvey } from '../services/planSurvey';
import styles from './SurveySheet.module.css';

/** 기다릴 수 있는 시간: 0 ~ 4시간, 10분 단위. 물어볼 시간은 빼는 시간을 넘지 않게 서로 민다 */
function WaitFields({ survey, onChange }: { survey: PlanSurvey; onChange: (s: PlanSurvey) => void }) {
  const w = survey.wait;
  const slider = (label: string, value: number, set: (n: number) => void) => (
    <label>
      <span>{label}<b>{waitClock(value)}</b></span>
      <input type="range" min={0} max={WAIT_MAX} step={WAIT_STEP} value={value} aria-valuetext={waitClock(value)} onChange={(e) => set(Number(e.target.value))} />
    </label>
  );
  return (
    <div className={styles.wait}>
      <label className={styles.waitOn}>
        <input type="checkbox" checked={!!w} onChange={(e) => onChange(setWait(survey, e.target.checked ? { askMin: 30, dropMin: 60 } : undefined))} />
        기다릴 수 있는 시간 정하기
      </label>
      {w && (
        <>
          {slider('이보다 길면 빼기 전에 물어보기', w.askMin, (n) => onChange(setWait(survey, { askMin: n, dropMin: Math.max(n, w.dropMin) })))}
          {slider('이보다 길면 묻지 않고 빼기', w.dropMin, (n) => onChange(setWait(survey, { askMin: Math.min(n, w.askMin), dropMin: n })))}
          <p className={styles.hint}>{waitText(w)}</p>
        </>
      )}
    </div>
  );
}

/** 문진표의 칸들: 동행 단추로 한꺼번에 고르고, 관광 · 식사 · 숙소를 체크로 다듬는다. survey는 처음 값(목록에 없던 항목도 보이려고) */
export function SurveyFields({ survey, draft, setDraft, busy }: { survey?: PlanSurvey; draft: PlanSurvey; setDraft: Dispatch<SetStateAction<PlanSurvey>>; busy: boolean }) {
  const who = [...SURVEY_WHO.map((w) => w.id), ...(survey?.who ?? []).filter((x) => !SURVEY_WHO.some((w) => w.id === x))];
  return (
    <>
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
          {p.id === 'meal' && <WaitFields survey={draft} onChange={setDraft} />}
        </fieldset>
      ))}
    </>
  );
}
