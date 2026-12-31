import { useState, type FormEvent } from 'react';
import { BASICS_MAX, travelOf } from '../services/planBasics';
import { describeError } from '../services/planStore';
import { Icon } from './Icon';
import page from './Page.module.css';
import styles from './PlanBasicsBar.module.css';

const NOTE = { car: '교통편은 자동차 길부터 찾습니다.', transit: '교통편은 대중교통부터 찾습니다.' };

/** 플랜 맨 위의 기본정보: 이동 방법 · 일행 · 숙소 같은 조건을 글로 적는다. 비어 있으면 바로 적을 수 있게 칸을 연다 */
export function PlanBasicsBar({ text = '', onSave }: { text?: string; /** 없으면 보기만 */ onSave?: (text: string) => Promise<void> }) {
  /** 고치는 중인 글. null이면 보기 */
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!onSave && !text) return null;
  const editing = !!onSave && (draft !== null || !text);
  const value = draft ?? text;
  const travel = travelOf(value);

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

  return (
    <section className={styles.bar} aria-label="플랜 기본정보">
      <div className={styles.top}>
        <h3 className={styles.title}>기본정보</h3>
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
        <p className={styles.text}>{text}</p>
      )}
      {travel && <p className={styles.note}>{NOTE[travel]}</p>}
      {error && <p className={page.error} role="alert">{error}</p>}
    </section>
  );
}
