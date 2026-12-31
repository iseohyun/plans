import { japanPrefShort, provinceShort, seoulGuName } from '../constants/regions';
import { hasPoint, type Move, type PlanEntry, type Stay } from '../types/plan';
import { arrivals, moveOf, pathOf, type Party } from '../services/party';

/**
 * 플랜 화면에서 강조할 대상: 일정 하나, 또는 하루.
 * 타임라인과 지도가 같은 값을 받아, 마우스를 올리거나 고른 것만 진하게 보이고 나머지는 흐리게 둔다.
 */
export type Focus = { kind: 'entry'; id: string } | { kind: 'date'; date: string } | null;

export function inFocus(e: PlanEntry, f: Focus) {
  if (!f) return false;
  return f.kind === 'entry' ? e.id === f.id : e.date === f.date;
}

export const sameFocus = (a: Focus, b: Focus) =>
  a === b || (!!a && !!b && a.kind === b.kind && (a.kind === 'entry' ? a.id === (b as { id: string }).id : a.date === (b as { date: string }).date));

/** 도(道) 단위 광역 코드: 시 · 군(거제시 · 양산시 · 포항시 등)을 2단계 대표 행정지역명으로 우선한다 */
const PROVINCE_DO_CODES = new Set(['31', '32', '33', '34', '35', '36', '37', '38', '39', '41', '42', '43', '44', '45', '46', '47', '48', '50', '51', '52']);

/** 접미사(시·군) 없이 적히거나 영문으로 적힌 주요 국내 2단계 행정구역 정규화 표 */
const LEVEL2_ALIASES: Record<string, string> = {
  거제: '거제시', geoje: '거제시',
  양산: '양산시', yangsan: '양산시',
  통영: '통영시', tongyeong: '통영시',
  창원: '창원시', changwon: '창원시',
  김해: '김해시', gimhae: '김해시',
  진주: '진주시', jinju: '진주시',
  사천: '사천시', sacheon: '사천시',
  남해: '남해군', namhae: '남해군',
  하동: '하동군', hadong: '하동군',
  포항: '포항시', pohang: '포항시',
  경주: '경주시', gyeongju: '경주시',
  안동: '안동시', andong: '안동시',
  구미: '구미시', gumi: '구미시',
  영덕: '영덕군', 울진: '울진군', 울릉: '울릉군',
  여수: '여수시', yeosu: '여수시',
  순천: '순천시', suncheon: '순천시',
  목포: '목포시', mokpo: '목포시',
  담양: '담양군', 보성: '보성군', 완도: '완도군',
  전주: '전주시', jeonju: '전주시',
  군산: '군산시', 익산: '익산시', 남원: '남원시',
  강릉: '강릉시', gangneung: '강릉시',
  속초: '속초시', sokcho: '속초시',
  춘천: '춘천시', chuncheon: '춘천시',
  원주: '원주시', 양양: '양양군', 평창: '평창군', 고성: '고성군', 정선: '정선군',
  수원: '수원시', 성남: '성남시', 분당: '성남시', 용인: '용인시', 고양: '고양시', 파주: '파주시',
  가평: '가평군', 양평: '양평군', 화성: '화성시', 평택: '평택시', 이천: '이천시', 여주: '여주시',
  천안: '천안시', 아산: '아산시', 공주: '공주시', 부여: '부여군', 보령: '보령시', 태안: '태안군',
  청주: '청주시', 충주: '충주시', 제천: '제천시', 단양: '단양군',
  제주: '제주시', jeju: '제주시',
  서귀포: '서귀포시', seogwipo: '서귀포시',
};

