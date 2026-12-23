import { createGeoStore, type GeoStore, type GeoStoreOptions, type PrefetchMode } from './geo-store';

/**
 * 행정경계 자료. 지도 그리기와 좌표 → 지역 판정이 함께 쓴다.
 * 국내 · 일본 경계, 세계지도, 큰길(services/roads.ts)은 앱에 묶지 않고 지도 자료 저장소(geo)에서 받는다(GEO_BASE · geoStore).
 */
export interface GeoFeature {
  properties: {
    /**
     * 행정 코드. 국내는 통계청 코드(11 서울, 11010 종로구), 일본은 전국지방공공단체 코드 앞에 jp를 붙인 것
     * (jp40 후쿠오카현, jp40133 福岡市中央区), 세계지도는 ISO 두 글자 소문자(kr · jp).
     */
    code: string;
    name: string;
    shortName?: string;
    /** 든 큰 구역의 코드: 서울 자치구는 11, 일본 시정촌은 jp40, 시도 · 도도부현은 나라 코드 */
    parent?: string;
    /**
     * 행정 단계: 0 나라 · 1 광역(시도 · 도도부현 · 주) · 2 기초(시군구 · 시정촌). 이름표를 배율에 따라 고를 때 쓴다.
     * 지도는 그린 큰 구역의 단계를 광역(1)으로 센다(서울 자치구 지도의 구 이름은 광역 크기). 비어 있으면 큰 구역 1, 자세한 구역 2
     */
    level?: number;
    center: [number, number];
    bbox: [number, number, number, number];
  };
  geometry: { type: 'Polygon' | 'MultiPolygon'; coordinates: number[][][] | number[][][][] };
}

/*
 * 경계 자료 열쇠 「나라/단계[/든 광역[/판]]」: 자료 저장소의 묶음 목록(manifest)에서 그 단계 · 광역 · 판의 파일을 고른다.
 * 판을 적지 않으면 자세한 판(detail).
 */
/** 국내 시도 17개(통계청 행정동 경계를 합친 것). 광주 · 전남은 2026-07 통합 전 경계로 나뉘어 있다 */
export const PROVINCES_GEO = 'kr/1';
/** 서울 자치구 25개. 서울 지도는 크게 보므로 더 자세한 판(fine) */
export const SEOUL_GU_GEO = 'kr/2/11/fine';
/**
 * 일본 도도부현 47개. 국토수치정보 행정구역 데이터(N03, 2026-01-01, 일본 국토교통성, CC BY 4.0)를 간략화한 가공본
 * (독도는 없다). 이 자료를 그린 화면에는 JAPAN_GEO_CREDIT를 적는다.
 */
export const JAPAN_PREFS_GEO = 'jp/1';
/** 일본 도도부현 하나의 시정촌 경계(jp40 → jp/2/jp40). 들른 현 것만 받는다 */
export const japanMunisGeo = (prefCode: string) => `jp/2/${prefCode}`;
/** 일본 경계를 그린 화면에 적는 출처(이용 규약이 정한 꼴: 출처와 가공했음을 함께) */
export const JAPAN_GEO_CREDIT = '出典：「国土数値情報（行政区域データ）」（国土交通省）をもとに加工';
/** 국내 경계의 출처(WebApp Common GUI 「지도 자료」의 「출처 표기」). 앱 정보에 적는다 */
export const KOREA_GEO_CREDIT = '행정구역: 통계청 SGIS(공공누리 제1유형) · 가공 vuski/admdongkor(CC BY 4.0)';

/** 경계 자료 열쇠를 나눈다 */
export function parseGeoKey(key: string) {
  const [country, level, parent, lod] = key.split('/');
  return { country, level: Number(level), parent: parent || undefined, lod: lod || 'detail' };
}

/** 경계 자료가 나라 하나를 통째로 덮으면(1단계) 그 나라 코드. 그 나라는 세계지도 대신 이 자료로 자세히 그린다 */
export function coveredCountry(key: string) {
  const { country, level } = parseGeoKey(key);
  return level === 1 ? country : undefined;
}

/**
 * 지도 자료 저장소(GitHub 공개 저장소 iseohyun/geo)의 GitHub Pages. 자료 목록(catalog.json)과 거기 적힌 파일만 받는다
 * (WebApp Common GUI 「지도 자료」의 「자료 저장소」). 주소는 이곳 한 군데에만 둔다.
 */
export const GEO_BASE = 'https://iseohyun.github.io/geo/';

type GeoCaches = NonNullable<GeoStoreOptions['cachesImpl']>;

