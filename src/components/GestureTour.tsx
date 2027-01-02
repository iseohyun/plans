import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useLayer } from '../services/layers';
import { Icon } from './Icon';
import { NAV_SLOTS, type NavSlot } from './MobileNav';
import { useBackToClose, useLongPress } from './touchList';
import styles from './GestureTour.module.css';

/**
 * 따라 해 보기(시제품, 모바일): 숨은 손짓을 읽게 하지 않고 연습용 화면에서 직접 해 보게 한다.
 * 제대로 하면 저절로 다음으로 넘어간다. 실제 자료는 건드리지 않는다.
 */
export type TourId = 'list' | 'plan' | 'all';
type StepId = 'nav' | 'tap' | 'hold' | 'pull' | 'edit' | 'drag';

const STEPS: Record<StepId, { ask: string; done: string }> = {
  nav: { ask: '아래 그림을 하나씩 눌러 보세요', done: '이 셋으로 어디든 갑니다' },
  tap: { ask: '일정을 눌러 보세요', done: '펼쳐서 맞는지 보고 엽니다' },
  hold: { ask: '일정을 길게 눌러 보세요', done: '이름 바꾸기 · 숨기기 · 삭제가 나옵니다' },
  pull: { ask: '목록을 아래로 당겨 보세요', done: '다른 기기와 맞춥니다' },
  edit: { ask: '장소를 길게 눌러 보세요', done: '그 자리에서 고칩니다' },
  drag: { ask: '길게 누른 채 아래로 끌어 보세요', done: '순서가 바뀝니다' },
};
const PARTS = { nav: ['nav'], list: ['tap', 'hold', 'pull'], plan: ['edit', 'drag'] } satisfies Record<string, StepId[]>;
type Part = keyof typeof PARTS;

const KEY = 'plans_tour_done';
const seen = () => (localStorage.getItem(KEY) ?? '').split(',') as Part[];
/** 이 화면의 따라 해 보기를 아직 하지 않았는지 */
export const tourFor = (id: 'list' | 'plan') => !seen().includes(id);

function partsOf(id: TourId): Part[] {
  if (id === 'all') return ['nav', 'list', 'plan'];
  return seen().includes('nav') ? [id] : ['nav', id];
}

const NEXT_MS = 1300;
const PULL_DONE = 56;

export function GestureTour({ id, onClose }: { id: TourId; onClose: () => void }) {
  const [parts] = useState(() => partsOf(id));
  const steps = parts.flatMap((p) => PARTS[p] as StepId[]);
  const [at, setAt] = useState(0);
  const [done, setDone] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const close = () => {
    localStorage.setItem(KEY, [...new Set([...seen(), ...parts])].filter(Boolean).join(','));
    onClose();
  };
  useBackToClose(close);
  useLayer(true, close, ref);
  const closeRef = useRef(close);
  closeRef.current = close;
  const last = at === steps.length - 1;
  useEffect(() => {
    if (!done) return;
    navigator.vibrate?.(12);
    const t = window.setTimeout(() => {
      if (last) return closeRef.current();
      setDone(false);
      setAt((n) => n + 1);
    }, NEXT_MS);
    return () => window.clearTimeout(t);
  }, [done, last]);
  const step = steps[at];
  const finish = () => setDone(true);

  return createPortal(
    <div ref={ref} className={styles.tour} role="dialog" aria-modal="true" aria-label="따라 해 보기" tabIndex={-1}>
      <div className={styles.top}>
        <span className={styles.dots} role="img" aria-label={`${steps.length}단계 중 ${at + 1}`}>{steps.map((s, i) => <i key={s} data-on={i <= at || undefined} />)}</span>
        <button type="button" onClick={close}>건너뛰기</button>
      </div>
      <p className={styles.ask} role="status" data-done={done || undefined}>{done ? <><Icon name="check" size={24} /> {STEPS[step].done}</> : STEPS[step].ask}</p>
      <div key={step} className={styles.stage}>
        {step === 'nav' ? <NavTry onDone={finish} /> : step === 'pull' ? <PullTry done={done} onDone={finish} /> : step === 'drag' ? <DragTry done={done} onDone={finish} /> : <RowTry kind={step} done={done} onDone={finish} />}
      </div>
    </div>,
    document.body,
  );
}

/** 손가락 자국: 할 손짓을 되풀이해 보인다 */
const Finger = ({ move }: { move: 'tap' | 'hold' | 'pull' | 'drag' }) => <span className={styles.finger} data-move={move} aria-hidden="true" />;

