import { BottomSheet } from './BottomSheet';
import { Icon } from './Icon';
import type { Stay } from '../types/plan';
import page from './Page.module.css';
import sheet from './StayView.module.css';
import styles from './EntryHoldSheet.module.css';

/** 새로 넣는 것: 일정 · 교통편 · 숙박 */
export type AddKind = 'entry' | 'transport' | 'stay';

/** 넣을 것 고르기 */
export function AddButtons({ onAdd }: { onAdd: (kind: AddKind) => void }) {
  return (
    <div className={styles.adds}>
      <button type="button" className={page.btn} onClick={() => onAdd('entry')}><Icon name="plus" size={20} /> 일정</button>
      <button type="button" className={page.btn} onClick={() => onAdd('transport')}><Icon name="train" size={20} /> 교통편</button>
      <button type="button" className={page.btn} onClick={() => onAdd('stay')}><Icon name="bed" size={20} /> 숙박</button>
    </div>
  );
}

/** 타임라인의 일정을 길게 누르면: 이 일정을 고칠지, 이 일정 다음에 넣을지 묻는다 */
export function EntryHoldSheet({ name, stays, onVisit, onEdit, onAdd, onClose }: {
  name: string;
  /** 이날 예약한 숙소들과, 그 숙소에 들르기만 더하기 */
  stays: Stay[];
  onVisit: (st: Stay) => void;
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
        <AddButtons onAdd={onAdd} />
        {stays.length > 0 && (
          <>
            <h4 className={styles.sub}>예약한 숙소에 들르기</h4>
            <div className={styles.adds}>
              {stays.map((st) => (
                <button key={st.id} type="button" className={page.btn} onClick={() => onVisit(st)}><Icon name="bed" size={20} /> <span translate="no">{st.name}</span></button>
              ))}
            </div>
          </>
        )}
      </div>
    </BottomSheet>
  );
}
