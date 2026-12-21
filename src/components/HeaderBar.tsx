import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './Icon';
import styles from './HeaderBar.module.css';
import type { Theme } from '../services/settings';
import { onToast, showToast, TOAST_MS } from '../services/toast';
import { QuickSettings } from './QuickSettings';
import { ShareSheet, type ShareLinkProps } from './ShareSheet';

interface Props {
  title: string;
  /** 주면(모바일에서만, Plans 계열 「칸마다」) 오른쪽 끝에 메뉴 아이콘: 오른쪽 서랍을 연다 */
  onMenu?: () => void;
  theme: Theme;
  onTheme: (t: Theme) => void;
  /** 현재 화면 설정 맨 아래 「설정 페이지로 →」 */
  onSettingsPage: () => void;
  /** 현재 화면에만 해당하는 설정 */
  screenSettings?: ReactNode;
  /** 편집 모드 켜고 끄기. 주면(플랜 화면) 연필 아이콘이 보인다 */
  onEdit?: () => void;
  editActive?: boolean;
  /** 주면(플랜 화면) 제목 왼쪽에 앱 아이콘을 두고, 누르면 전체 일정(home)으로 간다 */
  onHome?: () => void;
  /** 주면(내 플랜 화면) 공유 서랍에서 그 플랜의 기간 제한 링크를 만들고 끊는다 */
  shareLink?: ShareLinkProps;
  /**
   * 주면(home에서 지도와 플랜 목록이 위아래로 쌓였을 때만) 오른쪽 아이콘 맨 앞(앱 고유 자리)에 「지도 붙이기」 단추.
   * 켜지면 채운 모양(WebApp 「지도」 「지도 고정」)
   */
  mapPin?: { on: boolean; onToggle: () => void };
}

/**
 * 토스트(WebApp 「화면」 「토스트」): 헤더 오른쪽 끝 바로 아래(6px)에 한 줄, 1.6초. 새 글이 오면 바꿔 쓰고 시간을 다시 잰다.
 * 현재 화면 설정 판 · 서랍보다 위에 떠야 해서 body에 그리고, 자리는 띄울 때 헤더의 끝에서 잰다
 * (넓은 화면에서는 오른쪽 사이드바가 헤더 옆에 있어 화면 끝이 헤더 끝이 아니다).
 * 읽어 주기 자리(role="status")는 늘 두고 글만 넣었다 뺀다.
 */
function Toast({ anchor }: { anchor: RefObject<HTMLElement | null> }) {
  const [shown, setShown] = useState<{ text: string; top: number; right: number } | null>(null);
  useEffect(
    () =>
      onToast((text) => {
        const r = anchor.current?.getBoundingClientRect();
        const vw = document.documentElement.clientWidth;
        // 헤더 아이콘 줄의 오른쪽 끝(헤더 오른쪽 안쪽 여백 8px, shell.css)에 맞춘다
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

export function HeaderBar({ title, onMenu, theme, onTheme, onSettingsPage, screenSettings, onEdit, editActive, onHome, shareLink, mapPin }: Props) {
  const [settingsOpen, setSettingsOpen] = useState(false);

  const headerRef = useRef<HTMLElement | null>(null);
  const closeSettings = useCallback(() => setSettingsOpen(false), []);

  const [shareOpen, setShareOpen] = useState(false);
  const closeShare = useCallback(() => setShareOpen(false), []);
  const shareDone = (msg: string) => {
    setShareOpen(false);
    showToast(msg);
  };

  return (
    // 헤더 틀은 공유 파일 shell.css(cg-header · cg-header-end · cg-icon-btn). 제목은 좁은 폰에서도 보이게 이 앱의 .title(cg-title은 559px 이하에서 숨김)
    <header ref={headerRef} className="cg-header">
      <div className={styles.left}>
        {onHome && (
          <button className={styles.homeBtn} title="전체 일정 보기" aria-label="전체 일정 보기" onClick={onHome}>
            <img src="/favicon.svg" alt="" width={26} height={26} />
          </button>
        )}
        <span className={styles.title} title={title}>{title}</span>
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
        <button className={`cg-icon-btn ${shareOpen ? styles.iconOn : ''}`} title="공유" aria-label="공유" aria-expanded={shareOpen} onClick={() => setShareOpen((v) => !v)}>
          <Icon name="share" />
        </button>
        <button
          className={`cg-icon-btn ${settingsOpen ? styles.iconOn : ''}`}
          title="설정"
          aria-label="설정"
          aria-expanded={settingsOpen}
          onClick={() => setSettingsOpen((v) => !v)}
        >
          <Icon name="gear" />
        </button>
        {onMenu && (
          <button className="cg-icon-btn" title="메뉴" aria-label="메뉴" onClick={onMenu}>
            <Icon name="menu" />
          </button>
        )}
      </div>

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
      {shareOpen && <ShareSheet title={title} onClose={closeShare} onDone={shareDone} link={shareLink} />}
      <Toast anchor={headerRef} />
    </header>
  );
}