function NavTry({ onDone }: { onDone: () => void }) {
  const [hit, setHit] = useState<NavSlot[]>([]);
  const next = NAV_SLOTS.find((s) => !hit.includes(s.id))?.id;
  const pick = (id: NavSlot) => {
    if (hit.includes(id)) return;
    setHit([...hit, id]);
    if (hit.length + 1 === NAV_SLOTS.length) onDone();
  };
  return (
    <div className={styles.nav}>
      {NAV_SLOTS.map((s) => (
        <button key={s.id} type="button" aria-label={s.label} data-hit={hit.includes(s.id) || undefined} onClick={() => pick(s.id)}>
          {s.icon}
          <b>{hit.includes(s.id) ? s.label : ''}</b>
          {next === s.id && <Finger move="tap" />}
        </button>
      ))}
    </div>
  );
}

const Row = ({ name, end }: { name: string; end: ReactNode }) => <><span>{name}</span><small>{end}</small></>;

function RowTry({ kind, done, onDone }: { kind: 'tap' | 'hold' | 'edit'; done: boolean; onDone: () => void }) {
  const [short, setShort] = useState(false);
  const press = useLongPress(() => kind !== 'tap' && onDone());
  const edit = kind === 'edit';
  return (
    <>
      <div className={styles.card}>
        <button type="button" className={styles.row} {...press('try', () => (kind === 'tap' ? onDone() : !done && setShort(true)))}>
          <Row name={edit ? '해운대' : '부산 바다'} end={edit ? '11:00' : '3.14'} />
          {!done && <Finger move={kind === 'tap' ? 'tap' : 'hold'} />}
        </button>
        {done && kind === 'tap' && <p className={styles.result}>1박 2일, 부산<br />해운대 → 광안리 → 감천</p>}
        {done && edit && <p className={styles.result}><span className={styles.field}>해운대</span><span className={styles.field}>11:00</span></p>}
      </div>
      {done && kind === 'hold' && <div className={`${styles.card} ${styles.menu}`}><span>이름 바꾸기</span><span>숨기기</span><span data-danger>삭제</span></div>}
      {short && !done && <p className={styles.hint}>조금 더 길게 눌러 보세요</p>}
    </>
  );
}

function PullTry({ done, onDone }: { done: boolean; onDone: () => void }) {
  const from = useRef<number | null>(null);
  const [h, setH] = useState(0);
  const end = () => {
    if (from.current === null) return;
    from.current = null;
    if (h >= PULL_DONE) onDone();
    setH(0);
  };
  return (
    <div
      className={styles.pull}
      onPointerDown={(e) => {
        if (done) return;
        from.current = e.clientY;
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => from.current !== null && setH(Math.max(0, Math.min(84, (e.clientY - from.current) * 0.5)))}
      onPointerUp={end}
      onPointerCancel={end}
    >
      <div className={styles.gap} data-drag={h > 0 || undefined} style={{ height: done ? 44 : h }}><span data-busy={done || undefined} style={{ opacity: done ? 1 : h / PULL_DONE }}><Icon name="refresh" size={24} /></span></div>
      <div className={styles.card}>
        <div className={styles.row}><Row name="부산 바다" end="3.14" />{!done && h === 0 && <Finger move="pull" />}</div>
        <div className={styles.row}><Row name="강릉 겨울 바다" end="2.1" /></div>
        <div className={styles.row}><Row name="제주 한 바퀴" end="1.5" /></div>
      </div>
    </div>
  );
}

const ROW_H = 54;

function DragTry({ done, onDone }: { done: boolean; onDone: () => void }) {
  const y0 = useRef(0);
  const timer = useRef(0);
  const [held, setHeld] = useState(false);
  const [dy, setDy] = useState(0);
  const stop = () => {
    window.clearTimeout(timer.current);
    if (held && dy > ROW_H * 0.6) onDone();
    setHeld(false);
    setDy(0);
  };
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const over = held && dy > ROW_H * 0.6;
  const first = (
    <div
      key="a"
      className={`${styles.row} ${styles.grab}`}
      data-held={held || undefined}
      style={{ transform: done ? `translateY(${ROW_H}px)` : held ? `translateY(${dy}px)` : undefined }}
      onPointerDown={(e: PointerEvent<HTMLDivElement>) => {
        if (done) return;
        y0.current = e.clientY;
        e.currentTarget.setPointerCapture(e.pointerId);
        timer.current = window.setTimeout(() => {
          navigator.vibrate?.(15);
          setHeld(true);
        }, 450);
      }}
      onPointerMove={(e) => {
        const d = e.clientY - y0.current;
        if (held) setDy(Math.max(-8, Math.min(ROW_H + 8, d)));
        else if (Math.abs(d) > 10) window.clearTimeout(timer.current);
      }}
      onPointerUp={stop}
      onPointerCancel={stop}
      onContextMenu={(e) => e.preventDefault()}
    >
      <Row name="해운대" end="11:00" />
      {!done && !held && <Finger move="drag" />}
    </div>
  );
  return (
    <div className={styles.card} data-open>
      {first}
      <div key="b" className={styles.row} style={{ transform: over || done ? `translateY(-${ROW_H}px)` : undefined }}><Row name="광안리 야경" end="18:00" /></div>
    </div>
  );
}
