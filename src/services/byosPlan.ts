import './byos.js';
import type {
  ByosApi,
  ByosEntry,
  ByosEnvelope,
  ByosPlanData,
  ByosShareRef,
  ByosShareScope,
  ByosStay,
  ByosStayPrivate,
  ByosStayPublic,
  ByosTransport,
  ByosTransportPrivate,
} from './byos';
import {
  compareEntries,
  compareStays,
  parkingOf,
  type ActualTrack,
  type EntryDetails,
  type EntryLink,
  type Plan,
  type PlanAlternative,
  type PlanEntry,
  type Stay,
  type Transport,
} from '../types/plan';
import { basicsOf, basicsText } from './planBasics';
import { AI_GUIDE_URL } from '../constants/site';
import { partyMovesOf, shareParty, travelersOf, whoOf } from './party';
import { lookupRegion, type RegionInfo } from './regionLookup';

const ShByos: ByosApi = (globalThis as unknown as { ShByos: ByosApi }).ShByos;

export { ShByos };

/** Base64 Data URL 여부(BYOS 표준은 JSON 내부 Base64 이미지 금지) */
function isDataUrl(v?: string) {
  return !!v && /^data:[^;,]+;base64,/i.test(v);
}

/** BYOS 문서 id 규격(^[A-Za-z0-9._-]{1,80}$)으로 정규화 */
export function sanitizeByosId(raw: string): string {
  const cleaned = (raw || '')
    .trim()
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return cleaned || `plan-${Date.now()}`;
}

function compactObj<T extends Record<string, unknown>>(obj: T): Partial<T> {
  const out: Partial<T> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined && v !== '') (out as Record<string, unknown>)[k] = v;
  }
  return out;
}

/** 들르는 때 가운데 날짜 꼴이 맞는 것만 */
const visitsIn = (v: unknown[]) =>
  v.flatMap((x) => {
    const { date, time } = (x ?? {}) as { date?: unknown; time?: unknown };
    if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return [];
    return [{ date, ...(typeof time === 'string' && /^\d{2}:\d{2}$/.test(time) ? { time } : {}) }];
  });

/**
 * 현재 plans 앱의 Plan을 SH BYOS 표준(plan.v1) 봉투 JSON으로 변환한다.
 * - Stay · Transport의 민감/예약 필드는 public / private 블록으로 구조화한다.
 * - Base64 영수증/캡처 이미지는 BYOS 규격(Base64 금지)에 따라 제외하고 제외 건수를 반환한다.
 * - 외부 피드 추적 필드(src / source)는 표준 본문에 넣지 않는다.
 */
