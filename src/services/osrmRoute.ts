/**
 * OSRM (OpenStreetMap 기반 공개 라우팅) 자동차 도로망 경로 조회 + 경로 압축 · 캐싱.
 * - 표준(car-osrm-route-and-byos-cache): 자차 · 택시 이동 시 고속도로/국도뿐 아니라 시내 일반도로 · 이면도로 · 교차로 회전까지
 *   실제 도로망을 따라 폴리라인과 예상 거리 · 시간을 조회하고, BYOS JSON(`move.info.roadPts`)에 저장해 오프라인/재열람 시 재사용한다.
 * - 오프라인이거나 공개 서버 응답이 지연/실패하면 즉시 null을 반환해 정적 큰길 그래프(`services/roads.ts`)로 안전하게 폴백한다.
 * - 자료 출처: © OpenStreetMap contributors (ODbL) · Routing by Project OSRM (BSD-2-Clause).
 */

export interface OsrmPt {
  lat: number;
  lng: number;
}

export interface OsrmDriveRoute {
  distanceKm: number;
  durationMin: number;
  pts: OsrmPt[];
}

export type OsrmProfile = 'driving' | 'foot';

const OSRM_BASE = 'https://router.project-osrm.org/route/v1';
const TIMEOUT_MS = 5000;
const COOLDOWN_MS = 30_000;
/** Douglas-Peucker 간소화 허용 오차(약 8m). 교차로 회전·곡선을 유지하면서 BYOS 저장 용량을 1/5~1/10로 줄인다. */
const SIMPLIFY_TOL_DEG = 0.00008;
/** 단일 구간 최대 저장 점 수 상한 */
const MAX_POINTS = 280;
/** 출발/도착 좌표에서 가장 가까운 도로까지 이 거리(m)를 넘으면 차도 없는 섬·등산로로 판단해 경로 폐기 */
const MAX_SNAP_M = 1500;
/** 직선 거리 1.5km 이상에서 도로 경로가 직선의 이 배수를 넘으면 육로 비정상 우회(예: 섬→타 항구 페리 우회)로 판단해 폐기 */
const MAX_DETOUR_RATIO = 3.0;

function haversineM(a: OsrmPt, b: OsrmPt): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371008.8 * Math.asin(Math.min(1, Math.sqrt(s)));
}

const cache = new Map<string, OsrmDriveRoute[] | null>();
const inflight = new Map<string, Promise<OsrmDriveRoute[] | null>>();
let cooldownUntil = 0;

const round5 = (n: number) => Math.round(n * 1e5) / 1e5;
const keyOf = (profile: OsrmProfile, a: OsrmPt, b: OsrmPt) =>
  `${profile}:${a.lat.toFixed(4)},${a.lng.toFixed(4)}>${b.lat.toFixed(4)},${b.lng.toFixed(4)}`;

/** 점 p에서 선분 ab까지의 평면 수직 거리 제곱(경위도 근사) */
function sqSegDist(p: OsrmPt, a: OsrmPt, b: OsrmPt): number {
  let x = a.lng;
  let y = a.lat;
  let dx = b.lng - x;
  let dy = b.lat - y;
  if (dx !== 0 || dy !== 0) {
    const t = ((p.lng - x) * dx + (p.lat - y) * dy) / (dx * dx + dy * dy);
    if (t > 1) {
      x = b.lng;
      y = b.lat;
    } else if (t > 0) {
      x += dx * t;
      y += dy * t;
    }
  }
  dx = p.lng - x;
  dy = p.lat - y;
  return dx * dx + dy * dy;
}

/** Douglas-Peucker 경로 간소화 */
function simplify(pts: OsrmPt[], tol: number): OsrmPt[] {
  if (pts.length <= 2) return pts;
  const sqTol = tol * tol;
  const keep = new Uint8Array(pts.length);
  keep[0] = 1;
  keep[pts.length - 1] = 1;
  const stack: Array<[number, number]> = [[0, pts.length - 1]];
  while (stack.length) {
    const [first, last] = stack.pop()!;
    let maxSq = 0;
    let idx = -1;
    for (let i = first + 1; i < last; i++) {
      const d = sqSegDist(pts[i], pts[first], pts[last]);
      if (d > maxSq) {
        maxSq = d;
        idx = i;
      }
    }
    if (maxSq > sqTol && idx > 0) {
      keep[idx] = 1;
      stack.push([first, idx], [idx, last]);
    }
  }
  const out: OsrmPt[] = [];
  for (let i = 0; i < pts.length; i++) if (keep[i]) out.push(pts[i]);
  return out;
}

