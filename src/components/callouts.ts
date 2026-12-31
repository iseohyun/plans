/**
 * 행정구역 지도의 약속 글(장소 이름) 자리 정하기. 화면 px 기준이라 배율이 바뀔 때마다 다시 한다.
 * - 글은 점에서 떨어진 곳에 놓고, 빨간 끌줄(1px)이 점에서 글 밑줄 끝까지 잇는다.
 * - 글은 약속 점 · 이동선 · 다른 글 · 다른 끌줄을 덮지 않는다.
 * - 끌줄은 다른 점 · 다른 글을 지나지 않고, 다른 끌줄과 엇갈리거나 너무 붙지 않게 고른다.
 * - 놓을 자리가 없으면 그 글은 뺀다(올리면 보이는 설명은 그대로).
 */

export type Box = { x0: number; y0: number; x1: number; y1: number };
export const overlaps = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

/** 선분 [x1, y1, x2, y2] */
export type Seg = [number, number, number, number];

/** 약속 점 반지름 · 글 한 줄 높이(화면 px). RegionMap의 그림과 같게 */
export const DOT_R = 11;
export const LINE_PX = 14;
/** 점 가운데에서 밑줄 끝까지 거리 후보(가까운 것부터). 가장 가까워도 끌줄이 보일 만큼 띄운다 */
const RADII = [30, 44, 62, 84, 110, 140];
/** 방향 후보(도, 0이 오른쪽, 아래가 +). 왼쪽은 180 - 각도. 바로 위아래는 끌줄이 글 옆에 붙어 빼 둔다 */
const ANGLES = [0, -25, 25, -50, 50, -72, 72];
/** 글 둘레 여유(글자 테두리 몫) */
const PAD = 2;

export interface CalloutSpot {
  /** 점 자리(화면 px) */
  x: number;
  y: number;
  /** 보일 글 줄. 비었으면 글 없이 점만(다른 글이 피할 자리) */
  lines: string[];
  /** 먼저 자리를 줄 점(재생 중인 약속 · 강조한 약속) */
  first?: boolean;
}

export interface Callout {
  /** 밑줄 끝(끌줄이 닿는 곳) */
  ax: number;
  ay: number;
  /** 글이 놓인 쪽: 1 오른쪽(밑줄이 ax에서 오른쪽으로), -1 왼쪽 */
  side: 1 | -1;
  /** 밑줄 길이(가장 긴 줄의 너비 + 여백) */
  w: number;
  /** 끌줄이 점에서 떠나는 곳(점 가장자리) */
  p0: [number, number];
  /** 글이 차지한 사각형(여유 포함) */
  box: Box;
}

/** 선분 a와 b가 서로 가로지르는지(끝이 닿기만 하는 것은 아님) */
export function crosses(a: Seg, b: Seg) {
  const side = (s: Seg, x: number, y: number) => Math.sign((s[2] - s[0]) * (y - s[1]) - (s[3] - s[1]) * (x - s[0]));
  return side(b, a[0], a[1]) * side(b, a[2], a[3]) < 0 && side(a, b[0], b[1]) * side(a, b[2], b[3]) < 0;
}

/** 선분이 사각형에 닿는지(Liang–Barsky) */
export function segHitsBox([x1, y1, x2, y2]: Seg, b: Box) {
  let t0 = 0;
  let t1 = 1;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const p = [-dx, dx, -dy, dy];
  const q = [x1 - b.x0, b.x1 - x1, y1 - b.y0, b.y1 - y1];
  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) {
      if (q[i] < 0) return false;
      continue;
    }
    const t = q[i] / p[i];
    if (p[i] < 0) {
      if (t > t1) return false;
      if (t > t0) t0 = t;
    } else {
      if (t < t0) return false;
      if (t < t1) t1 = t;
    }
  }
  return true;
}

/** 점에서 선분까지 거리 */
export function distToSeg(px: number, py: number, [x1, y1, x2, y2]: Seg) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / len)) : 0;
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

/** 두 선분 사이 가장 가까운 거리(엇갈리면 0) */
function segGap(a: Seg, b: Seg) {
  if (crosses(a, b)) return 0;
  return Math.min(distToSeg(a[0], a[1], b), distToSeg(a[2], a[3], b), distToSeg(b[0], b[1], a), distToSeg(b[2], b[3], a));
}

const boxHitsCircle = (b: Box, cx: number, cy: number, r: number) => {
  const nx = Math.max(b.x0, Math.min(cx, b.x1));
  const ny = Math.max(b.y0, Math.min(cy, b.y1));
  return (nx - cx) ** 2 + (ny - cy) ** 2 < r * r;
};

/** 두 방향(라디안) 사이 각도 차(0~π) */
const angleGap = (a: number, b: number) => {
  const d = Math.abs(a - b) % (2 * Math.PI);
  return d > Math.PI ? 2 * Math.PI - d : d;
};

/**
 * 점마다 글 자리를 고른다. 이동선(routeSegs)은 화면 px 선분들, keep은 될 수 있으면 글을 둘 범위(처음 보기),
 * width는 글 한 줄의 너비(화면 px). covers가 참인 자리(지하철 노선을 덮음)는 화면 안에 다른 자리가 없을 때만 쓴다. 붐비는 점부터 고르고, 고르지 못한 점은 null.
 */