export function planToByos(
  plan: Plan,
  opts?: { updatedBy?: string; rev?: number; visibility?: 'private' | 'public' },
): { doc: ByosEnvelope<ByosPlanData>; strippedImages: number } {
  let strippedImages = 0;

  const entries: ByosEntry[] = plan.entries.map((e, idx) => {
    const out: ByosEntry = {
      id: e.id || `e-${String(idx + 1).padStart(2, '0')}`,
      date: e.date,
      name: e.name,
      ...(compactObj({
        time: e.time,
        end: e.end,
        place: e.place,
        address: e.address,
        area: e.area,
        lat: e.lat,
        lng: e.lng,
        scope: e.scope,
        regionCode: e.regionCode,
        sigunguCode: e.sigunguCode,
        country: e.country,
        meal: e.meal,
        category: e.category,
        branch: e.branch,
        cancelled: e.cancelled || undefined,
        cancelledMoves: e.cancelled ? e.cancelledMoves : undefined,
        who: whoOf(e.who),
        turn: e.turn,
        memo: e.memo,
        partyMoves: partyMovesOf(e.partyMoves),
      }) as Partial<ByosEntry>),
    };
    if (e.move && (e.move.min !== undefined || e.move.by)) {
      out.move = compactObj({ min: e.move.min, by: e.move.by, mode: e.move.mode, detail: e.move.detail, info: e.move.info, stops: e.move.stops, cost: e.move.cost, currency: e.move.currency, others: e.move.others?.length ? e.move.others : undefined });
    }
    if (e.moveAfter && (e.moveAfter.min !== undefined || e.moveAfter.by)) {
      out.moveAfter = compactObj({ min: e.moveAfter.min, by: e.moveAfter.by, mode: e.moveAfter.mode, detail: e.moveAfter.detail, info: e.moveAfter.info, stops: e.moveAfter.stops, cost: e.moveAfter.cost, currency: e.moveAfter.currency, others: e.moveAfter.others?.length ? e.moveAfter.others : undefined });
    }
    if (e.transport) {
      const t = e.transport;
      let receiptAsset: string | undefined;
      if (t.receipt) {
        if (isDataUrl(t.receipt)) strippedImages++;
        else receiptAsset = t.receipt;
      }
      const priv = compactObj({
        ticketNo: t.ticketNo,
        site: t.site,
        price: t.price,
        currency: t.currency,
        paidAt: t.paidAt,
        payments: t.payments?.length ? t.payments : undefined,
        receiptAsset,
      }) as ByosTransportPrivate;
      const tr: ByosTransport = {
        kind: t.kind,
        ...(compactObj({
          carrier: t.carrier,
          number: t.number,
          from: t.from,
          via: t.via?.length ? t.via : undefined,
          to: t.to,
          arriveDate: t.arriveDate,
          arriveTime: t.arriveTime,
          terminal: t.terminal,
          passengers: t.passengers,
          seats: t.seats?.length ? t.seats : undefined,
          seatClass: t.seatClass,
          memo: t.memo,
        }) as Partial<ByosTransport>),
        ...(Object.keys(priv).length ? { private: priv } : {}),
      };
      out.transport = tr;
    }
    if (e.details && Object.keys(e.details).length > 0) {
      out.details = { ...e.details };
    }
    if (e.alternatives?.length) {
      out.alternatives = e.alternatives.map((alt, aIdx) => ({
        id: alt.id || `alt-${aIdx + 1}`,
        name: alt.name,
        ...(compactObj({
          label: alt.label,
          place: alt.place,
          address: alt.address,
          lat: alt.lat,
          lng: alt.lng,
          scope: alt.scope,
          regionCode: alt.regionCode,
          sigunguCode: alt.sigunguCode,
          country: alt.country,
          area: alt.area,
          memo: alt.memo,
        })),
        ...(alt.links?.length ? { links: alt.links.map((l) => ({ ...l })) } : {}),
        ...(alt.details && Object.keys(alt.details).length > 0 ? { details: { ...alt.details } } : {}),
      }));
    }
    if (e.links?.length) {
      out.links = e.links
        .filter((l) => l && typeof l.url === 'string' && l.url.trim())
        .map((l) => ({
          url: l.url.trim(),
          ...(l.label?.trim() ? { label: l.label.trim() } : {}),
          ...(l.poster ? { poster: true } : {}),
        }));
    }
    return out;
  });

  const stays: ByosStay[] = (plan.stays ?? []).map((st, idx) => {
    let captureAsset: string | undefined;
    if (st.capture) {
      if (isDataUrl(st.capture)) strippedImages++;
      else captureAsset = st.capture;
    }
    const pub = compactObj({
      room: st.room,
      breakfast: st.breakfast,
      parking: st.parking,
      rating: st.rating,
    }) as ByosStayPublic;
    // 빈 목록(예약만 하고 들르지 않음)도 뜻이 있어 그대로 적는다
    if (st.visits) pub.visits = st.visits;
    const priv = compactObj({
      site: st.site,
      bookingUrl: st.bookingUrl,
      bookingNo: st.bookingNo,
      pin: st.pin,
      guestName: st.guestName,
      guestNameEn: st.guestNameEn,
      phone: st.phone,
      email: st.email,
      price: st.price,
      currency: st.currency,
      vatIncluded: st.vatIncluded,
      payment: st.payment,
      cancelPolicy: st.cancelPolicy,
      memo: st.memo,
      captureAsset,
    }) as ByosStayPrivate;

    return {
      id: st.id || `stay-${String(idx + 1).padStart(2, '0')}`,
      name: st.name,
      checkIn: st.checkIn,
      checkOut: st.checkOut,
      ...(compactObj({
        checkInFrom: st.checkInFrom,
        checkInTo: st.checkInTo,
        checkOutBy: st.checkOutBy,
        address: st.address,
        addressEn: st.addressEn,
        lat: st.lat,
        lng: st.lng,
        who: whoOf(st.who),
      }) as Partial<ByosStay>),
      ...(Object.keys(pub).length ? { public: pub } : {}),
      ...(Object.keys(priv).length ? { private: priv } : {}),
    };
  });

  const basics = basicsOf(plan.basics?.text, plan.basics?.survey, plan.basics?.companions);
  const data: ByosPlanData = {
    ...(basics ? { basics } : {}),
    ...(travelersOf(plan.travelers) ? { travelers: travelersOf(plan.travelers) } : {}),
    entries,
    ...(stays.length ? { stays } : {}),
    ...(plan.actual ? { actual: plan.actual as unknown as Record<string, unknown> } : {}),
  };

  const doc = ShByos.createEnvelope<ByosPlanData>({
    kind: 'plan',
    id: sanitizeByosId(plan.id),
    title: plan.title || '제목 없음',
    rev: opts?.rev ?? plan.rev ?? 1,
    updatedBy: opts?.updatedBy ?? 'plans-web',
    visibility: opts?.visibility ?? 'private',
    data,
  });

  if (plan.owner) {
    doc.meta.owner = { ...plan.owner };
  }
  if (plan.importedFrom) {
    doc.meta.importedFrom = { ...plan.importedFrom };
  }
  if (plan.byosShares?.length) {
    doc.meta.shares = plan.byosShares.map((sh) => ({
      id: sh.id,
      provider: sh.provider,
      fileId: sh.fileId,
      audience: sh.audience,
      ...(sh.emails?.length ? { emails: sh.emails } : {}),
      ...(sh.expiresAt ? { expiresAt: sh.expiresAt } : {}),
      ...(sh.scope ? { scope: sh.scope } : {}),
      ...(sh.sourceHash ? { sourceHash: sh.sourceHash } : {}),
    }));
  }
  // 파일만 본 AI도 작성 방법을 찾게 한다. 저장할 때마다 앱이 다시 적는다
  doc.extensions = { ...(doc.extensions ?? {}), aiGuide: AI_GUIDE_URL };
  if (plan.source) {
    doc.extensions = { ...(doc.extensions ?? {}), plansSource: plan.source };
  }
  if (plan.hidden) {
    doc.extensions = { ...(doc.extensions ?? {}), hidden: true };
  }

  return { doc, strippedImages };
}

