import { useEffect, useState } from 'react';
import { askIsOpen, sendAnswer } from '../services/askStore';
import { surveyOf, type PlanSurvey } from '../services/planSurvey';
import { describeError } from '../services/planStore';
import { SurveyFields } from './SurveyFields';
import page from './Page.module.css';
import styles from './SurveySheet.module.css';

/** 문진을 부탁받은 사람의 화면(#ask/{열쇠}): 로그인 없이 문진표만 적어 한 번 보낸다. 일정은 보이지 않는다 */
export function AskPage({ token }: { token: string }) {
  const [state, setState] = useState<'loading' | 'open' | 'sent' | 'closed' | 'failed'>('loading');
  const [draft, setDraft] = useState<PlanSurvey>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tries, setTries] = useState(0);

  useEffect(() => {
    let live = true;
    setState('loading');
    setDraft({});
    setError(null);
    (/^[\w-]{32,64}$/.test(token) ? askIsOpen(token) : Promise.resolve(false)).then(
      (open) => live && setState(open ? 'open' : 'closed'),
      (err) => {
        console.warn('[plans] 문진 링크를 열지 못함', err);
        if (live) setState('failed');
      },
    );
    return () => {
      live = false;
    };
  }, [token, tries]);

  const answer = surveyOf(draft);
  const send = async () => {
    if (!answer) return;
    setBusy(true);
    setError(null);
    try {
      setState((await sendAnswer(token, answer)) ? 'sent' : 'closed');
    } catch (err) {
      setError(`보내지 못했습니다. 통신을 확인하고 다시 눌러 주세요. (${describeError(err)})`);
    } finally {
      setBusy(false);
    }
  };

  if (state === 'loading') return <p className={page.muted}>불러오는 중…</p>;
  if (state === 'sent') return <div className={page.gate} role="status"><h2>답을 보냈습니다</h2><p>고맙습니다. 이 화면은 닫아도 됩니다.</p></div>;
  if (state === 'closed') return <div className={page.gate} role="status"><h2>답할 수 없는 링크입니다</h2><p>이미 답을 보냈거나, 기한이 지났거나, 취소된 링크입니다. 필요하면 새 링크를 부탁해 주세요.</p></div>;
  if (state === 'failed') {
    return (
      <div className={page.gate}>
        <h2>문진표를 열지 못했습니다</h2>
        <p>통신을 확인하고 다시 열어 주세요.</p>
        <button type="button" className={page.btnPrimary} onClick={() => setTries((n) => n + 1)}>다시 열기</button>
      </div>
    );
  }
  return (
    <div className={page.page}>
      <h2 className={styles.askTitle}>여행 취향을 알려 주세요</h2>
      <p className={page.muted}>
        함께 여행할 사람이 부탁한 문진표입니다. 해당하는 것만 고르세요. 답은 부탁한 사람만 볼 수 있고, 그 사람의 플랜으로 옮긴 뒤 여기서는 지워집니다.
      </p>
      <div className={styles.body}>
        <SurveyFields draft={draft} setDraft={setDraft} busy={busy} />
        {error && <p className={page.error} role="alert">{error}</p>}
        <p className={styles.hint}>한 번만 보낼 수 있습니다. 보내기 전에 확인해 주세요.</p>
        <button type="button" className={`${page.btnPrimary} ${styles.send}`} disabled={busy || !answer} onClick={() => void send()}>{busy ? '보내는 중…' : '답 보내기'}</button>
      </div>
    </div>
  );
}
