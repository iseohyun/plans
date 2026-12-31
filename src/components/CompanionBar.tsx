import { useState, type FormEvent } from 'react';
import { askUrl, createAsk, deleteAsk } from '../services/askStore';
import { COMPANION_MAX, NAME_MAX, type Companion } from '../services/companions';
import { checkCompanionDrop, describeError, setCompanion } from '../services/planStore';
import { SURVEY_PARTS, waitText, type PlanSurvey } from '../services/planSurvey';
import { showToast } from '../services/toast';
import page from './Page.module.css';
import styles from './PlanBasicsBar.module.css';

const PARTS = [{ id: 'who' as const, label: '동행' }, ...SURVEY_PARTS];
const md = (iso: string) => {
  const d = new Date(iso);
  return `${d.getMonth() + 1}/${d.getDate()}`;
};
const picked = (s: PlanSurvey) => [...PARTS.flatMap((p) => (s[p.id]?.length ? [`${p.label}: ${s[p.id]!.join(', ')}`] : [])), ...(s.wait ? [`대기: ${waitText(s.wait)}`] : [])];

/** 일행: 이름을 적어 두고(일정의 「누구」), 문진은 1회용 링크를 만들어 부탁한다. 온 답은 사람마다 보인다 */
export function CompanionBar({ uid, planId, companions = [] }: { uid: string; planId: string; companions?: Companion[] }) {
  const [name, setName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** 지울지 한 번 더 묻는 일행 */
  const [asking, setAsking] = useState<string | null>(null);
  const signedIn = !!uid && uid !== 'local';

  const copy = async (token: string) => {
    try {
      await navigator.clipboard.writeText(askUrl(token));
      showToast('문진 링크를 복사했습니다');
    } catch {
      showToast('복사하지 못했습니다');
    }
  };
  const run = async (what: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await what();
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  };
  const create = (e: FormEvent) => {
    e.preventDefault();
    if (!signedIn) return addName();
    const who = name?.trim();
    if (!who) return;
    void run(async () => {
      const id = `c-${crypto.randomUUID()}`;
      const ask = await createAsk(uid, id);
      try {
        await setCompanion(planId, id, { id, name: who, ask });
      } catch (err) {
        await deleteAsk(ask.token).catch(() => undefined);
        throw err;
      }
      setName(null);
      await copy(ask.token);
    });
  };
  /** 이름만 적는다(로그인 없이도) */
  const addName = () => {
    const who = name?.trim();
    if (!who) return;
    const id = `c-${crypto.randomUUID()}`;
    void run(async () => {
      await setCompanion(planId, id, { id, name: who });
      setName(null);
    });
  };
  /** 이름만 적어 둔 일행에게 부탁하기 */
  const request = (c: Companion) =>
    run(async () => {
      const ask = await createAsk(uid, c.id);
      try {
        await setCompanion(planId, c.id, { ...c, ask });
      } catch (err) {
        await deleteAsk(ask.token).catch(() => undefined);
        throw err;
      }
      await copy(ask.token);
    });
  const dropLabel = (c: Companion) => (c.ask ? '부탁 취소' : c.answeredAt ? '답 지우기' : '일행 빼기');
  const remove = (c: Companion) =>
    run(async () => {
      // 뺄 수 없는 일행이면 부탁도 그대로 둔다
      await checkCompanionDrop(planId, c);
      if (c.ask) await deleteAsk(c.ask.token);
      await setCompanion(planId, c.id, null);
      setAsking(null);
    });

  return (
    <div className={styles.companions}>
      {companions.length > 0 && (
        <ul>
          {companions.map((c) => {
            const over = !!c.ask && Date.parse(c.ask.expiresAt) <= Date.now();
            return (
              <li key={c.id}>
                <div className={styles.who}>
                  <b translate="no">{c.name}</b>
                  {c.answeredAt ? (c.survey ? picked(c.survey).map((x) => <span key={x}>{x}</span>) : <span>고른 항목 없음</span>)
                    : <span className={styles.note}>{over ? '기한이 지났습니다' : c.ask ? `답 기다리는 중 · ${md(c.ask.expiresAt)}까지` : '문진 부탁 안 함'}</span>}
                </div>
                {c.ask && !over && <button type="button" className={page.btn} onClick={() => void copy(c.ask!.token)}>링크 복사</button>}
                {!c.ask && !c.answeredAt && signedIn && <button type="button" className={page.btn} disabled={busy} onClick={() => void request(c)}>문진 부탁</button>}
                {asking === c.id ? (
                  <>
                    <button type="button" className={page.btnDanger} disabled={busy} onClick={() => void remove(c)}>{dropLabel(c)}</button>
                    <button type="button" className={page.btn} disabled={busy} onClick={() => setAsking(null)}>그대로 두기</button>
                  </>
                ) : (
                  <button type="button" className="cg-icon-btn" title={dropLabel(c)} aria-label={dropLabel(c)} disabled={busy} onClick={() => setAsking(c.id)}>
                    <svg className="ico" aria-hidden="true"><use href="/icons.svg#i-x" /></svg>
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {name === null ? (
        companions.length < COMPANION_MAX && <button type="button" className={`${page.btn} ${styles.ask}`} onClick={() => setName('')}>일행 넣기 · 문진 부탁하기</button>
      ) : (
        <form className={styles.form} onSubmit={create}>
          <input className={styles.input} value={name} maxLength={NAME_MAX} autoFocus aria-label="일행 이름" placeholder="일행 이름" disabled={busy} onChange={(e) => setName(e.target.value)} />
          <p className={styles.note}>이름은 내 플랜에만 적힙니다. 일행을 넣으면 일정마다 「누구」를 고를 수 있습니다. {signedIn ? '문진 링크는 14일 동안 한 번만 답할 수 있으니 한 사람에게만 보내세요.' : '문진 답을 받으려면 Google 로그인이 필요합니다.'}</p>
          <div className={styles.btns}>
            <button type="button" className={page.btnPrimary} disabled={busy || !name.trim()} onClick={addName}>이름만 적기</button>
            {signedIn && <button type="submit" className={page.btn} disabled={busy || !name.trim()}>{busy ? '만드는 중…' : '문진 링크 만들고 복사'}</button>}
            <button type="button" className={page.btn} disabled={busy} onClick={() => { setName(null); setError(null); }}>취소</button>
          </div>
        </form>
      )}
      {error && <p className={page.error} role="alert">{error}</p>}
    </div>
  );
}
