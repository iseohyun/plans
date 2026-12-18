import { useEffect, useRef, useState } from 'react';
import { FEED_STATUS_LABEL } from '../services/feed';
import { CHOICE_LABEL, entryLabel, pendingCounts, stayLabel, type Choice } from '../services/feedMerge';
import { checkSource, decide } from '../services/feedSync';
import { describeError, detachSource, subscribeSourceDoc } from '../services/planStore';
import { transportRoute, transportVehicle, type EntryInput, type Plan, type PlanEntry, type SourceDoc, type Stay, type StayInput } from '../types/plan';
import { BottomSheet } from './BottomSheet';
import page from './Page.module.css';
import sheet from './StayView.module.css';
import styles from './SourceBar.module.css';

/** 플랜을 열 때 저절로 확인하는 간격(같은 탭에서). 「확인」 단추는 늘 바로 확인한다 */
const AUTO_EVERY_MS = 10 * 60_000;

const when = (iso?: string) => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}/${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}`;
};

/**
 * 다른 곳에서 복사해 온 플랜의 출처 줄(타임라인 아래). 원본 · 가져온 판 · 마지막 확인, 「확인」 · 「기록」, 편집 모드의 「연결 끊기」.
 * 플랜을 열면 저절로 한 번 확인한다(10분에 한 번까지). 고를 일정이 있으면 「고르기」 서랍을 연다.
 */
export function SourceBar({ uid, plan, editMode }: { uid: string; plan: Plan; editMode: boolean }) {
  const source = plan.source!;
  const [sdoc, setSdoc] = useState<SourceDoc | null | undefined>(undefined);
  const [checking, setChecking] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<'decide' | 'log' | null>(null);
  const planRef = useRef(plan);
  planRef.current = plan;

  useEffect(
    () =>
      subscribeSourceDoc(uid, plan.id, setSdoc, (err) => {
        console.error('[plans] 출처 문서 읽기 실패', err);
        setError(describeError(err));
        setSdoc(null);
      }),
    [uid, plan.id],
  );

  const check = async (force: boolean, doc = sdoc ?? null) => {
    if (checking) return;
    setChecking(true);
    setError(null);
    setNote(null);
    try {
      const r = await checkSource(uid, planRef.current, doc, force);
      if (r.status === 'nourl') setError('확인 위치(읽기 주소)가 없습니다. 「연결 끊기」 뒤에 다시 가져와 주세요.');
      else if (r.status === 'unchanged') setNote('원본이 그대로입니다.');
      else if (r.status === 'applied' && r.counts) {
        const c = r.counts;
        const parts = [c.added && `추가 ${c.added}`, c.changed && `바뀜 ${c.changed}`, c.pending && `고를 것 ${c.pending}`, c.gone && `빠짐 ${c.gone}`, c.back && `다시 생김 ${c.back}`].filter(Boolean);
        setNote(parts.length ? `판 ${r.version}을 가져왔습니다: ${parts.join(' · ')}` : `판 ${r.version}: 일정은 그대로입니다.`);
      }
    } catch (err) {
      setError(`확인하지 못했습니다: ${describeError(err)}`);
    } finally {
      setChecking(false);
    }
  };

  // 플랜을 열 때(출처 문서를 처음 받았을 때) 저절로 한 번. 같은 탭에서는 10분에 한 번까지
  const autoDone = useRef(false);
  useEffect(() => {
    if (autoDone.current || sdoc === undefined) return;
    autoDone.current = true;
    if (!sdoc?.url) return;
    const key = `plans_source_checked_${plan.id}`;
    const last = Number(sessionStorage.getItem(key) || 0);
    if (Date.now() - last < AUTO_EVERY_MS) return;
    sessionStorage.setItem(key, String(Date.now()));
    void check(false, sdoc);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sdoc, plan.id]);

  const detach = async () => {
    if (!confirm('출처 연결을 끊을까요? 일정은 그대로 남고, 원본이 바뀌어도 더는 가져오지 않습니다. 읽기 주소도 지웁니다.')) return;
    setError(null);
    try {
      await detachSource(uid, plan.id);
    } catch (err) {
      setError(`연결을 끊지 못했습니다: ${describeError(err)}`);
    }
  };

  const { pend, gone } = pendingCounts(plan.entries, plan.stays);
  const reachGone = sdoc?.reach === 'gone';
  const status = checking ? '확인 중…' : sdoc?.checkedAt ? `${when(sdoc.checkedAt)} 확인` : '';
  return (
    <div className={styles.bar} aria-label="가져온 플랜의 출처">
      <div className={styles.line}>
        <span className={styles.tag}>가져온 플랜</span>
        <span className={styles.what} title={source.title ?? ''}>
          {[source.host, source.code, source.status && source.status !== 'confirmed' ? FEED_STATUS_LABEL[source.status] ?? source.status : '', `판 ${source.version}`]
            .filter(Boolean)
            .join(' · ')}
        </span>
        {status && <span className={styles.when}>{status}</span>}
        <span className={styles.btns}>
          <button className={styles.btn} onClick={() => void check(true)} disabled={checking || !sdoc?.url} title="원본을 다시 받아 바뀐 것을 가져오기">확인</button>
          <button className={styles.btn} onClick={() => setOpen('log')} title="가져온 변경 기록">기록</button>
          {editMode && <button className={styles.btn} onClick={detach} title="출처 정보만 지우고 일정은 남기기">연결 끊기</button>}
        </span>
      </div>
      {(pend > 0 || gone > 0) && (
        <div className={styles.alert}>
          <span>{[pend && `원본도 바뀌고 내가 고친 일정 ${pend}개`, gone && `원본에서 빠진 일정 ${gone}개`].filter(Boolean).join(' · ')}</span>
          <button className={page.btn} onClick={() => setOpen('decide')}>고르기</button>
        </div>
      )}
      {reachGone && (
        <p className={styles.warn}>
          원본에 닿지 않습니다(주소 끊김 · 배정에서 빠짐 · 원본 플랜 지움일 수 있음). 일정은 그대로입니다.
        </p>
      )}
      {note && <p className={styles.note}>{note}</p>}
      {error && <p className={page.error}>{error}</p>}
      {open === 'decide' && <DecideSheet uid={uid} plan={plan} onClose={() => setOpen(null)} />}
      {open === 'log' && <LogSheet sdoc={sdoc ?? null} onClose={() => setOpen(null)} />}
    </div>
  );
}

/** 고르기 서랍에 보일 일정 · 숙박 한 줄 */
function entryText(e: Partial<PlanEntry>) {
  if (e.transport) {
    const t = e.transport;
    return [entryLabel({ date: e.date, time: e.time, name: transportRoute(t) || transportVehicle(t) }), transportRoute(t) ? transportVehicle(t) : '', t.arriveTime ? `~${t.arriveTime}` : '']
      .filter(Boolean)
      .join(' · ');
  }
  return [entryLabel(e) + (e.end ? `~${e.end}` : ''), e.memo ? e.memo.split('\n')[0] : ''].filter(Boolean).join(' · ');
}

function stayText(s: Partial<Stay>) {
  return [stayLabel(s), s.address, s.phone].filter(Boolean).join(' · ');
}

/** 고르기: 원본도 바뀌고 내가 고친 것(원본 값으로 · 내 값 그대로), 원본에서 빠진 것(지우기 · 남겨 두기) */
function DecideSheet({ uid, plan, onClose }: { uid: string; plan: Plan; onClose: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  type Row = { kind: 'entry' | 'stay'; id: string; what: string; mine: string; theirs?: string; gone: boolean };
  const rows: Row[] = [
    ...plan.entries
      .filter((e) => e.src?.pend || e.src?.gone)
      .map((e) => ({
        kind: 'entry' as const,
        id: e.id,
        what: entryLabel(e),
        mine: entryText(e),
        theirs: e.src?.pend && !e.src.gone ? entryText(e.src.pend.v as Partial<EntryInput>) : undefined,
        gone: !!e.src?.gone,
      })),
    ...plan.stays
      .filter((s) => s.src?.pend || s.src?.gone)
      .map((s) => ({
        kind: 'stay' as const,
        id: s.id,
        what: stayLabel(s),
        mine: stayText(s),
        theirs: s.src?.pend && !s.src.gone ? stayText(s.src.pend.v as Partial<StayInput>) : undefined,
        gone: !!s.src?.gone,
      })),
  ];

  const pick = async (r: Row, choice: Choice) => {
    if (choice === 'remove' && !confirm(`「${r.what}」을(를) 지울까요?`)) return;
    setBusy(`${r.kind}:${r.id}`);
    setError(null);
    try {
      await decide(uid, plan, r.kind, r.id, choice);
    } catch (err) {
      setError(`반영하지 못했습니다: ${describeError(err)}`);
    } finally {
      setBusy(null);
    }
  };

  return (
    <BottomSheet
      labelledBy="source-decide"
      onClose={onClose}
      head={
        <div className={sheet.head}>
          <h3 id="source-decide" className={sheet.name}>
            원본에서 바뀐 일정 고르기
            <span className={sheet.moveSub}>고르기 전에는 내 값이 그대로 보입니다</span>
          </h3>
          <button type="button" className={sheet.iconBtn} onClick={onClose} title="닫기" aria-label="고르기 닫기">
            <svg className="ico" aria-hidden="true"><use href="/icons.svg#i-x" /></svg>
          </button>
        </div>
      }
    >
      {rows.length === 0 ? (
        <p className={page.muted}>고를 일정이 없습니다.</p>
      ) : (
        <ul className={styles.decide}>
          {rows.map((r) => {
            const b = busy === `${r.kind}:${r.id}`;
            return (
              <li key={`${r.kind}:${r.id}`}>
                {r.gone ? (
                  <>
                    <p className={styles.cmp}><b className={styles.goneTag}>원본에서 빠짐</b> {r.mine}</p>
                    <div className={styles.choices}>
                      <button className={page.btn} disabled={!!busy} onClick={() => void pick(r, 'remove')}>{b ? '…' : '지우기'}</button>
                      <button className={page.btn} disabled={!!busy} onClick={() => void pick(r, 'keep')}>남겨 두기(내 일정으로)</button>
                    </div>
                  </>
                ) : (
                  <>
                    <p className={styles.cmp}><b className={styles.theirsTag}>원본</b> {r.theirs}</p>
                    <p className={styles.cmp}><b className={styles.mineTag}>내 값</b> {r.mine}</p>
                    <div className={styles.choices}>
                      <button className={page.btn} disabled={!!busy} onClick={() => void pick(r, 'theirs')}>{b ? '…' : CHOICE_LABEL.theirs}</button>
                      <button className={page.btn} disabled={!!busy} onClick={() => void pick(r, 'mine')}>{CHOICE_LABEL.mine}</button>
                    </div>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {error && <p className={page.error}>{error}</p>}
    </BottomSheet>
  );
}

/** 가져온 변경 기록(새것이 위) */
function LogSheet({ sdoc, onClose }: { sdoc: SourceDoc | null; onClose: () => void }) {
  const log = sdoc?.log ?? [];
  return (
    <BottomSheet
      labelledBy="source-log"
      onClose={onClose}
      head={
        <div className={sheet.head}>
          <h3 id="source-log" className={sheet.name}>
            가져온 변경
            <span className={sheet.moveSub}>원본에서 가져오거나 고른 것(새것이 위)</span>
          </h3>
          <button type="button" className={sheet.iconBtn} onClick={onClose} title="닫기" aria-label="기록 닫기">
            <svg className="ico" aria-hidden="true"><use href="/icons.svg#i-x" /></svg>
          </button>
        </div>
      }
    >
      {log.length === 0 ? (
        <p className={page.muted}>아직 기록이 없습니다.</p>
      ) : (
        <div className={styles.log}>
          {log.map((l, i) => (
            <section key={`${l.at}-${i}`}>
              <h4>{when(l.at)} · 판 {l.v}</h4>
              <ul>
                {l.lines.map((s, j) => <li key={j}>{s}</li>)}
              </ul>
            </section>
          ))}
        </div>
      )}
    </BottomSheet>
  );
}
