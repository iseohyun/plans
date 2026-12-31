import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from './Icon';
import { BottomSheet } from './BottomSheet';
import { createByosDriveShare, deleteByosDriveShare, describeError } from '../services/planStore';
import { pullLinkedPlanUpdate, unlinkPlan } from '../services/byosLinkSync';
import {
  DEFAULT_SCOPE,
  MAX_SHARE_DAYS,
  MAX_SHARE_EMAILS,
  expiryOf,
  leftText,
  parseEmails,
  scopeText,
  untilText,
  type ShareAudience,
  type ShareDoc,
  type ShareScope,
} from '../services/share';
import { connectGoogleDrive, getDriveAccessToken, signInWithGoogle } from '../services/firebase';
import { planRange, todayStr, type Plan, type PlanByosShare } from '../types/plan';
import { ShByos, buildByosCompactLink, buildByosShareCopy, planToByos } from '../services/byosPlan';
import { showToast } from '../services/toast';
import page from './Page.module.css';
import styles from './StayView.module.css';
import s from './ShareSheet.module.css';

/** 플랜 화면 공유 서랍 속성 (Common GUI share-sheet-owner-and-mode 표준) */
export interface ShareLinkProps {
  uid: string;
  plan: Plan;
  shares: ShareDoc[];
  /** 현재 로그인 사용자(원본 사용자 meta.owner가 없을 때 기본 표시) */
  owner?: { name?: string; email?: string } | null;
  onRequestLogin?: () => void;
}

function byosShareUrl(fileId: string) {
  const base = `${location.origin}${location.pathname}`;
  return `${base.endsWith('/') ? base : `${base}/`}#s/gd/${fileId}`;
}

function formatOwnerText(owner?: { name?: string; email?: string } | null): string | null {
  if (!owner) return null;
  const name = owner.name?.trim();
  const email = owner.email?.trim();
  if (name && email) return `사용자: ${name}(${email})`;
  if (name) return `사용자: ${name}`;
  if (email) return `사용자: ${email}`;
  return null;
}