/**
 * SH BYOS 표준(plan.v1) 봉투 문서를 plans 앱의 Plan 객체로 변환한다.
 * 스키마 검증에 실패하면 오류를 던진다.
 */
export function byosToPlan(doc: unknown, idFallback = 'byos'): Plan {
  const check = ShByos.validateEnvelope(doc, 'plan');
  if (!check.ok) throw new Error(`BYOS 일정 형식이 올바르지 않습니다: ${check.errors.join(' ')}`);

  const env = doc as ByosEnvelope<ByosPlanData>;
  const entries: PlanEntry[] = (env.data.entries ?? [])
    .filter((e): e is ByosEntry => !!e && typeof e.date === 'string' && typeof e.name === 'string')
    .map((e, idx) => {
      const entry: PlanEntry = {
        id: e.id || `e-${String(idx + 1).padStart(2, '0')}`,
        date: e.date,
        name: e.name,
        ...(compactObj({
          time: e.time,
          end: e.end,
          place: e.place,
          address: e.address,
          area: e.area,
          lat: typeof e.lat === 'number' ? e.lat : undefined,
          lng: typeof e.lng === 'number' ? e.lng : undefined,
          scope: e.scope,
          regionCode: e.regionCode,
          sigunguCode: e.sigunguCode,
          country: e.country,
          meal: e.meal,
          category: e.category,
          branch: e.branch,
          cancelled: e.cancelled === true ? true : undefined,
          cancelledMoves: e.cancelled === true && e.cancelledMoves && typeof e.cancelledMoves === 'object' ? e.cancelledMoves : undefined,
          who: whoOf(e.who),
          turn: e.turn === 'join' || e.turn === 'split' || e.turn === 'none' ? e.turn : undefined,
          memo: e.memo,
          partyMoves: partyMovesOf(e.partyMoves),
        }) as Partial<PlanEntry>),
      };
      if (e.move && (e.move.min !== undefined || e.move.by)) entry.move = { ...e.move };
      if (e.moveAfter && (e.moveAfter.min !== undefined || e.moveAfter.by)) entry.moveAfter = { ...e.moveAfter };
      if (e.transport && e.transport.kind) {
        const t = e.transport;
        const p = t.private ?? {};
        const tr: Transport = {
          kind: t.kind,
          ...(compactObj({
            carrier: t.carrier,
            number: t.number,
            from: t.from,
            via: t.via,
            to: t.to,
            arriveDate: t.arriveDate,
            arriveTime: t.arriveTime,
            terminal: t.terminal,
            passengers: t.passengers,
            seats: t.seats,
            seatClass: t.seatClass,
            memo: t.memo,
            ticketNo: p.ticketNo,
            site: p.site,
            price: p.price,
            currency: p.currency,
            paidAt: p.paidAt,
            payments: p.payments,
            receipt: p.receiptAsset,
          }) as Partial<Transport>),
        };
        entry.transport = tr;
      }
      if (e.details && typeof e.details === 'object' && !Array.isArray(e.details) && Object.keys(e.details).length > 0) {
        entry.details = { ...(e.details as EntryDetails) };
      }
      if (Array.isArray(e.alternatives) && e.alternatives.length > 0) {
        const alts: PlanAlternative[] = [];
        e.alternatives.forEach((raw, aIdx) => {
          if (!raw || typeof raw !== 'object') return;
          const a = raw as Record<string, unknown>;
          const name = typeof a.name === 'string' ? a.name : typeof a.place === 'string' ? a.place : '';
          if (!name) return;
          const alt: PlanAlternative = {
            id: typeof a.id === 'string' && a.id ? a.id : `alt-${aIdx + 1}`,
            name,
            ...(compactObj({
              label: typeof a.label === 'string' ? a.label : undefined,
              place: typeof a.place === 'string' ? a.place : undefined,
              address: typeof a.address === 'string' ? a.address : undefined,
              lat: typeof a.lat === 'number' ? a.lat : undefined,
              lng: typeof a.lng === 'number' ? a.lng : undefined,
              scope: a.scope === 'domestic' || a.scope === 'overseas' ? a.scope : undefined,
              regionCode: typeof a.regionCode === 'string' ? a.regionCode : undefined,
              sigunguCode: typeof a.sigunguCode === 'string' ? a.sigunguCode : undefined,
              country: typeof a.country === 'string' ? a.country : undefined,
              area: typeof a.area === 'string' ? a.area : undefined,
              memo: typeof a.memo === 'string' ? a.memo : undefined,
            }) as Partial<PlanAlternative>),
          };
          if (a.details && typeof a.details === 'object' && !Array.isArray(a.details) && Object.keys(a.details as object).length > 0) {
            alt.details = { ...(a.details as EntryDetails) };
          }
          if (Array.isArray(a.links)) {
            const links = (a.links as EntryLink[])
              .filter((l) => l && typeof l.url === 'string' && l.url.trim())
              .map((l) => ({ url: l.url.trim(), ...(typeof l.label === 'string' && l.label.trim() ? { label: l.label.trim() } : {}), ...(l.poster ? { poster: true } : {}) }));
            if (links.length) alt.links = links;
          }
          alts.push(alt);
        });
        if (alts.length) entry.alternatives = alts;
      }
      if (Array.isArray(e.links) && e.links.length > 0) {
        const links = e.links
          .filter((l) => l && typeof l.url === 'string' && l.url.trim())
          .map((l) => ({
            url: l.url.trim(),
            ...(typeof l.label === 'string' && l.label.trim() ? { label: l.label.trim() } : {}),
            ...(l.poster === true ? { poster: true } : {}),
          }));
        if (links.length) entry.links = links;
      }
      return entry;
    })
    .sort(compareEntries);

  const stays: Stay[] = (env.data.stays ?? [])
    .filter((st): st is ByosStay => !!st && typeof st.name === 'string' && typeof st.checkIn === 'string' && typeof st.checkOut === 'string')
    .map((st, idx) => {
      const pub = st.public ?? {};
      const priv = st.private ?? {};
      return {
        id: st.id || `stay-${String(idx + 1).padStart(2, '0')}`,
        name: st.name,
        checkIn: st.checkIn,
        checkOut: st.checkOut,
        ...(compactObj({
          checkInFrom: st.checkInFrom,
          checkInTo: st.checkInTo,
          checkOutBy: st.checkOutBy,
          address: st.address,
          addressEn: st.addressEn,
          lat: typeof st.lat === 'number' ? st.lat : undefined,
          lng: typeof st.lng === 'number' ? st.lng : undefined,
          who: whoOf(st.who),
          room: pub.room,
          breakfast: pub.breakfast,
          parking: parkingOf(pub.parking),
          rating: typeof pub.rating === 'string' ? pub.rating.trim() || undefined : undefined,
          site: priv.site,
          bookingUrl: priv.bookingUrl,
          bookingNo: priv.bookingNo,
          pin: priv.pin,
          guestName: priv.guestName,
          guestNameEn: priv.guestNameEn,
          phone: priv.phone,
          email: priv.email,
          price: priv.price,
          currency: priv.currency,
          vatIncluded: priv.vatIncluded,
          payment: priv.payment,
          cancelPolicy: priv.cancelPolicy,
          memo: typeof priv.memo === 'string' ? priv.memo.trim() || undefined : undefined,
          capture: priv.captureAsset,
        }) as Partial<Stay>),
        ...(Array.isArray(pub.visits) ? { visits: visitsIn(pub.visits) } : {}),
      };
    })
    .sort(compareStays);

  const basics = basicsOf(basicsText(env.data.basics), env.data.basics?.survey, env.data.basics?.companions);
  const travelers = travelersOf(env.data.travelers);
  const importedFrom = env.meta.importedFrom?.ref
    ? {
        ref: env.meta.importedFrom.ref,
        title: env.meta.importedFrom.title,
        rev: env.meta.importedFrom.rev ?? 1,
        remoteRev: env.meta.importedFrom.remoteRev,
        importedAt: env.meta.importedFrom.importedAt || env.meta.createdAt || new Date().toISOString(),
        lastCheckedAt: env.meta.importedFrom.lastCheckedAt,
        status: env.meta.importedFrom.status ?? 'linked',
      }
    : undefined;

  const byosShares = Array.isArray(env.meta.shares)
    ? env.meta.shares
        .filter((sh) => sh && typeof sh.fileId === 'string')
        .map((sh) => ({
          id: ((sh as unknown as { id?: string }).id) || sh.fileId,
          provider: sh.provider || 'gdrive',
          fileId: sh.fileId,
          audience: sh.audience || 'anyone',
          emails: sh.emails,
          expiresAt: sh.expiresAt,
          scope: sh.scope as Plan['byosShares'] extends Array<infer U> ? U extends { scope?: infer S } ? S : never : never,
          sourceHash: sh.sourceHash,
        }))
    : undefined;

  const ext = env.extensions as { plansSource?: Plan['source']; hidden?: boolean } | undefined;
  const plansSource = ext?.plansSource;
  const hidden = ext?.hidden === true;

  const rawOwner = env.meta.owner as { name?: string; email?: string } | undefined;
  const owner = rawOwner && (rawOwner.name || rawOwner.email) ? { name: rawOwner.name, email: rawOwner.email } : undefined;

  return {
    id: env.id || idFallback,
    title: env.meta.title || '(제목 없음)',
    ...(basics ? { basics } : {}),
    ...(travelers ? { travelers } : {}),
    entries,
    stays,
    rev: env.meta.rev ?? 1,
    ...(env.data.actual ? { actual: env.data.actual as unknown as ActualTrack } : {}),
    ...(plansSource ? { source: plansSource } : {}),
    ...(importedFrom ? { importedFrom } : {}),
    ...(byosShares?.length ? { byosShares } : {}),
    ...(hidden ? { hidden: true } : {}),
    ...(owner ? { owner } : {}),
    ...(env.meta.updatedAt ? { updatedAt: env.meta.updatedAt } : {}),
  };
}