/** 2단계 행정지역명(시 · 군 · 구, 예: 거제시 · 양산시 · 종로구 · 해운대구) 추출 */
function level2AreaOf(e: PlanEntry): string | null {
  const own = e.area?.trim();
  if (own) return own;
  if (e.scope === 'overseas') return japanPrefShort(e.regionCode) || e.country || '국외';
  const gu = seoulGuName(e.sigunguCode);
  if (gu) return gu;
  const srcText = [e.address, e.place, e.name].filter(Boolean).join(' ');
  const words = srcText.split(/[\s,·()[\]→\-/]+/).filter(Boolean);
  const pick = (re: RegExp) => {
    for (const w of words) {
      if (/(특별|광역|자치)/.test(w)) continue;
      const m = w.match(re);
      if (m && m[1]) return m[0];
    }
    return null;
  };
  if (e.regionCode === '11') {
    const g = pick(/^([가-힣]{1,5})구$/);
    if (g) return g;
  }
  const isDo = !!e.regionCode && PROVINCE_DO_CODES.has(e.regionCode);
  const explicit = isDo
    ? (pick(/^([가-힣]{2,4})(?:시|군)$/) ?? pick(/^([가-힣]{1,5})구$/))
    : (pick(/^([가-힣]{1,5})구$/) ?? pick(/^([가-힣]{2,4})(?:시|군)$/));
  if (explicit) return explicit;
  // 접미사 생략("도장포 거제") · 영문("Geoje") 2단계 시·군 복원
  for (const w of words) {
    const mapped = LEVEL2_ALIASES[w] ?? LEVEL2_ALIASES[w.toLowerCase()];
    if (mapped) return mapped;
  }
  return null;
}

/** 3단계(동 · 읍 · 면 · 가 또는 세부 지명, 예: 도장포 · 학동 · 지세포 · 남포동 · 서면) 추출 */
function level3AreaOf(e: PlanEntry, lv2?: string | null): string | null {
  const own = e.area?.trim();
  if (own) return own;
  const lv2Stem = lv2 ? lv2.replace(/(?:시|군|구)$/, '') : '';
  const wordsOf = (s?: string) => (s ?? '').split(/[\s,·()[\]→\-/:]+/).filter(Boolean);
  const pickAdmin3 = (words: string[]) => {
    for (const w of words) {
      if (/(특별|광역|자치|고속도로|시내|일대|미상|추정|이동|관광|관람|식사|점심|저녁|아침|숙소|숙박|자차|유람선|선착장)/.test(w)) continue;
      const m = w.match(/^([가-힣]{1,5})\d*(동|읍|면|리|가)$/);
      if (m && m[1] && m[1] !== lv2Stem) return `${m[1]}${m[2]}`;
    }
    return null;
  };
  const addrWords = wordsOf(e.address);
  const placeWords = wordsOf(e.place);
  const nameWords = wordsOf(e.name);
  const admin3 = pickAdmin3(addrWords) ?? pickAdmin3(placeWords) ?? pickAdmin3(nameWords);
  if (admin3) return admin3;

  // 행정 동·읍·면이 없으면 주소/장소에서 2단계·광역·일반어가 아닌 첫 세부 지명 토큰(예: 도장포, 외도, 매미성, 지세포)
  const stopRe = /^(경남|경북|부산|서울|대구|인천|광주|대전|울산|세종|경기|강원|충북|충남|전북|전남|제주|자차|도보|유람선|선박|이동|관광|관람|점심|저녁|아침|식사|장소|일대|미상|추정|계속|귀항|승선|하선|해변|공원|역|집)$/;
  for (const w of [...addrWords, ...placeWords]) {
    if (!/^[가-힣]{2,6}$/.test(w)) continue;
    if (stopRe.test(w)) continue;
    if (lv2 && (w === lv2 || w === lv2Stem)) continue;
    if (LEVEL2_ALIASES[w]) continue;
    return w;
  }
  return null;
}

/** 주소 · 장소에서 세부 지역명(최소 2단계 시·군·구 우선, 광역시는 동·읍·면/구)을 추출한다 */
function localAreaOf(e: PlanEntry): string | null {
  const lv2 = level2AreaOf(e);
  if (e.scope === 'overseas') return lv2;
  const isDo = !!e.regionCode && PROVINCE_DO_CODES.has(e.regionCode);
  if (isDo) return lv2 ?? level3AreaOf(e, lv2);
  // 특별·광역시는 동·읍·면 또는 구
  return level3AreaOf(e, lv2) ?? lv2;
}

