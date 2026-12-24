import { BYOS_GDRIVE_PROXY_URL, GDRIVE_PUBLIC_API_KEY, getDriveAccessToken } from './firebase';
import { ShByos, parseByosShareToken } from './byosPlan';
import { applyLinkedRemoteUpdate, updateImportedFromMeta } from './planStore';
import type { ByosEnvelope, ByosPlanData } from './byos';
import type { LinkedStatus, Plan } from '../types/plan';

/**
 * SH BYOS 링크 연동 문서 업데이트 감지 · 상태 관리 (byos-link-sync 표준):
 * - 실시간 공유 링크(#s/gd/ · #s/od/ · #s/url/)에서 받아온 플랜의 원본 rev와 받은 rev를 비교한다.
 * - linked(최신) · update-available(원본에 새 버전 있음) · broken(링크 만료 · 삭제 · 접근 불가).
 * - 오프라인이나 일시적 네트워크 오류는 broken으로 오판하지 않고 기존 상태를 유지한다.
 */

export interface LinkCheckResult {
  status: LinkedStatus;
  remoteRev?: number;
  remoteDoc?: ByosEnvelope<ByosPlanData>;
  error?: string;
}

function isBrokenHttpError(msg: string): boolean {
  return /\bHTTP\s*(401|403|404|410)\b/i.test(msg) || /스키마 검증 실패|올바르지 않은/.test(msg);
}

export async function checkLinkedPlan(plan: Plan): Promise<LinkCheckResult | null> {
  const imp = plan.importedFrom;
  if (!imp?.ref) return null;
  const token = imp.ref.replace(/^#?\/?s\//, '');
  const ref = parseByosShareToken(token);
  if (!ref || ref.type === 'z') return null;

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { status: imp.status, remoteRev: imp.remoteRev };
  }

  const now = new Date().toISOString();
  try {
    const remoteDoc = await ShByos.loadSharedJson<ByosPlanData>(ref, {
      expectedKind: 'plan',
      gdriveApiKey: GDRIVE_PUBLIC_API_KEY,
      gdriveProxyUrl: BYOS_GDRIVE_PROXY_URL || undefined,
      accessToken: getDriveAccessToken() ?? undefined,
    });
    const remoteRev = remoteDoc.meta.rev ?? 1;
    const status: LinkedStatus = remoteRev > imp.rev ? 'update-available' : 'linked';
    if (status !== imp.status || remoteRev !== imp.remoteRev) {
      await updateImportedFromMeta(plan.id, {
        ...imp,
        remoteRev,
        lastCheckedAt: now,
        status,
      });
    }
    return { status, remoteRev, remoteDoc };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (isBrokenHttpError(msg)) {
      if (imp.status !== 'broken') {
        await updateImportedFromMeta(plan.id, {
          ...imp,
          lastCheckedAt: now,
          status: 'broken',
        });
      }
      return { status: 'broken', error: msg };
    }
    // 일시적 네트워크 오류 등은 기존 상태 유지
    return { status: imp.status, remoteRev: imp.remoteRev, error: msg };
  }
}

export async function pullLinkedPlanUpdate(plan: Plan): Promise<{ ok: boolean; hydratedCount?: number; error?: string }> {
  const res = await checkLinkedPlan(plan);
  if (!res) return { ok: false, error: '연동된 링크 정보가 없습니다.' };
  if (res.status === 'broken' || !res.remoteDoc) {
    return { ok: false, error: res.error || '원본 공유 링크가 만료되었거나 사라졌습니다.' };
  }
  const hydratedCount = await applyLinkedRemoteUpdate(plan.id, res.remoteDoc);
  return { ok: true, hydratedCount };
}

export async function unlinkPlan(planId: string): Promise<void> {
  await updateImportedFromMeta(planId, undefined);
}
