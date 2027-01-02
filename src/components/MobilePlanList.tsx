import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { planRange, todayStr, type Plan, type PlanEntry } from '../types/plan';
import { refreshPlansFromDrive } from '../services/planStore';
import { showToast } from '../services/toast';
import { japanPrefShort, provinceShort } from '../constants/regions';
import { areaOf, dayLabel } from './planFocus';
import { PlanHoldSheet } from './PlanHoldSheet';
import { useLongPress, usePullRefresh } from './touchList';
import { Icon } from './Icon';
import { ProtoSampleButton } from './ProtoSampleButton';
import page from './Page.module.css';
import styles from './MobilePlanList.module.css';

/** 하루의 대략적인 동선: 잇따르는 같은 지역은 하나로. 지역을 모르면 일정 이름 */
function routeOf(entries: PlanEntry[]): string[] {
  const out: string[] = [];
  for (const e of entries) {
    const name = areaOf(e) ?? e.place ?? e.name;
    if (out[out.length - 1] !== name) out.push(name);
  }
  return out;
}

/** 펼친 줄 맨 위의 개요 한 줄: 며칠 · 어디 · 몇 곳. 찾던 일정이 맞는지 알아보는 데 쓴다 */
function overviewOf(live: PlanEntry[], range: { start: string; end: string } | null): string {
  const nights = range ? Math.round((Date.parse(range.end) - Date.parse(range.start)) / 86_400_000) : 0;
  const regions = [...new Set(live.map((e) => (e.scope === 'overseas' ? japanPrefShort(e.regionCode) || e.country : provinceShort(e.regionCode))).filter(Boolean))];
  return [
    range && (nights ? `${nights}박 ${nights + 1}일` : '당일'),
    regions.length > 0 && regions.slice(0, 3).join(' · ') + (regions.length > 3 ? ` 외 ${regions.length - 3}곳` : ''),
    `일정 ${live.length}개`,
  ].filter(Boolean).join(', ');
}

/** 펼쳤을 때 보이는 날 수. 긴 여행이 목록을 밀어내지 않게 한다 */
const FOLD_DAYS = 5;

/** 다른 화면에 다녀와도 펼친 줄과 보던 자리를 그대로 둔다(앱을 켜 둔 동안만) */
const kept = { openId: null as string | null, top: 0 };

/**
 * 모바일 「목록」(시제품): 고르는 것이 목적이라 이름과 날짜만 둔다.
 * 누르면 아래로 펼쳐져 개요 한 줄과 날마다의 대략적인 동선만 보이고, 「일정 열기」로 들어간다.
 * 길게 누르면 이름 바꾸기 · 숨기기 · 삭제, 아래로 당기면 새로고침. 새로 만들기(+)는 헤더에 있다.
 */
