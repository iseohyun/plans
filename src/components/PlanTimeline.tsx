import { Fragment } from 'react';
import { hasPoint, nightsOf, type PlanEntry, type Stay } from '../types/plan';
import { continuationNote, continuations, dayLabel, entryTitle, inFocus, laneOf, sameFocus, type Focus } from './planFocus';
import styles from './PlanTimeline.module.css';

/** 줄 높이와 갈래 간격(px). 글자 줄과 왼쪽 그래프가 같은 값을 써서 점이 줄 가운데에 온다. */
const HEAD_H = 26;
const DATE_H = 34;
const ENTRY_H = 40;
/** 날짜 사이 숙박 줄 하나의 높이 */
const STAY_H = 30;
const LANE_GAP = 34;
const PAD_X = 16;
const DOT_R = 6;

interface Props {
  /** 날짜 · 시간 순으로 정렬된 일정 */
  entries: PlanEntry[];
  /** 지금 진하게 보일 것(마우스를 올린 것, 없으면 고른 것) */
  focus: Focus;
  selected: Focus;
  editingId: string | null;
  onHover: (f: Focus) => void;
  onSelect: (f: Focus) => void;
  onEdit: (e: PlanEntry) => void;
  onRemove: (e: PlanEntry) => void;
  /** 숙박 예약. 주면 날짜 사이마다 숙박 줄을 둔다 */
  stays?: Stay[];
  editingStayId?: string | null;
  /** 「+ 숙박」: 그 밤의 체크인 · 체크아웃 날짜 */
  onNewStay?: (checkIn: string, checkOut: string) => void;
  onEditStay?: (s: Stay) => void;
}

type Row =
  | { type: 'date'; date: string; top: number; count: number }
  | { type: 'entry'; e: PlanEntry; top: number; lane: number }
  /** from 날 밤부터 to 날 아침까지(날짜 사이). 그 사이에 걸친 숙박들 */
  | { type: 'stay'; from: string; to: string; top: number; stays: Stay[] };

/** YYYY-MM-DD에 하루 더하기 */
function nextDay(date: string) {
  const [y, m, d] = date.split('-').map(Number);
  const t = new Date(y, m - 1, d + 1);
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
}

/** [from, to) 밤들에 걸친 숙박 */
const staysIn = (stays: Stay[], from: string, to: string) => stays.filter((s) => s.checkIn < to && s.checkOut > from);

/** 일정마다 갈래(시도 · 나라)를 정한다. 위치가 없으면 앞 일정의 갈래, 맨 앞이면 뒤 일정의 갈래를 따른다. */
function layoutLanes(entries: PlanEntry[]) {
  const lanes: { key: string; label: string }[] = [];
  const raw = entries.map(laneOf);
  const firstKnown = raw.find(Boolean) ?? { key: 'none', label: '위치 없음' };
  let prev = firstKnown;
  const laneIdx = raw.map((l) => {
    const lane = l ?? prev;
    prev = lane;
    let i = lanes.findIndex((x) => x.key === lane.key);
    if (i < 0) i = lanes.push(lane) - 1;
    return i;
  });
  return { lanes, laneIdx };
}

/**
 * 플랜의 타임라인. 날짜가 바뀌면 「12/11(금)」 줄을 넣고, 일정은 그 갈래의 세로선 위 굵은 점으로 찍는다.
 * 일정 사이의 이동은 git 기록 그래프처럼 갈래 사이를 오가는 선으로 잇는다.
 */
