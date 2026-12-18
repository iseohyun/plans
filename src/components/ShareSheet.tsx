import { useMemo, useState } from 'react';
import { Icon } from './Icon';
import { BottomSheet } from './BottomSheet';
import { describeError } from '../services/planStore';
import { createShare, deleteShare } from '../services/shareStore';
import {
  DEFAULT_SCOPE, MAX_SHARE_DAYS, MAX_SHARE_EMAILS, expiryOf, leftText, parseEmails, scopeText, shareUrl, untilText,
  type ExpiryChoice, type ShareAudience, type ShareDoc, type ShareScope,
} from '../services/share';
import { planRange, todayStr, type Plan } from '../types/plan';
import page from './Page.module.css';
import styles from './StayView.module.css';
import s from './ShareSheet.module.css';

/** 플랜 화면에서 열 때: 이 플랜의 기간 제한 링크를 만들고 끊는다 */
export interface ShareLinkProps {
  uid: string;
  plan: Plan;
  /** 이 플랜의 공유 링크(새것이 위) */
  shares: ShareDoc[];
}

/**
 * 공유 서랍(헤더의 공유 아이콘).
 * - 플랜 화면: 「링크로 보여 주기」 — 기간(1일 · 7일 · 30일 · 여행 끝날 때까지 · 끝나는 날 직접)과 범위(날짜 · 내용 · 받는 사람)를
 *   골라 링크를 만든다. 아래에 만든 링크 목록(남은 기간 · 복사 · 끊기)과 이 화면 주소(나만 열림).
 * - 그 밖의 화면: 이 화면 주소를 보이고, 복사하거나 폰의 공유 창(다른 앱)으로 보낸다(내용은 보내지 않음).
 */
export function ShareSheet({ title, onClose, onDone, link }: {
  title: string;
  onClose: () => void;
  onDone: (msg: string) => void;
  link?: ShareLinkProps;
}) {
  const url = location.href;
  const canShare = typeof navigator.share === 'function';
  const copyText = async (text: string, okMsg: string) => {
    try {
      await navigator.clipboard.writeText(text);
      onDone(okMsg);
    } catch (err) {
      console.warn('[plans] 주소 복사 실패', err);
      onDone('주소를 복사하지 못했습니다');
    }
  };
  const shareText = async (u: string) => {
    try {
      await navigator.share({ title, url: u });
      onDone('');
    } catch (err) {
      // 사용자가 공유 창을 닫은 것(AbortError)은 실패가 아니다
      if ((err as Error).name !== 'AbortError') onDone('공유하지 못했습니다');
    }
  };
  // 받은 사람이 보는 공유 화면(#s/…)의 주소는 링크 그 자체
  const onShareRoute = location.hash.startsWith('#s/');
  const screen = (
    <>
      <p className={styles.shareUrl}>{url}</p>
      <div className={styles.shareBtns}>
        <button type="button" className={styles.shareBtn} onClick={() => void copyText(url, '주소를 복사했습니다')}>
          <Icon name="copy" /> 주소 복사
        </button>
        {canShare && (
          <button type="button" className={styles.shareBtn} onClick={() => void shareText(url)}>
            <Icon name="share" /> 다른 앱으로 공유
          </button>
        )}
      </div>
      <p className={styles.shareNote}>
        {onShareRoute ? '이 주소를 가진 사람은 링크를 만든 사람이 정한 기한까지 볼 수 있습니다.' : '이 화면 주소로는 로그인한 본인만 열 수 있습니다.'}
      </p>
    </>
  );
  return (
    <BottomSheet
      labelledBy="share-title"
      onClose={onClose}
      startFull={!!link}
      head={
        <div className={styles.head}>
          <span className={styles.kindIcon}><Icon name="share" /></span>
          <h3 id="share-title" className={styles.name}>공유</h3>
          <button type="button" className={styles.iconBtn} onClick={onClose} title="닫기" aria-label="공유 서랍 닫기">
            <Icon name="x" />
          </button>
        </div>
      }
      detail={link ? (
        <>
          <MadeLinks shares={link.shares} onCopy={(t) => void copyText(shareUrl(t), '링크를 복사했습니다')} />
          <section className={s.section} aria-labelledby="share-screen-title">
            <h4 id="share-screen-title" className={s.secTitle}>이 화면 주소</h4>
            {screen}
          </section>
        </>
      ) : undefined}
    >
      {link ? (
        <LinkMaker
          {...link}
          onCopy={(t) => void copyText(shareUrl(t), '링크를 복사했습니다')}
          onShare={canShare ? (t) => void shareText(shareUrl(t)) : undefined}
        />
      ) : screen}
    </BottomSheet>
  );
}

