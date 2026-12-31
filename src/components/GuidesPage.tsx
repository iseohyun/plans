import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  GuideConflictError, cachedGuides, guideForAi, isDefaultGuide, keepGuideDraft, loadDefaultGuides, loadGuideDraft, mergeGuides, newGuideId, pullGuides, removeGuide, saveGuide, type Guide,
} from '../services/guides';
import { getDriveAccessToken } from '../services/firebase';
import { useAuthUser } from '../services/hooks';
import { showToast } from '../services/toast';
import { Icon } from './Icon';
import page from './Page.module.css';
import styles from './GuidesPage.module.css';

const reason = (err: unknown) => (err instanceof Error ? err.message : String(err));
const cancelled = (err: unknown) => ['auth/popup-closed-by-user', 'auth/cancelled-popup-request'].includes((err as { code?: string }).code ?? '');

/** AI 입력 가이드: 위에서 파일을 고르면 아래 편집 화면에서 읽고 고친다 */
export function GuidesPage() {
  const user = useAuthUser();
  const [defaults, setDefaults] = useState<Guide[]>([]);
  const [mine, setMine] = useState<Guide[]>([]);
  /** 고치고 있는 글. 저장하기 전에는 목록의 글과 다르다 */
  const [draft, setDraft] = useState<Guide | null>(loadGuideDraft);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const guides = useMemo(() => mergeGuides(defaults, mine), [defaults, mine]);

  const signedIn = !!user;
  const pull = useCallback(() => pullGuides().then((m) => m && setMine(m)).catch((err) => setError(`내 가이드를 받지 못했습니다: ${reason(err)}`)), []);
  useEffect(() => {
    let alive = true;
    loadDefaultGuides().then((d) => alive && setDefaults(d)).catch((err) => alive && setError(reason(err)));
    cachedGuides().then((m) => alive && setMine((cur) => (cur.length ? cur : m))).catch(() => {});
    return () => { alive = false; };
  }, []);
  useEffect(() => { void pull(); }, [pull, signedIn]);

  const saved = draft ? guides.find((g) => g.id === draft.id) : undefined;
  // 새로 만들고 아무것도 적지 않았으면 버려도 된다
  const dirty = !!draft && (saved ? saved.title !== draft.title || saved.body !== draft.body : !!(draft.title.trim() || draft.body.trim()));
  useEffect(() => keepGuideDraft(dirty ? draft : null), [dirty, draft]);

  // 고치지 않은 글은 Drive에서 새로 받은 것으로 따라간다
  const [opened, setOpened] = useState<Guide | null>(null);
  useEffect(() => {
    if (!draft || !saved || saved === opened) return;
    if (opened && draft.title === opened.title && draft.body === opened.body) {
      setDraft(saved);
      setOpened(saved);
    }
  }, [saved, opened, draft]);

  const leave = () => !dirty || confirm('저장하지 않은 내용이 있습니다. 버릴까요?');
  const open = (g: Guide) => {
    if (g.id === draft?.id) return;
    if (!leave()) return;
    setError(null);
    setDraft(g);
    setOpened(g);
  };
  const create = () => {
    if (!leave()) return;
    setError(null);
    setOpened(null);
    setDraft({ id: newGuideId(), title: '', body: '' });
  };

  const save = async () => {
    if (!draft || busy) return;
    if (!draft.title.trim()) return setError('가이드 이름을 적어 주세요.');
    if (!getDriveAccessToken() && !confirm('가이드는 내 Google Drive에 파일로 저장됩니다. Google 계정에 연결할까요?')) return;
    const target = { ...draft, title: draft.title.trim() };
    const done = (g: Guide) => {
      setMine((m) => [...m.filter((x) => x.id !== g.id), g]);
      setDraft(g);
      setOpened(g);
      showToast(`「${g.title}」을(를) Google Drive에 저장했습니다`);
    };
    setBusy(true);
    setError(null);
    try {
      try {
        done(await saveGuide(target));
      } catch (err) {
        if (!(err instanceof GuideConflictError)) throw err;
        if (confirm('Drive의 이 가이드가 다른 곳에서 바뀌었습니다. 지금 화면의 글로 덮을까요?\n「취소」를 누르면 저장하지 않고 화면의 글을 그대로 둡니다.')) done(await saveGuide(target, true));
        else setError('저장하지 않았습니다. Drive의 글을 보려면 「고친 것 버리기」를 눌러 주세요.');
      }
      void pull();
    } catch (err) {
      setError(cancelled(err) ? '연결을 취소해 저장하지 않았습니다. 고친 글은 이 화면에 그대로 있습니다.' : `저장하지 못했습니다: ${reason(err)}`);
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!saved?.file || busy) return;
    const basic = isDefaultGuide(saved.id);
    if (!confirm(basic ? `「${saved.title}」을(를) 앱의 기본 내용으로 되돌릴까요? 고친 파일은 Drive 휴지통으로 갑니다.` : `「${saved.title}」을(를) 지울까요? 파일은 Drive 휴지통으로 갑니다.`)) return;
    setBusy(true);
    setError(null);
    try {
      await removeGuide(saved);
      setMine((m) => m.filter((x) => x.id !== saved.id));
      const back = defaults.find((d) => d.id === saved.id) ?? null;
      setDraft(back);
      setOpened(back);
      showToast(basic ? '기본 내용으로 되돌렸습니다' : '가이드를 지웠습니다');
    } catch (err) {
      setError(cancelled(err) ? '연결을 취소했습니다.' : `지우지 못했습니다: ${reason(err)}`);
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    if (!draft) return;
    try {
      await navigator.clipboard.writeText(guideForAi(mergeGuides(guides, [draft]), draft.id));
      showToast(draft.id === 'common' ? '복사했습니다' : '「공통」과 함께 복사했습니다');
    } catch {
      setError('복사하지 못했습니다. 아래 글을 직접 골라 복사해 주세요.');
    }
  };

  const list = draft && !saved ? [...guides, draft] : guides;
  return (
    <div className={page.page}>
      <p className={styles.lead}>
        Claude · ChatGPT 같은 AI에게 이 글을 주고 플랜을 채우게 하세요. 「복사」를 눌러 대화에 붙여 넣거나, AI에 Google Drive를 연결했다면 <code>iseohyun-data/guides</code> 폴더를 읽게 하면 됩니다.
      </p>
      <div className={styles.listHead}>
        <h2 className={styles.heading}>가이드 파일</h2>
        <button type="button" className="cg-icon-btn" title="새 가이드 만들기" aria-label="새 가이드 만들기" onClick={create} disabled={busy}><Icon name="plus" /></button>
      </div>
      <ul className={styles.list}>
        {list.map((g) => {
          const on = g.id === draft?.id;
          return (
            <li key={g.id}>
              <button type="button" className={`${styles.item} ${on ? styles.itemOn : ''}`} aria-pressed={on} onClick={() => open(g)}>
                <span className={styles.name}>{(on ? draft?.title : g.title) || '새 가이드'}</span>
                <span className={styles.state}>{on && dirty ? '저장 안 됨' : g.file ? '내 Drive' : '기본'}</span>
              </button>
            </li>
          );
        })}
      </ul>
      {error && <p className={page.error} role="alert">{error}</p>}
      {draft && (
        <section className={styles.editor} aria-label={`${draft.title || '새 가이드'} 편집`}>
          <label className={styles.field}>
            <span>이름</span>
            <input value={draft.title} maxLength={80} placeholder="예: 제주 렌트 여행" onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
          </label>
          <label className={styles.field}>
            <span>내용</span>
            <textarea value={draft.body} rows={18} spellCheck={false} placeholder="AI가 플랜을 채울 때 지킬 것을 적어 주세요." onChange={(e) => setDraft({ ...draft, body: e.target.value })} />
          </label>
          <div className={styles.btns}>
            <button type="button" className={page.btnPrimary} onClick={() => void save()} disabled={busy || !dirty}>{busy ? '저장 중…' : '저장'}</button>
            <button type="button" className={page.btn} onClick={() => void copy()} disabled={!draft.body.trim()}><Icon name="copy" size={14} />복사</button>
            {dirty && (
              <button type="button" className={page.btn} disabled={busy} onClick={() => { if (leave()) { setDraft(saved ?? null); setOpened(saved ?? null); setError(null); } }}>고친 것 버리기</button>
            )}
            {saved?.file && <button type="button" className={page.btn} onClick={() => void remove()} disabled={busy}>{isDefaultGuide(saved.id) ? '기본으로 되돌리기' : '지우기'}</button>}
          </div>
          <p className={styles.note}>저장하면 내 Google Drive의 <code>iseohyun-data/guides</code> 폴더에 파일이 생깁니다. 저장할 때 Google 계정 연결이 필요합니다.</p>
        </section>
      )}
    </div>
  );
}
