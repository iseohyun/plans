import { collection, getDocs } from 'firebase/firestore';
import { db } from './firebase';
import { localGetDoc, syncWithGoogleDrive } from './byosStorage';
import { createPlanFromData } from './planStore';
import { hydrateByosPlan, planToByos, sanitizeByosId } from './byosPlan';
import type { ActualTrack, PlanEntry, PlanSource, Stay } from '../types/plan';

/**
 * 2-스텝 안전 전환용 일괄 마이그레이션 도구:
 * 기존 Firestore(plans/{uid}/plans)에 저장된 플랜을 읽어 BYOS 저장소(IndexedDB + Google Drive)로 이전한다.
 * - 영수증(transport.receipt) · 숙박 캡처(stay.capture) Base64 이미지는 createPlanFromData가 자동으로
 *   plans/assets/ 파일로 분리 저장한다.
 * - 이미 같은 id가 BYOS에 존재하면 중복 생성하지 않고 건너뛴다.
 */

export interface MigrateResult {
  total: number;
  migrated: number;
  skipped: number;
  assetsExtracted: number;
}

function isDataUrl(v?: string) {
  return !!v && /^data:[^;,]+;base64,/i.test(v);
}

export async function countFirestorePlans(uid: string): Promise<number> {
  const snap = await getDocs(collection(db, 'plans', uid, 'plans'));
  return snap.size;
}

export async function migrateFirestoreToByos(uid: string): Promise<MigrateResult> {
  const snap = await getDocs(collection(db, 'plans', uid, 'plans'));
  let migrated = 0;
  let skipped = 0;
  let assetsExtracted = 0;

  for (const d of snap.docs) {
    const id = sanitizeByosId(d.id);
    const exists = await localGetDoc(id);
    if (exists) {
      skipped++;
      continue;
    }
    const raw = d.data() as {
      title?: string;
      entries?: PlanEntry[];
      stays?: Stay[];
      actual?: ActualTrack;
      source?: PlanSource;
    };
    const entries = raw.entries ?? [];
    const stays = raw.stays ?? [];
    for (const e of entries) if (isDataUrl(e.transport?.receipt)) assetsExtracted++;
    for (const s of stays) if (isDataUrl(s.capture)) assetsExtracted++;

    await createPlanFromData(uid, {
      id,
      title: raw.title ?? '(제목 없음)',
      entries,
      stays,
      actual: raw.actual,
      source: raw.source,
    });
    migrated++;
  }

  if (migrated > 0) {
    void syncWithGoogleDrive({
      onHydrate: async (doc) => {
        const { plan } = await hydrateByosPlan(doc);
        return planToByos(plan, { rev: doc.meta.rev, updatedBy: doc.meta.updatedBy }).doc;
      },
    });
  }

  return { total: snap.size, migrated, skipped, assetsExtracted };
}