/**
 * 타임라인에 적는 지역 이름: 최소 2단계(시 · 군 · 구, 예: 거제시 · 양산시 · 종로구) 이상을 사용한다.
 */
export function areaOf(e: PlanEntry): string | null {
  const local = localAreaOf(e);
  if (local) return local;
  if (e.scope === 'domestic') return provinceShort(e.regionCode) || '국내';
  return null;
}

/** 광역 · 세부 조합 라벨(예: short='거제시', full='경남·거제시') */
export function areaLabelPairOf(e: PlanEntry): { short: string; full: string } | null {
  const own = e.area?.trim();
  if (own) return { short: own, full: own };
  if (e.scope === 'overseas') {
    const ov = japanPrefShort(e.regionCode) || e.country || '국외';
    return { short: ov, full: ov };
  }
  const prov = e.scope === 'domestic' ? provinceShort(e.regionCode) || '' : '';
  const local = localAreaOf(e) || '';
  if (prov && local && prov !== local) {
    return { short: local, full: `${prov}·${local}` };
  }
  const single = local || prov;
  return single ? { short: single, full: single } : null;
}

/** 두 점 사이 거리(km) */
function km(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** 두 날짜를 같은 숙소에서 묵으며 오간 것인지(두 날 모두 한 숙박의 체크인 ~ 체크아웃 전날. 체크아웃 날은 떠나는 날이라 넣지 않는다) */
function sameBase(stays: Stay[], d1: string, d2: string) {
  return stays.some((s) => s.checkIn <= d1 && d2 < s.checkOut);
}

/**
 * 타임라인 구간 나누기: 가까운 곳을 오간 일정은 한 구간으로 묶고, 「길게 옮겨 간」 곳에서만 끊는다.
 * - 얼마나 멀어야 끊는지는 여행 전체 크기에 맞춘다: 가장 먼 두 점 거리의 ¼(1.5 ~ 20km).
 *   서울 · 수원 · 분당을 오가는 여행(약 40km)이면 약 10km: 서초 · 종로 · 서울역은 한 구간, 서초 → 서현(약 12km)은 끊음.
 * - 지금 구간의 가운데(들른 점들의 평균)에서 다음 점까지 잰다. 같은 숙소에 묵는 날끼리는 두 배까지 묶는다
 *   (숙소를 거점으로 오가는 것). 숙소에는 아직 좌표가 없어 날짜로만 본다.
 * - 사람이 「지역명」(area)을 적은 일정은 그 이름이 구간을 정한다(같은 이름끼리만 한 구간).
 * - 위치가 없는 일정(교통편 등)은 앞 구간, 맨 앞이면 뒤 구간을 따른다.
 * 돌려주는 것: 일정마다 구간 번호와 그 구간의 이름.
 */
export function areaGroups(entries: PlanEntry[], booked: Stay[] = [], party: Party | null = null): { group: number; area: string; areaFull: string }[] {
  // 예약만 하고 들르지 않는 숙소는 거점이 아니다
  const stays = booked.filter((s) => s.visits?.length !== 0);
  const pts = entries.filter(hasPoint);
  let extent = 0;
  for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) extent = Math.max(extent, km(pts[i], pts[j]));
  const limit = Math.min(20, Math.max(1.5, extent / 4));

  type G = { members: PlanEntry[]; manual?: string; lat: number; lng: number; n: number; last?: PlanEntry };
  const groups: G[] = [];
  const idx: number[] = [];
  for (const e of entries) {
    const manual = e.area?.trim() || undefined;
    const cur = groups[groups.length - 1];
    const located = hasPoint(e);
    if (!located && !manual) {
      idx.push(cur ? groups.length - 1 : -1); // 맨 앞의 위치 없는 일정은 나중에 첫 구간으로
      if (cur) cur.members.push(e);
      continue;
    }
    let same = false;
    if (cur && (cur.n > 0 || cur.manual)) {
      if (manual || cur.manual) same = manual === cur.manual;
      else if (located) {
        const k = cur.last && sameBase(stays, cur.last.date, e.date) ? 2 : 1;
        same = km({ lat: cur.lat, lng: cur.lng }, e) <= limit * k;
      }
    }
    if (!same) groups.push({ members: [], manual, lat: 0, lng: 0, n: 0 });
    const g = groups[groups.length - 1];
    g.members.push(e);
    if (located) {
      g.lat = (g.lat * g.n + e.lat) / (g.n + 1);
      g.lng = (g.lng * g.n + e.lng) / (g.n + 1);
      g.n += 1;
    }
    g.last = e;
    idx.push(groups.length - 1);
  }
  if (!groups.length) return entries.map(() => ({ group: 0, area: '', areaFull: '' }));

  /** HH:MM → 분 단위 시각 */
  const toMin = (hhmm?: string): number | null => {
    if (!hhmm) return null;
    const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
    return m ? Number(m[1]) * 60 + Number(m[2]) : null;
  };
  /** 이동 중 위치(교통편) 및 숙박(체크인 · 체크아웃 · 숙소 이동) 여부 */
  const isExcludedForRep = (e: PlanEntry) =>
    !!e.transport || /체크인|체크아웃|check[- ]?in|check[- ]?out|숙소|숙박/i.test(e.name);

  /** 일정 하나의 추정 체류 시간(분): end-start → 같은 날 다음 일정 시각 차이(이동 시간 제외) → 기본 60분 */
  const durationOf = (e: PlanEntry): number => {
    const start = toMin(e.time);
    const end = toMin(e.end);
    if (start !== null && end !== null && end > start) return end - start;
    if (start !== null) {
      const i = entries.indexOf(e);
      const next = i >= 0 ? pathOf(entries.slice(i + 1), party, party?.lead(e))[0] : undefined;
      if (next && next.date === e.date) {
        const nextStart = toMin(next.time);
        if (nextStart !== null && nextStart > start) {
          const moveMin = next.move?.min ?? e.moveAfter?.min ?? 0;
          return Math.max(15, Math.min(360, nextStart - start - moveMin));
        }
      }
    }
    return 60;
  };

  // 같은 날짜에 걸친 숙소 주소에서 2단계 시·군·구 힌트 보강(일정 주소가 영문/미상일 때)
  const stayLv2ForDate = (date: string): string | null => {
    const st = stays.find((s) => s.checkIn <= date && date <= s.checkOut);
    if (!st?.address) return null;
    const m = st.address.match(/([가-힣]{2,4}(?:시|군|구))/);
    return m ? m[1] : null;
  };

  /** 구간 내 최장 체류 장소 기준으로 후보 라벨 추출 */
  const pickWeighted = (
    placed: PlanEntry[],
    extract: (m: PlanEntry) => { short: string; full: string } | null,
  ): { short: string; full: string } | null => {
    const items = placed
      .map((m) => ({ pair: extract(m), dur: durationOf(m) }))
      .filter((x): x is { pair: { short: string; full: string }; dur: number } => !!x.pair);
    if (!items.length) return null;
    const uniqShorts = [...new Set(items.map((x) => x.pair.short))];
    if (uniqShorts.length === 1) return items[0].pair;
    const durByShort = new Map<string, number>();
    for (const x of items) {
      durByShort.set(x.pair.short, (durByShort.get(x.pair.short) ?? 0) + x.dur);
    }
    const bestShort = uniqShorts.reduce(
      (best, a) => ((durByShort.get(a) ?? 0) > (durByShort.get(best) ?? 0) ? a : best),
      uniqShorts[0],
    );
    return items.find((x) => x.pair.short === bestShort)?.pair ?? { short: bestShort, full: bestShort };
  };

  // 1차 구간 이름: 최소 2단계(시 · 군 · 구, 예: 거제시 · 양산시 · 해운대구) 우선
  const groupPlaced = groups.map((g) => {
    const locatedAll = g.members.filter((m) => hasPoint(m) || m.address);
    const eligible = locatedAll.filter((m) => !isExcludedForRep(m));
    return eligible.length ? eligible : locatedAll;
  });

  const names = groups.map((g, gi) => {
    if (g.manual) return { short: g.manual, full: g.manual };
    const placed = groupPlaced[gi];
    const base = pickWeighted(placed, (m) => {
      const p = areaLabelPairOf(m);
      if (p && !PROVINCE_DO_CODES.has(m.regionCode ?? '') ) return p;
      const lv2 = level2AreaOf(m) ?? stayLv2ForDate(m.date);
      if (lv2) {
        const prov = m.scope === 'domestic' ? provinceShort(m.regionCode) || '' : '';
        return prov && prov !== lv2 ? { short: lv2, full: `${prov}·${lv2}` } : { short: lv2, full: lv2 };
      }
      return p;
    });
    return base ?? { short: '', full: '' };
  });

  // 2차 중복 해소(표준): 인접 구간이 같은 상위/2단계 지역(예: 경남→경남, 거제시→거제시)이면
  // 더 자세한 3단계 행정지역명(동·읍·면 또는 세부 지명: 도장포 · 학동 · 지세포 등)으로 자동 승격한다
  const refined = names.map((cur, gi) => {
    if (groups[gi].manual) return cur;
    const samePrev = gi > 0 && !!cur.short && names[gi - 1].short === cur.short;
    const sameNext = gi + 1 < names.length && !!cur.short && names[gi + 1].short === cur.short;
    if (!samePrev && !sameNext) return cur;
    const detail = pickWeighted(groupPlaced[gi], (m) => {
      const lv2 = level2AreaOf(m) ?? stayLv2ForDate(m.date) ?? cur.short;
      const lv3 = level3AreaOf(m, lv2);
      if (!lv3 || lv3 === cur.short) return null;
      return lv2 && lv2 !== lv3 ? { short: lv3, full: `${lv2}·${lv3}` } : { short: lv3, full: lv3 };
    });
    return detail ?? cur;
  });

  return idx.map((i) => {
    const g = i < 0 ? 0 : i;
    return { group: g, area: refined[g].short, areaFull: refined[g].full };
  });
}

