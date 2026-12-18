import { polygonsOf, type GeoFeature } from '../services/geo';

/*
 * 행정구역 지도의 면과 경계선(WebApp Common GUI 「지도」 「경계선 그리기」).
 *
 * - 면과 선을 따로: 면은 채우기만 하고, 경계선은 모든 면 위에 한 경로로 한 겹 그린다. 구역마다 테두리를 주면
 *   나중에 그린 이웃 면이 앞 테두리의 절반을 덮어 굵기가 들쭉날쭉하다.
 * - 공유 경계는 한 번: 고리를 선분으로 쪼개 같은 선분은 하나만 남기고, 갈림점 사이를 한 조각(arc)으로 잇는다.
 *   자료마다 한 번만 계산한다(buildEdges). 면의 고리도 이 조각을 이어 만든다. 이웃한 두 면과 그 사이 선이 같은 점을 쓰므로
 *   점을 덜어도 틈 · 겹침 · 이중선이 생기지 않는다.
 * - 점은 그릴 때 덜기: 화면에서 EDGE_MIN_PX보다 가까운 다음 점을 건너뛴다. 조각의 끝점은 남긴다. 확대하면 덜어 낸 점이 살아난다(drawEdges).
 * - 화면 밖은 빼기: 둘러싼 범위가 그릴 범위(화면 + 여유 EDGE_MARGIN_PX)를 벗어난 고리 · 조각은 그리지 않는다.
 * 곡선으로 다듬지 않는다(경계를 안쪽으로 끌어당겨 좁은 반도와 작은 섬을 지운다). 둥근 이음이면 1.2px 선에서 각이 보이지 않는다.
 */

/** 점을 덜 거리(화면 px): 앞에 남긴 점에서 이보다 가까운 다음 점은 건너뛴다 */
export const EDGE_MIN_PX = 1.2;
/** 화면 밖으로 이만큼(px)까지는 그린다 */
export const EDGE_MARGIN_PX = 20;

/** 구역 고리 하나: 조각 번호 차례(거꾸로 쓰는 조각은 ~번호)와 둘러싼 범위 [x0, y0, x1, y1](지도 좌표) */
export interface EdgeRing {
  arcs: number[];
  box: [number, number, number, number];
}

/** 한 단계(큰 구역 · 자세한 구역) 자료의 경계 위상 */
export interface EdgeTopo {
  /** 조각마다 지도 좌표 [x0, y0, x1, y1, …]. 갈림점 없이 한 바퀴 도는 조각(섬 · 홀로 선 구역)은 처음 점으로 돌아와 닫힌다 */
  arcs: Float64Array[];
  /** 조각마다 둘러싼 범위 x0, y0, x1, y1 */
  arcBox: Float64Array;
  /** 구역(받은 features 차례)마다 고리 */
  rings: EdgeRing[][];
}

/**
 * 경계 자료의 위상: 같은 선분은 하나만 남기고, 갈림점(닿는 선분이 둘이 아니거나 두 선분을 쓰는 고리가 바뀌는 점) 사이를
 * 한 조각으로 잇는다. 이웃 구역이 꼭짓점을 똑같이 공유해야 한 번이 된다(지도 자료 저장소가 위상으로 줄인 자료).
 * 공유하지 않는 곳은 양쪽 선이 따로 남는다. pt는 [경도, 위도] → 지도 좌표.
 */
