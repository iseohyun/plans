import { useState, type FormEvent } from 'react';
import { FEED_STATUS_LABEL } from '../services/feed';
import { importAsNewPlan, importIntoPlan, previewFeed, type FeedPreview } from '../services/feedSync';
import { describeError } from '../services/planStore';
import page from './Page.module.css';
import styles from './PlanPage.module.css';
import src from './SourceBar.module.css';

const md = (d?: string) => (d && d.length >= 10 ? `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}` : '');

/**
 * 다른 곳 일정 가져오기: 회사 관리 앱의 「직원용 읽기 주소」를 붙여 넣으면 일정을 받아 미리 보이고,
 * 새 플랜으로(target 'new') 또는 이 플랜에(target 플랜 id) 복사한다. 그 뒤로는 플랜을 열 때 바뀐 것만 더 가져온다.
 * 주소에는 비밀 토큰이 들어 있어 화면에 다시 보이지 않고, 이 계정의 주인만 읽는 문서에만 둔다.
 */
export function FeedImport({ uid, target, onDone, onClose }: {
  uid: string;
  target: 'new' | { planId: string };
  /** 가져온 플랜 id */
  onDone: (planId: string) => void;
  onClose?: () => void;
}) {
  const [raw, setRaw] = useState('');
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<FeedPreview | null>(null);
  const [title, setTitle] = useState('');

  const load = async (e: FormEvent) => {
    e.preventDefault();
    if (!raw.trim() || loading) return;
    setLoading(true);
    setError(null);
    setPreview(null);
    try {
      const p = await previewFeed(raw);
      setPreview(p);
      setTitle([p.feed.code, p.feed.title].filter(Boolean).join(' ') || '가져온 플랜');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const run = async () => {
    if (!preview || busy) return;
    if (target === 'new' && !title.trim()) return setError('플랜 제목을 적어 주세요.');
    setBusy(true);
    setError(null);
    try {
      if (target === 'new') onDone(await importAsNewPlan(uid, title.trim().slice(0, 200), preview));
      else {
        await importIntoPlan(uid, target.planId, preview);
        onDone(target.planId);
      }
    } catch (err) {
      console.error('[plans] 가져오기 실패', (err as Error)?.message);
      setError(`가져오지 못했습니다: ${describeError(err)}`);
      setBusy(false);
    }
  };

  const f = preview?.feed;
  const m = preview?.mapped;
  return (
    <div className={page.card}>
      <div className={styles.formHead}>
        <h3 className={styles.formTitle}>다른 곳 일정 가져오기</h3>
        {onClose && (
          <button type="button" className={styles.iconBtn} onClick={onClose} title="닫기" aria-label="가져오기 닫기">
            <svg className="ico" aria-hidden="true"><use href="/icons.svg#i-x" /></svg>
          </button>
        )}
      </div>
      <p className={page.muted}>
        회사 관리 앱의 「직원용 읽기 주소」를 붙여 넣으면 그 일정을 {target === 'new' ? '새 플랜' : '이 플랜'}에 복사합니다.
        원본이 바뀌면 플랜을 열 때 바뀐 것만 더 가져오고, 내가 고친 일정은 덮지 않습니다.
      </p>
      <form className={styles.form} onSubmit={load}>
        <label className={styles.wide}>
          읽기 주소
          <div className={styles.searchRow}>
            <input type="url" value={raw} onChange={(e) => setRaw(e.target.value)} placeholder="https://…" autoComplete="off" spellCheck={false} />
            <button className={page.btn} disabled={loading || !raw.trim()}>{loading ? '받는 중…' : '불러오기'}</button>
          </div>
        </label>
      </form>
      <p className={styles.note}>주소에는 비밀 열쇠가 들어 있습니다. 이 계정의 저장소(나만 읽음)에만 두고 화면에는 다시 보이지 않습니다.</p>
      {f && m && (
        <div className={src.preview}>
          <dl className={page.kv}>
            <dt>원본</dt>
            <dd>{[f.source, f.code, f.title].filter(Boolean).join(' · ')}</dd>
            <dt>기간</dt>
            <dd>
              {[f.start_date && f.end_date ? `${md(f.start_date)} ~ ${md(f.end_date)}` : '', f.status ? FEED_STATUS_LABEL[f.status] ?? f.status : '', `판 ${f.version}`]
                .filter(Boolean)
                .join(' · ')}
            </dd>
            <dt>가져올 것</dt>
            <dd>일정 {m.entries.length}개 · 숙박 {m.stays.length}개</dd>
          </dl>
          {f.status === 'cancelled' && <p className={page.error}>원본 플랜이 취소 상태입니다.</p>}
          {m.warnings.length > 0 && (
            <ul className={src.warnings}>
              {m.warnings.map((w) => <li key={w}>{w}</li>)}
            </ul>
          )}
          {target === 'new' && (
            <div className={styles.form}>
              <label className={styles.wide}>
                플랜 제목
                <input value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
              </label>
            </div>
          )}
          <div className={page.row}>
            <button className={page.btnPrimary} onClick={run} disabled={busy}>
              {busy ? '가져오는 중…' : target === 'new' ? '새 플랜으로 가져오기' : '이 플랜에 더하기'}
            </button>
          </div>
        </div>
      )}
      {error && <p className={page.error}>{error}</p>}
    </div>
  );
}
