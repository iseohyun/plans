/**
 * 경로 · 노선 이름표 자리 정하기(사용자 결정, 2026-12-31). 화면 px 기준.
 * - 이름표는 선 위가 아니라 선 옆에 놓는다. 자기 선은 물론 보이는 다른 선 · 점 · 이름표도 덮지 않는다.
 * - 그런 자리가 없으면 이름을 그리지 않는다. 선이 이름보다 먼저다.
 */
import { overlaps, segHitsBox, type Box, type Seg } from './callouts';

export type Pt = readonly number[];

/** 글 너비 어림(화면 px): 한글 · 한자는 넓게, 숫자 · 영문은 좁게 */
export const textWidth = (t: string, fs = 11.5) =>
  [...t].reduce((w, c) => w + (c.charCodeAt(0) > 0x1100 ? fs : fs * 0.56), 0);

const CELL = 48;
/** 이보다 많은 칸에 걸치는 긴 선분은 칸에 나누지 않고 따로 본다 */
const MANY_CELLS = 200;

/** 화면에 보이는 선들. 어떤 사각형이 선을 덮는지 빨리 답한다 */
export class PathIndex {
  private cells = new Map<string, Seg[]>();
  private long: Seg[] = [];

  /** clip 밖의 선분은 담지 않는다 */
  constructor(private clip: Box | null = null) {}

  /** 점을 잇는 선. scale은 점 좌표를 화면 px로 바꾸는 배율 */
  add(pts: readonly Pt[], scale = 1) {
    let last: Pt | null = null;
    for (let i = 0; i < pts.length; i++) {
      const q = [pts[i][0] * scale, pts[i][1] * scale];
      // 1.5px보다 촘촘한 점은 건너뛴다(끝점은 남긴다)
      if (last && i < pts.length - 1 && Math.abs(q[0] - last[0]) < 1.5 && Math.abs(q[1] - last[1]) < 1.5) continue;
      if (last) this.addSeg([last[0], last[1], q[0], q[1]]);
      last = q;
    }
  }

  private addSeg(s: Seg) {
    const c = this.clip;
    let [x0, x1] = [Math.min(s[0], s[2]), Math.max(s[0], s[2])];
    let [y0, y1] = [Math.min(s[1], s[3]), Math.max(s[1], s[3])];
    if (c) {
      if (x1 < c.x0 || x0 > c.x1 || y1 < c.y0 || y0 > c.y1) return;
      x0 = Math.max(x0, c.x0); x1 = Math.min(x1, c.x1); y0 = Math.max(y0, c.y0); y1 = Math.min(y1, c.y1);
    }
    const [i0, i1, j0, j1] = [x0, x1, y0, y1].map((v) => Math.floor(v / CELL));
    if ((i1 - i0 + 1) * (j1 - j0 + 1) > MANY_CELLS) {
      this.long.push(s);
      return;
    }
    for (let i = i0; i <= i1; i++) {
      for (let j = j0; j <= j1; j++) {
        const key = `${i},${j}`;
        const cell = this.cells.get(key);
        if (cell) cell.push(s);
        else this.cells.set(key, [s]);
      }
    }
  }

  /** 사각형이 선에 닿는지. pad는 선 굵기 몫의 여유 */
  hits(b: Box, pad = 0): boolean {
    const box = pad ? { x0: b.x0 - pad, y0: b.y0 - pad, x1: b.x1 + pad, y1: b.y1 + pad } : b;
    if (this.long.some((s) => segHitsBox(s, box))) return true;
    for (let i = Math.floor(box.x0 / CELL); i <= Math.floor(box.x1 / CELL); i++) {
      for (let j = Math.floor(box.y0 / CELL); j <= Math.floor(box.y1 / CELL); j++) {
        if (this.cells.get(`${i},${j}`)?.some((s) => segHitsBox(s, box))) return true;
      }
    }
    return false;
  }
}

/** 선 반 굵기 + 글자 테두리 몫 */
export const LINE_PAD = 4;
/** 선에서 이름표까지 띄우는 거리(가까운 것부터) */
const GAPS = [2, 9];
/** 이름표를 놓아 볼 자리의 간격 · 최대 수 */
const STEP = 28;
const MAX_TRIES = 30;

export interface Beside {
  /** 이름표 가운데 */
  x: number;
  y: number;
  box: Box;
}

const inBox = (b: Box, k: Box) => b.x0 >= k.x0 && b.x1 <= k.x1 && b.y0 >= k.y0 && b.y1 <= k.y1;