export function buildEdges(features: GeoFeature[], pt: (c: number[]) => number[]): EdgeTopo {
  // 1. 점 번호(같은 좌표는 같은 점)와 지도 좌표
  const ids = new Map<string, number>();
  const xs: number[] = [];
  const ys: number[] = [];
  const idOf = (c: number[]) => {
    const key = `${c[0]},${c[1]}`;
    let id = ids.get(key);
    if (id === undefined) {
      id = xs.length;
      ids.set(key, id);
      const [x, y] = pt(c);
      xs.push(x);
      ys.push(y);
    }
    return id;
  };

  // 2. 고리 → 점 번호 차례. 잇달아 같은 점과 끝점 되풀이는 뺀다(끝점을 되풀이하지 않는 자료도 닫힌 고리로 읽는다)
  const ringIds: number[][] = [];
  const ringOwner: number[] = [];
  features.forEach((f, fi) => {
    for (const poly of polygonsOf(f)) {
      for (const r of poly) {
        const out: number[] = [];
        for (const c of r) {
          const id = idOf(c);
          if (out[out.length - 1] !== id) out.push(id);
        }
        while (out.length > 1 && out[0] === out[out.length - 1]) out.pop();
        if (out.length < 3) continue;
        ringIds.push(out);
        ringOwner.push(fi);
      }
    }
  });

  // 3. 선분: 같은 두 점을 잇는 선분은 하나. 쓰는 고리를 수 · 번호 합 · 번호 제곱 합으로 가린다(이웃이 바뀌는 곳 찾기)
  const N = xs.length;
  const segOf = new Map<number, number>();
  const sa: number[] = [];
  const sb: number[] = [];
  const use: number[] = [];
  const sum: number[] = [];
  const sq: number[] = [];
  const ringSegs = ringIds.map((r, ri) => {
    const k = ri + 1;
    return r.map((a, i) => {
      const b = r[(i + 1) % r.length];
      const key = a < b ? a * N + b : b * N + a;
      let s = segOf.get(key);
      if (s === undefined) {
        s = sa.length;
        segOf.set(key, s);
        sa.push(a);
        sb.push(b);
        use.push(0);
        sum.push(0);
        sq.push(0);
      }
      use[s]++;
      sum[s] += k;
      sq[s] += k * k;
      return s;
    });
  });
  const S = sa.length;

  // 4. 점마다 닿는 선분 수(둘까지는 번호도). 갈림점: 닿는 선분이 둘이 아니거나, 두 선분을 쓰는 고리가 다른 점
  const deg = new Int32Array(N);
  const adj0 = new Int32Array(N).fill(-1);
  const adj1 = new Int32Array(N).fill(-1);
  for (let s = 0; s < S; s++) {
    for (const p of [sa[s], sb[s]]) {
      if (deg[p] === 0) adj0[p] = s;
      else if (deg[p] === 1) adj1[p] = s;
      deg[p]++;
    }
  }
  const sameRings = (s: number, t: number) => use[s] === use[t] && sum[s] === sum[t] && sq[s] === sq[t];
  const junction = new Uint8Array(N);
  for (let p = 0; p < N; p++) if (deg[p] !== 2 || !sameRings(adj0[p], adj1[p])) junction[p] = 1;

  // 5. 조각: 갈림점에서 다음 갈림점까지 선분을 잇는다. 갈림점이 없는 고리는 한 바퀴를 한 조각으로(처음 점으로 닫힘)
  const segArc = new Int32Array(S).fill(-1);
  const arcIds: number[][] = [];
  const walk = (start: number, first: number) => {
    const a = arcIds.length;
    const pts = [start];
    let p = start;
    let s = first;
    for (;;) {
      segArc[s] = a;
      p = sa[s] === p ? sb[s] : sa[s];
      pts.push(p);
      if (junction[p]) break;
      s = adj0[p] === s ? adj1[p] : adj0[p];
      if (segArc[s] >= 0) break;
    }
    arcIds.push(pts);
  };
  for (let s = 0; s < S; s++) {
    if (segArc[s] >= 0) continue;
    if (junction[sa[s]]) walk(sa[s], s);
    else if (junction[sb[s]]) walk(sb[s], s);
  }
  for (let s = 0; s < S; s++) if (segArc[s] < 0) walk(sa[s], s);

  // 6. 고리 → 조각 차례: 갈림점에서 시작해 조각째로 건너뛴다. 조각과 맞지 않는 고리(자료가 이상한 곳)는 제 점으로 따로 조각을 만든다
  const ringArcs = ringIds.map((r, ri): number[] => {
    const segs = ringSegs[ri];
    const n = r.length;
    const start = r.findIndex((p) => junction[p] === 1);
    if (start < 0) {
      const a = segArc[segs[0]];
      if (arcIds[a].length - 1 === n) return [a];
    } else {
      const out: number[] = [];
      let i = 0;
      while (i < n) {
        const j = (start + i) % n;
        const a = segArc[segs[j]];
        const pts = arcIds[a];
        const m = pts.length - 1;
        const fwd = pts[0] === r[j] && pts[1] === r[(j + 1) % n];
        const back = !fwd && pts[m] === r[j] && pts[m - 1] === r[(j + 1) % n];
        if ((!fwd && !back) || r[(j + m) % n] !== (fwd ? pts[m] : pts[0])) break;
        out.push(fwd ? a : ~a);
        i += m;
      }
      if (i === n) return out;
    }
    arcIds.push([...r, r[0]]);
    return [arcIds.length - 1];
  });

  // 7. 조각 좌표 · 범위, 구역마다 고리
  const arcs = arcIds.map((pts) => {
    const a = new Float64Array(pts.length * 2);
    pts.forEach((p, i) => {
      a[i * 2] = xs[p];
      a[i * 2 + 1] = ys[p];
    });
    return a;
  });
  const arcBox = new Float64Array(arcs.length * 4);
  arcs.forEach((a, i) => {
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (let j = 0; j < a.length; j += 2) {
      x0 = Math.min(x0, a[j]);
      x1 = Math.max(x1, a[j]);
      y0 = Math.min(y0, a[j + 1]);
      y1 = Math.max(y1, a[j + 1]);
    }
    arcBox.set([x0, y0, x1, y1], i * 4);
  });
  const rings: EdgeRing[][] = features.map(() => []);
  ringArcs.forEach((refs, ri) => {
    const box: EdgeRing['box'] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const ref of refs) {
      const b = (ref < 0 ? ~ref : ref) * 4;
      box[0] = Math.min(box[0], arcBox[b]);
      box[1] = Math.min(box[1], arcBox[b + 1]);
      box[2] = Math.max(box[2], arcBox[b + 2]);
      box[3] = Math.max(box[3], arcBox[b + 3]);
    }
    rings[ringOwner[ri]].push({ arcs: refs, box });
  });
  return { arcs, arcBox, rings };
}

