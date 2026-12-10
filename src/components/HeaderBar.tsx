import { useEffect, useState } from 'react';
import { Icon } from './Icon';
import styles from './HeaderBar.module.css';
import { MAP_APPS, type MapApp, type Theme } from '../services/settings';

/** 지도 앱 고르기 그림: 앱 로고 대신 이름 첫 글자를 앱 색 동그라미에 */
const MAP_APP_INFO: Record<MapApp, { label: string; mark: string }> = {
  naver: { label: '네이버 지도', mark: 'N' },
  kakao: { label: '카카오맵', mark: 'K' },
  google: { label: '구글 지도', mark: 'G' },
};


const THEMES: { id: Theme; label: string }[] = [
  { id: 'system', label: '시스템' },
  { id: 'light', label: '밝게' },
  { id: 'dark', label: '어둡게' },
  { id: 'gray', label: '스톤' },
  { id: 'navy', label: '네이비' },
];

interface Props {
  title: string;
  onMenu: () => void;
  theme: Theme;
  onTheme: (t: Theme) => void;
  mapApp: MapApp;
  onMapApp: (a: MapApp) => void;
  /** 새 플랜 만들기(+). 어느 화면에서나 늘 보인다 */
  onNewPlan: () => void;
  newPlanActive: boolean;
  /** 편집 모드 켜고 끄기. 주면(플랜 화면) 연필 아이콘이 보인다 */
  onEdit?: () => void;
  editActive?: boolean;
}

export function HeaderBar({ title, onMenu, theme, onTheme, mapApp, onMapApp, onNewPlan, newPlanActive, onEdit, editActive }: Props) {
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
          {/* 위치를 누르면 열 지도 앱: 고른 것만 진하게, 나머지는 흐리게 */}
          <div className={styles.setRow}>
            <span className={styles.setName}>지도 앱</span>
            <div className={styles.setBtns} role="radiogroup" aria-label="위치를 열 지도 앱">
              {MAP_APPS.map((a) => (
                <button
                  key={a}
                  role="radio"
                  aria-checked={mapApp === a}
                  className={`${styles.mapApp} ${mapApp === a ? styles.mapAppOn : ''}`}
                  onClick={() => onMapApp(a)}
                  title={MAP_APP_INFO[a].label}
                >
                  <span className={`${styles.mapMark} ${styles[`mark_${a}`]}`} aria-hidden="true">{MAP_APP_INFO[a].mark}</span>
                  <span className={styles.mapLabel}>{MAP_APP_INFO[a].label}</span>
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