/** 선을 따라 고른 간격의 점과 그 자리의 방향 */
function anchorsOf(path: readonly Pt[], scale: number, keep: Box | null) {
  const out: { x: number; y: number; dx: number; dy: number }[] = [];
  let total = 0;
  for (let i = 1; i < path.length; i++) total += Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]) * scale;
  if (!total) return out;
  // 가운데에도 점이 오도록 칸 수를 짝수로
  const n = Math.max(2, 2 * Math.round(total / STEP / 2));
  const step = total / n;
  let next = step;
  let run = 0;
  for (let i = 1; i < path.length; i++) {
    const [ax, ay] = [path[i - 1][0] * scale, path[i - 1][1] * scale];
    const [bx, by] = [path[i][0] * scale, path[i][1] * scale];
    const len = Math.hypot(bx - ax, by - ay);
    if (!len) continue;
    // 화면에서 먼 긴 선분의 점은 세지 않고 넘긴다
    const far = keep && (Math.max(ax, bx) < keep.x0 || Math.min(ax, bx) > keep.x1 || Math.max(ay, by) < keep.y0 || Math.min(ay, by) > keep.y1);
    if (far) {
      if (run + len >= next) next += Math.ceil((run + len - next) / step + 1e-9) * step;
    } else {
      for (; next <= run + len + 1e-6 && next < total - 1e-6; next += step) {
        const t = (next - run) / len;
        const [x, y] = [ax + (bx - ax) * t, ay + (by - ay) * t];
        if (!keep || (x >= keep.x0 && x <= keep.x1 && y >= keep.y0 && y <= keep.y1)) out.push({ x, y, dx: (bx - ax) / len, dy: (by - ay) / len });
      }
    }
    run += len;
  }
  return out;
}

/**
 * 선 옆에 w×h 이름표를 놓을 자리. 보이는 부분의 가운데부터 양 끝으로 찾고, 없으면 null(이름을 그리지 않는다).
 * path × scale은 화면 px, lines는 덮으면 안 되는 선 모두(자기 선 포함), taken은 이미 놓인 점 · 이름표, keep은 이름표가 들어갈 범위.
 */
export function placeBeside(
  path: readonly Pt[],
  scale: number,
  size: { w: number; h: number },
  lines: readonly PathIndex[],
  taken: readonly Box[],
  keep: Box | null = null,
): Beside | null {
  const all = anchorsOf(path, scale, keep);
  const mid = (all.length - 1) / 2;
  const every = Math.max(1, Math.ceil(all.length / MAX_TRIES));
  const order = all
    .map((a, i) => ({ a, far: Math.abs(i - mid), i }))
    .sort((p, q) => p.far - q.far || p.i - q.i)
    .filter((_, k) => k % every === 0);
  const { w, h } = size;
  for (const gap of GAPS) {
    for (const { a } of order) {
      // 선에 수직인 두 쪽(위쪽 먼저), 그다음 바로 위 · 아래 · 오른쪽 · 왼쪽
      const up = a.dx > 0 || (a.dx === 0 && a.dy < 0) ? 1 : -1;
      const n: [number, number] = [a.dy * up, -a.dx * up];
      for (const [nx, ny] of [n, [-n[0], -n[1]], [0, -1], [0, 1], [1, 0], [-1, 0]] as [number, number][]) {
        const reach = (Math.abs(nx) * w + Math.abs(ny) * h) / 2 + LINE_PAD + gap;
        const [x, y] = [a.x + nx * reach, a.y + ny * reach];
        const box: Box = { x0: x - w / 2, y0: y - h / 2, x1: x + w / 2, y1: y + h / 2 };
        if (keep && !inBox(box, keep)) continue;
        if (taken.some((t) => overlaps(t, box)) || lines.some((l) => l.hits(box, LINE_PAD))) continue;
        return { x, y, box };
      }
    }
  }
  return null;
}

/** 역처럼 한 점의 이름: 오른쪽 위부터 네 귀퉁이와 양옆. 모두 선을 덮으면 null */
export function placeAtPoint(x: number, y: number, size: { w: number; h: number }, lines: readonly PathIndex[], taken: readonly Box[], r = 8): Beside | null {
  const { w, h } = size;
  for (const [sx, sy] of [[1, -1], [-1, -1], [1, 1], [-1, 1], [1, 0], [-1, 0], [0, -1], [0, 1]]) {
    const [cx, cy] = [x + sx * (w / 2 + r), y + sy * (h / 2 + (sx ? 2 : r))];
    const box: Box = { x0: cx - w / 2, y0: cy - h / 2, x1: cx + w / 2, y1: cy + h / 2 };
    if (taken.some((t) => overlaps(t, box)) || lines.some((l) => l.hits(box, LINE_PAD - 1))) continue;
    return { x: cx, y: cy, box };
  }
  return null;
}
