import { Icon } from './Icon';
import { BottomSheet } from './BottomSheet';
import styles from './StayView.module.css';

/**
 * 공유 서랍(헤더의 공유 아이콘): 이 화면 주소를 보이고, 복사하거나 폰의 공유 창(다른 앱)으로 보낸다.
 * 플랜은 로그인한 본인만 열 수 있으므로 주소만 보내진다(내용은 보내지 않음).
 */
export function ShareSheet({ title, onClose, onDone }: { title: string; onClose: () => void; onDone: (msg: string) => void }) {
  const url = location.href;
  const canShare = typeof navigator.share === 'function';
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      onDone('주소를 복사했습니다');
    } catch (err) {
      console.warn('[plans] 주소 복사 실패', err);
      onDone('주소를 복사하지 못했습니다');
    }
  };
  const share = async () => {
    try {
      await navigator.share({ title, url });
      onDone('');
    } catch (err) {
      // 사용자가 공유 창을 닫은 것(AbortError)은 실패가 아니다
      if ((err as Error).name !== 'AbortError') onDone('공유하지 못했습니다');
    }
  };
  return (
    <BottomSheet
      labelledBy="share-title"
      onClose={onClose}
      head={
        <div className={styles.head}>
          <span className={styles.kindIcon}><Icon name="share" /></span>
          <h3 id="share-title" className={styles.name}>공유</h3>
          <button type="button" className={styles.iconBtn} onClick={onClose} title="닫기" aria-label="공유 서랍 닫기">
            <Icon name="x" />
          </button>
        </div>
      }
    >
      <p className={styles.shareUrl}>{url}</p>
      <div className={styles.shareBtns}>
        <button type="button" className={styles.shareBtn} onClick={copy}>
          <Icon name="copy" /> 주소 복사
        </button>
        {canShare && (
          <button type="button" className={styles.shareBtn} onClick={share}>
            <Icon name="share" /> 다른 앱으로 공유
          </button>
        )}
      </div>
      <p className={styles.shareNote}>플랜은 로그인한 본인만 열 수 있습니다.</p>
    </BottomSheet>
  );
}
