/**
 * 건수를 다섯 단계로 나눈다. 0건은 0단계, 나머지는 그때그때 가장 많은 값을 네 등분해 1~4단계.
 * 지도와 히스토리 그래프가 함께 쓴다.
 */
export function levelOf(count: number, max: number): number {
  if (count <= 0 || max <= 0) return 0;
  return Math.min(4, Math.max(1, Math.ceil((count / max) * 4)));
}

export const LEVEL_FILL = [
  'var(--sunken)',
  'color-mix(in srgb, var(--accent) 25%, var(--surface))',
  'color-mix(in srgb, var(--accent) 50%, var(--surface))',
  'color-mix(in srgb, var(--accent) 75%, var(--surface))',
  'var(--accent)',
];

/** 단계마다 실제 건수 범위(범례용). */
export function levelRanges(max: number): string[] {
  const out = ['0'];
  for (let l = 1; l <= 4; l++) {
    const lo = Math.floor(((l - 1) / 4) * max) + 1;
    const hi = Math.floor((l / 4) * max);
    out.push(hi < lo ? '—' : lo === hi ? `${lo}` : `${lo}–${hi}`);
  }
  return out;
}