/**
 * BYOS LLM 편집 규칙(Auto-Hydration):
 * lat · lng가 있지만 scope · regionCode · sigunguCode · country가 비어 있는 일정을
 * 기기 안 경계 자료(regionLookup)로 자동 보강한다.
 */
export async function hydrateByosPlan(
  doc: unknown,
  lookup: (lat: number, lng: number) => Promise<RegionInfo> = lookupRegion,
): Promise<{ plan: Plan; hydratedCount: number }> {
  const plan = byosToPlan(doc);
  let hydratedCount = 0;

  const entries = await Promise.all(
    plan.entries.map(async (e) => {
      if (typeof e.lat !== 'number' || typeof e.lng !== 'number') return e;
      const needsLookup =
        !e.scope ||
        (e.scope === 'domestic' && !e.regionCode) ||
        (e.scope === 'domestic' && e.regionCode === '11' && !e.sigunguCode);
      if (!needsLookup) return e;
      try {
        const info = await lookup(e.lat, e.lng);
        hydratedCount++;
        return {
          ...e,
          scope: e.scope ?? info.scope,
          regionCode: e.regionCode ?? info.regionCode,
          sigunguCode: e.sigunguCode ?? info.sigunguCode,
          country: e.country ?? info.country,
        };
      } catch (err) {
        console.warn('[plans] BYOS Auto-Hydration 지역 판정 건너뜀', e.id, err);
        return e;
      }
    }),
  );

  return { plan: { ...plan, entries }, hydratedCount };
}

