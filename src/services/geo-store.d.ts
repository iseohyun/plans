/**
 * geo-store.js의 타입. geo-store.js는 지도 자료 저장소(GitHub 공개 저장소 iseohyun/geo)의 받기 견본 모듈
 * client/geo-store.js(MIT)를 고치지 않고 그대로 복사한 것이다. 원본이 바뀌면 다시 복사하고 이 파일을 맞춘다.
 * 규칙은 WebApp Common GUI 「지도」의 「자료 나눠 받기와 미리 받기」와 「지도 자료」의 「자료 저장소」.
 */

/** 설정 「지도 미리 받기」: Wi-Fi에서만 · 항상 · 미리 받지 않음 · 아직 묻지 않음(null) */
export type PrefetchMode = 'wifi' | 'always' | 'never' | null;

/** navigator.connection(Network Information API)에서 쓰는 것. type은 Android Chrome에만 있다 */
export interface GeoConnection {
  type?: string;
  saveData?: boolean;
  addEventListener?: (type: 'change', listener: () => void) => void;
}

export interface PrefetchPolicy {
  /** 지금 저절로 미리 받음 */
  auto: boolean;
  reason: string;
  /** 한 번 물어볼 때 */
  ask?: boolean;
  /** 「지금 받기」 단추를 보일 때 */
  offer?: boolean;
}

/** 판: 가벼운 판(lite) · 자세한 판(detail) · 더 자세한 판(fine, 한 도시를 크게 볼 때) */
export type GeoLod = 'lite' | 'detail' | 'fine';

/** 자료 목록에 적힌 파일 하나 */
export interface GeoCatalogFile {
  path: string;
  lod?: GeoLod;
  viewDeg?: number;
  bytes: number;
  gz?: number;
  hash: string;
}

/** 묶음 하나(묶음 목록 manifest.json과 그 판) */
export interface GeoPack {
  manifest: string;
  ver: string;
  hash: string;
  bytes?: number;
  gz?: number;
}

/** 자료 목록(catalog.json) */
export interface GeoCatalog {
  ver: string;
  world: GeoPack & { files: GeoCatalogFile[] };
  roads?: GeoPack & { tiles?: number; countries?: string[] };
  countries: Record<
    string,
    {
      name: string;
      nameEn?: string;
      admin?: Partial<GeoPack> & { status: 'ready' | 'none'; levels?: number[] };
      roads?: { status: 'ready' | 'none'; ver?: string };
    }
  >;
  [key: string]: unknown;
}

/** GeoJSON FeatureCollection. 받은 자료는 메모리에 두고 여러 곳이 함께 쓰므로 고치지 않는다 */
export interface GeoCollection {
  type: 'FeatureCollection';
  features: unknown[];
}

/** 미리 받을 것 하나 */
export interface GeoWant {
  world?: boolean;
  country?: string;
  levels?: number[];
  parents?: string[];
  /** 큰길 칸: 경계 상자 [서, 남, 동, 북] */
  roads?: [number, number, number, number];
}

export interface GeoProgress {
  done: number;
  total: number;
  bytes: number;
  errors: string[];
}

export interface GeoRunResult {
  done: number;
  left: number | null;
  reason?: string;
  errors?: string[];
}

export interface GeoStoreOptions {
  /** 자료 저장소 주소(catalog.json이 있는 곳) */
  base: string;
  /** 설정 「지도 미리 받기」. 지금 그릴 것은 이 값과 상관없이 받는다 */
  getMode?: () => PrefetchMode;
  cacheName?: string;
  fetchImpl?: (url: string, init?: RequestInit) => Promise<Response>;
  cachesImpl?: Pick<CacheStorage, 'open' | 'delete'>;
  connection?: GeoConnection;
  pc?: boolean;
  catalogMaxAgeMs?: number;
  /** 받지 못한 파일을 다시 묻기까지(연결이 돌아오면 바로) */
  retryAfterMs?: number;
  memoryMaxBytes?: number;
  /** 'online' 이벤트를 받을 곳(브라우저는 window) */
  onlineTarget?: { addEventListener?: (type: 'online', listener: () => void) => void } | null;
  onChange?: (event: { type: string; [key: string]: unknown }) => void;
}

export interface GeoStore {
  /** 자료 목록: 앱을 열 때와 12시간마다 서버에 묻고, 연결이 없으면 저장한 목록 */
  catalog(options?: { force?: boolean }): Promise<GeoCatalog>;
  /** 세계지도: 가벼운 판(lite, 기본) · 자세한 판(detail) */
  world(lod?: GeoLod): Promise<GeoCollection>;
  /**
   * 나라의 행정경계. 같은 단계(2단계는 든 광역도 같은) 파일 가운데 판이 맞는 것 → 자세한 판 → 처음 것.
   * 「준비 안 됨」인 나라는 GeoNotReady로 거절하고, 맞는 파일이 없으면 null
   */
  admin(country: string, options?: { level?: number; parent?: string; lod?: string; maxDetailGz?: number }): Promise<GeoCollection | null>;
  /** 주변국 1단계(없으면 0단계) 행정경계: 준비되지 않은 나라는 예외 없이 null, 대용량 나라는 maxDetailGz 기준으로 lite 자동 선택 */
  neighborAdmin(country: string, options?: { maxDetailGz?: number }): Promise<GeoCollection | null>;
  /** 경계 상자 [서, 남, 동, 북]에 걸친 큰길 칸. 받지 못한 칸은 { cell, error } */
  roads(bbox: [number, number, number, number]): Promise<Array<{ cell: string; data: unknown } | { cell: string; error: string }>>;
  /** 미리 받을 것을 알린다(바꿀 때마다 통째로) */
  want(list: GeoWant | GeoWant[]): void;
  plan(): Promise<Array<{ path: string; hash: string; bytes: number; gz?: number }>>;
  prefetchState(): Promise<PrefetchPolicy & { running: boolean; forced: boolean; progress: GeoProgress; pending: { files: number; bytes: number; gz: number } }>;
  /** 「지금 받기」: 연결 종류와 상관없이 바로, 4개씩 */
  downloadNow(): Promise<GeoRunResult>;
  run(options?: { force?: boolean }): Promise<GeoRunResult>;
  /** 받기를 멈춘다(받던 파일은 저장하지 않는다) */
  stop(): void;
  /** 저장한 자료: 묶음(나라 코드 · world · roads · catalog)마다 파일 수와 크기 */
  usage(): Promise<Array<{ key: string; name: string; files: number; bytes: number }>>;
  /** 묶음 하나를 지운다. 지운 파일 수 */
  remove(key: string): Promise<number>;
  clear(): Promise<boolean>;
  policy(): PrefetchPolicy;
}

export const CACHE_NAME: string;
export function prefetchPolicy(options?: { mode?: PrefetchMode; connection?: GeoConnection; pc?: boolean }): PrefetchPolicy;
export function detectPC(nav?: Navigator, mm?: (query: string) => MediaQueryList): boolean;
/** SHA-256 앞 16자리 */
export function sha16(data: string | ArrayBuffer | ArrayBufferView): Promise<string>;
/** 묶음 hash: manifest의 「파일 이름:hash」를 줄로 이은 글의 sha16 */
export function packHash(manifest: { files: Array<{ file: string; hash: string }> }): Promise<string>;
export class GeoNotReady extends Error {
  constructor(country: string);
  code: 'not-ready';
  country: string;
}
export function createGeoStore(options: GeoStoreOptions): GeoStore;
