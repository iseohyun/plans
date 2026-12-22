/**
 * @file sh-standard/byos/client/byos.js
 * @module ShByos
 * @description SH BYOS 데이터 표준(sh-byos/1.0) 공용 클라이언트 헬퍼.
 *   브라우저(<script> → window.ShByos)와 Node.js(require) 양쪽에서 동작한다.
 *   기능: 봉투 생성/검증, 민감 정보 제외 공유 사본 생성, URL 압축 공유(#s/z/),
 *   Google Drive(#s/gd/) · OneDrive(#s/od/) · HTTPS(#s/url/) 공유 JSON 로드,
 *   로컬 IndexedDB StorageAdapter, JSON 파일 내보내기/읽기.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.ShByos = api;
})(typeof globalThis !== "undefined" ? globalThis : window, function () {
  "use strict";

  const SPEC = "sh-byos/1.0";
  const SCHEMA_BASE = "https://iseohyun.com/sh-standard/byos/schemas/";
  const SCHEMA_BY_KIND = {
    "plan": `${SCHEMA_BASE}plan.v1.schema.json`,
    "quiz-deck": `${SCHEMA_BASE}quiz-deck.v1.schema.json`,
    "quiz-progress": `${SCHEMA_BASE}quiz-progress.v1.schema.json`
  };

  const DEFAULT_SHARE_SCOPE = Object.freeze({
    memo: true,
    seats: false,
    booking: false,
    actual: false
  });

  // Plans 공유 사본 화이트리스트 (plans/src/services/share.ts 표준 계승)
  const ENTRY_BASE = ["id", "date", "time", "end", "name", "place", "address", "area", "lat", "lng", "scope", "regionCode", "sigunguCode", "country", "stayId", "meal", "branch"];
  const ENTRY_MEMO = ["memo", "move", "moveAfter"];
  const TRANSPORT_BASE = ["kind", "carrier", "number", "from", "via", "to", "arriveDate", "arriveTime"];
  const TRANSPORT_SEATS = ["terminal", "passengers", "seats", "seatClass"];
  const TRANSPORT_BOOKING_SAFE = ["ticketNo", "site", "price", "currency", "paidAt", "payments"];
  const STAY_BASE = ["id", "name", "checkIn", "checkInFrom", "checkInTo", "checkOut", "checkOutBy", "address", "addressEn", "lat", "lng", "public"];
  const STAY_PRIVATE_BOOKING_SAFE = ["site", "bookingNo", "guestName", "guestNameEn", "phone", "price", "currency", "vatIncluded", "payment", "cancelPolicy"];
  // 절대 공유 제외 필드: pin, bookingUrl, email, captureAsset, receiptAsset, src, meta.shares

  function pick(obj, keys) {
    if (!obj || typeof obj !== "object") return {};
    const out = {};
    for (const k of keys) {
      if (obj[k] !== undefined && obj[k] !== "") out[k] = obj[k];
    }
    return out;
  }

  function hasEmbeddedBase64(val) {
    if (typeof val === "string") {
      return /^data:[^;,]+;base64,/i.test(val) && val.length > 256;
    }
    if (Array.isArray(val)) return val.some(hasEmbeddedBase64);
    if (val && typeof val === "object") {
      return Object.values(val).some(hasEmbeddedBase64);
    }
    return false;
  }

  function createEnvelope(opts) {
    const o = opts || {};
    const kind = String(o.kind || "").trim();
    const now = new Date().toISOString();
    const doc = {
      $schema: o.$schema || SCHEMA_BY_KIND[kind] || `${SCHEMA_BASE}envelope.v1.schema.json`,
      spec: SPEC,
      kind,
      id: String(o.id || `${kind}-${Date.now()}`),
      meta: {
        title: String(o.title || "제목 없음"),
        rev: Number.isInteger(o.rev) && o.rev >= 1 ? o.rev : 1,
        createdAt: o.createdAt || now,
        updatedAt: o.updatedAt || now,
        updatedBy: o.updatedBy || "web",
        timezone: o.timezone || "Asia/Seoul",
        visibility: o.visibility === "public" ? "public" : "private",
        ...(Array.isArray(o.tags) && o.tags.length ? { tags: [...new Set(o.tags)] } : {})
      },
      data: o.data && typeof o.data === "object" ? o.data : {}
    };
    if (o.extensions && typeof o.extensions === "object") doc.extensions = o.extensions;
    return doc;
  }

  function validateEnvelope(doc, expectedKind) {
    const errors = [];
    if (!doc || typeof doc !== "object" || Array.isArray(doc)) {
      return { ok: false, errors: ["JSON 최상위는 객체여야 합니다."] };
    }
    if (doc.spec !== SPEC) errors.push(`spec은 "${SPEC}"이어야 합니다 (현재: ${String(doc.spec)}).`);
    if (typeof doc.kind !== "string" || !/^[a-z][a-z0-9-]{1,40}$/.test(doc.kind)) {
      errors.push("kind 형식이 올바르지 않습니다.");
    } else if (expectedKind && doc.kind !== expectedKind) {
      errors.push(`kind가 "${expectedKind}"여야 합니다 (현재: "${doc.kind}").`);
    }
    if (typeof doc.id !== "string" || !/^[A-Za-z0-9._-]{1,80}$/.test(doc.id)) {
      errors.push("id 형식이 올바르지 않습니다.");
    }
    if (!doc.meta || typeof doc.meta !== "object") {
      errors.push("meta 객체가 필요합니다.");
    } else {
      if (typeof doc.meta.title !== "string" || !doc.meta.title.trim()) errors.push("meta.title이 비어 있습니다.");
      if (!Number.isInteger(doc.meta.rev) || doc.meta.rev < 1) errors.push("meta.rev는 1 이상의 정수여야 합니다.");
      if (typeof doc.meta.updatedAt !== "string" || !doc.meta.updatedAt) errors.push("meta.updatedAt이 필요합니다.");
      if (doc.meta.visibility !== undefined && doc.meta.visibility !== "private" && doc.meta.visibility !== "public") {
        errors.push('meta.visibility는 "private" 또는 "public"이어야 합니다.');
      }
    }
    if (!doc.data || typeof doc.data !== "object" || Array.isArray(doc.data)) {
      errors.push("data 객체가 필요합니다.");
    } else {
      if (doc.kind === "plan" && !Array.isArray(doc.data.entries)) {
        errors.push("plan 문서에는 data.entries 배열이 필요합니다.");
      }
      if (doc.kind === "quiz-deck" && (!Array.isArray(doc.data.items) || !doc.data.items.length)) {
        errors.push("quiz-deck 문서에는 1개 이상의 data.items 배열이 필요합니다.");
      }
      if (doc.kind === "quiz-progress" && doc.meta && doc.meta.visibility === "public") {
        errors.push('quiz-progress 문서는 항상 visibility: "private"여야 합니다.');
      }
    }
    if (hasEmbeddedBase64(doc.data)) {
      errors.push("JSON 내부에 Base64 이미지/바이너리를 직접 넣을 수 없습니다 (assets/ 파일 경로를 사용하세요).");
    }
    return { ok: errors.length === 0, errors };
  }

  function buildShareCopy(doc, scopeOpts) {
    const check = validateEnvelope(doc);
    if (!check.ok) throw new Error(`유효하지 않은 BYOS 문서: ${check.errors.join(" ")}`);
    if (doc.kind === "quiz-progress") {
      throw new Error("개인 학습 기록(quiz-progress)은 공유할 수 없습니다.");
    }
    const scope = { ...DEFAULT_SHARE_SCOPE, ...(scopeOpts || {}) };
    const cleanMeta = { ...doc.meta };
    delete cleanMeta.shares;
    cleanMeta.visibility = "public";

    if (doc.kind === "plan") {
      const from = scope.from || "0000-00-00";
      const to = scope.to || "9999-99-99";
      const entries = (doc.data.entries || [])
        .filter((e) => e && e.date >= from && e.date <= to)
        .map((e) => {
          const out = {
            ...pick(e, ENTRY_BASE),
            ...(scope.memo ? pick(e, ENTRY_MEMO) : {})
          };
          if (e.transport && typeof e.transport === "object") {
            const tr = {
              ...pick(e.transport, TRANSPORT_BASE),
              ...(scope.seats ? pick(e.transport, TRANSPORT_SEATS) : {}),
              ...(scope.memo && e.transport.memo ? { memo: e.transport.memo } : {})
            };
            if (scope.booking && e.transport.private) {
              const safePriv = pick(e.transport.private, TRANSPORT_BOOKING_SAFE);
              if (Object.keys(safePriv).length) tr.private = safePriv;
            }
            out.transport = tr;
          }
          return out;
        });

      const stays = (doc.data.stays || [])
        .filter((s) => s && s.checkIn <= to && s.checkOut >= from)
        .map((s) => {
          const out = pick(s, STAY_BASE);
          if (scope.booking && s.private) {
            // pin · bookingUrl · email · captureAsset 은 절대 제외
            const safePriv = pick(s.private, STAY_PRIVATE_BOOKING_SAFE);
            if (Object.keys(safePriv).length) out.private = safePriv;
          }
          return out;
        });

      const data = { entries, stays };
      if (scope.actual && doc.data.actual) data.actual = doc.data.actual;
      return {
        $schema: doc.$schema || SCHEMA_BY_KIND.plan,
        spec: SPEC,
        kind: "plan",
        id: doc.id,
        meta: cleanMeta,
        data
      };
    }

    // quiz-deck 및 기타 일반 공개 문서
    return {
      $schema: doc.$schema || SCHEMA_BY_KIND[doc.kind] || `${SCHEMA_BASE}envelope.v1.schema.json`,
      spec: SPEC,
      kind: doc.kind,
      id: doc.id,
      meta: cleanMeta,
      data: JSON.parse(JSON.stringify(doc.data))
    };
  }

  function toBase64Url(bytes) {
    if (typeof Buffer !== "undefined") {
      return Buffer.from(bytes).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    }
    let bin = "";
    const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    for (let i = 0; i < arr.length; i++) bin += String.fromCharCode(arr[i]);
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }

  function fromBase64Url(str) {
    const pad = str.length % 4 === 0 ? "" : "=".repeat(4 - (str.length % 4));
    const b64 = str.replace(/-/g, "+").replace(/_/g, "/") + pad;
    if (typeof Buffer !== "undefined") {
      return new Uint8Array(Buffer.from(b64, "base64"));
    }
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  async function deflateBytes(raw) {
    if (typeof CompressionStream !== "undefined") {
      const cs = new CompressionStream("deflate-raw");
      const w = cs.writable.getWriter();
      w.write(raw);
      w.close();
      const buf = await new Response(cs.readable).arrayBuffer();
      return new Uint8Array(buf);
    }
    if (typeof require === "function") {
      const zlib = require("zlib");
      return new Uint8Array(zlib.deflateRawSync(Buffer.from(raw)));
    }
    return null;
  }

  async function inflateBytes(compressed) {
    if (typeof DecompressionStream !== "undefined") {
      const ds = new DecompressionStream("deflate-raw");
      const w = ds.writable.getWriter();
      w.write(compressed);
      w.close();
      const buf = await new Response(ds.readable).arrayBuffer();
      return new Uint8Array(buf);
    }
    if (typeof require === "function") {
      const zlib = require("zlib");
      return new Uint8Array(zlib.inflateRawSync(Buffer.from(compressed)));
    }
    return null;
  }

  async function encodeShareHash(doc) {
    const json = JSON.stringify(doc);
    const raw = new TextEncoder().encode(json);
    const compressed = await deflateBytes(raw);
    if (compressed) return `d.${toBase64Url(compressed)}`;
    return `u.${toBase64Url(raw)}`;
  }

  async function decodeShareHash(payload) {
    if (typeof payload !== "string" || !payload) throw new Error("공유 데이터가 비어 있습니다.");
    let mode = "d";
    let body = payload;
    if (payload.startsWith("d.") || payload.startsWith("u.")) {
      mode = payload[0];
      body = payload.slice(2);
    }
    const bytes = fromBase64Url(body);
    const raw = mode === "d" ? await inflateBytes(bytes) : bytes;
    if (!raw) throw new Error("이 환경에서는 공유 데이터 압축 해제를 지원하지 않습니다.");
    const text = new TextDecoder().decode(raw);
    return JSON.parse(text);
  }

  function isSafeShareUrl(urlStr) {
    if (typeof urlStr !== "string" || !urlStr.trim()) return false;
    const trimmed = urlStr.trim();
    if (trimmed.startsWith("/") && !trimmed.startsWith("//")) return true;
    try {
      const u = new URL(trimmed);
      if (u.protocol === "https:") return true;
      if (u.protocol === "http:" && (u.hostname === "localhost" || u.hostname === "127.0.0.1")) return true;
      return false;
    } catch (_) {
      return false;
    }
  }

  function parseShareRef(input) {
    if (!input || typeof input !== "string") return null;
    const s = input.trim();
    // #s/gd/ID, s/gd/ID, gd:ID, url:..., z:...
    const slash = s.match(/^(?:#?\/?s\/)(gd|od|url|z)\/(.+)$/);
    if (slash) return { type: slash[1], value: slash[1] === "url" ? decodeURIComponent(slash[2]) : slash[2] };
    const colon = s.match(/^(gd|od|url|z):(.+)$/);
    if (colon) return { type: colon[1], value: colon[1] === "url" ? decodeURIComponent(colon[2]) : colon[2] };
    return null;
  }

  async function loadSharedJson(refOrString, opts) {
    const ref = typeof refOrString === "string" ? parseShareRef(refOrString) : refOrString;
    if (!ref || !ref.type || !ref.value) throw new Error("인식할 수 없는 BYOS 공유 링크입니다.");
    const o = opts || {};
    let doc = null;

    if (ref.type === "z") {
      doc = await decodeShareHash(ref.value);
    } else if (ref.type === "url") {
      if (!isSafeShareUrl(ref.value)) throw new Error("허용되지 않은 공유 URL입니다 (https만 허용).");
      const res = await fetch(ref.value, { cache: "no-cache" });
      if (!res.ok) throw new Error(`공유 JSON을 불러오지 못했습니다 (HTTP ${res.status}).`);
      doc = await res.json();
    } else if (ref.type === "gd") {
      if (!/^[A-Za-z0-9_-]{8,128}$/.test(ref.value)) throw new Error("올바르지 않은 Google Drive 파일 ID입니다.");
      const params = new URLSearchParams({ alt: "media" });
      if (o.gdriveApiKey) params.set("key", o.gdriveApiKey);
      const headers = o.accessToken ? { Authorization: `Bearer ${o.accessToken}` } : {};
      const res = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(ref.value)}?${params}`, { headers });
      if (!res.ok) throw new Error(`Google Drive 공유 파일을 읽지 못했습니다 (HTTP ${res.status}).`);
      doc = await res.json();
    } else if (ref.type === "od") {
      const headers = o.accessToken ? { Authorization: `Bearer ${o.accessToken}` } : {};
      const res = await fetch(`https://graph.microsoft.com/v1.0/shares/u!${encodeURIComponent(ref.value)}/driveItem/content`, { headers });
      if (!res.ok) throw new Error(`OneDrive 공유 파일을 읽지 못했습니다 (HTTP ${res.status}).`);
      doc = await res.json();
    } else {
      throw new Error(`지원하지 않는 공유 형식입니다: ${ref.type}`);
    }

    const check = validateEnvelope(doc, o.expectedKind);
    if (!check.ok) throw new Error(`BYOS 스키마 검증 실패: ${check.errors.join(" ")}`);
    return doc;
  }

  function exportJsonFile(doc, filename) {
    if (typeof document === "undefined") return;
    const text = JSON.stringify(doc, null, 2);
    const blob = new Blob([text], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename || `${doc.id || "document"}.${doc.kind || "byos"}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function readJsonFile(file, expectedKind) {
    const text = await file.text();
    const doc = JSON.parse(text);
    const check = validateEnvelope(doc, expectedKind);
    if (!check.ok) throw new Error(check.errors.join(" "));
    return doc;
  }

  function createLocalAdapter(dbName) {
    const DB_NAME = dbName || "sh-byos-v1";
    const STORE = "docs";
    let dbPromise = null;

    function openDb() {
      if (dbPromise) return dbPromise;
      dbPromise = new Promise((resolve, reject) => {
        if (typeof indexedDB === "undefined") return reject(new Error("IndexedDB를 사용할 수 없습니다."));
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE)) {
            db.createObjectStore(STORE, { keyPath: "path" });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      return dbPromise;
    }

    return {
      provider: "local",
      async list(kind) {
        const db = await openDb();
        return new Promise((resolve, reject) => {
          const tx = db.transaction(STORE, "readonly");
          const req = tx.objectStore(STORE).getAll();
          req.onsuccess = () => {
            const rows = (req.result || [])
              .filter((r) => !kind || (r.doc && r.doc.kind === kind))
              .map((r) => ({
                kind: r.doc.kind,
                id: r.doc.id,
                title: r.doc.meta && r.doc.meta.title,
                path: r.path,
                rev: r.doc.meta && r.doc.meta.rev,
                updatedAt: r.doc.meta && r.doc.meta.updatedAt,
                visibility: (r.doc.meta && r.doc.meta.visibility) || "private"
              }));
            resolve(rows);
          };
          req.onerror = () => reject(req.error);
        });
      },
      async load(path) {
        const db = await openDb();
        return new Promise((resolve, reject) => {
          const tx = db.transaction(STORE, "readonly");
          const req = tx.objectStore(STORE).get(path);
          req.onsuccess = () => {
            if (!req.result) return reject(new Error(`문서를 찾을 수 없습니다: ${path}`));
            resolve({ doc: req.result.doc, etag: String(req.result.doc.meta.rev || 1) });
          };
          req.onerror = () => reject(req.error);
        });
      },
      async save(path, doc, opts) {
        const check = validateEnvelope(doc);
        if (!check.ok) throw new Error(check.errors.join(" "));
        const db = await openDb();
        return new Promise((resolve, reject) => {
          const tx = db.transaction(STORE, "readwrite");
          const store = tx.objectStore(STORE);
          const putNow = () => {
            const req = store.put({ path, doc });
            req.onsuccess = () => resolve({ fileId: path, etag: String(doc.meta.rev) });
            req.onerror = () => reject(req.error);
          };
          if (opts && opts.expectedEtag) {
            const getReq = store.get(path);
            getReq.onsuccess = () => {
              const cur = getReq.result;
              const curTag = cur && cur.doc && cur.doc.meta ? String(cur.doc.meta.rev) : null;
              if (curTag && curTag !== String(opts.expectedEtag)) {
                return reject(new Error("충돌 감지: 다른 곳에서 파일이 수정되었습니다."));
              }
              putNow();
            };
            getReq.onerror = () => reject(getReq.error);
          } else {
            putNow();
          }
        });
      },
      async remove(path) {
        const db = await openDb();
        return new Promise((resolve, reject) => {
          const tx = db.transaction(STORE, "readwrite");
          const req = tx.objectStore(STORE).delete(path);
          req.onsuccess = () => resolve();
          req.onerror = () => reject(req.error);
        });
      }
    };
  }

  return {
    SPEC,
    SCHEMA_BASE,
    SCHEMA_BY_KIND,
    DEFAULT_SHARE_SCOPE,
    createEnvelope,
    validateEnvelope,
    buildShareCopy,
    encodeShareHash,
    decodeShareHash,
    isSafeShareUrl,
    parseShareRef,
    loadSharedJson,
    exportJsonFile,
    readJsonFile,
    createLocalAdapter
  };
});
