/**
 * SH BYOS 데이터 표준(sh-byos/1.0) 공용 클라이언트(src/services/byos.js)의 TypeScript 타입.
 * byos.js는 표준 원본(sh-standard/byos/client/byos.js)을 수정하지 않고 그대로 복사해 사용한다.
 */

export type ByosVisibility = 'private' | 'public';

export interface ByosImportedFrom {
  ref?: string;
  title?: string;
  rev?: number;
  remoteRev?: number;
  importedAt?: string;
  lastCheckedAt?: string;
  status?: 'linked' | 'update-available' | 'broken';
}

export interface ByosMeta {
  title: string;
  rev: number;
  createdAt?: string;
  updatedAt: string;
  updatedBy?: string;
  timezone?: string;
  visibility?: ByosVisibility;
  tags?: string[];
  importedFrom?: ByosImportedFrom;
  shares?: Array<{
    provider: 'gdrive' | 'onedrive' | 'github' | 'url';
    fileId: string;
    audience?: 'anyone' | 'emails';
    emails?: string[];
    expiresAt?: string;
    scope?: Record<string, unknown>;
    sourceHash?: string;
  }>;
  [key: string]: unknown;
}

export interface ByosEnvelope<T = Record<string, unknown>> {
  $schema?: string;
  spec: 'sh-byos/1.0';
  kind: string;
  id: string;
  meta: ByosMeta;
  data: T;
  extensions?: Record<string, unknown>;
}

export interface ByosTransportPrivate {
  ticketNo?: string;
  site?: string;
  price?: number;
  currency?: string;
  paidAt?: string;
  payments?: { method: string; amount?: number }[];
  receiptAsset?: string;
}

export interface ByosTransport {
  kind: 'flight' | 'train' | 'bus';
  carrier?: string;
  number?: string;
  from?: string;
  via?: { place: string; time?: string }[];
  to?: string;
  arriveDate?: string;
  arriveTime?: string;
  terminal?: string;
  passengers?: string;
  seats?: { from?: string; car?: string; seat?: string }[];
  seatClass?: string;
  memo?: string;
  private?: ByosTransportPrivate;
}

export interface ByosEntry {
  id: string;
  date: string;
  time?: string;
  end?: string;
  name: string;
  place?: string;
  address?: string;
  area?: string;
  lat?: number;
  lng?: number;
  scope?: 'domestic' | 'overseas';
  regionCode?: string;
  sigunguCode?: string;
  country?: string;
  stayId?: string;
  meal?: 'breakfast' | 'lunch' | 'dinner' | 'snack';
  category?: string;
  branch?: 'L' | 'R';
  cancelled?: boolean;
  cancelledMoves?: Record<string, unknown>;
  who?: string[];
  turn?: 'join' | 'split' | 'none';
  partyMoves?: Array<{ who: string[]; min?: number; by?: string }>;
  memo?: string;
  move?: { min?: number; by?: string };
  moveAfter?: { min?: number; by?: string };
  transport?: ByosTransport;
  details?: Record<string, unknown>;
  alternatives?: Array<Record<string, unknown>>;
  links?: Array<{ url: string; label?: string; poster?: boolean }>;
}

export interface ByosStayPublic {
  room?: string;
  breakfast?: boolean;
  /** 주차공간 · 추천 주차장(types/plan.ts ParkingInfo) */
  parking?: unknown;
  rating?: string;
  /** 실제로 들르는 때(types/plan.ts StayVisit) */
  visits?: Array<{ date: string; time?: string }>;
}

export interface ByosStayPrivate {
  site?: string;
  bookingUrl?: string;
  bookingNo?: string;
  pin?: string;
  guestName?: string;
  guestNameEn?: string;
  phone?: string;
  email?: string;
  price?: number;
  currency?: string;
  vatIncluded?: boolean;
  payment?: 'prepaid' | 'onsite';
  cancelPolicy?: string;
  /** 특이사항(타임라인 둘째 줄) */
  memo?: string;
  captureAsset?: string;
}