/** Cache Storage를 메모리에 흉내 낸 것(창을 닫으면 사라짐). 받기 모듈이 쓰는 만큼만(match · put · keys · delete) */
export function memoryCacheStorage(): GeoCaches {
  const stores = new Map<string, Map<string, { body: ArrayBuffer; headers: [string, string][] }>>();
  const urlOf = (r: RequestInfo | URL) => (typeof r === 'string' ? r : r instanceof URL ? r.href : r.url);
  return {
    async open(name: string) {
      let s = stores.get(name);
      if (!s) stores.set(name, (s = new Map()));
      const m = s;
      const cache = {
        async match(r: RequestInfo | URL) {
          const hit = m.get(urlOf(r));
          return hit ? new Response(hit.body, { headers: hit.headers }) : undefined;
        },
        async put(r: RequestInfo | URL, res: Response) {
          m.set(urlOf(r), { body: await res.arrayBuffer(), headers: [...res.headers] });
        },
        async keys() {
          return [...m.keys()].map((url) => new Request(url));
        },
        async delete(r: RequestInfo | URL) {
          return m.delete(urlOf(r));
        },
      };
      return cache as unknown as Cache;
    },
    async delete(name: string) {
      return stores.delete(name);
    },
  };
}

/**
 * 받은 자료를 둘 곳: Cache Storage. 없거나(보안 연결이 아닌 주소) 열지 못하면(저장을 막은 창) 메모리에 두고,
 * 저장하다 실패하면(공간이 모자람) 저장만 건너뛴다. 어느 쪽이든 받은 자료로는 그대로 그린다.
 */
export function safeCacheStorage(real: GeoCaches | undefined): GeoCaches {
  const memory = memoryCacheStorage();
  let broken = !real;
  const guard = (c: Cache) =>
    ({
      match: c.match.bind(c),
      keys: c.keys.bind(c),
      delete: c.delete.bind(c),
      put: (r: RequestInfo | URL, res: Response) =>
        c.put(r, res).catch((err: unknown) => console.warn('[plans] 지도 자료를 저장하지 못했습니다(받은 자료로 그립니다)', err)),
    }) as unknown as Cache;
  return {
    async open(name: string) {
      if (!broken) {
        try {
          return guard(await real!.open(name));
        } catch (err) {
          broken = true;
          console.warn('[plans] Cache Storage를 쓸 수 없어 지도 자료를 메모리에 둡니다', err);
        }
      }
      return memory.open(name);
    },
    async delete(name: string) {
      const inMemory = await memory.delete(name);
      if (broken) return inMemory;
      return real!.delete(name).catch(() => inMemory);
    },
  };
}

/**
 * 미리 받기 설정(설정 「지도 미리 받기」)과 받기 소식을 받는 곳. services/mapPrefetch.ts가 connectGeoPrefetch로 잇는다.
 * 잇기 전(시험 · 공유 화면 등)에는 미리 받지 않고('never') 소식도 버린다. 이 파일은 그쪽을 부르지 않는다.
 */
const prefetchHooks: { getMode: () => PrefetchMode; onChange: NonNullable<GeoStoreOptions['onChange']> } = {
  getMode: () => 'never',
  onChange: () => {},
};
export const connectGeoPrefetch = (hooks: Partial<typeof prefetchHooks>) => void Object.assign(prefetchHooks, hooks);

/**
 * 자료 저장소에서 받는 곳(geo-store.js). 파일은 ?v=<hash>로 받아 hash가 목록과 같을 때만 Cache Storage(geo-v1)에 두고,
 * 새 판을 받지 못하면 저장한 옛 판을 쓴다. 받지 못한 파일은 30초 동안 다시 묻지 않고, 연결이 돌아오면(online) 바로 다시 묻는다.
 * 미리 받기는 위 prefetchHooks의 설정을 따르고, 지금 그릴 것은 이 값과 상관없이 바로 받는다.
 * 시험은 fetchImpl · cachesImpl 등을 바꿔 만든다.
 */
export const makeGeoStore = (options: Partial<GeoStoreOptions> = {}): GeoStore =>
  createGeoStore({
    base: GEO_BASE,
    getMode: () => prefetchHooks.getMode(),
    onChange: (e) => prefetchHooks.onChange(e),
    cachesImpl: safeCacheStorage(typeof caches === 'undefined' ? undefined : caches),
    ...options,
  });

let store: GeoStore | null = null;
/** 앱이 함께 쓰는 받는 곳(경계 · 세계지도 · 큰길). 처음 쓸 때 만든다 */
export const geoStore = () => (store ??= makeGeoStore());

