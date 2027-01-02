import type { ReactNode } from 'react';
import styles from './MobileNav.module.css';

export type NavSlot = 'current' | 'list' | 'more';

const svg = (children: ReactNode) => (
  <svg width="27" height="27" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
);

/**
 * 하단 메뉴의 그림과 이름. 글자는 화면에 없고 화면 읽기와 「따라 해 보기」에서만 쓴다.
 * 일정은 앱 아이콘의 깃발, 목록은 점 달린 줄, 더보기는 네 칸(헤더의 「…」와 겹치지 않게). 고른 칸은 속을 채운다
 */
export const NAV_SLOTS: { id: NavSlot; label: string; icon: ReactNode }[] = [
  { id: 'current', label: '일정', icon: svg(<><path d="M6 3.5v17" /><path className={styles.fill} d="M6 5c3-1.6 5.4.9 8.3-.2 1.3-.5 2.6-.8 4.2-.9v8.3c-1.6.1-2.9.4-4.2.9-2.9 1.1-5.3-1.4-8.3.2" /></>) },
  { id: 'list', label: '목록', icon: svg(<><path d="M9.5 6h11M9.5 12h11M9.5 18h11" />{[6, 12, 18].map((y) => <circle key={y} className={styles.fill} cx="4.5" cy={y} r="1.3" />)}</>) },
  { id: 'more', label: '더보기', icon: svg([[4, 4], [13.5, 4], [4, 13.5], [13.5, 13.5]].map(([x, y]) => <rect key={`${x}-${y}`} className={styles.fill} x={x} y={y} width="6.5" height="6.5" rx="1.8" />)) },
];

/** 하단 메뉴(시제품, 모바일 600px 이하에서만 그린다). 칸은 화면이 바뀌어도 늘 같은 자리에 둔다. */
export function MobileNav({ active, onPick }: { active: NavSlot | null; onPick: (slot: NavSlot) => void }) {
  return (
    <nav className={styles.nav} aria-label="주 메뉴">
      {NAV_SLOTS.map((s) => (
        <button key={s.id} type="button" className={styles.slot} aria-label={s.label} aria-current={active === s.id ? 'page' : undefined} onClick={() => onPick(s.id)}>
          {s.icon}
        </button>
      ))}
    </nav>
  );
}
