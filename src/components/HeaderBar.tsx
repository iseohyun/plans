import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './Icon';
import styles from './HeaderBar.module.css';
import type { Theme } from '../services/settings';
import { onToast, showToast, TOAST_MS } from '../services/toast';
import { useAxis } from '../services/axis';
import { localGetDoc } from '../services/byosStorage';
import { cachedGuides } from '../services/guides';
import { buildHandoff, type Handoff } from '../services/aiHandoff';
import { currentLang } from '../i18n';
import type { Plan } from '../types/plan';
import type { TravelBy } from '../services/reach';
import { TravelSeg } from './TravelSeg';
import { useLayer } from '../services/layers';
import { QuickSettings } from './QuickSettings';
import { ShareSheet, type ShareLinkProps } from './ShareSheet';

interface Props {
  title: string;
  /** 제목 옆 괄호로 표시할 부가 정보(예: 원본 소유자 · 업데이트 시각) */
  titleMeta?: string;
  /** 모바일(600px 이하)에서 서랍을 여는 메뉴 아이콘(.cg-menu-btn). shell.css가 601px 이상에서 숨기고 data-side="right"일 때 오른쪽 끝으로 옮긴다 */
  onMenu?: () => void;
  /** 주면(모바일 「더보기」에 딸린 화면) 제목 왼쪽에 뒤로 가기 */
  onBack?: () => void;
  /** 주면(모바일 목록) 오른쪽 끝에 새로 만들기 + */
  onNew?: () => void;
  /** 하단 메뉴 칸의 첫 화면(목록 · 더보기): 제목을 크게 쓴다 */
  bigTitle?: boolean;
  theme: Theme;
  onTheme: (t: Theme) => void;
  /** 현재 화면 설정 맨 아래 「설정 페이지로 →」 */
  onSettingsPage: () => void;
  /** 현재 화면에만 해당하는 설정 */
  screenSettings?: ReactNode;
  /** 주면(플랜 화면) 초기화 아이콘: 고른 일정을 풀고 지도에 전체 일정을 다시 보인다 */
  onResetView?: () => void;
  /** 이동 수단 왼쪽: 후보(Plan B ~ Z)를 타임라인에 펼치기. 후보가 있는 플랜에서만 준다 */
  planBToggle?: { on: boolean; onToggle: () => void };
  /** 플랜 출력 시 헤더 발자취 아이콘(i-trail): 켜면 이동 수단 출력, 끄면 이동 수단 생략 (표준) */
  movesToggle?: { on: boolean; onToggle: () => void };
  /** 후보까지 안내의 이동 기준: 자가용(주차장까지 거리) · 대중교통(시간) */
  travelToggle?: { by: TravelBy; onChange: (by: TravelBy) => void };
  /** 플랜 지도의 지하철 노선 켜고 끄기 */
  subwayToggle?: { on: boolean; onToggle: () => void };
  /** 주면(내 플랜 화면) 「…」 메뉴에 「AI에게 건네기」: 가이드와 플랜 파일 주소를 복사한다 */
  handoffPlan?: Plan;
  /** 주면(내 플랜 화면) 편집 아이콘(길게 눌러 편집하는 방법 안내)과 「…」의 「플랜 관리」. hidden이면 모바일에서 편집 아이콘을 「…」에 둔다 */
  edit?: { hidden: boolean; onHidden: (v: boolean) => void; onManage: () => void };
  /** 주면(플랜 화면) 제목 왼쪽에 앱 아이콘을 두고, 누르면 전체 일정(home)으로 간다 */
  onHome?: () => void;
  /** 페이지 공유 아이콘 노출 여부(기본 숨김, Common GUI share-opt-in) */
  showShare?: boolean;
  /** 주면(내 플랜 화면) 공유 서랍에서 그 플랜의 기간 제한 링크를 만들고 끊는다 */
  shareLink?: ShareLinkProps;
  /**
   * 주면(home에서 지도와 플랜 목록이 위아래로 쌓였을 때만) 오른쪽 아이콘 맨 앞(앱 고유 자리)에 「지도 붙이기」 단추.
   * 켜지면 채운 모양(WebApp 「지도」 「지도 고정」)
   */
  mapPin?: { on: boolean; onToggle: () => void };
  /** 전체 설정 화면일 때 true: 상단 설정 아이콘(i-gear)을 생략한다 */
  hideSettingsIcon?: boolean;
  /** 전체 설정 화면에서 이전 화면이 세팅이 아닐 때 상단 설정 아이콘 자리에 유턴 되돌아가기 아이콘(i-undo)을 표시한다 */
  onSettingsBack?: () => void;
}

