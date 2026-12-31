import { BottomSheet } from './BottomSheet';
import { Icon } from './Icon';
import page from './Page.module.css';
import sheet from './StayView.module.css';
import styles from './EntryHoldSheet.module.css';

/** 새로 넣는 것: 일정 · 교통편 · 숙박 */
export type AddKind = 'entry' | 'transport' | 'stay';

/** 넣을 것 고르기. 숙박은 그 밤에 숙소가 없을 때만 */
export function AddButtons({ onAdd, stay = true }: { onAdd: (kind: AddKind) => void; stay?: boolean }) {
  return (
    <div className={styles.adds}>
      <button type="button" className={page.btn} onClick={() => onAdd('entry')}><Icon name="plus" size={20} /> 일정</button>
      <button type="button" className={page.btn} onClick={() => onAdd('transport')}><Icon name="train" size={20} /> 교통편</button>
      {stay && <button type="button" className={page.btn} onClick={() => onAdd('stay')}><Icon name="bed" size={20} /> 숙박</button>}
    </div>
  );
}

/** 타임라인의 일정을 길게 누르면: 이 일정을 고칠지, 이 일정 다음에 넣을지 묻는다 */
export function EntryHoldSheet({ name, canStay, onEdit, onAdd, onClose }: {
  name: string;
  canStay: boolean;
  onEdit: () => void;
  onAdd: (kind: AddKind) => void;
  onClose: () => void;
}) {
  return (
    <BottomSheet
      labelledBy="entry-hold"
      onClose={onClose}
      head={
        <div className={sheet.head}>
          <h3 id="entry-hold" className={sheet.name} translate="no">{name}</h3>
          <button type="button" className={sheet.iconBtn} onClick={onClose} title="닫기" aria-label="닫기"><Icon name="x" /></button>
        </div>
      }
    >
      <div className={styles.body}>
        <button type="button" className={`${page.btnPrimary} ${styles.main}`} onClick={onEdit}>이 일정 편집</button>
        <h4 className={styles.sub}>이 일정 다음에 추가</h4>
        <AddButtons onAdd={onAdd} stay={canStay} />
      </div>
    </BottomSheet>
  );
}
