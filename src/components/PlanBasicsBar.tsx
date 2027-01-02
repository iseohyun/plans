import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { BASICS_MAX, travelOf } from '../services/planBasics';
import { describeError, refreshPlansFromDrive } from '../services/planStore';
import { SURVEY_PARTS, waitText, type PlanSurvey } from '../services/planSurvey';
import { loadTaste } from '../services/taste';
import { useByosSyncState } from '../services/hooks';
import { useAxis } from '../services/axis';
import { Icon } from './Icon';
import { SurveySheet } from './SurveySheet';
import page from './Page.module.css';
import styles from './PlanBasicsBar.module.css';

const NOTE = { car: '교통편은 자동차 길부터 찾습니다.', transit: '교통편은 대중교통부터 찾습니다.' };

/** 플랜 맨 위의 기본정보: 이동 방법 · 일행 · 숙소 같은 조건을 글로 적는다. 비어 있으면 바로 적을 수 있게 칸을 연다 */
export function PlanBasicsBar({ text = '', survey, onSave, onSaveSurvey, openSurvey = false, onSurveyClosed, companions }: {
  text?: string;
  survey?: PlanSurvey;
  /** 없으면 보기만 */
  onSave?: (text: string) => Promise<void>;
  onSaveSurvey?: (s: PlanSurvey | undefined) => Promise<void>;
  /** 주소(#plan/{id}/survey)로 왔으면 문진표를 바로 연다 */
  openSurvey?: boolean;
  onSurveyClosed?: () => void;
  /** 문진표 아래: 일행에게 부탁한 문진 */
  companions?: ReactNode;
}) {
  const [asking, setAsking] = useState(false);
  /** 고치는 중인 글. null이면 보기 */
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sync = useByosSyncState();
  /** 폰에서는 접어 두고 한 줄 요약만 보인다 */
  const phone = useAxis() === 'mobile';
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (openSurvey) setAsking(true);
  }, [openSurvey]);

  if (!onSave && !text && !survey) return null;
  const picked = [{ id: 'who' as const, label: '동행' }, ...SURVEY_PARTS].filter((p) => survey?.[p.id]?.length);
  const wait = survey?.wait;
  const editing = !!onSave && (draft !== null || !text);
  const value = draft ?? text;
  const travel = travelOf(value);

  /** 로그인했는데 Drive 연결이 끊겨 올리지 못한 채로 있는가 */
  const unsent = (sync.status === 'need-auth' || sync.status === 'error') && sync.pendingCount > 0;
  const send = async () => {
    setBusy(true);
    setError(null);
    const res = await refreshPlansFromDrive();
    if (res.error) setError(`Drive에 올리지 못했습니다: ${res.error}`);
    setBusy(false);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!onSave) return;
    setBusy(true);
    setError(null);
    try {
      await onSave(value.trim());
      setDraft(null);
    } catch (err) {
      setError(`기본정보를 저장하지 못했습니다: ${describeError(err)}`);
    } finally {
      setBusy(false);
    }
  };

  /** 성향을 적기 전에 만든 플랜: 빈 문진표를 한 번에 채운다 */
  const taste = onSaveSurvey && !survey ? loadTaste() : undefined;
  const fill = async () => {
    setBusy(true);
    setError(null);
    try {
      await onSaveSurvey!(taste);
    } catch (err) {
      setError(`문진표를 저장하지 못했습니다: ${describeError(err)}`);
    }
    setBusy(false);
  };

  const folded = phone && !open;
  const gist = text.split('\n')[0] || picked.map((p) => survey![p.id]!.join(', ')).join(', ') || '비어 있음';
  return (
    <section className={styles.bar} aria-label="플랜 기본정보">
      {phone && (
        <button type="button" className={styles.foldRow} aria-expanded={open} onClick={() => setOpen(!open)}>
          <b>기본정보</b>
          <span className={styles.gist} translate="no">{folded ? gist : ''}</span>
          {unsent && <span className={styles.alert} role="img" aria-label="올리지 못한 내용 있음">!</span>}
          <Icon name="chevr" />
        </button>
      )}
      {asking && onSaveSurvey && <SurveySheet survey={survey} onSave={onSaveSurvey} onClose={() => { setAsking(false); onSurveyClosed?.(); }} />}
      {!folded && <div className={styles.inner}>
      <div className={styles.top} hidden={phone && (editing || !onSave)}>
        {!phone && <h3 className={styles.title}>기본정보</h3>}
        {onSave && !editing && (
          <button type="button" className="cg-icon-btn" title="기본정보 고치기" aria-label="기본정보 고치기" onClick={() => setDraft(text)}><Icon name="edit" /></button>
        )}
      </div>
      {editing ? (
        <form className={styles.form} onSubmit={(e) => void submit(e)}>
          <textarea className={styles.input} rows={3} maxLength={BASICS_MAX} value={value} aria-label="기본정보" disabled={busy}
            placeholder="예: 대중교통(저렴한 수단 선호), 40대남x2, 느긋한 일정 선호" onChange={(e) => setDraft(e.target.value)} />
          {draft !== null && (
            <div className={styles.btns}>
              <button type="submit" className={page.btnPrimary} disabled={busy || value.trim() === text}>{busy ? '저장 중…' : '저장'}</button>
              <button type="button" className={page.btn} disabled={busy} onClick={() => { setDraft(null); setError(null); }}>취소</button>
            </div>
          )}
        </form>
      ) : (
        text && <p className={styles.text} translate="no">{text}</p>
      )}
      {travel && <p className={styles.note}>{NOTE[travel]}</p>}
      {/* 문진표: 고른 것만 종류마다 한 줄로 */}
      {(picked.length > 0 || wait) && (
        <dl className={styles.survey}>
          {picked.map((p) => <div key={p.id}><dt>{p.label}</dt><dd>{survey![p.id]!.join(', ')}</dd></div>)}
          {wait && <div><dt>대기</dt><dd>{waitText(wait)}</dd></div>}
        </dl>
      )}
      {taste && <button type="button" className={`${page.btn} ${styles.ask}`} disabled={busy} onClick={() => void fill()}>내 성향 넣기</button>}
      {onSaveSurvey && (
        <button type="button" className={`${page.btn} ${styles.ask}`} onClick={() => setAsking(true)}>{picked.length || wait ? '문진표 고치기' : '문진표로 고르기'}</button>
      )}
      {companions}
      {onSave && unsent && (
        <p className={styles.unsent} role="status">
          <span>고친 내용이 이 기기에만 있습니다. 다른 기기와 AI는 아직 볼 수 없습니다.</span>
          <button type="button" className={page.btn} disabled={busy} onClick={() => void send()}>Drive에 올리기</button>
        </p>
      )}
      {error && <p className={page.error} role="alert">{error}</p>}
      </div>}
    </section>
  );
}
