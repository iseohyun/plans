import { useCallback, useEffect, useState } from 'react';
import type { Plan } from '../types/plan';
import { geoStore } from '../services/geo';
import { OFFLINE_ERROR_TEXT, downloadPlan, stopOffline, useOffline } from '../services/offline';
import { showToast } from '../services/toast';
import { MAP_PREFETCH_OPTIONS, type MapPrefetch } from '../services/settings';
import {
  POLICY_TEXT, downloadNow, fmtBytes, onGeoEvent, shownPrefetchMode, stopDownload, type PrefetchState,
} from '../services/mapPrefetch';
import { BottomSheet } from './BottomSheet';
import { Icon } from './Icon';
import { Seg } from './SettingsParts';
import styles from './MapPrefetch.module.css';

type Progress = { done: number; total: number } | null;

/**
 * 「지금 받기 · 약 3.4MB」(WebApp 「지도」 「미리 받기」): 미리 받을 것이 남았고 저절로 받지 않을 때(모바일 데이터 · 연결을 모르는 휴대폰 ·
 * 미리 받지 않음) 지도 아래와 설정에 보인다. 누르면 연결 종류와 상관없이 바로 받고, 받는 동안 진행(받은 수 / 전체)과 「멈추기」.
 * 저절로 받는 중에는 조용히 받는다(보이지 않음).
 */
export function PrefetchNow({ state, progress, always = false }: { state: PrefetchState | null; progress: Progress; always?: boolean }) {
  if (!state) return null;
  if (state.running && state.forced) {
    const p = progress ?? { done: state.progress.done, total: state.progress.total };
    const pct = p.total ? Math.round((p.done / p.total) * 100) : 0;
    return (
      <div className={styles.bar} role="status">
        <span className={styles.meter} aria-hidden="true"><i style={{ width: `${pct}%` }} /></span>
        <span className={styles.count}>지도 받는 중 {p.done} / {p.total}</span>
        <button type="button" className={styles.stop} onClick={stopDownload}>멈추기</button>
      </div>
    );
  }
  // 설정 화면(always)은 저절로 받는 기기에서도 남은 것을 바로 받게 한다
  if (state.pending.files === 0 || (!state.offer && !always) || state.running) return null;
  return (
    <div className={styles.bar}>
      <button type="button" className={styles.now} onClick={() => void downloadNow()} title={POLICY_TEXT[state.reason] ?? ''}>
        <Icon name="install" /> 지금 받기 · 약 {fmtBytes(state.pending.gz)}
      </button>
    </div>
  );
}

/**
 * 연결 종류를 모르는 휴대폰에 한 번 묻기: 미리 받을 것이 처음 생길 때. 답은 설정 「지도 미리 받기」에 저장한다.
 * 답하지 않고 닫으면 다시 묻지 않고, 설정에서 고르게 둔다(그때까지는 저절로 받지 않고 「지금 받기」만).
 */
export function PrefetchAsk({ pendingGz, onAnswer, onClose }: { pendingGz: number; onAnswer: (mode: Exclude<MapPrefetch, null>) => void; onClose: () => void }) {
  return (
    <BottomSheet
      labelledBy="prefetch-ask-title"
      onClose={onClose}
      startFull // 답할 단추가 접힌 아래에 숨지 않게 펼쳐서 연다
      head={
        <div className={styles.head}>
          <span className={styles.kindIcon}><Icon name="install" /></span>
          <h3 id="prefetch-ask-title" className={styles.title}>지도 미리 받기</h3>
          <button type="button" className={styles.iconBtn} onClick={onClose} title="닫기" aria-label="지도 미리 받기 닫기">
            <Icon name="x" />
          </button>
        </div>
      }
    >
      <p className={styles.text}>
        다가오는 여행의 지도 자료(경계 · 큰길, 약 {fmtBytes(pendingGz)})를 미리 받아 두면 통신이 약한 곳에서도 지도가 바로 보입니다.
        이 기기는 Wi-Fi인지 모바일 데이터인지 알 수 없어 한 번 여쭙니다.
      </p>
      <div className={styles.choices}>
        {MAP_PREFETCH_OPTIONS.map((o) => (
          <button key={o.id} type="button" className={o.id === 'wifi' ? styles.choiceMain : styles.choice} onClick={() => onAnswer(o.id)}>
            {o.label}
          </button>
        ))}
      </div>
      <p className={styles.note}>
        「Wi-Fi에서만」을 고르면 이 기기에서는 Wi-Fi인지 알 수 없으므로, 받을 것이 있을 때 지도 아래에 「지금 받기」를 보입니다. 설정에서 바꿀 수 있습니다.
      </p>
    </BottomSheet>
  );
}

/** 설정 「지도 미리 받기」: Wi-Fi에서만 · 항상 · 미리 받지 않음. 연결 종류를 모르는 휴대폰에서 아직 정하지 않았으면 「정하지 않음」 */
export function PrefetchModeSetting({ value, onChange, state }: { value: MapPrefetch; onChange: (v: Exclude<MapPrefetch, null>) => void; state: PrefetchState | null }) {
  const shown = shownPrefetchMode(value);
  return (
    <>
      <Seg label="지도 미리 받기" value={shown ?? ('' as Exclude<MapPrefetch, null>)} options={MAP_PREFETCH_OPTIONS} onChange={onChange} />
      <p className={styles.note}>
        {shown === null && '정하지 않음. '}
        {state ? POLICY_TEXT[state.reason] ?? '' : ''}
      </p>
    </>
  );
}

