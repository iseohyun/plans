import { useCallback, useRef, useState, type ReactNode } from 'react';
import { Icon } from './Icon';
import styles from './HeaderBar.module.css';
import type { Theme } from '../services/settings';
import { QuickSettings } from './QuickSettings';

interface Props {
  title: string;
  onMenu: () => void;
  theme: Theme;
  onTheme: (t: Theme) => void;
  /** 현재 화면 설정 맨 아래 「설정 페이지로 →」 */
  onSettingsPage: () => void;
  /** 현재 화면에만 해당하는 설정 */
  screenSettings?: ReactNode;
  /** 새 플랜 만들기(+). 어느 화면에서나 늘 보인다 */
  onNewPlan: () => void;
  newPlanActive: boolean;
  /** 편집 모드 켜고 끄기. 주면(플랜 화면) 연필 아이콘이 보인다 */
  onEdit?: () => void;
  editActive?: boolean;
}

export function HeaderBar({ title, onMenu, theme, onTheme, onSettingsPage, screenSettings, onNewPlan, newPlanActive, onEdit, editActive }: Props) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const headerRef = useRef<HTMLElement | null>(null);
  const closeSettings = useCallback(() => setSettingsOpen(false), []);

  const share = async () => {
    try {
      await navigator.clipboard.writeText(location.href);
      setToast('주소를 복사했습니다');
    } catch (err) {
      console.warn('[plans] 주소 복사 실패', err);
      setToast('주소를 복사하지 못했습니다');
    }
    setTimeout(() => setToast(null), 1800);
  };

  return (
    <header ref={headerRef} className={styles.header}>
      <div className={styles.left}>
        <span className={styles.title} title={title}>{title}</span>
      </div>
      <div className={styles.right}>
        <button
          className={`${styles.iconBtn} ${newPlanActive ? styles.iconOn : ''}`}
          title="새 플랜 만들기"
          aria-label="새 플랜 만들기"
          aria-current={newPlanActive ? 'page' : undefined}
          onClick={onNewPlan}
        >
          <Icon name="plus" />
        </button>
        {onEdit && (
          <button
            className={`${styles.iconBtn} ${editActive ? styles.iconOn : ''}`}
            title={editActive ? '편집 끝내기' : '편집'}
            aria-label={editActive ? '편집 끝내기' : '편집'}
            aria-pressed={!!editActive}
            onClick={onEdit}
          >
            <Icon name="edit" />
          </button>
        )}
        <button className={styles.iconBtn} title="페이지 공유" aria-label="페이지 공유" onClick={share}>
          <Icon name="share" />
        </button>
        <button
          className={`${styles.iconBtn} ${settingsOpen ? styles.iconOn : ''}`}
          title="설정"
          aria-label="설정"
          aria-expanded={settingsOpen}
          onClick={() => setSettingsOpen((v) => !v)}
        >
          <Icon name="gear" />
        </button>
        <button className={styles.iconBtn} title="메뉴" aria-label="메뉴" onClick={onMenu}>
          <Icon name="menu" />
        </button>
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
      {toast && <div className={styles.toast} role="status">{toast}</div>}
    </header>
  );
}