/** 다시 그릴 범위(지도 좌표, 화면 밖 여유 포함)와 점을 덜 거리 */
export interface EdgeFrame {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** 앞에 남긴 점에서 이보다 가까운(지도 좌표) 다음 점은 건너뛴다: 화면 EDGE_MIN_PX */
  tol: number;
  /** 좌표 소수 자리(화면 0.1px 안팎이 되게) */
  digits: number;
}

/**
 * 한 번 다시 그리기: 구역마다 면 경로(features 차례, 그릴 고리가 없으면 '')와 모든 경계선을 담은 경로 하나.
 * 조각마다 점을 한 번 덜어 면과 선이 같이 쓴다. 한 바퀴 도는 조각(작은 섬)은 덜어서 점 셋이 안 되면 고르게 셋을 남겨,
 * 화면에서 1px보다 작은 섬(독도 등)도 점으로 보인다.
 */
export function drawEdges(topo: EdgeTopo, fr: EdgeFrame): { fills: string[]; edges: string } {
  const { arcs, arcBox } = topo;
  const tol2 = fr.tol * fr.tol;
  const meets = (x0: number, y0: number, x1: number, y1: number) => x0 <= fr.x1 && x1 >= fr.x0 && y0 <= fr.y1 && y1 >= fr.y0;
  const thinned = new Map<number, number[]>();
  const thin = (i: number) => {
    const hit = thinned.get(i);
    if (hit) return hit;
    const a = arcs[i];
    const n = a.length / 2;
    let out = [a[0], a[1]];
    let lx = a[0];
    let ly = a[1];
    for (let j = 1; j < n - 1; j++) {
      const x = a[j * 2];
      const y = a[j * 2 + 1];
      if ((x - lx) ** 2 + (y - ly) ** 2 < tol2) continue;
      out.push(x, y);
      lx = x;
      ly = y;
    }
    out.push(a[n * 2 - 2], a[n * 2 - 1]);
    if (out.length < 8 && n >= 4 && a[0] === a[n * 2 - 2] && a[1] === a[n * 2 - 1]) {
      const k1 = Math.round((n - 1) / 3);
      const k2 = Math.round(((n - 1) * 2) / 3);
      out = [a[0], a[1], a[k1 * 2], a[k1 * 2 + 1], a[k2 * 2], a[k2 * 2 + 1], a[0], a[1]];
    }
    thinned.set(i, out);
    return out;
  };
  const num = (v: number) => v.toFixed(fr.digits);

  let edges = '';
  for (let i = 0; i < arcs.length; i++) {
    const b = i * 4;
    if (!meets(arcBox[b], arcBox[b + 1], arcBox[b + 2], arcBox[b + 3])) continue;
    const p = thin(i);
    edges += `M${num(p[0])},${num(p[1])}`;
    for (let j = 2; j < p.length; j += 2) edges += `L${num(p[j])},${num(p[j + 1])}`;
  }

  const fills = topo.rings.map((rings) => {
    let d = '';
    for (const ring of rings) {
      if (!meets(...ring.box)) continue;
      let k = 0;
      let part = '';
      ring.arcs.forEach((ref, ai) => {
        const p = thin(ref < 0 ? ~ref : ref);
        const m = p.length / 2;
        // 앞 조각의 끝점과 같은 첫 점, 고리의 처음 점으로 돌아오는 마지막 점(Z가 닫음)은 건너뛴다
        const end = ai === ring.arcs.length - 1 ? m - 1 : m;
        for (let t = k ? 1 : 0; t < end; t++) {
          const j = ref < 0 ? m - 1 - t : t;
          part += `${k ? 'L' : 'M'}${num(p[j * 2])},${num(p[j * 2 + 1])}`;
          k++;
        }
      });
      if (k >= 3) d += `${part}Z`;
    }
    return d;
  });
  return { fills, edges };
}