const WEEK = ['일', '월', '화', '수', '목', '금', '토'];

/** 2026-12-11 → 12/11(금) */
export function dayLabel(date: string) {
  const [y, m, d] = date.split('-').map(Number);
  if (!y || !m || !d) return date;
  return `${String(m).padStart(2, '0')}/${String(d).padStart(2, '0')}(${WEEK[new Date(y, m - 1, d).getDay()]})`;
}

/** 타임라인에 보이는 이름: 이름(장소 이름), 식사는 끼니:식당(장소) */
export { entryTitle } from '../services/entryTitle';

/** 약 50m. 이보다 가까우면 같은 자리로 본다(같은 곳을 두 번 검색해 좌표가 조금 다를 때) */
const SAME_SPOT_DEG = 0.0005;

const sameSpot = (a: PlanEntry, b: PlanEntry) =>
  hasPoint(a) && hasPoint(b)
    ? Math.abs(a.lat! - b.lat!) < SAME_SPOT_DEG && Math.abs(a.lng! - b.lng!) < SAME_SPOT_DEG
    : !hasPoint(a) && !hasPoint(b);

/**
 * 이어진 일정: 바로 앞 일정과 장소 이름 · 위치가 같으면 새 약속이 아니라 그 약속이 이어지는 것으로 본다.
 * 이어진 일정의 id → 그 약속의 첫 일정. 타임라인은 이름(장소)을 줄이고, 지도는 새 번호 · 경로를 만들지 않는다.
 * 갈라진 일행은 같은 사람들이 이어서 하는 것만 이어진 일정이다.
 */
