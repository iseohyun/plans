import { useEffect, useMemo, useState } from 'react';
import type { PlanEntry } from '../types/plan';
import { nearestStations } from '../services/nearStation';
import { Icon } from './Icon';
import styles from './PlanPage.module.css';

const HERE = '__here__';

/** 기준으로 고를 일정: 좌표가 있는 일정(교통편 빼고)을 교통편 날짜에 가까운 차례로 */
export function pickablePlaces(entries: PlanEntry[], date: string) {
  const day = (d: string) => Date.parse(`${d}T00:00:00`) / 86_400_000;
  const base = date ? day(date) : 0;
  return entries
    .filter((e) => !e.transport && typeof e.lat === 'number' && typeof e.lng === 'number')
    .map((e) => ({ e, gap: date ? Math.abs(day(e.date) - base) : 0 }))
    .sort((a, b) => a.gap - b.gap || a.e.date.localeCompare(b.e.date) || (a.e.time ?? '').localeCompare(b.e.time ?? ''))
    .map(({ e }) => e);
}

function placeLabel(e: PlanEntry) {
  const [, m, d] = e.date.split('-');
  const where = e.place ? `${e.name}(${e.place})` : e.name;
  return `${Number(m)}/${Number(d)}${e.time ? ` ${e.time}` : ''} ${where}`;
}

/**
 * 가장 가까운 KTX · SRT 역 고르기. 기준은 현재 위치 또는 일정 장소.
 * 현재 위치는 이 기기 안에서만 거리 계산에 쓰고 저장하거나 보내지 않는다.
 */
export function NearStationPicker({ entries, date, carrier, other, otherLabel, onPick, onClose }: {
  entries: PlanEntry[];
  /** 교통편 출발 날짜(기준 일정 차례를 정함) */
  date: string;
  carrier: string;
  /** 맞은편 역(출발역을 찾을 때는 도착역) */
  other: string;
  otherLabel: string;
  onPick: (station: string) => void;
  onClose: () => void;
}) {
  const places = useMemo(() => pickablePlaces(entries, date), [entries, date]);
  const [source, setSource] = useState<string>(places[0]?.id ?? HERE);
  const [here, setHere] = useState<[number, number] | null>(null);
  const [locating, setLocating] = useState(false);
  const [locError, setLocError] = useState<string | null>(null);

  useEffect(() => {
    if (source !== HERE || here || locating) return;
    if (!('geolocation' in navigator)) {
      setLocError('이 브라우저는 현재 위치를 알려 주지 않습니다.');
      return;
    }
    setLocating(true);
    setLocError(null);
    navigator.geolocation.getCurrentPosition(
      (p) => { setHere([p.coords.latitude, p.coords.longitude]); setLocating(false); },
      (err) => {
        setLocating(false);
        setLocError(err.code === err.PERMISSION_DENIED ? '위치 권한이 꺼져 있습니다. 브라우저 설정에서 허용해 주세요.' : '현재 위치를 알 수 없습니다.');
      },
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 60_000 },
    );
  }, [source, here, locating]);

  const at: [number, number] | null = source === HERE
    ? here
    : (() => { const e = places.find((x) => x.id === source); return e ? [e.lat!, e.lng!] : null; })();
  const list = at ? nearestStations(at, carrier, other) : [];

  return (
    <div className={styles.nearBox} role="group" aria-label="가까운 역 찾기">
      <div className={styles.nearHead}>
        <select value={source} onChange={(e) => setSource(e.target.value)} aria-label="어디서 가까운 역">
          <option value={HERE}>현재 위치</option>
          {places.map((e) => <option key={e.id} value={e.id}>{placeLabel(e)}</option>)}
        </select>
        <button type="button" className={styles.iconBtn} onClick={onClose} title="닫기" aria-label="가까운 역 찾기 닫기">
          <Icon name="x" />
        </button>
      </div>
      {source === HERE && locating && <p className={styles.nearNote}>현재 위치를 찾는 중…</p>}
      {source === HERE && locError && <p className={styles.nearNote}>{locError}</p>}
      {list.length > 0 && (
        <ul className={styles.nearList}>
          {list.map((s) => (
            <li key={s.name}>
              <button type="button" onClick={() => onPick(s.name)}>
                <b>{s.name}</b>
                <span className={styles.nearKm}>{s.km < 10 ? s.km.toFixed(1) : Math.round(s.km)}km</span>
                {other && (
                  <span className={s.reach.length ? styles.nearOk : styles.nearNo}>
                    {s.reach.length ? `${otherLabel} ${other}까지 ${s.reach.join(' · ')}` : `${other}까지 같은 노선 없음(갈아타기)`}
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className={styles.nearNote}>
        직선거리 순서입니다. {other ? '같은 노선이어도 모든 열차가 서지는 않으니 시간표에서 확인하세요.' : `${otherLabel}을 먼저 고르면 그 역까지 같은 노선인지 함께 보입니다.`}
      </p>
    </div>
  );
}