export function MobilePlanList({ plans, currentId, uid, query, onQuery, onOpen }: {
  plans: Plan[];
  /** 하단 메뉴 첫 칸에 이어진 일정. 목록에서 강조한다 */
  currentId?: string;
  /** 로그인하지 않았으면 null */
  uid: string | null;
  /** 찾을 말. 목록이 짧아 찾기 칸을 두지 않으면 null */
  query: string | null;
  onQuery: (q: string) => void;
  onOpen: (id: string) => void;
}) {
  const [openId, setOpenId] = useState(kept.openId);
  const [heldId, setHeldId] = useState<string | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const press = useLongPress(setHeldId);
  useEffect(() => {
    kept.openId = openId;
  }, [openId]);
  useLayoutEffect(() => {
    const main = wrapRef.current?.closest('main');
    if (!main) return;
    main.scrollTop = kept.top;
    const onScroll = () => {
      kept.top = main.scrollTop;
    };
    main.addEventListener('scroll', onScroll, { passive: true });
    return () => main.removeEventListener('scroll', onScroll);
  }, []);
  const today = todayStr();
  const all = plans.map((plan) => ({ plan, range: planRange(plan) }));
  const word = query?.trim().toLowerCase() ?? '';
  const match = (p: Plan) => !word || [p.title, ...p.entries.flatMap((e) => [e.name, e.place, areaOf(e)])].some((t) => t?.toLowerCase().includes(word));
  const shown = all.filter((x) => !x.plan.hidden && match(x.plan));
  const start = (x: (typeof all)[number]) => x.range?.start ?? '';
  const now = shown.filter((x) => x.range && x.range.start <= today && today <= x.range.end);
  const next = shown.filter((x) => !x.range || x.range.start > today).sort((a, b) => (start(a) || '9').localeCompare(start(b) || '9'));
  const past = shown.filter((x) => x.range && x.range.end < today).sort((a, b) => start(b).localeCompare(start(a)));
  const hidden = all.filter((x) => x.plan.hidden && match(x.plan));
  const held = plans.find((p) => p.id === heldId);

  const refresh = async () => {
    if (!uid) return showToast('로그인하면 다른 기기와 맞춥니다');
    const r = await refreshPlansFromDrive();
    if (!r.cancelled) showToast(r.error ? `동기화 실패: ${r.error}` : `동기화 완료 (받음 ${r.pulled} · 올림 ${r.pushed})`);
  };
  const pull = usePullRefresh(wrapRef, refresh);

  const group = (title: string, items: typeof all) =>
    items.length > 0 && (
      <section>
        <h2 className={styles.groupName}>{title}</h2>
        <ul className={styles.list}>
          {items.map(({ plan, range }) => {
            const open = openId === plan.id;
            const live = plan.entries.filter((e) => !e.cancelled);
            const days = [...new Set(live.map((e) => e.date))].sort();
            return (
              <li key={plan.id} className={`${open ? styles.open : ''} ${plan.id === currentId ? styles.current : ''}`}>
                <button type="button" className={styles.row} aria-expanded={open} aria-current={plan.id === currentId || undefined} {...press(plan.id, () => setOpenId(open ? null : plan.id))}>
                  <span className={styles.name}>{plan.title || '(제목 없음)'}</span>
                  <span className={styles.date}>
                    {range ? `${range.start.slice(0, 4) === today.slice(0, 4) ? '' : `${range.start.slice(2, 4)}.`}${Number(range.start.slice(5, 7))}.${Number(range.start.slice(8))}` : '날짜 없음'}
                  </span>
                  <span className={styles.chev}><Icon name="chevr" /></span>
                </button>
                <div className={styles.fold}>
                  <div className={styles.foldIn}>
                    <p className={styles.overview}>{overviewOf(live, range)}</p>
                    <ol className={styles.days}>
                      {days.slice(0, FOLD_DAYS).map((d) => (
                        <li key={d} className={d === today ? styles.today : undefined}>
                          <span className={styles.day}>{dayLabel(d)}</span>
                          <span className={styles.route}>{routeOf(live.filter((e) => e.date === d)).join(' → ')}</span>
                        </li>
                      ))}
                      {days.length > FOLD_DAYS && <li><span className={styles.day}>외 {days.length - FOLD_DAYS}일</span></li>}
                    </ol>
                    <button type="button" className={styles.go} onClick={() => onOpen(plan.id)}>
                      일정 열기
                    </button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      </section>
    );

  return (
    <div ref={wrapRef} className={styles.wrap}>
      <div ref={pull.ref} className={styles.pull} data-state={pull.state} role="status" aria-label={pull.state === 'busy' ? '받는 중' : undefined}>
        <span className={styles.spinner} aria-hidden="true">{Array.from({ length: 8 }, (_, i) => <i key={i} />)}</span>
      </div>
      {query !== null && (
        <div className={styles.search}>
          <label>
            <Icon name="search" />
            <input type="search" enterKeyHint="search" value={query} placeholder="이름 · 장소" aria-label="일정 찾기"
              onChange={(e) => onQuery(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
          </label>
          {query && <button type="button" onClick={() => onQuery('')}>취소</button>}
        </div>
      )}
      {shown.length === 0 && <p className={page.muted}>{word ? '찾는 일정이 없습니다.' : '아직 일정이 없습니다. 오른쪽 위 + 로 만듭니다.'}</p>}
      {import.meta.env.DEV && plans.length === 0 && <ProtoSampleButton />}
      {group('진행 중', now)}
      {group('다가오는 일정', next)}
      {group('지난 일정', past)}
      {hidden.length > 0 && (
        <details className={styles.hidden}>
          <summary>숨긴 일정 {hidden.length}개</summary>
          {group('', hidden)}
        </details>
      )}
      {held && <PlanHoldSheet key={held.id} uid={uid ?? ''} plan={held} onClose={() => setHeldId(null)} />}
    </div>
  );
}