export interface ByosStay {
  id: string;
  name: string;
  checkIn: string;
  checkInFrom?: string;
  checkInTo?: string;
  checkOut: string;
  checkOutBy?: string;
  address?: string;
  addressEn?: string;
  lat?: number;
  lng?: number;
  who?: string[];
  public?: ByosStayPublic;
  private?: ByosStayPrivate;
}

/** 플랜 기본정보: 이동 방식과 렌트. 예약번호 · 전화 · 가격은 private */
export interface ByosPlanBasics {
  text?: string;
  /** 여행 문진표에서 고른 항목의 글(who · tour · meal · stay) */
  survey?: { who?: string[]; tour?: string[]; meal?: string[]; stay?: string[]; wait?: { askMin: number; dropMin: number } };
  /** 일행의 문진 답(services/companions.ts) */
  companions?: Array<{ id: string; name: string; ask?: { token: string; expiresAt: string }; survey?: ByosPlanBasics['survey']; answeredAt?: string }>;
}

export interface ByosPlanData {
  basics?: ByosPlanBasics;
  /** 일행(types/plan.ts Traveler) */
  travelers?: { id: string; name: string; me?: boolean }[];
  entries: ByosEntry[];
  stays?: ByosStay[];
  actual?: Record<string, unknown>;
}

export interface ByosShareScope {
  from?: string;
  to?: string;
  memo?: boolean;
  seats?: boolean;
  booking?: boolean;
  actual?: boolean;
}

export interface ByosShareRef {
  type: 'gd' | 'od' | 'gh' | 'url' | 'z' | 'q';
  value: string;
}

export interface ByosCloudProviderInfo {
  readonly id: 'gdrive' | 'onedrive' | 'github';
  readonly loginProvider: 'google' | 'microsoft' | 'github';
  readonly label: string;
  readonly scope: string;
  readonly sharePrefix: 'gd' | 'od' | 'gh';
}

export interface ByosValidationResult {
  ok: boolean;
  errors: string[];
}

export interface ByosApi {
  SPEC: 'sh-byos/1.0';
  BYOS_CLOUD_PROVIDERS: Readonly<Record<'google' | 'microsoft' | 'github', ByosCloudProviderInfo>>;
  SCHEMA_BASE: string;
  SCHEMA_BY_KIND: Record<string, string>;
  DEFAULT_SHARE_SCOPE: Readonly<Required<Pick<ByosShareScope, 'memo' | 'seats' | 'booking' | 'actual'>>>;
  createEnvelope<T>(opts: {
    kind: string;
    id?: string;
    title?: string;
    rev?: number;
    createdAt?: string;
    updatedAt?: string;
    updatedBy?: string;
    timezone?: string;
    visibility?: ByosVisibility;
    tags?: string[];
    $schema?: string;
    data: T;
    extensions?: Record<string, unknown>;
  }): ByosEnvelope<T>;
  validateEnvelope(doc: unknown, expectedKind?: string): ByosValidationResult;
  buildShareCopy<T>(doc: ByosEnvelope<T>, scopeOpts?: ByosShareScope): ByosEnvelope<T>;
  encodeShareHash(doc: unknown): Promise<string>;
  decodeShareHash<T = unknown>(payload: string): Promise<T>;
  isSafeShareUrl(urlStr: string): boolean;
  parseShareRef(input: string): ByosShareRef | null;
  loadSharedJson<T = Record<string, unknown>>(
    refOrString: string | ByosShareRef,
    opts?: { expectedKind?: string; gdriveApiKey?: string; gdriveProxyUrl?: string; accessToken?: string; filename?: string },
  ): Promise<ByosEnvelope<T>>;
  exportJsonFile(doc: ByosEnvelope<unknown>, filename?: string): void;
  readJsonFile<T = Record<string, unknown>>(file: File, expectedKind?: string): Promise<ByosEnvelope<T>>;
  createLocalAdapter(dbName?: string): unknown;
  createGitHubGistAdapter(opts: { accessToken?: string; getAccessToken?: () => string }): unknown;
}