/**
 * #s/{token}의 token 부분이 BYOS 공유 참조(gd/ · od/ · url/ · z/)인지 판별한다.
 * null이면 기존 Firestore 32자 공유 토큰으로 처리한다.
 */
export function parseByosShareToken(token: string): ByosShareRef | null {
  if (!token) return null;
  return ShByos.parseShareRef(`#s/${token}`);
}

/** 표준 공유 사본에 갈라진 일행(이름 대신 A · B)을 더한다. 표준의 허용 칸 목록에는 일행이 없다 */
export function buildByosShareCopy(doc: ByosEnvelope<ByosPlanData>, scope: ByosShareScope): ByosEnvelope<ByosPlanData> {
  const copy = ShByos.buildShareCopy(doc, scope);
  return { ...copy, data: shareParty(doc.data as Parameters<typeof shareParty>[0], copy.data as Parameters<typeof shareParty>[0], scope.memo !== false) as ByosPlanData };
}

/**
 * 현재 플랜에서 선택한 공유 범위(ShareScope)로 민감 정보를 제거한 뒤,
 * 서버 없이 전달 가능한 압축 링크(#s/z/...)를 생성한다.
 */
export async function buildByosCompactLink(
  plan: Plan,
  scope: ByosShareScope,
  origin = typeof location !== 'undefined' ? `${location.origin}${location.pathname}` : 'https://plans.iseohyun.com/',
): Promise<{ url: string; length: number; strippedImages: number }> {
  const { doc, strippedImages } = planToByos(plan);
  const copy = buildByosShareCopy(doc, scope);
  const payload = await ShByos.encodeShareHash(copy);
  const base = origin.endsWith('/') ? origin : `${origin}/`;
  const url = `${base}#s/z/${payload}`;
  return { url, length: url.length, strippedImages };
}

/** 플랜을 표준 .plan.json 파일로 다운로드한다 */
export function exportPlanAsByosFile(plan: Plan): { filename: string; strippedImages: number } {
  const { doc, strippedImages } = planToByos(plan);
  const safeName = (plan.title || doc.id)
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '_')
    .replace(/\s+/g, '-')
    .slice(0, 60);
  const filename = `${safeName || doc.id}.plan.json`;
  ShByos.exportJsonFile(doc, filename);
  return { filename, strippedImages };
}

/** BYOS 공유 링크의 출처 유형을 한글 라벨로 반환 */
export function byosRefLabel(type: ByosShareRef['type']): string {
  if (type === 'gd') return 'Google Drive';
  if (type === 'od') return 'OneDrive';
  if (type === 'gh') return 'GitHub';
  if (type === 'url') return '공개 URL';
  return '압축 링크';
}
