import { useState } from 'react';
import { currentLang } from '../i18n';
import { localGetDoc } from '../services/byosStorage';
import { createPlanFromData, describeError } from '../services/planStore';
import { SAMPLE_ID, sampleTrip } from '../services/sampleTrip';
import page from './Page.module.css';

/** 영어 화면에서 플랜이 없을 때: 로그인하지 않고 예시 플랜을 열어 둘러본다 */
export function SampleButton() {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (currentLang() !== 'en') return null;
  const open = async () => {
    setBusy(true);
    setError(null);
    try {
      const row = await localGetDoc(SAMPLE_ID);
      if (!row || row.deleted) await createPlanFromData('', sampleTrip());
      location.hash = `#plan/${SAMPLE_ID}`;
    } catch (err) {
      setError(`예시 플랜을 열지 못했습니다: ${describeError(err)}`);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div style={{ display: 'grid', gap: 8, justifyItems: 'start', margin: '8px 0' }}>
      <button type="button" className={page.btnPrimary} disabled={busy} onClick={() => void open()}>예시 플랜 보기</button>
      <p className={page.muted} style={{ margin: 0 }}>로그인하지 않고 둘러봅니다. 마음껏 고쳐 보고, 필요 없으면 지우세요.</p>
      {error && <p className={page.error} role="alert">{error}</p>}
    </div>
  );
}