/**
 * 토스트(WebApp 「화면」 「토스트」): 헤더 오른쪽 끝 바로 아래(6px)에 한 줄, 1.6초. 새 글이 오면 바꿔 쓰고 시간을 다시 잰다.
 * 현재 화면 설정 판 · 서랍보다 위에 떠야 해서 body에 그리고, 자리는 띄울 때 헤더의 끝에서 잰다.
 */
function Toast({ anchor }: { anchor: RefObject<HTMLElement | null> }) {
  const [shown, setShown] = useState<{ text: string; top: number; right: number } | null>(null);
  useEffect(
    () =>
      onToast((text) => {
        const r = anchor.current?.getBoundingClientRect();
        const vw = document.documentElement.clientWidth;
        setShown({ text, top: (r?.bottom ?? 48) + 6, right: vw - (r?.right ?? vw) + 8 });
      }),
    [anchor],
  );
  useEffect(() => {
    if (!shown) return;
    const t = window.setTimeout(() => setShown(null), TOAST_MS);
    return () => window.clearTimeout(t);
  }, [shown]);
  return createPortal(
    <div className={styles.toastSlot} role="status" style={shown ? { top: shown.top, right: shown.right } : undefined}>
      {shown && <span className={styles.toast}>{shown.text}</span>}
    </div>,
    document.body,
  );
}

interface HeaderToggle {
  icon: 'planb' | 'trail' | 'train';
  /** 모바일 「…」 메뉴의 글 */
  text: string;
  title: string;
  label: string;
  on: boolean;
  onToggle: () => void;
}

const HANDOFF_DONE: Record<Handoff['file'], string> = {
  drive: '복사했습니다. AI 대화에 붙여 넣으세요',
  pending: '복사했습니다. 아직 Drive에 올리지 못한 변경이 있습니다',
  none: '복사했습니다. Drive에 없는 플랜이라 .plan.json 파일도 함께 주세요',
};

/**
 * 헤더의 「…」. 모바일에서는 초기화와 켜고 끄는 단추도 여기에 모은다. 켜진 것은 채운 모양이고, 눌러도 열어 두어 바뀐 상태가 바로 보인다.
 * 「AI에게 건네기」는 복사하고 닫는다
 */