const regionNames = (() => {
  try {
    return new Intl.DisplayNames(['ko'], { type: 'region' });
  } catch {
    return null;
  }
})();
/**
 * 묶음 이름: 받기 모듈이 붙인 이름. 나라 묶음은 자료 목록(catalog)을 읽기 전이면 코드(kr)로 오므로,
 * 목록을 기다리지 않고 브라우저의 지역 이름(대한민국 · 일본)으로 바꾼다.
 */
const bundleName = (g: { key: string; name: string }) =>
  g.name === g.key && /^[a-z]{2}$/.test(g.key) ? regionNames?.of(g.key.toUpperCase()) ?? g.key : g.name;

/**
 * 설정 「저장한 지도 자료」: 묶음(나라 · 세계지도 · 큰길)마다 크기와 「지우기」, 미리 받을 것이 남았으면 「지금 받기」.
 * 지운 자료는 다시 필요할 때 받는다. 지도 자료는 개인 자료가 아니라 로그아웃해도 지우지 않는다.
 */
export function SavedMapData({ state, progress }: { state: PrefetchState | null; progress: Progress }) {
  const [rows, setRows] = useState<Array<{ key: string; name: string; bytes: number }> | null>(null);
  const [busy, setBusy] = useState('');
  const load = useCallback(() => {
    geoStore()
      .usage()
      .then((u) => setRows(u.filter((g) => g.key !== 'catalog').map((g) => ({ ...g, name: bundleName(g) }))), () => setRows([]));
  }, []);
  useEffect(() => {
    load();
    return onGeoEvent((e) => {
      if (e.type === 'end' || e.type === 'removed' || e.type === 'cleared') load();
    });
  }, [load]);
  const remove = async (key: string) => {
    setBusy(key);
    try {
      await geoStore().remove(key);
    } finally {
      setBusy('');
      load();
    }
  };
  return (
    <>
      {rows === null ? (
        <p className={styles.note}>읽는 중…</p>
      ) : rows.length === 0 ? (
        <p className={styles.note}>저장한 지도 자료가 없습니다.</p>
      ) : (
        <ul className={styles.saved}>
          {rows.map((g) => (
            <li key={g.key} className={styles.savedRow}>
              <span className={styles.savedName}>{g.name}</span>
              <span className={styles.savedSize}>{fmtBytes(g.bytes)}</span>
              <button type="button" className={styles.remove} disabled={busy === g.key} onClick={() => void remove(g.key)}
                aria-label={`${g.name} 지도 자료 지우기`}>
                지우기
              </button>
            </li>
          ))}
        </ul>
      )}
      <PrefetchNow state={state} progress={progress} always />
    </>
  );
}

const fmtAt = (iso: string) => {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}월 ${d.getDate()}일 ${p(d.getHours())}:${p(d.getMinutes())}`;
};

/**
 * 플랜 화면의 현재 화면 설정 판: 「지도 받기(오프라인)」(WebApp 「지도」 「지도 받기 (오프라인)」). 「미리 받기」를 누르면 진행(받은 수 / 전체)과
 * 「멈추기」, 끝나면 받은 때 · 용량. 받는 중에 판을 닫았다 다시 열면 같은 일을 이어 본다. 자동 받기는 services/offline.ts.
 */
export function PlanOffline({ plan }: { plan: Plan }) {
  const { status, running, busyOther } = useOffline(plan.id);
  const [error, setError] = useState('');
  const start = async () => {
    setError('');
    const r = await downloadPlan(plan);
    if (r.error && r.error !== 'stopped') {
      setError(OFFLINE_ERROR_TEXT[r.error]);
      showToast(OFFLINE_ERROR_TEXT[r.error]);
    } else if (r.status) showToast(r.status.failed ? `지도를 받았습니다(받지 못한 파일 ${r.status.failed}개)` : '이 플랜을 기기에 받았습니다');
  };
  const pct = running?.total ? Math.round((running.done / running.total) * 100) : 0;
  return (
    <div className={styles.offline}>
      <div className={styles.offlineHead}>
        <span>지도 받기(오프라인)</span>
        {running ? (
          <button type="button" className={styles.stop} onClick={stopOffline}>멈추기</button>
        ) : (
          <button type="button" className={styles.now} onClick={() => void start()} disabled={busyOther}>
            <Icon name="install" /> {busyOther ? '다른 플랜을 받는 중' : '미리 받기'}
          </button>
        )}
      </div>
      {running ? (
        <div className={styles.bar} role="status">
          <span className={styles.meter} aria-hidden="true"><i style={{ width: `${pct}%` }} /></span>
          <span className={styles.count}>{running.total ? `받는 중 ${running.done} / ${running.total}` : '받을 파일을 세는 중…'}</span>
        </div>
      ) : status ? (
        <p className={styles.note}>
          받은 때 {fmtAt(status.at)} · {fmtBytes(status.bytes)}
          {status.failed > 0 && ` · 받지 못한 파일 ${status.failed}개`}
        </p>
      ) : (
        <p className={styles.note}>화면 파일과 이 플랜의 경계 · 큰길 지도를 기기에 받아 둡니다. 거리 지도 그림은 받지 않습니다.</p>
      )}
      {error && <p className={styles.error} role="alert">{error}</p>}
    </div>
  );
}
