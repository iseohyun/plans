import { useEffect, useState } from 'react';
import { Icon } from './Icon';
import styles from './HeaderBar.module.css';
import type { Theme } from '../services/settings';

export type TabId = 'map' | 'history' | 'list';
export const TABS: { id: TabId; label: string }[] = [
  { id: 'map', label: '지도' },
  { id: 'history', label: '히스토리' },
  { id: 'list', label: '목록' },
];

const THEMES: { id: Theme; label: string }[] = [
  { id: 'system', label: '시스템' },
  { id: 'light', label: '밝게' },
  { id: 'dark', label: '어둡게' },
  { id: 'gray', label: '스톤' },
  { id: 'navy', label: '네이비' },
];

interface Props {
  title: string;
  tab: TabId | null;
  onTab: (t: TabId) => void;
  onMenu: () => void;
  theme: Theme;
  onTheme: (t: Theme) => void;
  /** 새 플랜 만들기(+). 어느 화면에서나 늘 보인다 */
  onNewPlan: () => void;
  newPlanActive: boolean;
}

export function HeaderBar({ title, tab, onTab, onMenu, theme, onTheme, onNewPlan, newPlanActive }: Props) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    if (!settingsOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setSettingsOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [settingsOpen]);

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
    <header className={styles.header}>
      <div className={styles.left}>
        <span className={styles.title}>{title}</span>
      </div>
      <nav className={styles.tabs} aria-label="화면">
        {TABS.map((t) => (
          <button
            key={t.id}
            className={`${styles.tab} ${tab === t.id ? styles.tabOn : ''}`}
            aria-current={tab === t.id ? 'page' : undefined}
            onClick={() => onTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </nav>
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

      {settingsOpen && (
        <div className={styles.settings} role="region" aria-label="화면 설정">
          <div className={styles.setRow}>
            <span className={styles.setName}>이 화면</span>
            <span className={styles.muted}>이 화면에만 해당하는 설정은 없습니다</span>
          </div>
          <div className={styles.setRow}>
            <span className={styles.setName}>테마</span>
            <div className={styles.setBtns}>
              {THEMES.map((t) => (
                <button
                  key={t.id}
                  className={`${styles.chip} ${theme === t.id ? styles.chipOn : ''}`}
                  onClick={() => onTheme(t.id)}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
      {toast && <div className={styles.toast} role="status">{toast}</div>}
    </header>
  );
}
