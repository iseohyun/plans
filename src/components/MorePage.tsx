import { useState, type ReactNode } from 'react';
import { Icon } from './Icon';
import type { SidePage } from './RightSidebar';
import { ProtoSampleButton } from './ProtoSampleButton';
import { useInstall } from '../services/install';
import type { User } from '../services/firebase';
import { loadTaste, tasteCount } from '../services/taste';
import { checkUpdate } from '../services/update';
import { showToast } from '../services/toast';
import { APP_VERSION_DISPLAY } from '../version';
import styles from './MorePage.module.css';

/**
 * 「더보기」(시제품, 모바일): 사이드바 레일 아래쪽에 있던 것을 한 화면에 모은다.
 * 차례는 계정 → 칸에 못 들어간 메뉴 → 전체 설정 → 정보 · 도움말 → 앱 설치 → 버전.
 */
export function MorePage({ user, onPage, onTour }: { user: User | null; onPage: (p: SidePage | 'record') => void; onTour: () => void }) {
  const app = useInstall();
  const taste = tasteCount(loadTaste());
  const [busy, setBusy] = useState(false);

  const install = async () => {
    if (await app.install()) return;
    alert('브라우저 메뉴에서 「홈 화면에 추가」 또는 「앱 설치」를 눌러 주세요.\n(아이폰 사파리: 공유 단추 → 홈 화면에 추가)');
  };
  const update = async () => {
    setBusy(true);
    try {
      const r = await checkUpdate();
      if (r.kind === 'newer') showToast(`새 버전(${r.tag})이 있습니다`);
      else if (r.kind === 'latest') showToast(`최신 버전입니다(${r.tag})`);
      else showToast('배포된 사이트에서 최신 버전을 확인할 수 있습니다');
    } catch (err) {
      console.warn('[plans] 새 판 확인 실패', err);
      showToast('버전 확인에 실패했습니다');
    } finally {
      setBusy(false);
    }
  };
  const row = (icon: string, text: string, onClick: () => void, end: ReactNode = <Icon name="chevr" />) => (
    <li>
      <button type="button" className={styles.row} onClick={onClick}>
        <Icon name={icon} />
        <span className={styles.text}>{text}</span>
        <span className={styles.end}>{end}</span>
      </button>
    </li>
  );

  return (
    <div className={styles.more}>
      <button type="button" className={styles.account} onClick={() => onPage('login')}>
        {user?.photoURL ? (
          <img src={user.photoURL} alt="" referrerPolicy="no-referrer" className={styles.avatar} />
        ) : (
          <span className={styles.avatar}><Icon name="user" size={24} /></span>
        )}
        <span className={styles.who}>
          <b>{user ? user.displayName || '(이름 없음)' : '로그인'}</b>
          <small>{user ? user.email : 'Google 계정으로 내 플랜을 봅니다'}</small>
        </span>
        <span className={styles.end}><Icon name="chevr" /></span>
      </button>

      <ul className={styles.group}>
        {row('sliders', '내 성향', () => onPage('taste'), <><small>{taste ? `${taste}개` : '아직 없음'}</small><Icon name="chevr" /></>)}
        {row('map', '다녀온 곳 지도 · 기록', () => onPage('record'))}
        {row('copy', 'AI 입력 가이드', () => onPage('guides'))}
      </ul>
      <ul className={styles.group}>{row('gear', '전체 설정', () => onPage('settings'))}</ul>

      <h2 className={styles.head}>정보 · 도움말</h2>
      <ul className={styles.group}>
        {row('check', '따라 해 보기 (숨은 기능)', onTour)}
        {row('info', '자주 묻는 질문 (QnA)', () => onPage('qna'))}
        {row('home', '사이트 소개', () => onPage('about'))}
        {row('layers', '사용된 오픈소스', () => onPage('opensource'))}
      </ul>

      {import.meta.env.DEV && <ProtoSampleButton />}
      <ul className={styles.group}>
        {!app.installed && row('install', '앱 설치', () => void install())}
        {row('refresh', busy ? '확인 중…' : '최신 버전 확인', () => void update(), <small>{APP_VERSION_DISPLAY}</small>)}
      </ul>
    </div>
  );
}
