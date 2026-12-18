/**
 * 색 계산: WCAG 대비, 섞기, 사용자 테마의 나머지 토큰.
 * 사용자 테마는 바탕 · 글자 · 강조 세 색만 고르고, 표면 · 선 · 흐린 글자 · 요일 · 경고 · 바다 같은 나머지는 여기서 계산한다.
 * 계산한 값은 :root의 style에 바로 넣는다(tokens.css의 테마 블록보다 우선).
 * 설정의 「지도 바다」(파랑 · 청록 · 회색 · 직접)도 fitSea로 지금 테마에 맞춘다(settings.ts).
 */

/** 사용자 테마로 고르는 세 색(#rrggbb) */
export interface CustomTheme {
  bg: string;
  fg: string;
  accent: string;
}

export const HEX_RE = /^#[0-9a-f]{6}$/i;
/** 글자 대비 기준(WCAG AA) */
export const AA_TEXT = 4.5;
/** 그림 · 선 · 단추 테두리 대비 기준(WCAG 1.4.11) */
export const AA_UI = 3;
/** 글자 대비 높은 기준(WCAG AAA) */
export const AAA_TEXT = 7;

type Rgb = [number, number, number];

function rgb(hex: string): Rgb {
  const h = hex.replace('#', '');
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as Rgb;
}

function toHex([r, g, b]: Rgb): string {
  return `#${[r, g, b].map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')}`;
}

/** a를 p만큼, b를 1 - p만큼 섞는다(sRGB 값 그대로, CSS color-mix와 같은 방식) */
export function mix(a: string, b: string, p: number): string {
  const A = rgb(a);
  const B = rgb(b);
  return toHex([0, 1, 2].map((i) => A[i] * p + B[i] * (1 - p)) as Rgb);
}