/**
 * 세계지도에서 쓰는 판: 자세한 판(나라 244개, 화면 폭 경도 20°까지 맞게 줄임, 점 사이 약 2.3km).
 * 자료는 Natural Earth 1:10m 나라 경계(한국 시각, 퍼블릭 도메인)를 자료 저장소가 줄인 것이다.
 * 코드는 ISO 두 글자 소문자(kr · kp · jp · cn …), 이름은 한국어(name · shortName)와 영어(nameEn).
 */
export const WORLD_LOD = 'detail';

/** 세계지도. 행정구역 지도에 이웃 나라 땅을 흐리게 깐다. 받은 자료는 받기 모듈이 메모리에 두고 함께 쓰므로 고치지 않는다 */
export function loadWorld(): Promise<GeoFeature[]> {
  return geoStore().world(WORLD_LOD).then((g) => g.features as GeoFeature[]);
}

/** 주변국 행정구역 동적 수신 표준 임계치 (Common GUI map-neighbor-admin-dynamic) */
export const NEIGHBOR_MIN_PX_PER_DEG = 36;
export const NEIGHBOR_MAX_LNG_DEG = 24;
export const NEIGHBOR_MAX_LAT_DEG = 20;
export const NEIGHBOR_MAX_DETAIL_GZ = 900 * 1024;
export const NEIGHBOR_MAX_PER_VIEW = 6;
const NEIGHBOR_RETRY_MS = 30_000;

const neighborMemo = new Map<string, GeoFeature[] | null>();
const neighborInFlight = new Map<string, Promise<GeoFeature[] | null>>();
const neighborFailedAt = new Map<string, number>();

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => neighborFailedAt.clear());
}

/**
 * 화면에 일정 축척 이상으로 드러난 이웃 나라의 1단계(소국은 0단계) 행정구역을 동적 수신한다.
 * 대용량 나라(캐나다 · 러시아 등 > 900KB)는 lite로 자동 전환하고, 준비 안 된 나라는 예외 없이 null을 돌려준다.
 */
export function loadNeighborAdmin(cc: string): Promise<GeoFeature[] | null> {
  const code = cc.toLowerCase();
  if (neighborMemo.has(code)) return Promise.resolve(neighborMemo.get(code) ?? null);
  const failedAt = neighborFailedAt.get(code);
  if (failedAt && Date.now() - failedAt < NEIGHBOR_RETRY_MS) return Promise.resolve(null);
  const running = neighborInFlight.get(code);
  if (running) return running;
  const p = geoStore()
    .neighborAdmin(code, { maxDetailGz: NEIGHBOR_MAX_DETAIL_GZ })
    .then((g) => {
      const feats = (g?.features as GeoFeature[] | undefined) ?? null;
      if (feats && feats.length) {
        neighborMemo.set(code, feats);
        neighborFailedAt.delete(code);
        return feats;
      }
      // catalog에 준비되지 않은 나라(status: none)는 세션 동안 다시 묻지 않는다
      neighborMemo.set(code, null);
      return null;
    })
    .catch(() => {
      neighborFailedAt.set(code, Date.now());
      return null;
    })
    .finally(() => {
      neighborInFlight.delete(code);
    });
  neighborInFlight.set(code, p);
  return p;
}

/** 이미 메모리에 받아 둔 주변국 행정구역 스냅샷(새 마운트 시 즉시 표시용) */
export function cachedNeighborAdmins(): Record<string, GeoFeature[]> {
  const out: Record<string, GeoFeature[]> = {};
  for (const [k, v] of neighborMemo.entries()) if (v?.length) out[k] = v;
  return out;
}

const polyBoxCache = new WeakMap<GeoFeature, [number, number, number, number][]>();

/** 각 외곽 다각형 고리별 경계 상자 [w, s, e, n] (날짜변경선·해외영토를 낀 나라의 거짓 교차 방지) */
export function polyBoxesOf(f: GeoFeature): [number, number, number, number][] {
  let boxes = polyBoxCache.get(f);
  if (!boxes) {
    boxes = [];
    for (const poly of polygonsOf(f)) {
      const ring = poly[0];
      if (!ring || ring.length < 3) continue;
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const [x, y] of ring) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
      if (x1 > x0 && y1 > y0) boxes.push([x0, y0, x1, y1]);
    }
    polyBoxCache.set(f, boxes);
  }
  return boxes;
}

