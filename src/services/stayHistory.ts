import type { Plan, Stay } from '../types/plan';
import { markByosFavoritesChanged } from './byosSettings';

/**
 * 이전 숙박 히스토리 수집 · 한글 초성 검색 · 즐겨찾기(★) 관리.
 * - 전체 플랜의 숙박 목록에서 상호명(별명)별 가장 최근 기록을 추출한다.
 * - 즐겨찾기한 숙소는 localStorage(plans_stay_favs_v1)에 저장해 다음 입력 시 상단에 우선 노출한다.
 */

const FAV_KEY = 'plans_stay_favs_v1';

const CHOSEONG = [
  'ㄱ', 'ㄲ', 'ㄴ', 'ㄷ', 'ㄸ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅃ',
  'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅉ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ',
];

const CHOSEONG_SET = new Set(CHOSEONG);

/** 한글 문자열의 초성 추출 (비한글 문자는 소문자로 유지) */
export function extractChoseong(text: string): string {
  let out = '';
  for (const ch of text) {
    const code = ch.charCodeAt(0);
    if (code >= 0xac00 && code <= 0xd7a3) {
      out += CHOSEONG[Math.floor((code - 0xac00) / 588)];
    } else {
      out += ch.toLowerCase();
    }
  }
  return out;
}

/** 검색어가 초성(및 공백)만으로 이루어졌는지 */
function isChoseongQuery(q: string): boolean {
  let hasCho = false;
  for (const ch of q) {
    if (ch === ' ') continue;
    if (CHOSEONG_SET.has(ch)) {
      hasCho = true;
    } else {
      return false;
    }
  }
  return hasCho;
}

/** 일반 부분 문자열 일치 + 한글 초성 일치(공백 무시 포함) */
export function matchesStayQuery(target: string, rawQuery: string): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;
  const normTarget = target.toLowerCase();
  if (normTarget.includes(q)) return true;
  const compactQ = q.replace(/\s+/g, '');
  if (normTarget.replace(/\s+/g, '').includes(compactQ)) return true;
  if (isChoseongQuery(q)) {
    const cho = extractChoseong(target);
    if (cho.includes(q) || cho.replace(/\s+/g, '').includes(compactQ)) return true;
  }
  return false;
}

export function loadFavoriteStays(): Set<string> {
  try {
    const raw = localStorage.getItem(FAV_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return new Set();
    return new Set(arr.filter((x): x is string => typeof x === 'string' && !!x.trim()));
  } catch {
    return new Set();
  }
}

export function saveFavoriteStays(favs: Set<string>): void {
  try {
    localStorage.setItem(FAV_KEY, JSON.stringify([...favs]));
  } catch {
    // localStorage 불가 환경 무시
  }
}

export function toggleFavoriteStay(name: string): Set<string> {
  const key = name.trim();
  const next = loadFavoriteStays();
  if (!key) return next;
  if (next.has(key)) next.delete(key);
  else next.add(key);
  saveFavoriteStays(next);
  markByosFavoritesChanged();
  return next;
}

export interface StayPreset {
  name: string;
  stay: Stay;
  favorite: boolean;
}

/**
 * 전체 플랜에서 이전 숙박 목록을 상호명(별명) 기준으로 중복 제거해 반환.
 * 정렬: 즐겨찾기(★) 우선 → 최근 체크인 역순 → 상호명 가나다순.
 */
export function collectStayPresets(plans: Plan[], favs: Set<string>): StayPreset[] {
  const byName = new Map<string, Stay>();
  for (const p of plans) {
    for (const st of p.stays ?? []) {
      const key = st.name.trim();
      if (!key) continue;
      const prev = byName.get(key);
      if (!prev || st.checkIn > prev.checkIn) {
        byName.set(key, st);
      }
    }
  }
  const list: StayPreset[] = [];
  for (const [name, stay] of byName.entries()) {
    list.push({ name, stay, favorite: favs.has(name) });
  }
  list.sort((a, b) => {
    if (a.favorite !== b.favorite) return a.favorite ? -1 : 1;
    if (a.stay.checkIn !== b.stay.checkIn) return b.stay.checkIn.localeCompare(a.stay.checkIn);
    return a.name.localeCompare(b.name, 'ko');
  });
  return list;
}