export function ShareSheet({
  title,
  onClose,
  onDone,
  link,
}: {
  title: string;
  onClose: () => void;
  onDone: (msg: string) => void;
  link?: ShareLinkProps;
}) {
  const url = location.href;
  const canShare = typeof navigator.share === 'function';
  const [syncBusy, setSyncBusy] = useState(false);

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
      if ((err as Error).name !== 'AbortError') onDone('공유하지 못했습니다');
    }
  };

  const onShareRoute = location.hash.startsWith('#s/');
  const screen = (note: boolean) => (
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
      {note && (
        <p className={styles.shareNote}>
          {onShareRoute
            ? '이 링크를 열면 공유받은 일정을 읽기 전용으로 보고 내 저장소로 복사할 수 있습니다.'
            : '이 화면 주소로는 본인 기기(또는 본인 계정)에서만 열 수 있습니다.'}
        </p>
      )}
    </>
  );

  // 타이틀: 원본 사용자(meta.owner 또는 로그인 사용자), 없으면 「사용자: 이름없음」(클릭 시 로그인 유도)
  const resolvedOwner = link?.plan.owner ?? link?.owner ?? null;
  const ownerLabel = formatOwnerText(resolvedOwner);
  const imported = link?.plan.importedFrom;

  const onRefreshUplink = async () => {
    if (!link?.plan.importedFrom || syncBusy) return;
    setSyncBusy(true);
    try {
      const r = await pullLinkedPlanUpdate(link.plan);
      if (r.ok) showToast('업링크에서 최신 변경 내용을 반영했습니다');
      else showToast(r.error || '업링크를 확인하지 못했습니다');
    } finally {
      setSyncBusy(false);
    }
  };

  const onUnlinkUplink = async () => {
    if (!link?.plan.importedFrom || syncBusy) return;
    if (!confirm('원본 공유 링크와의 연결을 끊을까요? 저장된 내 일정은 그대로 남습니다.')) return;
    setSyncBusy(true);
    try {
      await unlinkPlan(link.plan.id);
      showToast('업링크 연결을 끊었습니다');
    } finally {
      setSyncBusy(false);
    }
  };

  const triggerLogin = () => {
    if (link?.onRequestLogin) {
      onClose();
      link.onRequestLogin();
    } else {
      void signInWithGoogle();
    }
  };

  return (
    <BottomSheet
      labelledBy="share-title"
      onClose={onClose}
      startFull={!!link}
      head={
        <div className={styles.head}>
          <span className={styles.kindIcon}><Icon name="share" /></span>
          {link ? (
            ownerLabel ? (
              <h3 id="share-title" className={s.ownerTitle} title={ownerLabel}>{ownerLabel}</h3>
            ) : (
              <h3 id="share-title" className={s.ownerTitle}>
                <button
                  type="button"
                  className={s.ownerBtn}
                  onClick={triggerLogin}
                  title="로그인하여 Google Drive 실시간 공유를 사용하세요"
                >
                  사용자: 이름없음
                </button>
              </h3>
            )
          ) : (
            <h3 id="share-title" className={styles.name}>공유</h3>
          )}
          <div className={s.headActions}>
            {imported && (
              <>
                <button
                  type="button"
                  className={styles.iconBtn}
                  disabled={syncBusy}
                  onClick={() => void onRefreshUplink()}
                  title="업링크에서 최신 일정 다시 받기"
                  aria-label="업링크 새로고침"
                >
                  <Icon name="refresh" />
                </button>
                <button
                  type="button"
                  className={styles.iconBtn}
                  disabled={syncBusy}
                  onClick={() => void onUnlinkUplink()}
                  title={imported.status === 'broken' ? '링크 끊김 · 클릭하여 연결 해제' : '업링크 연결됨 · 클릭하여 연결 끊기'}
                  aria-label="업링크 연결 끊기"
                >
                  <Icon name={imported.status === 'broken' ? 'unlink' : 'link'} />
                </button>
              </>
            )}
            <button type="button" className={styles.iconBtn} onClick={onClose} title="닫기" aria-label="공유 서랍 닫기">
              <Icon name="x" />
            </button>
          </div>
        </div>
      }
      detail={
        link ? (
          <>
            <MadeByosLinks
              planId={link.plan.id}
              shares={link.plan.byosShares ?? []}
              onCopy={(fid) => void copyText(byosShareUrl(fid), '실시간 공유 링크(#s/gd/)를 복사했습니다')}
            />
            <section className={s.section} aria-labelledby="share-screen-title">
              <h4 id="share-screen-title" className={s.secTitle}>이 화면 주소 <span className={s.hint}>나만 열림</span></h4>
              {screen(false)}
            </section>
          </>
        ) : undefined
      }
    >
      {link ? (
        <LinkMaker
          {...link}
          onClose={onClose}
          onCopy={(fid) => void copyText(byosShareUrl(fid), '실시간 공유 링크(#s/gd/)를 복사했습니다')}
          onCopyRaw={(rawUrl, msg) => void copyText(rawUrl, msg)}
          onExportMsg={(msg) => onDone(msg)}
          onShare={canShare ? (fid) => void shareText(byosShareUrl(fid)) : undefined}
        />
      ) : (
        screen(true)
      )}
    </BottomSheet>
  );
}

type ShareMode = 'link' | 'file';
type ExpiryChip = 'd1' | 'd7' | 'd30' | 'tripEnd';
const EXPIRY_CHIPS: { id: ExpiryChip; label: string }[] = [
  { id: 'd1', label: '1일' },
  { id: 'd7', label: '7일' },
  { id: 'd30', label: '30일' },
  { id: 'tripEnd', label: '끝날' },
];
const CHIP_DAYS: Record<Exclude<ExpiryChip, 'tripEnd'>, number> = { d1: 1, d7: 7, d30: 30 };

const addDays = (date: string, n: number) => {
  const [y, m, d] = date.split('-').map(Number);
  return todayStr(new Date(y, m - 1, d + n));
};
const md = (date: string) => date.slice(5).replace('-', '/');