/** 개별 외곽 다각형 경계 상자 기준으로 사각형 [w, s, e, n]과 겹치는 면적 합 */
export function featureOverlapArea(f: GeoFeature, [vw, vs, ve, vn]: [number, number, number, number]): number {
  const [fw, fs, fe, fn] = f.properties.bbox;
  if (fe <= vw || fw >= ve || fn <= vs || fs >= vn) return 0;
  let area = 0;
  for (const [x0, y0, x1, y1] of polyBoxesOf(f)) {
    const ix0 = Math.max(x0, vw);
    const ix1 = Math.min(x1, ve);
    const iy0 = Math.max(y0, vs);
    const iy1 = Math.min(y1, vn);
    if (ix1 > ix0 && iy1 > iy0) area += (ix1 - ix0) * (iy1 - iy0);
  }
  return area;
}

/** 두 나라의 개별 외곽 다각형 경계 상자가 pad(도) 이내로 맞닿거나 겹치는지 판정 */
export function featuresNear(a: GeoFeature, b: GeoFeature, pad = 0.2): boolean {
  const [aw, as, ae, an] = a.properties.bbox;
  const [bw, bs, be, bn] = b.properties.bbox;
  if (ae + pad < bw || aw - pad > be || an + pad < bs || as - pad > bn) return false;
  const aBoxes = polyBoxesOf(a);
  const bBoxes = polyBoxesOf(b);
  for (const [ax0, ay0, ax1, ay1] of aBoxes) {
    const ew0 = ax0 - pad, es0 = ay0 - pad, ee0 = ax1 + pad, en0 = ay1 + pad;
    for (const [bx0, by0, bx1, by1] of bBoxes) {
      if (bx0 < ee0 && bx1 > ew0 && by0 < en0 && by1 > es0) return true;
    }
  }
  return false;
}

/** 현재 가시 영역(+15% 여유)과 실제로 겹치는 이웃 나라 코드를 가시 면적 큰 순으로 최대 limit개 고른다 */
export function pickVisibleNeighbors(
  world: GeoFeature[],
  [wLng, sLat, eLng, nLat]: [number, number, number, number],
  exclude: Set<string>,
  limit = NEIGHBOR_MAX_PER_VIEW,
): string[] {
  const padLng = Math.max(0.15, (eLng - wLng) * 0.15);
  const padLat = Math.max(0.15, (nLat - sLat) * 0.15);
  const box: [number, number, number, number] = [wLng - padLng, sLat - padLat, eLng + padLng, nLat + padLat];
  const cands: Array<{ code: string; area: number }> = [];
  for (const f of world) {
    const code = f.properties.code;
    if (!code || exclude.has(code)) continue;
    const area = featureOverlapArea(f, box);
    if (area <= 0) continue;
    cands.push({ code, area });
  }
  cands.sort((a, b) => b.area - a.area);
  return cands.slice(0, limit).map((c) => c.code);
}

/**
 * 경계 자료(열쇠 하나)의 구역들. 받은 자료는 받기 모듈이 메모리에 두고 함께 쓰므로 고치지 않는다.
 * 받지 못하면(처음인데 연결이 없음 · 자료 저장소에 닿지 않음) 원인은 콘솔에 남기고 읽기 쉬운 오류를 던진다.
 */
export function loadGeo(key: string): Promise<GeoFeature[]> {
  const { country, level, parent, lod } = parseGeoKey(key);
  return geoStore()
    .admin(country, { level, parent, lod })
    .then((g) => {
      if (!g) throw new Error(`자료 목록에 ${key} 경계가 없습니다`);
      return g.features as GeoFeature[];
    })
    .catch((err: unknown) => {
      console.warn('[plans] 경계 자료를 받지 못했습니다', key, err);
      throw new Error('지도 자료를 받지 못했습니다. 인터넷 연결을 확인해 주세요.');
    });
}

/** 다각형 목록(Polygon이면 하나, MultiPolygon이면 여럿). 각 다각형의 첫 고리가 바깥, 나머지는 구멍. */
export function polygonsOf(f: GeoFeature): number[][][][] {
  return (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates) as number[][][][];
}

/** 점(x, y)이 고리 안에 드는지(짝홀 규칙). 고리는 닫혀 있지 않아도 된다 */
export function inRing(x: number, y: number, ring: number[][]) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/**
 * 남한 영역을 거칠게 두른 다각형([경도, 위도]): 본토 · 제주 · 서해 섬 · 울릉도 · 독도를 넣고
 * 쓰시마 · 규슈 · 고토 · 북한(휴전선 북쪽)은 뺀다. 경계 자료를 받지 않고 바로(동기로) 국내인지 가를 때 쓴다.
 * 바다 쪽은 넉넉하게 잡았으니 해안 · 섬 근처의 국내 점은 다 들어오고, 이웃 나라 땅은 들어오지 않는다.
 */
