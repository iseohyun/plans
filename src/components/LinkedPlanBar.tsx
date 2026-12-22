import { useEffect, useState } from 'react';
import { Icon } from './Icon';
import { checkLinkedPlan, pullLinkedPlanUpdate, unlinkPlan } from '../services/byosLinkSync';
import { showToast } from '../services/toast';
import type { Plan } from '../types/plan';
import s from './SharedPlanPage.module.css';

/**
 * 실시간 공유 링크(#s/gd/ · #s/od/ · #s/url/)에서 받아 연동된 플랜의 상단 상태 바 (SH BYOS byos-link-sync):
 * - 열릴 때 원본 링크의 최신 rev와 비교해 연동(i-link) · 업데이트 있음 · 링크 끊김(i-unlink)을 표시한다.
 * - 원본이 업데이트되면 「업데이트 반영」으로 최신 내용을 가져올 수 있고, 「연결 해제」로 독립 플랜으로 전환할 수 있다.
 */
export function LinkedPlanBar({ plan }: { plan: Plan }) {
  const imp = plan.importedFrom;
  const [busy, setBusy] = useState(false);

  // 플랜을 열 때 1회 자동 버전 확인
  useEffect(() => {
    if (!imp?.ref) return;
    void checkLinkedPlan(plan);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan.id, imp?.ref]);

  if (!imp) return null;

  const isBroken = imp.status === 'broken';
  const hasUpdate = imp.status === 'update-available';

  const onCheck = async () => {
    setBusy(true);
    try {
      const res = await checkLinkedPlan(plan);
      if (!res) return;
      if (res.status === 'update-available') showToast(`새 버전(v${res.remoteRev ?? ''})이 있습니다`);
      else if (res.status === 'broken') showToast('원본 공유 링크가 만료되었거나 사라졌습니다');
      else showToast('최신 상태입니다');
    } finally {
      setBusy(false);
    }
  };

  const onApply = async () => {
    if (!confirm('원본 공유 링크의 최신 내용으로 이 플랜을 업데이트할까요?')) return;
    setBusy(true);
    try {
      const res = await pullLinkedPlanUpdate(plan);
      if (res.ok) {
        showToast(
          res.hydratedCount
            ? `최신 버전으로 업데이트했습니다 (지역 ${res.hydratedCount}건 자동 보강)`
            : '최신 버전으로 업데이트했습니다',
        );
      } else {
        showToast(res.error || '업데이트하지 못했습니다');
      }
    } finally {
      setBusy(false);
    }
  };

  const onUnlink = async () => {
    if (!confirm('공유 링크 연동을 해제할까요? 저장된 내 일정은 그대로 남고 더 이상 원본 업데이트를 확인하지 않습니다.')) return;
    setBusy(true);
    try {
      await unlinkPlan(plan.id);
      showToast('링크 연동을 해제했습니다');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={s.bar} role="status">
      <span
        className={s.tag}
        style={
          isBroken
            ? { background: 'var(--alert)', color: 'var(--bg)' }
            : hasUpdate
              ? { background: 'var(--accent)', color: 'var(--bg)' }
              : undefined
        }
      >
        <Icon name={isBroken ? 'unlink' : 'link'} size={14} />{' '}
        {isBroken ? '링크 끊김' : hasUpdate ? '업데이트 있음' : '링크 연동됨'}
      </span>
      <span className={s.info}>
        {isBroken
          ? '원본 공유 링크가 만료되었거나 사라졌습니다 (받아 둔 내 일정은 유지됩니다)'
          : hasUpdate
            ? `원본에 새 버전(v${imp.remoteRev ?? '?'})이 있습니다 · 현재 v${imp.rev}`
            : `공유 링크와 연동 중 · v${imp.rev}`}
      </span>
      <div className={s.actions}>
        {hasUpdate && (
          <button
            type="button"
            className={`${s.actionBtn} ${s.actionPrimary}`}
            disabled={busy}
            onClick={() => void onApply()}
          >
            {busy ? '반영 중…' : '업데이트 반영'}
          </button>
        )}
        <button type="button" className={s.actionBtn} disabled={busy} onClick={() => void onCheck()}>
          {busy ? '확인 중…' : isBroken ? '다시 확인' : '업데이트 확인'}
        </button>
        <button type="button" className={s.actionBtn} disabled={busy} onClick={() => void onUnlink()}>
          연결 해제
        </button>
      </div>
    </div>
  );
}