function MoreMenu({ toggles, travel, plan, onReset, onEditTip, onManage, onScreen }: {
  toggles: HeaderToggle[];
  travel: Props['travelToggle'];
  plan?: Plan;
  onReset?: () => void;
  onEditTip?: () => void;
  onManage?: () => void;
  /** 모바일: 헤더에서 뺀 톱니(현재 화면 설정) */
  onScreen?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const close = useCallback(() => setOpen(false), []);
  useLayer(open, close);
  // 누른 그 순간에 복사해야 하는 브라우저(사파리)가 있어, 메뉴를 열 때 글을 미리 만든다
  const [handoff, setHandoff] = useState<Handoff | null>(null);
  useEffect(() => {
    setHandoff(null);
    if (!open || !plan) return;
    let live = true;
    void Promise.all([localGetDoc(plan.id).catch(() => null), cachedGuides().catch(() => [])]).then(([row, mine]) => {
      if (live) setHandoff(buildHandoff(plan, row, mine, currentLang()));
    });
    return () => {
      live = false;
    };
  }, [open, plan]);
  const copy = async () => {
    if (!handoff) return;
    try {
      await navigator.clipboard.writeText(handoff.text);
      setOpen(false);
      showToast(HANDOFF_DONE[handoff.file]);
    } catch {
      showToast('복사하지 못했습니다');
    }
  };
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open]);
  return (
    <div ref={wrapRef} className={styles.moreWrap}>
      <button
        className={`cg-icon-btn ${open ? styles.iconOn : ''}`}
        title="더보기"
        aria-label="더보기"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <Icon name="more" />
      </button>
      {open && (
        <div className={styles.moreMenu} role="group" aria-label="더보기">
          {onReset && (
            <button type="button" className={styles.moreItem} onClick={() => { setOpen(false); onReset(); }}>
              <Icon name="reset" />
              초기화 (전체 일정 보기)
            </button>
          )}
          {travel && <TravelSeg by={travel.by} onChange={travel.onChange} />}
          {toggles.map((x) => (
            <button key={x.icon} type="button" className={styles.moreItem} aria-pressed={x.on} onClick={x.onToggle}>
              <Icon name={x.icon} />
              {x.text}
            </button>
          ))}
          {onEditTip && (
            <button type="button" className={styles.moreItem} onClick={() => { setOpen(false); onEditTip(); }}>
              <Icon name="edit" />
              편집
            </button>
          )}
          {onManage && (
            <button type="button" className={styles.moreItem} onClick={() => { setOpen(false); onManage(); }}>
              <Icon name="list" />
              플랜 관리
            </button>
          )}
          {plan && (
            <button type="button" className={styles.moreItem} title="가이드와 이 플랜 파일의 주소를 복사합니다" disabled={!handoff} onClick={() => void copy()}>
              <Icon name="copy" />
              AI에게 건네기
            </button>
          )}
          {onScreen && (
            <button type="button" className={styles.moreItem} onClick={() => { setOpen(false); onScreen(); }}>
              <Icon name="gear" />
              이 화면 설정
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** 편집 아이콘을 누르면 나오는 말풍선: 편집하는 방법. 모바일에서는 이 아이콘을 「…」로 옮길 수 있다 */
function EditTip({ hidden, onHidden, onClose }: { hidden?: boolean; onHidden?: (v: boolean) => void; onClose: () => void }) {
  const ref = useRef<HTMLDivElement | null>(null);
  useLayer(true, onClose);
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      // 편집 아이콘은 스스로 여닫는다
      if (!ref.current?.parentElement?.contains(e.target as Node)) onClose();
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [onClose]);
  return (
    <div ref={ref} className={styles.editTip} role="dialog" aria-label="편집 방법">
      <p role="status">일정을 길게 눌러서 편집하고, 누른 채 끌어서 옮기세요</p>
      {onHidden && (
        <label>
          <input type="checkbox" checked={!!hidden} onChange={(e) => onHidden(e.target.checked)} />
          편집 아이콘 숨기기
        </label>
      )}
    </div>
  );
}

export function HeaderBar({
  title,
  titleMeta,
  onMenu,
  onBack,
  onNew,
  bigTitle = false,
  theme,
  onTheme,
  onSettingsPage,
  screenSettings,
  onResetView,
  planBToggle, travelToggle, movesToggle,
  subwayToggle,
  handoffPlan,
  edit,
  onHome,
  showShare = false,
  shareLink,
  mapPin,
  hideSettingsIcon = false,
  onSettingsBack,
}: Props) {
  const [settingsOpen, setSettingsOpen] = useState(false);

  const axis = useAxis();
  const mobile = axis === 'mobile';
  const [tipOpen, setTipOpen] = useState(false);
  const closeTip = useCallback(() => setTipOpen(false), []);
  const canEdit = !!edit;
  useEffect(() => {
    if (!canEdit) setTipOpen(false);
  }, [canEdit]);
  const toggles: HeaderToggle[] = [
    ...(planBToggle ? [{ icon: 'planb' as const, text: 'Plan B', title: planBToggle.on ? 'Plan B 숨기기' : 'Plan B 보이기', label: 'Plan B 표시 전환', ...planBToggle }] : []),
    ...(movesToggle ? [{ icon: 'trail' as const, text: '이동 수단', title: movesToggle.on ? '이동 수단 표시 중 (누르면 생략)' : '이동 수단 생략 중 (누르면 표시)', label: '이동 수단 표시 전환', ...movesToggle }] : []),
    ...(subwayToggle ? [{ icon: 'train' as const, text: '지하철 노선', title: subwayToggle.on ? '지하철 노선 끄기' : '지하철 노선 켜기', label: '지하철 노선 표시 전환', ...subwayToggle }] : []),
  ];

  const headerRef = useRef<HTMLElement | null>(null);
  const closeSettings = useCallback(() => setSettingsOpen(false), []);

  const [shareOpen, setShareOpen] = useState(false);
  const closeShare = useCallback(() => setShareOpen(false), []);
  const shareDone = (msg: string) => {
    setShareOpen(false);
    showToast(msg);
  };

  useEffect(() => {
    if (hideSettingsIcon) setSettingsOpen(false);
  }, [hideSettingsIcon]);
  useEffect(() => {
    if (!showShare) setShareOpen(false);
  }, [showShare]);

  return (
    <header ref={headerRef} className="cg-header">
      {/* 햄버거 메뉴 아이콘: shell.css의 .cg-menu-btn이 601px 이상 숨김 + data-side="right"일 때 오른쪽 끝(order: 10) 이동을 처리 */}
      {onMenu && (
        <button
          className={`cg-icon-btn cg-menu-btn ${styles.menuBtn}`}
          title="메뉴"
          aria-label="메뉴"
          onClick={() => {
            setSettingsOpen(false);
            setShareOpen(false);
            onMenu();
          }}
        >
          <Icon name="menu" />
        </button>
      )}
      <div className={styles.left}>
        {onBack && (
          <button className={styles.back} title="더보기로" aria-label="더보기로" onClick={onBack}>
            <Icon name="chevl" size={24} />
          </button>
        )}
        {onHome && (
          <button className={styles.homeBtn} title="전체 일정 보기" aria-label="전체 일정 보기" onClick={onHome}>
            <img src="/favicon.svg" alt="" width={26} height={26} />
          </button>
        )}
        <span className={`${styles.title} ${bigTitle ? styles.big : ''} ${onBack ? styles.center : ''}`} title={titleMeta ? `${title} (${titleMeta})` : title}>{title}</span>
        {titleMeta && (
          <span className={styles.titleMeta} title={`(${titleMeta})`}>({titleMeta})</span>
        )}
      </div>
      <div className="cg-header-end">
        {mapPin && (
          <button
            className="cg-icon-btn"
            title={mapPin.on ? '지도 붙이기 해제' : '지도 붙이기'}
            aria-label="지도 붙이기"
            aria-pressed={mapPin.on}
            onClick={mapPin.onToggle}
          >
            <Icon name="map" />
          </button>
        )}
        {onResetView && !mobile && (
          <button className="cg-icon-btn" title="초기화 (전체 일정 보기)" aria-label="초기화, 전체 일정 보기" onClick={onResetView}>
            <Icon name="reset" />
          </button>
        )}
        {mobile && (onResetView || edit || handoffPlan || toggles.length > 1) ? (
          <span className={styles.moreWrap}>
            <MoreMenu toggles={toggles} travel={travelToggle} plan={handoffPlan} onReset={onResetView} onManage={edit?.onManage} onScreen={() => setSettingsOpen(true)} />
          </span>
        ) : (
          <>
          {travelToggle && <TravelSeg by={travelToggle.by} onChange={travelToggle.onChange} iconOnly />}
          {toggles.map((x) => (
            <button key={x.icon} className="cg-icon-btn" title={x.title} aria-label={x.label} aria-pressed={x.on} onClick={x.onToggle}>
              <Icon name={x.icon} />
            </button>
          ))}
          {(handoffPlan || edit) && <MoreMenu toggles={[]} travel={undefined} plan={handoffPlan} onManage={edit?.onManage} />}
          </>
        )}
        {edit && !mobile && (
          <span className={styles.moreWrap}>
            <button className={`cg-icon-btn ${tipOpen ? styles.iconOn : ''}`} title="편집" aria-label="편집" aria-expanded={tipOpen} onClick={() => setTipOpen((v) => !v)}>
              <Icon name="edit" />
            </button>
            {tipOpen && <EditTip hidden={edit.hidden} onClose={closeTip} />}
          </span>
        )}
        {showShare && (
          <button
            className={`cg-icon-btn ${shareOpen ? styles.iconOn : ''}`}
            title="공유"
            aria-label="공유"
            aria-expanded={shareOpen}
            onClick={() => setShareOpen((v) => !v)}
          >
            <Icon name="share" />
          </button>
        )}
        {hideSettingsIcon || (mobile && !!edit) ? (
          onSettingsBack && (
            <button
              className={`cg-icon-btn ${styles.backUndoBtn}`}
              title="되돌아가기"
              aria-label="되돌아가기"
              onClick={onSettingsBack}
            >
              <Icon name="undo" />
            </button>
          )
        ) : (
          <button
            className={`cg-icon-btn ${settingsOpen ? styles.iconOn : ''}`}
            title="설정"
            aria-label="설정"
            aria-expanded={settingsOpen}
            onClick={() => setSettingsOpen((v) => !v)}
          >
            <Icon name="gear" />
          </button>
        )}
        {onNew && (
          <button className={styles.add} title="새 일정" aria-label="새 일정" onClick={onNew}>
            <Icon name="plus" />
          </button>
        )}
      </div>

      {!hideSettingsIcon && (
        <QuickSettings
          open={settingsOpen}
          top={headerRef.current?.getBoundingClientRect().bottom ?? 48}
          onClose={closeSettings}
          theme={theme}
          onTheme={onTheme}
          screen={screenSettings}
          onSettingsPage={() => {
            setSettingsOpen(false);
            onSettingsPage();
          }}
        />
      )}
      {showShare && shareOpen && <ShareSheet title={title} onClose={closeShare} onDone={shareDone} link={shareLink} />}
      <Toast anchor={headerRef} />
    </header>
  );
}
