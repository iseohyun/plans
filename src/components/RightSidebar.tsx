import { Icon } from './Icon';
import styles from './RightSidebar.module.css';
import { DATE_MENU, LOCATION_MENU, selId, type MenuNode, type ViewSel } from '../constants/views';
import { APP_VERSION_DISPLAY } from '../version';

export type PanelView = 'loc' | 'date';
export type SidePage = 'login' | 'about';

interface Props {
  panelOpen: boolean;
  panelView: PanelView;
  drawerOpen: boolean;
  sel: ViewSel;
  counts: Record<string, number> | null;
  userInitial: string | null;
  page: SidePage | null;
  onPanel: (view: PanelView) => void;
  onClosePanel: () => void;
  onCloseDrawer: () => void;
  onSelect: (sel: ViewSel) => void;
  onPage: (page: SidePage) => void;
}

/**
 * 오른쪽 사이드바. Common GUI의 레일 + 패널을 좌우로 뒤집어 오른쪽에 둔다.
 * 패널은 같은 데이터를 「위치로 보기」와 「날짜로 보기」 두 가지로 보여 준다.
 */
export function RightSidebar(p: Props) {
  const menu = p.panelView === 'loc' ? LOCATION_MENU : DATE_MENU;
  const current = selId(p.sel);

  const item = (node: MenuNode, depth = 0) => (
    <li key={node.id}>
      <button
        className={`${styles.item} ${current === node.id ? styles.itemOn : ''}`}
        style={{ paddingLeft: 12 + depth * 18 }}
        aria-current={current === node.id ? 'true' : undefined}
        onClick={() => p.onSelect(node.sel)}
      >
        <span>{node.label}</span>
        {p.counts && <span className={styles.count}>{p.counts[node.id] ?? 0}</span>}
      </button>
      {node.children && <ul className={styles.list}>{node.children.map((c) => item(c, depth + 1))}</ul>}
    </li>
  );

  return (
    <>
      {p.drawerOpen && <div className={styles.backdrop} onClick={p.onCloseDrawer} />}
      <aside className={`${styles.sidebar} ${p.drawerOpen ? styles.drawerOpen : ''}`} aria-label="보기">
        <section className={`${styles.panel} ${p.panelOpen ? styles.panelOpen : ''}`}>
          <div className={styles.panelHead}>
            <strong>{p.panelView === 'loc' ? '위치로 보기' : '날짜로 보기'}</strong>
            <button className={styles.iconBtn} aria-label="패널 닫기" title="패널 닫기" onClick={p.onClosePanel}>
              <Icon name="x" />
            </button>
          </div>
          <div className={styles.panelBody}>
            <ul className={styles.list}>
              {item({ id: 'all', label: '전체', sel: { kind: 'all' } })}
              {menu.map((n) => item(n))}
            </ul>
            {!p.counts && <p className={styles.hint}>로그인하면 보기마다 일정 수가 나옵니다.</p>}
          </div>
          <div className={styles.panelFoot}>{APP_VERSION_DISPLAY}</div>
        </section>
        <nav className={styles.rail}>
          <div className={styles.railGroup}>
            <button
              className={`${styles.railBtn} ${p.panelOpen && p.panelView === 'loc' ? styles.railOn : ''}`}
              title="위치로 보기"
              aria-label="위치로 보기"
              onClick={() => p.onPanel('loc')}
            >
              <Icon name="pin" size={24} />
            </button>
            <button
              className={`${styles.railBtn} ${p.panelOpen && p.panelView === 'date' ? styles.railOn : ''}`}
              title="날짜로 보기"
              aria-label="날짜로 보기"
              onClick={() => p.onPanel('date')}
            >
              <Icon name="cal" size={24} />
            </button>
          </div>
          <div className={styles.railGroup}>
            <button
              className={`${styles.railBtn} ${p.page === 'login' ? styles.railOn : ''}`}
              title={p.userInitial ? '계정' : '로그인'}
              aria-label={p.userInitial ? '계정' : '로그인'}
              onClick={() => p.onPage('login')}
            >
              {p.userInitial ? <span className={styles.initial}>{p.userInitial}</span> : <Icon name="login" size={24} />}
            </button>
            <button
              className={`${styles.railBtn} ${p.page === 'about' ? styles.railOn : ''}`}
              title="문서 정보"
              aria-label="문서 정보"
              onClick={() => p.onPage('about')}
            >
              <Icon name="info" size={24} />
            </button>
          </div>
        </nav>
      </aside>
    </>
  );
}
