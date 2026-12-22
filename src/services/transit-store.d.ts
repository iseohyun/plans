/**
 * transit-store.js의 타입. transit-store.js는 정적 교통 자료 저장소(iseohyun/transit)의 받기 모듈
 * client/transit-store.js(MIT)를 고치지 않고 그대로 복사한 것이다.
 */
import type { GeoConnection, PrefetchMode, PrefetchPolicy } from './geo-store';

export interface TransitCatalogItem {
  path: string;
  kind: string;
  count?: number;
  bytes: number;
  gz?: number;
  hash: string;
}

export interface TransitPackSummary {
  manifest: string;
  ver: string;
  hash: string;
  files: number;
  bytes: number;
  gz: number;
  core?: { files: number; bytes: number; gz: number };
  lazy?: { files: number; bytes: number; gz: number };
  categories?: string[];
  sources?: string[];
  status?: 'ready' | 'none';
  name?: string;
  nameEn?: string;
}

export interface TransitCatalog {
  format: number;
  ver: string;
  global: (TransitPackSummary & { items: TransitCatalogItem[] }) | null;
  countries: Record<string, TransitPackSummary & { name: string; nameEn?: string; status: 'ready' | 'none' }>;
  [key: string]: unknown;
}

export interface TransitWant {
  global?: boolean;
  airports?: boolean;
  country?: string;
  categories?: string[];
  files?: string[];
  busStops?: string[];
  parking?: string[];
}

export interface TransitStoreOptions {
  base: string;
  getMode?: () => PrefetchMode;
  cacheName?: string;
  fetchImpl?: (url: string, init?: RequestInit) => Promise<Response>;
  cachesImpl?: Pick<CacheStorage, 'open' | 'delete'>;
  connection?: GeoConnection;
  pc?: boolean;
  catalogMaxAgeMs?: number;
  retryAfterMs?: number;
  memoryMaxBytes?: number;
  onlineTarget?: { addEventListener?: (type: 'online', listener: () => void) => void } | null;
  onChange?: (event: { type: string; [key: string]: unknown }) => void;
}

export interface TransitStore {
  catalog(options?: { force?: boolean }): Promise<TransitCatalog>;
  airports(): Promise<unknown>;
  country(cc: string, relPath: string): Promise<unknown | null>;
  air(cc?: string, kind?: string): Promise<unknown | null>;
  rail(cc?: string, kind?: string): Promise<unknown | null>;
  subway(cc?: string, kind?: string): Promise<unknown | null>;
  bus(cc?: string, kind?: string): Promise<unknown | null>;
  busStops(cc?: string, cityCode?: string | null): Promise<unknown | null>;
  parking(cc?: string, regionCode?: string | null): Promise<unknown | null>;
  want(list: TransitWant | TransitWant[]): void;
  plan(): Promise<Array<{ path: string; hash: string; bytes: number; gz?: number }>>;
  prefetchState(): Promise<
    PrefetchPolicy & {
      running: boolean;
      forced: boolean;
      progress: { done: number; total: number; bytes: number; errors: string[] };
      pending: { files: number; bytes: number; gz: number };
    }
  >;
  downloadNow(): Promise<{ done: number; left: number | null; reason?: string; errors?: string[] }>;
  run(options?: { force?: boolean }): Promise<{ done: number; left: number | null; reason?: string; errors?: string[] }>;
  stop(): void;
  usage(): Promise<Array<{ key: string; name: string; files: number; bytes: number }>>;
  remove(key: string): Promise<number>;
  clear(): Promise<boolean>;
  policy(): PrefetchPolicy;
}

export const CACHE_NAME: string;
export class TransitNotReady extends Error {
  constructor(country: string);
  code: 'not-ready';
  country: string;
}
export function createTransitStore(options: TransitStoreOptions): TransitStore;