export function placeCallouts(spots: CalloutSpot[], routeSegs: Seg[], keep: Box | null, width: (t: string) => number, covers?: (b: Box) => boolean): (Callout | null)[] {
  const out: (Callout | null)[] = spots.map(() => null);
  const boxes: Box[] = [];
  const leaders: Seg[] = [];
  // 이동선 상자(빨리 거르기)
  const segBox = routeSegs.map(([x1, y1, x2, y2]) => ({ x0: Math.min(x1, x2), y0: Math.min(y1, y2), x1: Math.max(x1, x2), y1: Math.max(y1, y2) }));
  const touch = (a: Box, b: Box) => a.x0 <= b.x1 && b.x0 <= a.x1 && a.y0 <= b.y1 && b.y0 <= a.y1;
  // 점마다 거기서 나가는 이동선 방향: 끌줄이 이동선 위에 겹쳐 눕지 않게
  const ownDirs = spots.map(({ x, y }) =>
    routeSegs.flatMap(([x1, y1, x2, y2]) =>
      Math.hypot(x1 - x, y1 - y) < 1 ? [Math.atan2(y2 - y1, x2 - x1)] : Math.hypot(x2 - x, y2 - y) < 1 ? [Math.atan2(y1 - y2, x1 - x2)] : [],
    ),
  );
  const crowd = spots.map((s) => spots.filter((o) => o !== s && Math.hypot(o.x - s.x, o.y - s.y) < 80).length);
  // 붐비는 곳에서는 이웃 점들에서 멀어지는 쪽으로 글을 내보낸다(먼저 놓인 글이 뒤 점의 바깥 자리를 막지 않게)
  const away = spots.map((s) => {
    let vx = 0;
    let vy = 0;
    for (const o of spots) {
      const d2 = (s.x - o.x) ** 2 + (s.y - o.y) ** 2;
      if (o === s || d2 > 80 * 80 || d2 < 0.01) continue;
      vx += (s.x - o.x) / d2;
      vy += (s.y - o.y) / d2;
    }
    return Math.hypot(vx, vy) > 1e-4 ? Math.atan2(vy, vx) : null;
  });
  const order = spots
    .map((_, i) => i)
    .filter((i) => spots[i].lines.length)
    .sort((a, b) => Number(!!spots[b].first) - Number(!!spots[a].first) || crowd[b] - crowd[a] || a - b);

  for (const i of order) {
    const { x, y, lines } = spots[i];
    const w = Math.max(...lines.map(width)) + 6;
    // 글 높이: 마지막 줄 바탕선이 밑줄 5px 위, 한 줄은 바탕선 위로 10px쯤
    const h = (lines.length - 1) * LINE_PX + 15;
    let best: { cost: number; c: Callout } | null = null;
    for (const r of RADII) {
      // 가까운 거리에서 이미 좋은 자리를 찾았으면 더 멀리 볼 것 없다(거리가 곧 비용의 바탕)
      if (best && best.cost < r) break;
      for (const deg of ANGLES) {
        for (const side of [1, -1] as const) {
          const t = ((side > 0 ? deg : 180 - deg) * Math.PI) / 180;
          const ax = x + r * Math.cos(t);
          const ay = y + r * Math.sin(t);
          const box: Box =
            side > 0
              ? { x0: ax - PAD, y0: ay - h - PAD, x1: ax + w + PAD, y1: ay + 2 + PAD }
              : { x0: ax - w - PAD, y0: ay - h - PAD, x1: ax + PAD, y1: ay + 2 + PAD };
          const p0: [number, number] = [x + (DOT_R + 1) * Math.cos(t), y + (DOT_R + 1) * Math.sin(t)];
          const lead: Seg = [p0[0], p0[1], ax, ay];
          const leadBox = { x0: Math.min(p0[0], ax), y0: Math.min(p0[1], ay), x1: Math.max(p0[0], ax), y1: Math.max(p0[1], ay) };
          // 글은 점 · 이동선 · 다른 글 · 다른 끌줄을 덮지 않는다
          if (spots.some((o) => boxHitsCircle(box, o.x, o.y, DOT_R + 2))) continue;
          if (boxes.some((b) => overlaps(b, box))) continue;
          if (routeSegs.some((s, k) => touch(segBox[k], box) && segHitsBox(s, box))) continue;
          if (leaders.some((s) => segHitsBox(s, box))) continue;
          // 끌줄은 다른 점 · 다른 글을 지나지 않는다
          if (spots.some((o, j) => j !== i && distToSeg(o.x, o.y, lead) < DOT_R + 2)) continue;
          if (boxes.some((b) => segHitsBox(lead, b))) continue;
          let cost = r + (side < 0 ? 8 : 0) + Math.abs(deg) * 0.15;
          for (const s of leaders) {
            const gap = segGap(s, lead);
            if (gap === 0) cost += 400;
            else if (gap < 10) cost += 30;
          }
          routeSegs.forEach((s, k) => {
            if (touch(segBox[k], leadBox) && crosses(s, lead)) cost += 45;
          });
          if (ownDirs[i].some((d) => angleGap(d, t) < 0.26)) cost += 60;
          const out = away[i];
          if (out != null) cost += 18 * (1 - Math.cos(angleGap(out, t)));
          if (keep && (box.x0 < keep.x0 || box.x1 > keep.x1 || box.y0 < keep.y0 || box.y1 > keep.y1)) cost += 300;
          if ((!best || cost < best.cost) && covers?.(box)) cost += 250;
          if (!best || cost < best.cost) best = { cost, c: { ax, ay, side, w, p0, box } };
        }
      }
    }
    if (!best) continue;
    out[i] = best.c;
    boxes.push(best.c.box);
    leaders.push([best.c.p0[0], best.c.p0[1], best.c.ax, best.c.ay]);
  }
  return out;
}
