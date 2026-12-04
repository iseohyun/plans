import type { Trip } from '../types/trip';

/** 오른쪽 사이드바에서 고르는 보기. 같은 데이터를 위치 또는 날짜로 자른다. */
export type LocKey = 'domestic' | 'seoul' | 'overseas';
export type ViewSel =
  | { kind: 'all' }
  | { kind: 'loc'; key: LocKey }
  | { kind: 'year'; year: number };

export const YEARS = [2026, 2027] as const;

export interface MenuNode {
  id: string;
  label: string;
  sel: ViewSel;
  children?: MenuNode[];
}

export const LOCATION_MENU: MenuNode[] = [
  {
    id: 'domestic',
    label: '국내',
    sel: { kind: 'loc', key: 'domestic' },
    children: [{ id: 'seoul', label: '서울', sel: { kind: 'loc', key: 'seoul' } }],
  },
  { id: 'overseas', label: '국외', sel: { kind: 'loc', key: 'overseas' } },
];

export const DATE_MENU: MenuNode[] = YEARS.map((y) => ({
  id: String(y),
  label: String(y),
  sel: { kind: 'year', year: y },
}));

export const SEOUL_CODE = '11';

export function selId(sel: ViewSel): string {
  if (sel.kind === 'all') return 'all';
  if (sel.kind === 'loc') return sel.key;
  return String(sel.year);
}

export function parseSel(id: string | undefined): ViewSel {
  if (id === 'domestic' || id === 'seoul' || id === 'overseas') return { kind: 'loc', key: id };
  const y = Number(id);
  if ((YEARS as readonly number[]).includes(y)) return { kind: 'year', year: y };
  return { kind: 'all' };
}

export function selLabel(sel: ViewSel): string {
  if (sel.kind === 'all') return '전체';
  if (sel.kind === 'year') return `${sel.year}년`;
  return { domestic: '국내', seoul: '국내 › 서울', overseas: '국외' }[sel.key];
}

export function matchesSel(trip: Trip, sel: ViewSel): boolean {
  if (sel.kind === 'all') return true;
  if (sel.kind === 'year') {
    const from = `${sel.year}-01-01`;
    const to = `${sel.year}-12-31`;
    return trip.startDate <= to && trip.endDate >= from;
  }
  if (sel.key === 'domestic') return trip.scope === 'domestic';
  if (sel.key === 'seoul') return trip.scope === 'domestic' && trip.regionCode === SEOUL_CODE;
  return trip.scope === 'overseas';
}