function compressPath(rawCoords: Array<[number, number]>): OsrmPt[] {
  const pts: OsrmPt[] = rawCoords.map(([lng, lat]) => ({ lat: round5(lat), lng: round5(lng) }));
  let out = simplify(pts, SIMPLIFY_TOL_DEG);
  // 장거리 고속도로 등 점이 너무 많으면 허용 오차를 단계적으로 넓혀 MAX_POINTS 이내로 압축
  let tol = SIMPLIFY_TOL_DEG * 2;
  while (out.length > MAX_POINTS && tol < 0.005) {
    out = simplify(out, tol);
    tol *= 1.8;
  }
  return out;
}

/**
 * OSRM 공개 라우팅 API로 두 좌표 사이 실제 도로 경로(자차 driving / 도보 foot)를 조회한다.
 * - 오프라인 · 타임아웃 · 오류 · 섬 스냅/비정상 우회 시 null 반환.
 */
export async function fetchOsrmRoutes(a: OsrmPt, b: OsrmPt, profile: OsrmProfile = 'driving'): Promise<OsrmDriveRoute[] | null> {
  // 30m 미만은 직선으로 충분
  if (Math.hypot(a.lat - b.lat, a.lng - b.lng) < 0.00028) return null;
  const key = keyOf(profile, a, b);
  if (cache.has(key)) return cache.get(key) ?? null;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return null;
  if (Date.now() < cooldownUntil) return null;

  const existing = inflight.get(key);
  if (existing) return existing;

  const task = (async (): Promise<OsrmDriveRoute[] | null> => {
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), TIMEOUT_MS) : null;
    try {
      const url = `${OSRM_BASE}/${profile}/${a.lng.toFixed(6)},${a.lat.toFixed(6)};${b.lng.toFixed(6)},${b.lat.toFixed(6)}?overview=full&geometries=geojson&alternatives=true`;
      const res = await fetch(url, { signal: ctrl?.signal });
      if (!res.ok) {
        if (res.status === 429 || res.status >= 500) cooldownUntil = Date.now() + COOLDOWN_MS;
        return null;
      }
      const json = (await res.json()) as {
        code?: string;
        waypoints?: Array<{ distance?: number }>;
        routes?: Array<{
          distance?: number;
          duration?: number;
          geometry?: { type?: string; coordinates?: Array<[number, number]> };
        }>;
      };
      if (json.code !== 'Ok' || !Array.isArray(json.routes) || !json.routes.length) {
        cache.set(key, null);
        return null;
      }
      const snapA = json.waypoints?.[0]?.distance ?? 0;
      const snapB = json.waypoints?.[1]?.distance ?? 0;
      if (snapA > MAX_SNAP_M || snapB > MAX_SNAP_M) {
        cache.set(key, null);
        return null;
      }
      const directM = haversineM(a, b);
      const parsed: OsrmDriveRoute[] = [];
      for (const r of json.routes) {
        const distM = r.distance ?? 0;
        if (directM >= 1500 && distM > directM * MAX_DETOUR_RATIO) continue;
        const coords = r.geometry?.coordinates;
        if (!Array.isArray(coords) || coords.length < 2) continue;
        const pts = compressPath(coords);
        if (pts.length < 2) continue;
        // OSRM 공개 데모 foot 프로필의 보행 시간이 과소/과대 추정될 수 있으므로 도보는 시속 4.3km 기준으로 보정
        const durMin =
          profile === 'foot'
            ? Math.max(1, Math.round(((distM / 1000) / 4.3) * 60))
            : Math.max(2, Math.round((r.duration ?? 0) / 60));
        parsed.push({
          distanceKm: Math.max(0.05, distM / 1000),
          durationMin: durMin,
          pts,
        });
      }
      const val = parsed.length ? parsed : null;
      cache.set(key, val);
      return val;
    } catch {
      cooldownUntil = Date.now() + COOLDOWN_MS;
      return null;
    } finally {
      if (timer) clearTimeout(timer);
      inflight.delete(key);
    }
  })();

  inflight.set(key, task);
  return task;
}

export const fetchOsrmDrivingRoutes = (a: OsrmPt, b: OsrmPt) => fetchOsrmRoutes(a, b, 'driving');
export const fetchOsrmWalkingRoutes = (a: OsrmPt, b: OsrmPt) => fetchOsrmRoutes(a, b, 'foot');

/** 최적 자동차 도로 경로의 좌표 배열만 반환 (실패/오프라인 시 null) */
export async function fetchOsrmDrivingPath(a: OsrmPt, b: OsrmPt): Promise<OsrmPt[] | null> {
  const routes = await fetchOsrmDrivingRoutes(a, b);
  return routes?.[0]?.pts ?? null;
}

/** 최적 도보 경로의 좌표 배열만 반환 (실패/오프라인 시 null) */
export async function fetchOsrmWalkingPath(a: OsrmPt, b: OsrmPt): Promise<OsrmPt[] | null> {
  const routes = await fetchOsrmWalkingRoutes(a, b);
  return routes?.[0]?.pts ?? null;
}