/** 상대 휘도(WCAG) 0 ~ 1 */
export function luminance(hex: string): number {
  const [r, g, b] = rgb(hex).map((c) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** 대비 1 ~ 21 */
export function contrast(a: string, b: string): number {
  const x = luminance(a);
  const y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** 어두운 바탕인지(흰 글자가 검은 글자보다 잘 보이는 바탕) */
export function isDark(bg: string): boolean {
  return contrast(bg, '#ffffff') > contrast(bg, '#000000');
}

/**
 * color를 against들과의 대비가 모두 target 이상이 될 때까지 toward 쪽으로 조금씩 옮긴다.
 * 이미 넘으면 그대로, 끝까지 옮겨도 모자라면 toward를 돌려준다.
 */
function fitToward(color: string, toward: string, against: string[], target: number): string {
  for (let p = 0; p <= 1.0001; p += 0.05) {
    const c = mix(toward, color, Math.min(1, p));
    if (against.every((a) => contrast(c, a) >= target)) return c;
  }
  return toward;
}

/** 바탕(against)과의 대비가 target 이상이 되게 color를 진하게(밝은 바탕) 또는 밝게(어두운 바탕) 맞춘다 */
export function fitContrast(color: string, against: string, target: number): string {
  return fitToward(color, isDark(against) ? '#ffffff' : '#000000', [against], target);
}

/** 「글자색 자동」: 바탕의 빛깔을 조금 띤 검정 · 흰색으로 7:1 이상 */
export function autoFg(bg: string): string {
  return isDark(bg) ? fitContrast(mix('#ffffff', bg, 0.9), bg, AAA_TEXT) : fitContrast(mix('#000000', bg, 0.86), bg, AAA_TEXT);
}

function toHsl([r, g, b]: Rgb): [number, number, number] {
  const [R, G, B] = [r / 255, g / 255, b / 255];
  const max = Math.max(R, G, B);
  const min = Math.min(R, G, B);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === R ? (G - B) / d + (G < B ? 6 : 0) : max === G ? (B - R) / d + 2 : (R - G) / d + 4;
  return [h / 6, s, l];
}

function fromHsl(h: number, s: number, l: number): Rgb {
  if (s === 0) return [l * 255, l * 255, l * 255];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const ch = (t: number) => {
    const u = t < 0 ? t + 1 : t > 1 ? t - 1 : t;
    if (u < 1 / 6) return p + (q - p) * 6 * u;
    if (u < 1 / 2) return q;
    if (u < 2 / 3) return p + (q - p) * (2 / 3 - u) * 6;
    return p;
  };
  return [ch(h + 1 / 3) * 255, ch(h) * 255, ch(h - 1 / 3) * 255];
}

/**
 * 「강조색 맞추기」: 빛깔과 맑기(HSL의 색상 · 채도)는 두고 밝기만 바꿔 바탕과 4.5:1 이상(강조색은 글자로도 쓴다).
 * 검정 · 흰색과 섞으면 탁해지므로 밝기만 옮긴다. 그래도 안 되면 검정 · 흰색 쪽으로.
 */
export function autoAccent(accent: string, bg: string): string {
  if (contrast(accent, bg) >= AA_TEXT) return accent;
  const [h, s, l] = toHsl(rgb(accent));
  const step = isDark(bg) ? 0.02 : -0.02;
  for (let i = 1; i <= 50; i++) {
    const nl = Math.min(1, Math.max(0, l + step * i));
    const c = toHex(fromHsl(h, s, nl));
    if (contrast(c, bg) >= AA_TEXT) return c;
    if (nl === 0 || nl === 1) break;
  }
  return fitContrast(accent, bg, AA_TEXT);
}

/** 사용자 테마의 :root 변수 이름 전부(지울 때도 쓴다) */
export const CUSTOM_VARS = [
  '--bg', '--surface', '--sunken', '--line', '--fg', '--muted', '--active', '--scrim',
  '--day-sun', '--day-sat', '--accent-theme', '--alert', '--danger', '--on-danger', '--map-sea-theme', '--map-edge', '--map-alert',
] as const;

/** 행정경계 지도의 바다가 땅(--sunken)과 갈라 보이는 대비. 어두운 테마는 땅이 거의 검정이라 더 크게(1.5:1 바다는 구분이 어려웠음) */
export const SEA_LAND = { light: 1.3, dark: 2 } as const;
/** 하늘색 바다: 밝게 · 어둡게 테마의 기본 바다(tokens.css)이자 사용자 테마 · 직접 고르기의 처음 색 */
export const SKY = { light: '#add2ec', dark: '#2d536e' } as const;

/** 바다 색을 맞출 때 보는 지금 테마의 색 */
export interface SeaContext {
  /** 어두운 테마인지 */
  dark: boolean;
  /** 땅(--sunken) */
  land: string;
  /** 바다를 건너는 표시: [경고(재생 점 · 지금 구간), 강조(경로 선)] */
  marks: string[];
  /** 출처 글자(--muted). 그 바탕은 표면 75% + 바다 */
  muted: string;
  surface: string;
}

/**
 * 바다 색 맞추기: 빛깔과 맑기(HSL의 색상 · 채도)는 두고 밝기만 옮겨, 처음 밝기에 가장 가까운 색을 고른다.
 * 1) 땅과 SEA_LAND 이상 · 경고와 강조 3:1 이상 · 출처 글자 4.5:1 이상 → 2) 땅 · 경고만 → 3) 땅만. 그래도 없으면 그대로.
 * 테마의 기본 바다(tokens.css)도 같은 기준으로 골랐다.
 */
export function fitSea(base: string, ctx: SeaContext): string {
  if (![base, ctx.land, ctx.muted, ctx.surface, ...ctx.marks].every((x) => HEX_RE.test(x))) return base;
  const landMin = SEA_LAND[ctx.dark ? 'dark' : 'light'];
  const landOk = (c: string) => contrast(c, ctx.land) >= landMin;
  const marksOk = (c: string, marks: string[]) => marks.every((m) => contrast(c, m) >= AA_UI);
  const textOk = (c: string) => contrast(ctx.muted, mix(ctx.surface, c, 0.75)) >= AA_TEXT;
  const tiers = [
    (c: string) => landOk(c) && marksOk(c, ctx.marks) && textOk(c),
    (c: string) => landOk(c) && marksOk(c, ctx.marks.slice(0, 1)),
    landOk,
  ];
  const [h, s, l0] = toHsl(rgb(base));
  const steps = Array.from({ length: 201 }, (_, i) => i / 200).sort((a, b) => Math.abs(a - l0) - Math.abs(b - l0));
  for (const ok of tiers) {
    if (ok(base)) return base;
    for (const l of steps) {
      const c = toHex(fromHsl(h, s, l));
      if (ok(c)) return c;
    }
  }
  return base;
}

/**
 * 세 색에서 테마 토큰 전부를 만든다. 반환: CSS 변수 이름 → 값, 그리고 'color-scheme'.
 * - 밝은 바탕: 표면은 흰색 쪽, 가라앉은 면은 글자 쪽으로 조금.
 * - 어두운 바탕: 표면은 글자 쪽으로 조금, 가라앉은 면은 검정 쪽.
 * - 흐린 글자 · 요일 · 경고는 바탕 · 표면 · 가라앉은 면 모두와 4.5:1이 되게 맞춘다.
 * - 바다는 하늘색(SKY)을 fitSea로 이 테마의 땅 · 경고 · 강조에 맞춘다.
 */
export function deriveTheme(c: CustomTheme): Record<string, string> {
  const dark = isDark(c.bg);
  const { bg, fg } = c;
  const surface = dark ? mix(fg, bg, 0.05) : mix('#ffffff', bg, 0.6);
  const sunken = dark ? mix('#000000', bg, 0.3) : mix(fg, bg, 0.06);
  const grounds = [bg, surface, sunken];
  const away = dark ? '#ffffff' : '#000000';
  const fit = (base: string) => fitToward(base, away, grounds, AA_TEXT);
  const alert = fit(dark ? '#ff8a80' : '#c62828');
  const muted = fitToward(mix(fg, bg, 0.62), fg, grounds, AA_TEXT);
  const sea = fitSea(dark ? SKY.dark : SKY.light, { dark, land: sunken, marks: [alert, c.accent], muted, surface });
  return {
    '--bg': bg,
    '--surface': surface,
    '--sunken': sunken,
    '--line': mix(fg, bg, dark ? 0.16 : 0.15),
    '--fg': fg,
    '--muted': muted,
    '--active': mix(fg, bg, dark ? 0.12 : 0.1),
    '--scrim': dark ? 'rgba(0, 0, 0, 0.6)' : 'rgba(0, 0, 0, 0.42)',
    '--day-sun': fit(dark ? '#f0958d' : '#b3261e'),
    '--day-sat': fit(dark ? '#8fb4ef' : '#2456a6'),
    '--accent-theme': c.accent,
    '--alert': alert,
    '--danger': fit(dark ? '#ff8a80' : '#c62828'),
    '--on-danger': dark ? '#000000' : '#ffffff',
    '--map-sea-theme': sea,
    '--map-edge': surface,
    // 거리 지도의 조각은 늘 밝으므로 어두운 바탕이면 밝은 테마의 빨강(tokens.css의 --map-alert)
    '--map-alert': dark ? '#d32f2f' : alert,
    'color-scheme': dark ? 'dark' : 'light',
  };
}

/** 편집 화면이 보여 줄 대비 두 가지 */
export function themeChecks(c: CustomTheme) {
  const fgBg = contrast(c.fg, c.bg);
  const accentBg = contrast(c.accent, c.bg);
  return { fgBg, accentBg, fgOk: fgBg >= AA_TEXT, accentOk: accentBg >= AA_UI };
}