function LinkMaker({
  plan,
  onClose,
  onCopy,
  onCopyRaw,
  onExportMsg,
  onShare,
}: ShareLinkProps & {
  onClose: () => void;
  onCopy: (fileId: string) => void;
  onCopyRaw: (rawUrl: string, msg: string) => void;
  onExportMsg: (msg: string) => void;
  onShare?: (fileId: string) => void;
}) {
  const [mode, setMode] = useState<ShareMode>('link');
  const range = planRange(plan);
  const today = todayStr();
  const tripEndError = expiryOf({ kind: 'tripEnd' }, plan).error;
  const chipDate = (c: ExpiryChip) => (c === 'tripEnd' ? range?.end ?? today : addDays(today, CHIP_DAYS[c]));
  const firstChip: ExpiryChip = tripEndError ? 'd7' : 'tripEnd';
  const [chip, setChip] = useState<ExpiryChip | null>(firstChip);
  const [pickedEnd, setPickedEnd] = useState('');
  const endDate = chip ? chipDate(chip) : pickedEnd;
  const [pickFrom, setPickFrom] = useState<string | null>(null);
  const [pickTo, setPickTo] = useState<string | null>(null);
  const from = pickFrom ?? range?.start ?? today;
  const to = pickTo ?? range?.end ?? today;
  const [scope, setScope] = useState<ShareScope>(DEFAULT_SCOPE);
  const [audience, setAudience] = useState<ShareAudience>('anyone');
  const [emailText, setEmailText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [madeFileId, setMadeFileId] = useState<string | null>(null);
  const madeRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (madeFileId) madeRef.current?.scrollIntoView({ block: 'nearest' });
  }, [madeFileId]);

  const days = useMemo(() => {
    if (!range) return [];
    const out: string[] = [];
    for (let d = range.start; d <= range.end && out.length < 400; d = addDays(d, 1)) out.push(d);
    return out;
  }, [range?.start, range?.end]); // eslint-disable-line react-hooks/exhaustive-deps

  const expiry = expiryOf({ kind: 'date', date: endDate }, plan);
  const partial = !!range && (from !== range.start || to !== range.end);
  const { emails, bad } = parseEmails(emailText);

  const problem =
    (partial && from > to ? '보여 줄 날짜의 처음이 끝보다 늦습니다.' : null) ??
    (mode === 'link'
      ? expiry.error ??
        (audience === 'emails' && bad.length ? `메일 주소를 확인해 주세요: ${bad.slice(0, 3).join(', ')}` : null) ??
        (audience === 'emails' && !emails.length ? '받는 사람의 구글 계정 메일을 적어 주세요.' : null) ??
        (audience === 'emails' && emails.length > MAX_SHARE_EMAILS ? `받는 사람은 ${MAX_SHARE_EMAILS}명까지 적을 수 있습니다.` : null)
      : null);

  const change = (apply: () => void) => {
    apply();
    setMadeFileId(null);
  };
  const setFlag = (k: 'memo' | 'seats' | 'booking' | 'actual', v: boolean) => change(() => setScope((sc) => ({ ...sc, [k]: v })));

  const buildScope = (): ShareScope => ({
    memo: scope.memo,
    seats: scope.seats,
    booking: scope.booking,
    actual: !!plan.actual && scope.actual,
    ...(partial ? { from, to } : {}),
  });

  const runShare = async () => {
    if (problem) return;
    setError(null);

    if (mode === 'file') {
      // 파일복사: 선택한 범위로 민감 정보를 제거한 .plan.json 파일 다운로드
      const { doc, strippedImages } = planToByos(plan);
      const copy = buildByosShareCopy(doc, buildScope());
      const safeName = (plan.title || doc.id)
        .trim()
        .replace(/[\\/:*?"<>|]+/g, '_')
        .replace(/\s+/g, '-')
        .slice(0, 60);
      const filename = `${safeName || doc.id}.plan.json`;
      ShByos.exportJsonFile(copy, filename);
      onExportMsg(
        strippedImages > 0
          ? `${filename} 내보냄 (Base64 이미지 ${strippedImages}건 제외)`
          : `${filename} 내보냄`,
      );
      return;
    }

    // 링크 공유: Google Drive 실시간 링크(#s/gd/) 생성 (Drive 미연결·오류 시 압축 링크 #s/z/ 대체 가능)
    if (!expiry.at) return;
    setBusy(true);
    try {
      if (!getDriveAccessToken()) {
        await connectGoogleDrive();
      }
      const created = await createByosDriveShare(plan.id, {
        scope: buildScope(),
        audience,
        emails,
        expiresAtMs: expiry.at.getTime(),
      });
      setMadeFileId(created.fileId);
    } catch (err) {
      console.error('[plans] BYOS Drive 공유 링크 만들기 실패', err);
      // 비로그인/Drive 미연결 사용자가 누구나 링크를 원한 경우 압축 링크(#s/z/)로 안내
      if (audience === 'anyone') {
        try {
          const { url, length } = await buildByosCompactLink(plan, buildScope());
          if (length <= 16000) {
            onCopyRaw(url, 'Google Drive 미연결로 압축 링크(#s/z/)를 복사했습니다');
            return;
          }
        } catch {
          // fallthrough to error
        }
      }
      setError(`링크를 만들지 못했습니다: ${describeError(err)}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={s.section} aria-label="공유 설정">
      <div className={s.form}>
        <span className={s.label} id="share-mode">공유방식</span>
        <div className={s.ctrl}>
          <div className={s.chips} role="radiogroup" aria-labelledby="share-mode">
            <button
              type="button"
              role="radio"
              aria-checked={mode === 'link'}
              className={s.chip}
              onClick={() => change(() => setMode('link'))}
            >
              링크
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={mode === 'file'}
              className={s.chip}
              onClick={() => change(() => setMode('file'))}
            >
              파일복사
            </button>
          </div>
          <p className={s.modeNote}>
            {mode === 'link'
              ? '사후 편집이 서로에게 업데이트 됩니다.'
              : '독립적인 일정으로 파일이 전달됩니다.'}
          </p>
        </div>

        {mode === 'link' && (
          <>
            <span className={s.label} id="share-expiry">기간</span>
            <div className={s.ctrl}>
              <span className={s.until}>
                <input
                  className={s.input}
                  type="date"
                  value={endDate}
                  min={today}
                  max={addDays(today, MAX_SHARE_DAYS - 1)}
                  aria-label="링크가 열리는 마지막 날"
                  onChange={(e) => change(() => { setPickedEnd(e.target.value); setChip(null); })}
                />
                까지
              </span>
              <div className={s.chips} role="radiogroup" aria-labelledby="share-expiry">
                {EXPIRY_CHIPS.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    role="radio"
                    aria-checked={chip === c.id}
                    className={s.chip}
                    disabled={c.id === 'tripEnd' && !!tripEndError}
                    title={c.id === 'tripEnd' ? (tripEndError ?? '여행 마지막 날까지') : undefined}
                    onClick={() => change(() => setChip(c.id))}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            </div>
          </>
        )}

        {range && (
          <>
            <span className={s.label} id="share-dates">날짜</span>
            <div className={s.ctrl} role="group" aria-labelledby="share-dates">
              <select className={s.input} value={from} aria-label="보여 줄 첫날" onChange={(e) => change(() => setPickFrom(e.target.value))}>
                {days.map((d) => <option key={d} value={d}>{md(d)}</option>)}
              </select>
              <span aria-hidden="true">~</span>
              <select className={s.input} value={to} aria-label="보여 줄 끝날" onChange={(e) => change(() => setPickTo(e.target.value))}>
                {days.map((d) => <option key={d} value={d}>{md(d)}</option>)}
              </select>
            </div>
          </>
        )}

        <span className={s.label} id="share-content" title="일정 이름 · 시각 · 장소 · 숙소 이름은 늘 보입니다">내용</span>
        <div className={s.checks} role="group" aria-labelledby="share-content">
          <label><input type="checkbox" checked={scope.memo} onChange={(e) => setFlag('memo', e.target.checked)} /> 메모</label>
          <label><input type="checkbox" checked={scope.seats} onChange={(e) => setFlag('seats', e.target.checked)} /> 좌석 · 탑승자</label>
          <label title="예약번호 · 결제 · 숙소 예약 정보"><input type="checkbox" checked={scope.booking} onChange={(e) => setFlag('booking', e.target.checked)} /> 예약 · 결제</label>
          {plan.actual && (
            <label><input type="checkbox" checked={scope.actual} onChange={(e) => setFlag('actual', e.target.checked)} /> 실제 이동</label>
          )}
        </div>

        {mode === 'link' && (
          <>
            <span className={s.label} id="share-who">받는 사람</span>
            <div className={s.ctrl}>
              <div className={s.chips} role="radiogroup" aria-labelledby="share-who">
                <button type="button" role="radio" aria-checked={audience === 'anyone'} className={s.chip} onClick={() => change(() => setAudience('anyone'))}>링크 있는 누구나</button>
                <button type="button" role="radio" aria-checked={audience === 'emails'} className={s.chip} onClick={() => change(() => setAudience('emails'))}>구글 계정 지정</button>
              </div>
              {audience === 'emails' && (
                <input
                  className={`${s.input} ${s.wide}`}
                  type="text"
                  inputMode="email"
                  autoComplete="off"
                  spellCheck={false}
                  value={emailText}
                  placeholder={`구글 계정 메일, 쉼표로 ${MAX_SHARE_EMAILS}명까지`}
                  aria-label="받는 사람 구글 계정 메일"
                  onChange={(e) => change(() => setEmailText(e.target.value))}
                />
              )}
            </div>
          </>
        )}
      </div>

      {problem && <p className={s.hint} style={{ margin: '0 0 8px' }}>{problem}</p>}
      {error && <p className={page.error}>{error}</p>}

      {madeFileId && (
        <div ref={madeRef} className={s.made} role="status">
          <p className={styles.shareUrl}>{byosShareUrl(madeFileId)}</p>
          <div className={styles.shareBtns}>
            <button type="button" className={styles.shareBtn} onClick={() => onCopy(madeFileId)}><Icon name="copy" /> 링크 복사</button>
            {onShare && <button type="button" className={styles.shareBtn} onClick={() => onShare(madeFileId)}><Icon name="share" /> 다른 앱으로 공유</button>}
          </div>
        </div>
      )}

      {/* 가장 아래 행: 공유 · 취소 2개 버튼이 가로 폭 100% (Common GUI share-sheet-owner-and-mode) */}
      <div className={s.footerBtns}>
        <button type="button" className={page.btnPrimary} onClick={() => void runShare()} disabled={busy || !!problem}>
          {busy ? '공유 중…' : '공유'}
        </button>
        <button type="button" className={page.btn} onClick={onClose}>
          취소
        </button>
      </div>
    </section>
  );
}

function MadeByosLinks({
  planId,
  shares,
  onCopy,
}: {
  planId: string;
  shares: PlanByosShare[];
  onCopy: (fileId: string) => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const now = Date.now();
  const cut = async (sh: PlanByosShare) => {
    if (!confirm('이 공유 링크를 끊을까요? Google Drive의 공유 사본 파일이 삭제되어 받은 사람은 더 이상 열 수 없습니다.')) return;
    setBusy(sh.id);
    setError(null);
    try {
      await deleteByosDriveShare(planId, sh.id);
    } catch (err) {
      setError(`끊지 못했습니다: ${describeError(err)}`);
    } finally {
      setBusy(null);
    }
  };
  if (!shares.length && !error) return null;
  return (
    <section className={s.section} aria-labelledby="share-made-title">
      <h4 id="share-made-title" className={s.secTitle}>만든 실시간 링크 {shares.length}개</h4>
      <ul className={s.list}>
        {shares.map((sh) => {
          const expMs = sh.expiresAt ? Date.parse(sh.expiresAt) : 0;
          return (
            <li key={sh.id} className={s.item}>
              <div className={s.itemTop}>
                <b>{expMs ? untilText(expMs) : '기한 없음'}</b>
                {expMs > 0 && <span className={s.hint}>{expMs > now ? leftText(expMs, now) : '만료됨'}</span>}
              </div>
              {sh.scope && <div className={s.itemSub}>{scopeText(sh.scope, sh.audience, sh.emails ?? [])}</div>}
              <div className={s.itemBtns}>
                <button type="button" className={s.small} onClick={() => onCopy(sh.fileId)}>링크 복사</button>
                <button type="button" className={`${s.small} ${s.danger}`} disabled={busy === sh.id} onClick={() => void cut(sh)}>
                  {busy === sh.id ? '…' : '끊기'}
                </button>
              </div>
            </li>
          );
        })}
      </ul>
      {error && <p className={page.error}>{error}</p>}
    </section>
  );
}