const SOUTH_KOREA_AREA: [number, number][] = [
  [124.3, 38.1], [126.0, 37.75], [126.7, 37.95], [127.1, 38.3], [128.3, 38.65], [128.6, 38.75], // 서해 북쪽 · 휴전선
  [132.2, 37.6], [132.2, 36.9], [129.75, 35.35], [129.35, 34.95], // 동해(울릉도 · 독도) · 부산 앞바다
  [128.9, 34.65], [128.5, 34.0], [127.5, 33.6], [127.2, 32.9], // 쓰시마 서쪽 · 남해 · 제주 동쪽
  [125.9, 32.9], [124.9, 33.7], [124.4, 34.3], [124.3, 36.0], // 제주 남쪽 · 서해
];

/** 좌표가 남한 영역 안인지(위 다각형으로 거칠게) */
export const inSouthKorea = (lat: number, lng: number) => inRing(lng, lat, SOUTH_KOREA_AREA);

/** 점(경도 x, 위도 y)이 구역 안에 드는지 */
export function contains(f: GeoFeature, x: number, y: number) {
  const [x0, y0, x1, y1] = f.properties.bbox;
  if (x < x0 || x > x1 || y < y0 || y > y1) return false;
  return polygonsOf(f).some((poly) => inRing(x, y, poly[0]) && !poly.slice(1).some((hole) => inRing(x, y, hole)));
}

/** 점에서 구역 경계의 가장 가까운 꼭짓점까지 거리(도 단위, 경도는 위도에 맞춰 줄임) */
function distanceTo(f: GeoFeature, x: number, y: number) {
  const k = Math.cos((y * Math.PI) / 180);
  let best = Infinity;
  for (const poly of polygonsOf(f)) {
    for (const [px, py] of poly[0]) {
      const d = ((px - x) * k) ** 2 + (py - y) ** 2;
      if (d < best) best = d;
    }
  }
  return Math.sqrt(best);
}

/**
 * 고리를 사각형 [서, 남, 동, 북] 안으로 자른다(Sutherland–Hodgman). 사각형 밖 조각들은 사각형 가장자리를 따라 이어지므로
 * 칠하는 데에는 문제없다(가장자리는 화면 밖에 두고 쓴다). 다 밖이면 빈 배열
 */
export function clipRing(ring: number[][], [w, s, e, n]: number[]): number[][] {
  type Side = [(p: number[]) => boolean, (a: number[], b: number[]) => number[]];
  const sides: Side[] = [
    [(p) => p[0] >= w, (a, b) => [w, a[1] + ((w - a[0]) * (b[1] - a[1])) / (b[0] - a[0])]],
    [(p) => p[0] <= e, (a, b) => [e, a[1] + ((e - a[0]) * (b[1] - a[1])) / (b[0] - a[0])]],
    [(p) => p[1] >= s, (a, b) => [a[0] + ((s - a[1]) * (b[0] - a[0])) / (b[1] - a[1]), s]],
    [(p) => p[1] <= n, (a, b) => [a[0] + ((n - a[1]) * (b[0] - a[0])) / (b[1] - a[1]), n]],
  ];
  let pts = ring;
  for (const [inside, cut] of sides) {
    const out: number[][] = [];
    pts.forEach((cur, i) => {
      const prev = pts[(i + pts.length - 1) % pts.length];
      if (inside(cur)) {
        if (!inside(prev)) out.push(cut(prev, cur));
        out.push(cur);
      } else if (inside(prev)) out.push(cut(prev, cur));
    });
    pts = out;
    if (!pts.length) break;
  }
  return pts;
}

/** 점이 든 구역. 어느 구역에도 들지 않으면(바닷가 · 작은 섬) 가장 가까운 구역과 그 거리(도 단위) */
export function pickFeature(features: GeoFeature[], x: number, y: number): { feature: GeoFeature; code: string; distance: number } | null {
  const hit = features.find((f) => contains(f, x, y));
  if (hit) return { feature: hit, code: hit.properties.code, distance: 0 };
  let best: { feature: GeoFeature; code: string; distance: number } | null = null;
  for (const f of features) {
    const d = distanceTo(f, x, y);
    if (!best || d < best.distance) best = { feature: f, code: f.properties.code, distance: d };
  }
  return best;
}