export function PlanTimeline({
  entries, focus, selected, editingId, onHover, onSelect, onEdit, onRemove, stays, editingStayId, onNewStay, onEditStay,
}: Props) {
  if (entries.length === 0) {
    return <p className={styles.empty}>아직 일정이 없습니다. 오른쪽 위 + 로 첫 일정을 넣어 주세요.</p>;
  }

  const { lanes, laneIdx } = layoutLanes(entries);
  // 이어진 일정(앞 일정과 장소 · 위치가 같음)은 같은 약속: 하나를 강조하면 그 약속 전체가 진해진다.
  const cont = continuations(entries);
  const rootOf = (e: PlanEntry) => cont.get(e.id) ?? e;
  const isOn = (e: PlanEntry) => {
    if (focus?.kind !== 'entry') return inFocus(e, focus);
    const target = entries.find((x) => x.id === focus.id);
    return !!target && rootOf(target).id === rootOf(e).id;
  };
  const rows: Row[] = [];
  let top = HEAD_H;
  const pushStay = (from: string, to: string, always: boolean) => {
    if (!stays) return;
    const list = staysIn(stays, from, to);
    if (!list.length && !always) return;
    rows.push({ type: 'stay', from, to, top, stays: list });
    top += STAY_H * Math.max(1, list.length);
  };
  // 첫 날 앞 밤에 걸친 숙박(일정보다 먼저 체크인)
  const firstDate = entries[0].date;
  const earliest = stays?.reduce((m, s) => (s.checkIn < m ? s.checkIn : m), firstDate) ?? firstDate;
  if (earliest < firstDate) pushStay(earliest, firstDate, false);
  entries.forEach((e, i) => {
    if (i === 0 || entries[i - 1].date !== e.date) {
      rows.push({ type: 'date', date: e.date, top, count: entries.filter((x) => x.date === e.date).length });
      top += DATE_H;
    }
    rows.push({ type: 'entry', e, top, lane: laneIdx[i] });
    top += ENTRY_H;
    // 그날의 마지막 일정 뒤: 다음 날짜 줄 앞에 그 사이 밤의 숙박 줄(없으면 「+ 숙박」)
    const next = entries[i + 1];
    if (next && next.date !== e.date) pushStay(e.date, next.date, true);
    // 마지막 날 뒤: 걸친 숙박이 있을 때만(체크아웃이 일정보다 늦음)
    if (!next) {
      const latest = stays?.reduce((m, s) => (s.checkOut > m ? s.checkOut : m), e.date) ?? e.date;
      if (latest > e.date) pushStay(e.date, latest, false);
    }
  });
  const height = top + 6;
  const gutter = PAD_X * 2 + (lanes.length - 1) * LANE_GAP;
  const laneX = (i: number) => PAD_X + i * LANE_GAP;

  const points = rows.flatMap((r) =>
    r.type === 'entry' ? [{ e: r.e, x: laneX(r.lane), y: r.top + ENTRY_H / 2, lane: r.lane }] : [],
  );
  const segOn = (a: PlanEntry, b: PlanEntry) =>
    focus?.kind === 'entry' ? isOn(a) || isOn(b) : isOn(a) && isOn(b);

  const toggle = (f: Focus) => onSelect(sameFocus(selected, f) ? null : f);
  const hoverProps = (f: Focus) => ({
    onMouseEnter: () => onHover(f),
    onMouseLeave: () => onHover(null),
    onFocus: () => onHover(f),
    onBlur: () => onHover(null),
  });

  return (
    <div className={styles.wrap} style={{ height }}>
      <svg className={styles.graph} width={gutter} height={height} aria-hidden="true">
        {lanes.map((l, i) => {
          const ys = points.filter((p) => p.lane === i).map((p) => p.y);
          return (
            <Fragment key={l.key}>
              <text x={laneX(i)} y={16} className={styles.laneLabel}>{l.label}</text>
              <line x1={laneX(i)} x2={laneX(i)} y1={Math.min(...ys)} y2={Math.max(...ys)} className={styles.lane} />
            </Fragment>
          );
        })}
        {points.slice(1).map((b, i) => {
          const a = points[i];
          const midY = (a.y + b.y) / 2;
          const d = a.x === b.x ? `M${a.x},${a.y}V${b.y}` : `M${a.x},${a.y}C${a.x},${midY} ${b.x},${midY} ${b.x},${b.y}`;
          return <path key={b.e.id} d={d} className={`${styles.seg} ${segOn(a.e, b.e) ? styles.segOn : ''}`} />;
        })}
        {points.map((p) => {
          const on = isOn(p.e);
          // 이어진 일정은 작은 속빈 점
          const r = cont.has(p.e.id) ? DOT_R - 2 : on ? DOT_R + 1.5 : DOT_R;
          const dotCls = [styles.dot, on ? styles.dotOn : '', cont.has(p.e.id) ? styles.dotCont : ''];
          return (
            <Fragment key={p.e.id}>
              <line x1={p.x + DOT_R + 2} x2={gutter} y1={p.y} y2={p.y} className={`${styles.conn} ${on ? styles.connOn : ''}`} />
              <circle cx={p.x} cy={p.y} r={r} className={dotCls.join(' ')} />
            </Fragment>
          );
        })}
      </svg>

      {rows.map((r) => {
        if (r.type === 'stay') {
          const night = r.to === nextDay(r.from) ? `${dayLabel(r.from)} 밤` : `${dayLabel(r.from)} ~ ${dayLabel(r.to)} 사이`;
          if (!r.stays.length) {
            return (
              <div key={`s${r.from}`} className={`${styles.row} ${styles.stayRow}`} style={{ top: r.top, height: STAY_H, paddingLeft: gutter }}>
                <button className={styles.stayAdd} onClick={() => onNewStay?.(r.from, r.to)} title={`${night} 숙박 예약 넣기`}>
                  <svg className="ico ico-14" aria-hidden="true"><use href="/icons.svg#i-bed" /></svg> + 숙박
                </button>
              </div>
            );
          }
          return r.stays.map((s, k) => (
            <div
              key={`s${r.from}-${s.id}`}
              className={`${styles.row} ${styles.stayRow} ${editingStayId === s.id ? styles.rowEdit : ''}`}
              style={{ top: r.top + k * STAY_H, height: STAY_H, paddingLeft: gutter }}
            >
              <button
                className={styles.stayBtn}
                onClick={() => onEditStay?.(s)}
                title={[s.name, s.address, s.room].filter(Boolean).join(' · ')}
              >
                <svg className="ico ico-14" aria-hidden="true"><use href="/icons.svg#i-bed" /></svg>
                <span className={styles.stayName}>{s.name}</span>
                <span className={styles.stayWhen}>
                  {dayLabel(s.checkIn).slice(0, 5)}~{dayLabel(s.checkOut).slice(0, 5)} · {nightsOf(s)}박
                </span>
              </button>
            </div>
          ));
        }
        if (r.type === 'date') {
          const f: Focus = { kind: 'date', date: r.date };
          const cls = [styles.row, styles.dateRow, sameFocus(focus, f) ? styles.rowOn : '', sameFocus(selected, f) ? styles.rowSel : ''];
          return (
            <div key={`d${r.date}`} className={cls.join(' ')} style={{ top: r.top, height: DATE_H, paddingLeft: gutter }}>
              <button className={styles.dateBtn} onClick={() => toggle(f)} {...hoverProps(f)}>
                {dayLabel(r.date)} <span className={styles.count}>· {r.count}개</span>
              </button>
            </div>
          );
        }
        const { e } = r;
        const f: Focus = { kind: 'entry', id: e.id };
        const isSel = sameFocus(selected, f);
        const cls = [styles.row, isOn(e) ? styles.rowOn : '', isSel ? styles.rowSel : '', editingId === e.id ? styles.rowEdit : ''];
        const root = cont.get(e.id);
        const note = root ? continuationNote(e, root) : '';
        return (
          <div key={e.id} data-entry={e.id} className={cls.join(' ')} style={{ top: r.top, height: ENTRY_H, paddingLeft: gutter }}>
            <button
              className={styles.entryBtn}
              onClick={() => toggle(f)}
              title={[entryTitle(e), e.address].filter(Boolean).join(' · ')}
              aria-pressed={isSel}
              {...hoverProps(f)}
            >
              <span className={styles.time}>{e.time || '종일'}</span>
              <span className={styles.line} />
              {root ? (
                <span className={styles.title}>
                  <span className={styles.cont}>〃 계속</span>
                  {note && <span className={styles.contNote}> {note}</span>}
                </span>
              ) : (
                <span className={styles.title}>{entryTitle(e)}</span>
              )}
              {!hasPoint(e) && <span className={styles.noPoint}>위치 없음</span>}
            </button>
            {isSel && (
              <span className={styles.actions}>
                <button className={styles.linkBtn} onClick={() => onEdit(e)}>고치기</button>
                <button className={styles.del} title="지우기" aria-label={`${e.name} 지우기`} onClick={() => onRemove(e)}>
                  <svg className="ico ico-14" aria-hidden="true"><use href="/icons.svg#i-x" /></svg>
                </button>
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}