type ExpiryKind = 'd1' | 'd7' | 'd30' | 'tripEnd' | 'date';
const EXPIRY_KINDS: { id: ExpiryKind; label: string }[] = [
  { id: 'd1', label: '1일' },
  { id: 'd7', label: '7일' },
  { id: 'd30', label: '30일' },
  { id: 'tripEnd', label: '여행 끝날 때까지' },
  { id: 'date', label: '끝나는 날 고르기' },
];

const addDays = (date: string, n: number) => {
  const [y, m, d] = date.split('-').map(Number);
  return todayStr(new Date(y, m - 1, d + n));
};

/** 링크 만들기: 기간 · 날짜 · 내용 · 받는 사람을 고른다 */
function LinkMaker({ uid, plan, onCopy, onShare }: ShareLinkProps & { onCopy: (token: string) => void; onShare?: (token: string) => void }) {
  const range = planRange(plan);
  const today = todayStr();
  const [kind, setKind] = useState<ExpiryKind>('d7');
  const [endDate, setEndDate] = useState(() => (range && range.end >= today ? range.end : addDays(today, 7)));
  const [partial, setPartial] = useState(false);
  const [from, setFrom] = useState(range?.start ?? today);
  const [to, setTo] = useState(range?.end ?? today);
  const [scope, setScope] = useState<ShareScope>(DEFAULT_SCOPE);
  const [audience, setAudience] = useState<ShareAudience>('anyone');
  const [emailText, setEmailText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** 방금 만든 링크의 열쇠 */
  const [made, setMade] = useState<string | null>(null);

  // 플랜의 날짜(첫날 ~ 끝날) — 「일부 날짜」에서 고른다
  const days = useMemo(() => {
    if (!range) return [];
    const out: string[] = [];
    for (let d = range.start; d <= range.end && out.length < 400; d = addDays(d, 1)) out.push(d);
    return out;
  }, [range?.start, range?.end]); // eslint-disable-line react-hooks/exhaustive-deps

  const choice: ExpiryChoice =
    kind === 'd1' ? { kind: 'days', days: 1 } : kind === 'd7' ? { kind: 'days', days: 7 } : kind === 'd30' ? { kind: 'days', days: 30 }
      : kind === 'tripEnd' ? { kind: 'tripEnd' } : { kind: 'date', date: endDate };
  const expiry = expiryOf(choice, plan);
  const tripOver = !range || range.end < today;
  const { emails, bad } = parseEmails(emailText);
  const problem =
    expiry.error ??
    (partial && (!from || !to || from > to) ? '보여 줄 날짜의 처음이 끝보다 늦습니다.' : null) ??
    (audience === 'emails' && bad.length ? `메일 주소를 확인해 주세요: ${bad.slice(0, 3).join(', ')}` : null) ??
    (audience === 'emails' && !emails.length ? '받는 사람의 구글 계정 메일을 적어 주세요.' : null) ??
    (audience === 'emails' && emails.length > MAX_SHARE_EMAILS ? `받는 사람은 ${MAX_SHARE_EMAILS}명까지 적을 수 있습니다.` : null);

  const setFlag = (k: 'memo' | 'seats' | 'booking' | 'actual', v: boolean) => setScope((sc) => ({ ...sc, [k]: v }));

  const create = async () => {
    if (problem || !expiry.at) return;
    setBusy(true);
    setError(null);
    try {
      const sc: ShareScope = { memo: scope.memo, seats: scope.seats, booking: scope.booking, actual: !!plan.actual && scope.actual, ...(partial ? { from, to } : {}) };
      const token = await createShare(uid, plan, { scope: sc, audience, emails, expiresAt: expiry.at });
      setMade(token);
    } catch (err) {
      console.error('[plans] 공유 링크 만들기 실패', err);
      setError(`링크를 만들지 못했습니다: ${describeError(err)}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={s.section} aria-labelledby="share-link-title">
      <h4 id="share-link-title" className={s.secTitle}>링크로 보여 주기</h4>
      <p className={s.lead}>
        링크를 가진 사람은 정한 기간 동안 이 플랜을 읽기만 할 수 있습니다. 고른 범위만 따로 복사해 두고, 플랜을 고치면 링크로 보이는 내용도 따라 바뀝니다.
      </p>

      <div className={s.field}>
        <span className={s.label} id="share-expiry">기간</span>
        <div className={s.chips} role="radiogroup" aria-labelledby="share-expiry">
          {EXPIRY_KINDS.map((k) => (
            <button key={k.id} type="button" role="radio" aria-checked={kind === k.id} className={s.chip}
              disabled={k.id === 'tripEnd' && tripOver} title={k.id === 'tripEnd' && tripOver ? '여행이 이미 끝났거나 날짜가 없습니다' : undefined}
              onClick={() => { setKind(k.id); setMade(null); }}>
              {k.label}
            </button>
          ))}
        </div>
        {kind === 'date' && (
          <input className={s.input} type="date" value={endDate} min={today} max={addDays(today, MAX_SHARE_DAYS - 1)} aria-label="끝나는 날"
            onChange={(e) => { setEndDate(e.target.value); setMade(null); }} />
        )}
        <span className={s.hint}>{expiry.at ? `${untilText(expiry.at.getTime())} · ${leftText(expiry.at.getTime())} · 그 전에도 언제든 끊을 수 있습니다` : expiry.error}</span>
      </div>

      <div className={s.field}>
        <span className={s.label} id="share-dates">날짜</span>
        <div className={s.chips} role="radiogroup" aria-labelledby="share-dates">
          <button type="button" role="radio" aria-checked={!partial} className={s.chip} onClick={() => { setPartial(false); setMade(null); }}>전체</button>
          <button type="button" role="radio" aria-checked={partial} className={s.chip} disabled={!days.length} onClick={() => { setPartial(true); setMade(null); }}>일부 날짜</button>
        </div>
        {partial && (
          <div className={s.range}>
            <select className={s.input} value={from} aria-label="보여 줄 첫날" onChange={(e) => { setFrom(e.target.value); setMade(null); }}>
              {days.map((d) => <option key={d} value={d}>{d.slice(5).replace('-', '/')}</option>)}
            </select>
            ~
            <select className={s.input} value={to} aria-label="보여 줄 끝날" onChange={(e) => { setTo(e.target.value); setMade(null); }}>
              {days.map((d) => <option key={d} value={d}>{d.slice(5).replace('-', '/')}</option>)}
            </select>
          </div>
        )}
      </div>

      <div className={s.field}>
        <span className={s.label}>내용 <span className={s.hint}>일정 이름 · 시각 · 장소 · 숙소 이름은 늘 보입니다</span></span>
        <div className={s.checks}>
          <label><input type="checkbox" checked={scope.memo} onChange={(e) => { setFlag('memo', e.target.checked); setMade(null); }} /> 메모</label>
          <label><input type="checkbox" checked={scope.seats} onChange={(e) => { setFlag('seats', e.target.checked); setMade(null); }} /> 좌석 · 탑승자</label>
          <label><input type="checkbox" checked={scope.booking} onChange={(e) => { setFlag('booking', e.target.checked); setMade(null); }} /> 예약번호 · 결제 · 숙소 예약 정보</label>
          {plan.actual && (
            <label><input type="checkbox" checked={scope.actual} onChange={(e) => { setFlag('actual', e.target.checked); setMade(null); }} /> 실제 이동 기록</label>
          )}
        </div>
      </div>

      <div className={s.field}>
        <span className={s.label} id="share-who">받는 사람</span>
        <div className={s.chips} role="radiogroup" aria-labelledby="share-who">
          <button type="button" role="radio" aria-checked={audience === 'anyone'} className={s.chip} onClick={() => { setAudience('anyone'); setMade(null); }}>링크 있는 누구나</button>
          <button type="button" role="radio" aria-checked={audience === 'emails'} className={s.chip} onClick={() => { setAudience('emails'); setMade(null); }}>정한 구글 계정만</button>
        </div>
        {audience === 'emails' && (
          <>
            <input className={s.input} type="text" inputMode="email" autoComplete="off" spellCheck={false} value={emailText}
              placeholder="name@gmail.com, …" aria-label="받는 사람 구글 계정 메일" onChange={(e) => { setEmailText(e.target.value); setMade(null); }} />
            <span className={s.hint}>그 구글 계정으로 로그인해야 열립니다. 쉼표로 여러 명({MAX_SHARE_EMAILS}명까지).</span>
          </>
        )}
      </div>

      <div className={page.row}>
        <button type="button" className={page.btnPrimary} onClick={() => void create()} disabled={busy || !!problem}>
          {busy ? '만드는 중…' : '링크 만들기'}
        </button>
        {problem && <span className={s.hint}>{problem}</span>}
      </div>
      {error && <p className={page.error}>{error}</p>}
      {made && (
        <div className={s.made} role="status">
          <p className={styles.shareUrl}>{shareUrl(made)}</p>
          <div className={styles.shareBtns}>
            <button type="button" className={styles.shareBtn} onClick={() => onCopy(made)}><Icon name="copy" /> 링크 복사</button>
            {onShare && <button type="button" className={styles.shareBtn} onClick={() => onShare(made)}><Icon name="share" /> 다른 앱으로 공유</button>}
          </div>
          <p className={styles.shareNote}>
            {audience === 'anyone' ? '링크를 가진 사람은 누구나 기한까지 봅니다. 받은 사람이 넘기면 그 사람도 볼 수 있습니다.' : '적은 구글 계정으로 로그인한 사람만 봅니다.'}
          </p>
        </div>
      )}
    </section>
  );
}

/** 만든 링크 목록: 기한 · 범위 · 받는 사람, 복사 · 끊기 */
function MadeLinks({ shares, onCopy }: { shares: ShareDoc[]; onCopy: (token: string) => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const now = Date.now();
  const cut = async (sh: ShareDoc) => {
    if (!confirm('이 링크를 끊을까요? 받은 사람은 바로 열 수 없게 됩니다. 되돌릴 수 없고, 필요하면 새로 만들어 다시 보내야 합니다.')) return;
    setBusy(sh.token);
    setError(null);
    try {
      await deleteShare(sh.token);
    } catch (err) {
      setError(`끊지 못했습니다: ${describeError(err)}`);
    } finally {
      setBusy(null);
    }
  };
  return (
    <section className={s.section} aria-labelledby="share-made-title">
      <h4 id="share-made-title" className={s.secTitle}>만든 링크 {shares.length}개</h4>
      {shares.length === 0 ? (
        <p className={s.hint}>아직 만든 링크가 없습니다.</p>
      ) : (
        <ul className={s.list}>
          {shares.map((sh) => (
            <li key={sh.token} className={s.item}>
              <div className={s.itemTop}>
                <b>{untilText(sh.expiresAt)}</b>
                <span className={s.hint}>{leftText(sh.expiresAt, now)}</span>
              </div>
              <div className={s.itemSub}>{scopeText(sh.scope, sh.audience, sh.emails)}</div>
              <div className={s.itemBtns}>
                <button type="button" className={s.small} onClick={() => onCopy(sh.token)}>링크 복사</button>
                <button type="button" className={`${s.small} ${s.danger}`} disabled={busy === sh.token} onClick={() => void cut(sh)}>
                  {busy === sh.token ? '…' : '끊기'}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {error && <p className={page.error}>{error}</p>}
    </section>
  );
}
