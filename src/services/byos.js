/**
 * @file sh-standard/byos/client/byos.js
 * @module ShByos
 * @description SH BYOS 데이터 표준(sh-byos/1.0) 공용 클라이언트 헬퍼.
 *   브라우저(<script> → window.ShByos)와 Node.js(require) 양쪽에서 동작한다.
 *   기능: 봉투 생성/검증, 민감 정보 제외 공유 사본 생성, URL 압축 공유(#s/z/),
 *   Google Drive(#s/gd/) · OneDrive(#s/od/) · GitHub(#s/gh/) · HTTPS(#s/url/) 공유 JSON 로드,
 *   로컬 IndexedDB · GitHub Gist StorageAdapter, JSON 파일 내보내기/읽기.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.ShByos = api;
})(typeof globalThis !== "undefined" ? globalThis : window, function () {
  "use strict";

  const SPEC = "sh-byos/1.0";
  const BYOS_CLOUD_PROVIDERS = Object.freeze({
    google: Object.freeze({ id: "gdrive", loginProvider: "google", label: "Google Drive", scope: "https://www.googleapis.com/auth/drive.file", sharePrefix: "gd" }),
    microsoft: Object.freeze({ id: "onedrive", loginProvider: "microsoft", label: "OneDrive", scope: "Files.ReadWrite.AppFolder", sharePrefix: "od" }),
    github: Object.freeze({ id: "github", loginProvider: "github", label: "GitHub", scope: "gist", sharePrefix: "gh" })
  });
  const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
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
  const ENTRY_BASE = ["id", "date", "time", "end", "name", "place", "address", "area", "lat", "lng", "scope", "regionCode", "sigunguCode", "country", "stayId", "meal", "category", "branch", "cancelled", "details", "links", "alternatives"];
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

  function isValidUuid(str) {
    return typeof str === "string" && UUID_RE.test(str.trim());
  }

  function generateUuid() {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return crypto.randomUUID();
    }
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
      const r = (Math.random() * 16) | 0;
      const v = c === "x" ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  }

  function createEnvelope(opts) {
    const o = opts || {};
    const kind = String(o.kind || "").trim();
    const now = new Date().toISOString();
    const resolvedUuid = o.uuid === false
      ? undefined
      : (isValidUuid(o.uuid) ? o.uuid.trim().toLowerCase() : (kind === "quiz-deck" || o.autoUuid ? generateUuid() : undefined));
    const doc = {
      $schema: o.$schema || SCHEMA_BY_KIND[kind] || `${SCHEMA_BASE}envelope.v1.schema.json`,
      spec: SPEC,
      kind,
      id: String(o.id || `${kind}-${Date.now()}`),
      meta: {
        title: String(o.title || "제목 없음"),
        ...(resolvedUuid ? { uuid: resolvedUuid } : {}),
        ...(isValidUuid(o.originUuid) ? { originUuid: o.originUuid.trim().toLowerCase() } : {}),
        rev: Number.isInteger(o.rev) && o.rev >= 1 ? o.rev : 1,
        createdAt: o.createdAt || now,
        updatedAt: o.updatedAt || now,
        updatedBy: o.updatedBy || "web",
        timezone: o.timezone || "Asia/Seoul",
        visibility: o.visibility === "public" ? "public" : "private",
        ...(o.owner && (o.owner.name || o.owner.email)
          ? {
              owner: {
                ...(o.owner.name ? { name: String(o.owner.name).trim() } : {}),
                ...(o.owner.email ? { email: String(o.owner.email).trim() } : {})
              }
            }
          : {}),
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
      if (doc.meta.uuid !== undefined && !isValidUuid(doc.meta.uuid)) {
        errors.push("meta.uuid는 올바른 UUID 형식이어야 합니다.");
      }
      if (doc.meta.originUuid !== undefined && !isValidUuid(doc.meta.originUuid)) {
        errors.push("meta.originUuid는 올바른 UUID 형식이어야 합니다.");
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
    // #s/gd/ID, s/gd/ID, gd:ID, od:..., gh:..., url:..., z:..., q:{uuid}
    const slash = s.match(/^(?:#?\/?s\/)(gd|od|gh|url|z|q)\/(.+)$/);
    if (slash) return { type: slash[1], value: slash[1] === "url" ? decodeURIComponent(slash[2]) : slash[2] };
    const colon = s.match(/^(gd|od|gh|url|z|q):(.+)$/);
    if (colon) return { type: colon[1], value: colon[1] === "url" ? decodeURIComponent(colon[2]) : colon[2] };
    return null;
  }

  function pickGistJsonFile(filesObj, preferredName) {
    if (!filesObj || typeof filesObj !== "object") return null;
    const entries = Object.values(filesObj).filter((f) => f && typeof f.filename === "string");
    if (preferredName) {
      const exact = entries.find((f) => f.filename === preferredName);
      if (exact) return exact;
    }
    return (
      entries.find((f) => /\.(share|plan|trail|quiz)\.json$/i.test(f.filename)) ||
      entries.find((f) => /\.json$/i.test(f.filename)) ||
      null
    );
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
      const baseUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(ref.value)}`;
      const cacheKey = `sh_byos_gd_cache_v1:${ref.value}`;
      let res = null;
      let lastErr = null;
      // 1) 로그인 본인/지정 계정: Bearer 토큰만으로 직접 조회 (?key= 동시 전송 금지)
      if (o.accessToken) {
        try {
          res = await fetch(`${baseUrl}?alt=media`, {
            headers: { Authorization: `Bearer ${o.accessToken}` }
          });
        } catch (err) {
          lastErr = err;
        }
      }
      // 2) 비로그인 공개 조회(또는 Bearer 401/403/404): 무상태 CDN 중계 프록시 우선
      const proxyUrl = o.gdriveProxyUrl === undefined ? "https://sh-byos-proxy.iseohyun.workers.dev" : o.gdriveProxyUrl;
      if ((!res || (!res.ok && (res.status === 401 || res.status === 403 || res.status === 404))) && proxyUrl) {
        try {
          const proxyBase = String(proxyUrl).replace(/\/+$/, "");
          const proxyRes = await fetch(`${proxyBase}/gd/${encodeURIComponent(ref.value)}`, { cache: "no-cache" });
          if (proxyRes.ok || !res) res = proxyRes;
        } catch (err) {
          lastErr = err;
        }
      }
      // 3) 프록시 미설정 또는 실패 시 공개 API Key 직접 조회 폴백
      if ((!res || (!res.ok && (res.status === 401 || res.status === 403 || res.status === 404 || res.status >= 500))) && o.gdriveApiKey) {
        try {
          const params = new URLSearchParams({ alt: "media", key: o.gdriveApiKey });
          const pubRes = await fetch(`${baseUrl}?${params}`);
          if (pubRes.ok || !res) res = pubRes;
        } catch (err) {
          lastErr = err;
        }
      }
      if (res && res.ok) {
        doc = await res.json();
        try {
          if (typeof localStorage !== "undefined") localStorage.setItem(cacheKey, JSON.stringify(doc));
        } catch (_) {}
      } else {
        // 4) 일시적 빈도 제한(Failed to fetch / 403) · 오프라인 시 직전 성공 사본 폴백
        let cached = null;
        try {
          if (typeof localStorage !== "undefined") {
            const raw = localStorage.getItem(cacheKey);
            if (raw) cached = JSON.parse(raw);
          }
        } catch (_) {}
        if (cached && (!res || res.status !== 404)) {
          doc = cached;
        } else if (res) {
          throw new Error(`Google Drive 공유 파일을 읽지 못했습니다 (HTTP ${res.status}).`);
        } else {
          throw lastErr || new Error("Google Drive 공유 파일을 읽지 못했습니다.");
        }
      }
    } else if (ref.type === "od") {
      const headers = o.accessToken ? { Authorization: `Bearer ${o.accessToken}` } : {};
      const res = await fetch(`https://graph.microsoft.com/v1.0/shares/u!${encodeURIComponent(ref.value)}/driveItem/content`, { headers });
      if (!res.ok) throw new Error(`OneDrive 공유 파일을 읽지 못했습니다 (HTTP ${res.status}).`);
      doc = await res.json();
    } else if (ref.type === "gh") {
      const val = String(ref.value).trim();
      if (/^[0-9a-fA-F]{20,40}$/.test(val)) {
        const headers = { Accept: "application/vnd.github+json" };
        if (o.accessToken) headers.Authorization = `Bearer ${o.accessToken}`;
        const res = await fetch(`https://api.github.com/gists/${encodeURIComponent(val)}`, { headers, cache: "no-cache" });
        if (!res.ok) throw new Error(`GitHub Gist 공유 파일을 읽지 못했습니다 (HTTP ${res.status}).`);
        const gist = await res.json();
        const file = pickGistJsonFile(gist && gist.files, o.filename);
        if (!file) throw new Error("GitHub Gist에 BYOS JSON 파일이 없습니다.");
        if (file.truncated && file.raw_url) {
          const rawRes = await fetch(file.raw_url, { cache: "no-cache" });
          if (!rawRes.ok) throw new Error(`GitHub Gist 원본을 읽지 못했습니다 (HTTP ${rawRes.status}).`);
          doc = await rawRes.json();
        } else {
          doc = JSON.parse(file.content || "{}");
        }
      } else {
        const m = val.match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)\/(.+\.json)$/);
        if (!m || m[4].includes("..")) throw new Error("올바르지 않은 GitHub 공유 경로입니다.");
        const [, owner, repo, branch, filePath] = m;
        if (o.accessToken) {
          const encPath = filePath.split("/").map(encodeURIComponent).join("/");
          const res = await fetch(
            `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${encPath}?ref=${encodeURIComponent(branch)}`,
            { headers: { Accept: "application/vnd.github.raw+json", Authorization: `Bearer ${o.accessToken}` }, cache: "no-cache" }
          );
          if (!res.ok) throw new Error(`GitHub 저장소 공유 파일을 읽지 못했습니다 (HTTP ${res.status}).`);
          doc = await res.json();
        } else {
          const encPath = filePath.split("/").map(encodeURIComponent).join("/");
          const res = await fetch(`https://raw.githubusercontent.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/${encodeURIComponent(branch)}/${encPath}`, { cache: "no-cache" });
          if (!res.ok) throw new Error(`GitHub 공개 공유 파일을 읽지 못했습니다 (HTTP ${res.status}).`);
          doc = await res.json();
        }
      }
    } else if (ref.type === "q") {
      if (!isValidUuid(ref.value)) throw new Error("올바르지 않은 문제집 UUID입니다.");
      if (typeof o.resolveQuizDeckRef !== "function") {
        throw new Error("서버 문제집 참조(q:)를 해석할 리졸버가 설정되지 않았습니다.");
      }
      const resolved = await o.resolveQuizDeckRef(ref.value.trim().toLowerCase());
      if (!resolved) throw new Error("공유된 문제집을 찾을 수 없습니다 (HTTP 404).");
      if (resolved.doc && typeof resolved.doc === "object") {
        doc = resolved.doc;
      } else if (resolved.shareRef) {
        return loadSharedJson(resolved.shareRef, o);
      } else {
        throw new Error("문제집 참조에 유효한 본문 또는 공유 링크가 없습니다.");
      }
    } else {
      throw new Error(`지원하지 않는 공유 형식입니다: ${ref.type}`);
    }

    const check = validateEnvelope(doc, o.expectedKind);
    if (!check.ok) throw new Error(`BYOS 스키마 검증 실패: ${check.errors.join(" ")}`);
    return doc;
  }

  /**
   * 실시간 링크(importedFrom.ref)로 받아 온 문서의 원본 최신 판(rev)을 확인한다.
   * 오프라인·일시적 통신 오류는 broken으로 단정하지 않고 이전 상태를 유지한다(rules/sharing.md).
   */
  async function checkLinkedUpdate(doc, opts) {
    const imp = doc && doc.meta && doc.meta.importedFrom;
    if (!imp || !imp.ref) return { status: "independent" };
    const localRev = Number(imp.rev || (doc.meta && doc.meta.rev) || 1);
    try {
      const remoteDoc = await loadSharedJson(imp.ref, { ...(opts || {}), expectedKind: doc.kind });
      const remoteRev = Number((remoteDoc.meta && remoteDoc.meta.rev) || 1);
      const status = remoteRev > localRev ? "update-available" : "linked";
      return { status, localRev, remoteRev, remoteDoc };
    } catch (err) {
      const msg = String(err && err.message ? err.message : err);
      const isGone = /HTTP (403|404|410)/.test(msg);
      if (isGone) return { status: "broken", localRev, error: msg };
      return { status: "offline", prevStatus: imp.status || "linked", localRev, error: msg };
    }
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

  function createGitHubGistAdapter(opts) {
    const o = opts || {};
    const getToken = typeof o.getAccessToken === "function" ? o.getAccessToken : () => o.accessToken || "";
    const reqHeaders = () => {
      const token = getToken();
      if (!token) throw new Error("GitHub 액세스 토큰이 필요합니다 (gist 스코프).");
      return {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json"
      };
    };

    return {
      provider: "github",
      async list(kind) {
        const res = await fetch("https://api.github.com/gists?per_page=100", { headers: reqHeaders(), cache: "no-cache" });
        if (!res.ok) throw new Error(`GitHub Gist 목록을 불러오지 못했습니다 (HTTP ${res.status}).`);
        const gists = await res.json();
        const suffix = kind ? `.${kind}.json` : ".json";
        const out = [];
        for (const g of (Array.isArray(gists) ? gists : [])) {
          const files = g && g.files ? Object.values(g.files) : [];
          const hit = files.find((f) => f && typeof f.filename === "string" && f.filename.endsWith(suffix));
          if (!hit) continue;
          out.push({
            kind: kind || (hit.filename.match(/\.([a-z-]+)\.json$/) || [])[1] || "byos",
            id: hit.filename.replace(/\.[a-z-]+\.json$/i, ""),
            title: g.description || hit.filename,
            path: g.id,
            fileId: g.id,
            updatedAt: g.updated_at,
            visibility: g.public ? "public" : "private"
          });
        }
        return out;
      },
      async load(gistId) {
        const res = await fetch(`https://api.github.com/gists/${encodeURIComponent(gistId)}`, { headers: reqHeaders(), cache: "no-cache" });
        if (!res.ok) throw new Error(`GitHub Gist를 읽지 못했습니다 (HTTP ${res.status}).`);
        const g = await res.json();
        const file = pickGistJsonFile(g && g.files);
        if (!file) throw new Error(`GitHub Gist에 BYOS JSON 파일이 없습니다: ${gistId}`);
        let doc = null;
        if (file.truncated && file.raw_url) {
          const rawRes = await fetch(file.raw_url, { cache: "no-cache" });
          if (!rawRes.ok) throw new Error(`GitHub Gist 원본을 읽지 못했습니다 (HTTP ${rawRes.status}).`);
          doc = await rawRes.json();
        } else {
          doc = JSON.parse(file.content || "{}");
        }
        return { doc, etag: g.updated_at || String((doc.meta && doc.meta.rev) || 1) };
      },
      async save(gistIdOrFilename, doc, saveOpts) {
        const check = validateEnvelope(doc);
        if (!check.ok) throw new Error(check.errors.join(" "));
        const isExisting = /^[0-9a-fA-F]{20,40}$/.test(String(gistIdOrFilename || ""));
        const filename = (saveOpts && saveOpts.filename) || `${doc.id || "document"}.${doc.kind || "byos"}.json`;
        if (isExisting && saveOpts && saveOpts.expectedEtag) {
          const curRes = await fetch(`https://api.github.com/gists/${encodeURIComponent(gistIdOrFilename)}`, { headers: reqHeaders(), cache: "no-cache" });
          if (curRes.ok) {
            const cur = await curRes.json();
            if (cur.updated_at && cur.updated_at !== String(saveOpts.expectedEtag)) {
              throw new Error("충돌 감지: 다른 곳에서 GitHub Gist가 수정되었습니다.");
            }
          }
        }
        const payload = {
          description: `[SH-BYOS:${doc.kind}] ${(doc.meta && doc.meta.title) || doc.id}`,
          ...(isExisting ? {} : { public: Boolean(saveOpts && saveOpts.public) }),
          files: { [filename]: { content: JSON.stringify(doc, null, 2) } }
        };
        const url = isExisting
          ? `https://api.github.com/gists/${encodeURIComponent(gistIdOrFilename)}`
          : "https://api.github.com/gists";
        const res = await fetch(url, {
          method: isExisting ? "PATCH" : "POST",
          headers: reqHeaders(),
          body: JSON.stringify(payload)
        });
        if (!res.ok) throw new Error(`GitHub Gist 저장 실패 (HTTP ${res.status}).`);
        const saved = await res.json();
        return {
          fileId: saved.id,
          etag: saved.updated_at || String((doc.meta && doc.meta.rev) || 1),
          shareRef: `gh:${saved.id}`,
          shareHash: `#s/gh/${saved.id}`
        };
      },
      async remove(gistId) {
        const res = await fetch(`https://api.github.com/gists/${encodeURIComponent(gistId)}`, {
          method: "DELETE",
          headers: reqHeaders()
        });
        if (!res.ok && res.status !== 404) throw new Error(`GitHub Gist 삭제 실패 (HTTP ${res.status}).`);
      }
    };
  }

  return {
    SPEC,
    BYOS_CLOUD_PROVIDERS,
    SCHEMA_BASE,
    SCHEMA_BY_KIND,
    DEFAULT_SHARE_SCOPE,
    createEnvelope,
    generateUuid,
    isValidUuid,
    validateEnvelope,
    buildShareCopy,
    encodeShareHash,
    decodeShareHash,
    isSafeShareUrl,
    parseShareRef,
    loadSharedJson,
    checkLinkedUpdate,
    exportJsonFile,
    readJsonFile,
    createLocalAdapter,
    createGitHubGistAdapter
  };
});