export function continuations(entries: PlanEntry[], party: Party | null = null) {
  const came = arrivals(entries, party);
  const root = new Map<string, PlanEntry>();
  entries.forEach((e, i) => {
    const p = came[i].length === 1 ? entries[came[i][0].from] : undefined;
    if (p && party && party.who(p).length !== party.who(e).length) return;
    const place = e.place?.trim();
    if (p && place && place === p.place?.trim() && sameSpot(e, p)) root.set(e.id, root.get(p.id) ?? p);
  });
  return root;
}

/** 약속 하나 = 첫 일정 + 이어진 일정들. 지도 번호와 재생은 이 단위로 센다. */
export interface Stop {
  root: PlanEntry;
  members: PlanEntry[];
}

export function stopsOf(entries: PlanEntry[], party: Party | null = null): Stop[] {
  const cont = continuations(entries, party);
  const stops: Stop[] = [];
  for (const e of entries) {
    const r = cont.get(e.id);
    if (r) stops.find((s) => s.root.id === r.id)?.members.push(e);
    else stops.push({ root: e, members: [e] });
  }
  return stops;
}

/** 약속 사이의 길: from번째에서 to번째 약속으로. 사람마다 자기 약속끼리만 잇는다(갈라져 오면 한 약속에 여럿, 대표의 것이 먼저) */
export interface StopLeg {
  from: number;
  to: number;
  move?: Move;
}

