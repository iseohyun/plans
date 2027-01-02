import { useRef, useState, type PointerEvent, type RefObject } from 'react';
import { showToast } from '../services/toast';
import { Icon } from './Icon';
import styles from './PhoneMapBar.module.css';

const KEY = 'plans_phone_map';
const MIN_H = 120;
const START_H = 240;

/** 폰의 일정 화면 지도(시제품): 위에 붙여 둘지와 높이. 이 기기에만 기억한다 */
export function usePhoneMap() {
  const [v, setV] = useState<{ pin: boolean; h: number }>(() => {
    try {
      const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as { pin?: unknown; h?: unknown };
      return { pin: raw.pin !== false, h: typeof raw.h === 'number' && raw.h >= MIN_H ? raw.h : START_H };
    } catch {
      return { pin: true, h: START_H };
    }
  });
  const save = (next: typeof v) => {
    setV(next);
    localStorage.setItem(KEY, JSON.stringify(next));
  };
  return { ...v, save };
}

/** 지도 아래의 손잡이: 위아래로 끌어 지도 높이를 바꾸고, 압정으로 위에 붙이거나 뗀다 */
export function PhoneMapBar({ slot, map }: { slot: RefObject<HTMLElement | null>; map: ReturnType<typeof usePhoneMap> }) {
  const from = useRef<{ y: number; h: number } | null>(null);
  const apply = (h: number) => {
    const room = slot.current?.closest('main')?.clientHeight ?? 700;
    const next = Math.round(Math.max(MIN_H, Math.min(room * 0.62, h)));
    // 끄는 동안에는 화면 전체를 다시 그리지 않고 높이만 바꾼다
    slot.current?.style.setProperty('--map-h', `${next}px`);
    return next;
  };
  const end = (e: PointerEvent) => {
    if (!from.current) return;
    const h = apply(from.current.h + e.clientY - from.current.y);
    from.current = null;
    map.save({ pin: map.pin, h });
  };
  return (
    <div className={styles.bar}>
      <div
        className={styles.grip}
        role="separator"
        aria-orientation="horizontal"
        aria-label="지도 높이 조절"
        aria-valuenow={map.h}
        tabIndex={0}
        onKeyDown={(e) => {
          const d = e.key === 'ArrowDown' ? 24 : e.key === 'ArrowUp' ? -24 : 0;
          if (!d) return;
          e.preventDefault();
          map.save({ pin: map.pin, h: apply(map.h + d) });
        }}
        onPointerDown={(e) => {
          from.current = { y: e.clientY, h: map.h };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => from.current && apply(from.current.h + e.clientY - from.current.y)}
        onPointerUp={end}
        onPointerCancel={end}
      >
        <i />
      </div>
      <button
        type="button"
        className={styles.pin}
        aria-pressed={map.pin}
        aria-label="지도를 위에 고정"
        title={map.pin ? '고정 풀기' : '위에 고정'}
        onClick={() => {
          map.save({ h: map.h, pin: !map.pin });
          showToast(map.pin ? '지도가 함께 올라갑니다' : '지도를 위에 고정했습니다');
        }}
      >
        <Icon name="tack" />
      </button>
    </div>
  );
}
