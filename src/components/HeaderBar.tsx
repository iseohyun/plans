import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './Icon';
import styles from './HeaderBar.module.css';
import type { Theme } from '../services/settings';
import { onToast, showToast, TOAST_MS } from '../services/toast';
import { useAxis } from '../services/axis';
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
  /** 편집 모드 켜고 끄기. 주면(플랜 화면) 연필 아이콘이 보인다 */
  onEdit?: () => void;
  editActive?: boolean;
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

/** 모바일 헤더의 「…」: 켜고 끄는 단추를 모은 메뉴. 켜진 것은 채운 모양. 눌러도 열어 두어 바뀐 상태가 바로 보인다 */
function ToggleMenu({ toggles, travel }: { toggles: HeaderToggle[]; travel: Props['travelToggle'] }) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const close = useCallback(() => setOpen(false), []);
  useLayer(open, close);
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
        title="보기 켜고 끄기"
        aria-label="보기 켜고 끄기"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <Icon name="more" />
      </button>
      {open && (
        <div className={styles.moreMenu} role="group" aria-label="보기 켜고 끄기">
          {travel && <TravelSeg by={travel.by} onChange={travel.onChange} />}
          {toggles.map((x) => (
            <button key={x.icon} type="button" className={styles.moreItem} aria-pressed={x.on} onClick={x.onToggle}>
              <Icon name={x.icon} />
              {x.text}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function HeaderBar({
  title,
  titleMeta,
  onMenu,
  theme,
  onTheme,
  onSettingsPage,
  screenSettings,
  onResetView,
  planBToggle, travelToggle, movesToggle,
  subwayToggle,
  onEdit,
  editActive,
  onHome,
  showShare = false,
  shareLink,
  mapPin,
  hideSettingsIcon = false,
  onSettingsBack,
}: Props) {
  const [settingsOpen, setSettingsOpen] = useState(false);

  const axis = useAxis();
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
        {onHome && (
          <button className={styles.homeBtn} title="전체 일정 보기" aria-label="전체 일정 보기" onClick={onHome}>
            <img src="/favicon.svg" alt="" width={26} height={26} />
          </button>
        )}
        <span className={styles.title} title={titleMeta ? `${title} (${titleMeta})` : title}>{title}</span>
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
        {onResetView && (
          <button className="cg-icon-btn" title="초기화 (전체 일정 보기)" aria-label="초기화, 전체 일정 보기" onClick={onResetView}>
            <Icon name="reset" />
          </button>
        )}
        {toggles.length > 1 && axis === 'mobile' ? (
          <ToggleMenu toggles={toggles} travel={travelToggle} />
        ) : (
          <>
          {travelToggle && <TravelSeg by={travelToggle.by} onChange={travelToggle.onChange} iconOnly />}
          {toggles.map((x) => (
            <button key={x.icon} className="cg-icon-btn" title={x.title} aria-label={x.label} aria-pressed={x.on} onClick={x.onToggle}>
              <Icon name={x.icon} />
            </button>
          ))}
          </>
        )}
        {onEdit && (
          <button
            className="cg-icon-btn"
            title={editActive ? '편집 끝내기' : '편집'}
            aria-label={editActive ? '편집 끝내기' : '편집'}
            aria-pressed={!!editActive}
            onClick={onEdit}
          >
            <Icon name="edit" />
          </button>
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
        {hideSettingsIcon ? (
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
