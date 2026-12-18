import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useLayer } from '../services/layers';
import { createPortal } from 'react-dom';
import type { Theme } from '../services/settings';
import { ThemeDiscs } from './SettingsParts';
import styles from './Settings.module.css';

/** 여닫기 애니메이션 시간(ms). CSS의 transition 0.25s와 같게 */
const ANIM_MS = 250;

/**
 * 현재 화면 설정(헤더의 톱니): 헤더 아래로 ease로 내려온다. 그 밖은 흐리게(blur) 덮고, 바깥을 누르면 닫힌다.
 * 위에서부터 이 화면의 설정 → 테마(어느 화면에서나) → 맨 아래 오른쪽 「설정 페이지로 →」(사용자 결정, 2026-12-10).
 */
export function QuickSettings({ open, top, onClose, theme, onTheme, screen, onSettingsPage }: {
  open: boolean;
  /** 판이 내려올 위치(헤더 아래 끝, px) */
  top: number;
  onClose: () => void;
  theme: Theme;
  onTheme: (t: Theme) => void;
  /** 이 화면에만 해당하는 설정(없으면 안내 글) */
  screen?: ReactNode;
  onSettingsPage: () => void;
}) {
  // 닫을 때도 애니메이션이 끝날 때까지 그려 둔다
  const [mounted, setMounted] = useState(open);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (open) {
      setMounted(true);
      const id = requestAnimationFrame(() => requestAnimationFrame(() => setShown(true)));
      return () => cancelAnimationFrame(id);
    }
    setShown(false);
    const t = window.setTimeout(() => setMounted(false), ANIM_MS);
    return () => window.clearTimeout(t);
  }, [open]);
  const panelRef = useRef<HTMLElement | null>(null);
  // Esc는 맨 위 판만, 열면 판으로 초점, 닫으면 톱니로 돌려준다
  useLayer(open, onClose, panelRef);

  if (!mounted) return null;
  return createPortal(
    <div className={shown ? styles.shown : ''}>
      {/* 헤더는 흐리게 하지 않는다: 막은 헤더 아래부터 */}
      <div className={styles.backdrop} style={{ top }} onClick={onClose} aria-hidden="true" />
      <section ref={panelRef} tabIndex={-1} className={styles.panel} style={{ top }} role="dialog" aria-modal="true" aria-label="현재 화면 설정">
        <div className={styles.row}>
          <span className={styles.rowName}>이 화면</span>
          {screen ?? <span className={styles.muted}>이 화면에만 해당하는 설정은 없습니다</span>}
        </div>
        <div className={styles.row}>
          <span className={styles.rowName}>테마</span>
          <ThemeDiscs theme={theme} onTheme={onTheme} />
          {theme === 'custom' && <span className={styles.muted}>사용자 테마의 세 색은 설정 페이지에서 고칩니다.</span>}
        </div>
        <button type="button" className={styles.toPage} onClick={onSettingsPage}>설정 페이지로 →</button>
      </section>
    </div>,
    document.body,
  );
}