export function stopLegs(stops: Stop[], party: Party | null = null): StopLeg[] {
  return arrivals(stops.map((s) => s.root), party).flatMap((list, to) =>
    list.flatMap((a) => {
      if (a.from < 0) return [];
      const { members } = stops[to];
      const after = [...stops[a.from].members].reverse().find((m) => m.moveAfter);
      const mine = a.lead ? members.find((m) => m.move)?.move : moveOf(stops[to].root, a);
      // 앞 약속의 moveAfter는 그 약속의 대표가 떠나는 이동이다
      const left = after && (!party || a.people.includes(party.lead(after))) ? after.moveAfter : undefined;
      return [{ from: a.from, to, move: mine ?? left }];
    }),
  );
}

/**
 * 하루만 볼 때 지도에 남길 약속과 구간(사용자 결정, 2026-12-31). dates는 약속마다 걸친 날짜(첫 날짜가 도착한 날).
 * 그날 약속과, 그날 첫 약속으로 떠난 자리(전날 마지막 약속 · 숙소)를 남긴다. legs의 k는 k-1번째에서 k번째 약속으로 오는 구간.
 * 그날 약속이 지도에 하나도 없으면 null(가리지 않음).
 * path는 약속을 잇는 길(stopLegs). 없으면 차례대로 잇는다.
 */
export function dayStops(dates: string[][], day: string, path: Pick<StopLeg, 'from' | 'to'>[] = dates.map((_, k) => ({ from: k - 1, to: k }))): { stops: Set<number>; legs: Set<number> } | null {
  const stops = new Set<number>();
  const legs = new Set<number>();
  dates.forEach((ds, k) => {
    if (!ds.includes(day)) return;
    stops.add(k);
    if (ds[0] === day && path.some((l) => l.to === k && l.from >= 0)) legs.add(k);
  });
  if (!stops.size) return null;
  for (const l of path) if (legs.has(l.to) && l.from >= 0) stops.add(l.from);
  return { stops, legs };
}

export const stopInFocus = (s: Stop, f: Focus) => s.members.some((e) => inFocus(e, f));

/** 이어진 일정 줄에 덧붙일 말: 이름이 첫 일정 이름에 덧붙은 것이면 그 덧말(예: 「(하루 종일)」), 아예 다르면 이름 */
export function continuationNote(e: PlanEntry, root: PlanEntry) {
  const name = e.name.trim();
  const base = root.name.trim();
  if (name === base) return '';
  return name.startsWith(base) ? name.slice(base.length).trim() : name;
}
