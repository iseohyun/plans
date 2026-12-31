import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  CURRENCIES, TRANSPORT_LABEL, transportTitle,
  type EntryInput, type PlanEntry, type SeatPart, type Transport, type TransportKind, type Traveler,
} from '../types/plan';
import { WhoPicker } from './WhoPicker';
import { shrinkImage } from '../services/image';
import { TRAIN_CARRIERS, hasStation, stationsOf, type StationLines } from '../constants/stations';
import {
  formatAirportByIata, loadBusTerminals, loadGlobalAirports, loadKrAirSchedules,
  loadKrRailTimetables, loadRailStations, matchKrFlight, matchKrTrain,
  type GlobalAirport, type KrFlightMatch, type KrTrainMatch,
} from '../services/transit';
import { Icon } from './Icon';
import { NearStationPicker } from './NearStationPicker';
import page from './Page.module.css';
import { AssetImg } from './AssetImg';
import styles from './PlanPage.module.css';

/** 입력 중인 교통편. 숫자도 입력 칸 그대로 글로 둔다 */
export interface TransportDraft {
  kind: TransportKind;
  /** 출발 날짜 · 시각(일정의 date · time) */
  date: string;
  time: string;
  arriveDate: string;
  arriveTime: string;
  carrier: string;
  number: string;
  from: string;
  via: { place: string; time: string }[];
  to: string;
  terminal: string;
  passengers: string;
  seats: SeatPart[];
  ticketNo: string;
  seatClass: string;
  payments: { method: string; amount: string }[];
  site: string;
  price: string;
  currency: string;
  paidAt: string;
  receipt: string;
  memo: string;
  /** 타는 사람(없으면 모두) */
  who?: string[];
}

export function emptyTransport(date: string, kind: TransportKind = 'train'): TransportDraft {
  return {
    kind, date, time: '', arriveDate: '', arriveTime: '',
    carrier: '', number: '', from: '', via: [], to: '', terminal: '', passengers: '',
    seats: [{}], ticketNo: '', seatClass: '', payments: [], site: '', price: '', currency: CURRENCIES[0], paidAt: '', receipt: '', memo: '',
  };
}

export function transportDraftFrom(e: PlanEntry): TransportDraft {
  const t = e.transport!;
  return {
    ...emptyTransport(e.date, t.kind),
    time: e.time ?? '',
    arriveDate: t.arriveDate ?? '',
    arriveTime: t.arriveTime ?? '',
    carrier: t.carrier ?? '',
    number: t.number ?? '',
    from: t.from ?? '',
    // 예전 모양(문자열 목록)도 읽는다
    via: (t.via ?? []).map((v) => (typeof v === 'string' ? { place: v, time: '' } : { place: v.place ?? '', time: v.time ?? '' })),
    to: t.to ?? '',
    terminal: t.terminal ?? '',
    passengers: t.passengers ?? '',
    seats: t.seats?.length ? t.seats.map((s) => ({ ...s })) : [{}],
    ticketNo: t.ticketNo ?? '',
    seatClass: t.seatClass ?? '',
    payments: (t.payments ?? []).map((p) => ({ method: p.method ?? '', amount: p.amount === undefined ? '' : String(p.amount) })),
    site: t.site ?? '',
    price: t.price === undefined ? '' : String(t.price),
    currency: t.currency ?? CURRENCIES[0],
    paidAt: t.paidAt ?? '',
    receipt: t.receipt ?? '',
    memo: t.memo ?? '',
    who: e.who,
  };
}

/** 저장할 일정 모양으로(빈 칸은 뺀다). 맞지 않으면 까닭을 던진다 */
export function transportInputFrom(d: TransportDraft): EntryInput {
  const t = (v: string) => v.trim() || undefined;
  if (!d.date) throw new Error('출발 날짜를 골라 주세요.');
  if (d.arriveDate && d.arriveDate < d.date) throw new Error('도착 날짜가 출발보다 빠릅니다.');
  const num = (v: string) => (v.trim() ? Number(v.replace(/,/g, '')) : undefined);
  const payments = d.payments
    .filter((p) => p.method.trim() || p.amount.trim())
    .map((p) => {
      const amount = num(p.amount);
      if (amount !== undefined && !(amount >= 0)) throw new Error('결제 수단의 금액은 숫자로 적어 주세요.');
      return amount === undefined ? { method: p.method.trim() } : { method: p.method.trim(), amount };
    });
  const paySum = payments.reduce((a, p) => a + (p.amount ?? 0), 0);
  // 결제 금액을 비워 두면 결제 수단별 금액의 합
  const price = num(d.price) ?? (paySum > 0 ? paySum : undefined);
  if (price !== undefined && !(price >= 0)) throw new Error('가격은 숫자로 적어 주세요.');
  const seats = d.seats
    .map((s, i) => ({ from: i === 0 ? undefined : s.from?.trim() || undefined, car: s.car?.trim() || undefined, seat: s.seat?.trim() || undefined }))
    .filter((s) => s.car || s.seat);
  const transport: Transport = {
    kind: d.kind,
    carrier: t(d.carrier),
    number: t(d.number),
    from: t(d.from),
    via: (() => {
      const v = d.via
        .map((x) => ({ place: x.place.trim(), time: x.time }))
        .filter((x) => x.place)
        .map((x) => (x.time ? x : { place: x.place }));
      return v.length ? v : undefined;
    })(),
    to: t(d.to),
    arriveDate: d.arriveDate && d.arriveDate !== d.date ? d.arriveDate : undefined,
    arriveTime: t(d.arriveTime),
    terminal: d.kind === 'train' ? undefined : t(d.terminal),
    passengers: t(d.passengers),
    seats: seats.length ? seats : undefined,
    ticketNo: t(d.ticketNo),
    seatClass: t(d.seatClass),
    payments: payments.length ? payments : undefined,
    site: t(d.site),
    price,
    currency: price === undefined ? undefined : d.currency,
    paidAt: t(d.paidAt),
    receipt: d.receipt || undefined,
    memo: t(d.memo),
  };
  // Firestore는 배열 안 객체의 undefined를 받지 않는 경우가 있어 빈 값은 지운다
  for (const k of Object.keys(transport) as (keyof Transport)[]) if (transport[k] === undefined) delete transport[k];
  return { name: transportTitle(transport), date: d.date, time: d.time || undefined, transport, who: d.who };
}

interface Props {
  draft: TransportDraft;
  onChange: (d: TransportDraft) => void;
  editing: boolean;
  busy: boolean;
  error: string | null;
  onSubmit: () => void;
  onClose: () => void;
  /** 고칠 때만: 이 교통편 지우기(한 번 더 묻는다) */
  onRemove?: () => void;
  /** 이 플랜의 일정(가까운 역 찾기의 기준 장소) */
  entries?: PlanEntry[];
  travelers?: Traveler[];
}

const KINDS: TransportKind[] = ['flight', 'train', 'bus'];
const OTHER = '__other__';

/**
 * 역 고르기: 그 열차(KTX · SRT · ITX …)의 정차역 목록이 있으면 노선별로 묶은 목록에서 고르고,
 * 목록에 없으면 「직접 입력」으로 글 칸이 된다. 목록이 없는 열차 · 비행기 · 버스는 처음부터 글 칸.
 */
function PlaceInput({ value, onChange, lines, label, placeholder, listId }: {
  value: string; onChange: (v: string) => void; lines: StationLines | null; label: string; placeholder?: string; listId?: string;
}) {
  const [forced, setForced] = useState(false);
  const manual = !lines || forced || (!!value && !hasStation(lines, value));
  if (manual) {
    return (
      <span className={styles.placeRow}>
        <input value={value} onChange={(e) => onChange(e.target.value)} maxLength={40} aria-label={label} placeholder={placeholder} list={listId} />
        {lines && (
          <button type="button" className={styles.linkBtn} onClick={() => { setForced(false); onChange(''); }}>목록</button>
        )}
      </span>
    );
  }
  return (
    <select
      value={value}
      aria-label={label}
      onChange={(e) => {
        if (e.target.value === OTHER) {
          setForced(true);
          onChange('');
        } else onChange(e.target.value);
      }}
    >
      <option value="">역 고르기</option>
      {lines.map((l) => (
        <optgroup key={l.line} label={l.line}>
          {l.stations.map((s) => <option key={`${l.line}-${s}`} value={s}>{s}</option>)}
        </optgroup>
      ))}
      <option value={OTHER}>목록에 없음(직접 입력)</option>
    </select>
  );
}

/** 기차 운영사: KTX · SRT · ITX … 에서 고르고, 그 밖은 직접 입력. 비행기 · 버스는 글 칸 */
function CarrierInput({ value, onChange, kind }: { value: string; onChange: (v: string) => void; kind: TransportKind }) {
  const [forced, setForced] = useState(false);
  const manual = kind !== 'train' || forced || (!!value && !TRAIN_CARRIERS.includes(value));
  if (manual) {
    return (
      <span className={styles.placeRow}>
        <input value={value} onChange={(e) => onChange(e.target.value)} maxLength={40} aria-label={TRANSPORT_LABEL[kind].carrier}
          placeholder={kind === 'flight' ? '예: 대한항공' : kind === 'bus' ? '예: 고속버스' : '열차 이름'} />
        {kind === 'train' && (
          <button type="button" className={styles.linkBtn} onClick={() => { setForced(false); onChange(''); }}>목록</button>
        )}
      </span>
    );
  }
  return (
    <select
      value={value}
      aria-label={TRANSPORT_LABEL[kind].carrier}
      onChange={(e) => {
        if (e.target.value === OTHER) {
          setForced(true);
          onChange('');
        } else onChange(e.target.value);
      }}
    >
      <option value="">열차 고르기</option>
      {TRAIN_CARRIERS.map((c) => <option key={c} value={c}>{c}</option>)}
      <option value={OTHER}>그 밖(직접 입력)</option>
    </select>
  );
}

/**
 * 교통편 상자: 비행기 · 기차 · 버스를 고르면 그에 맞는 칸 이름으로.
 * 좌석은 「+ 좌석 바뀜」으로 어디서부터 몇 호차 몇 번으로 바뀌는지 더한다. 영수증 사진은 줄여서 플랜에 넣는다.
 */
export function TransportForm({ draft, onChange, editing, busy, error, onSubmit, onClose, onRemove, entries = [], travelers }: Props) {
  const [imgBusy, setImgBusy] = useState(false);
  /** 가까운 역 · 공항 · 버스터미널 찾기를 연 칸 */
  const [near, setNear] = useState<'from' | 'to' | null>(null);
  const [imgError, setImgError] = useState<string | null>(null);
  /** 공항 · 버스터미널 자동완성 목록(해당 교통편 종류일 때만 지연 로드) */
  const [airOptions, setAirOptions] = useState<string[]>([]);
  const [busOptions, setBusOptions] = useState<string[]>([]);
  const airportsRef = useRef<GlobalAirport[]>([]);
  /** 한국 열차 · 항공 정기 시간표 조회 상자 */
  const [schedOpen, setSchedOpen] = useState(false);
  const [schedBusy, setSchedBusy] = useState(false);
  const [schedNote, setSchedNote] = useState<string | null>(null);
  const [trainHits, setTrainHits] = useState<KrTrainMatch[]>([]);
  const [flightHits, setFlightHits] = useState<KrFlightMatch[]>([]);

  const L = TRANSPORT_LABEL[draft.kind];
  /** KTX · SRT · ITX면 정차역 목록 */
  const lines = draft.kind === 'train' ? stationsOf(draft.carrier) : null;
  const placeListId = draft.kind === 'flight' ? 'transit-airports' : draft.kind === 'bus' ? 'transit-bus-terminals' : undefined;
  const setPay = (i: number, v: Partial<{ method: string; amount: string }>) =>
    set('payments', draft.payments.map((x, j) => (j === i ? { ...x, ...v } : x)));
  const setVia = (i: number, v: Partial<{ place: string; time: string }>) => set('via', draft.via.map((x, j) => (j === i ? { ...x, ...v } : x)));
  const set = <K extends keyof TransportDraft>(k: K, v: TransportDraft[K]) => onChange({ ...draft, [k]: v });
  const setSeat = (i: number, part: Partial<SeatPart>) =>
    set('seats', draft.seats.map((s, j) => (j === i ? { ...s, ...part } : s)));

  useEffect(() => {
    if (draft.kind !== 'flight' || airOptions.length) return;
    let alive = true;
    loadGlobalAirports().then((all) => {
      if (!alive || !all.length) return;
      airportsRef.current = all;
      const featured = all
        .filter((a) => a.country === 'kr' || a.nameKo || a.type === 'large')
        .sort((a, b) => (a.country === 'kr' ? 0 : a.nameKo ? 1 : 2) - (b.country === 'kr' ? 0 : b.nameKo ? 1 : 2) || a.iata.localeCompare(b.iata))
        .slice(0, 350)
        .map((a) => (a.nameKo ? `${a.nameKo}(${a.iata})` : `${a.iata} ${a.name}`));
      setAirOptions(featured);
    });
    return () => { alive = false; };
  }, [draft.kind, airOptions.length]);

  useEffect(() => {
    if (draft.kind !== 'bus' || busOptions.length) return;
    let alive = true;
    loadBusTerminals('kr').then((all) => {
      if (!alive || !all.length) return;
      const major = all
        .filter((t) => t.type !== 'local' || t.expressId || t.intercityId)
        .map((t) => t.name);
      setBusOptions([...new Set(major)].slice(0, 350));
    });
    return () => { alive = false; };
  }, [draft.kind, busOptions.length]);

  const lookupSchedule = async () => {
    setSchedOpen(true);
    setSchedBusy(true);
    setSchedNote(null);
    setTrainHits([]);
    setFlightHits([]);
    try {
      if (draft.kind === 'train') {
        const [doc, stations] = await Promise.all([loadKrRailTimetables(), loadRailStations('kr')]);
        if (!doc || !stations.length) {
          setSchedNote('시간표 자료를 불러오지 못했습니다.');
          return;
        }
        const hits = matchKrTrain(doc, stations, { number: draft.number, from: draft.from, to: draft.to });
        setTrainHits(hits);
        if (!hits.length) setSchedNote('일치하는 국내 정기 열차가 없습니다. 열차 번호나 출발 · 도착역을 확인해 주세요.');
      } else if (draft.kind === 'flight') {
        const [doc, airports] = await Promise.all([loadKrAirSchedules(), airportsRef.current.length ? Promise.resolve(airportsRef.current) : loadGlobalAirports()]);
        if (airports.length) airportsRef.current = airports;
        if (!doc) {
          setSchedNote('항공 정기편 자료를 불러오지 못했습니다.');
          return;
        }
        const hits = matchKrFlight(doc, { number: draft.number, from: draft.from, to: draft.to });
        setFlightHits(hits);
        if (!hits.length) setSchedNote('일치하는 국내 · 국제 정기편이 없습니다. 편명(예: KE703)이나 출도착 공항(IATA)을 확인해 주세요.');
      }
    } finally {
      setSchedBusy(false);
    }
  };

  const applyTrain = (h: KrTrainMatch) => {
    onChange({
      ...draft,
      carrier: h.carrier || draft.carrier,
      number: h.no,
      from: h.from,
      to: h.to,
      time: h.dep || draft.time,
      arriveTime: h.arr || draft.arriveTime,
    });
    setSchedOpen(false);
  };

  const applyFlight = (h: KrFlightMatch) => {
    const airList = airportsRef.current;
    onChange({
      ...draft,
      carrier: h.airline || draft.carrier,
      number: h.no,
      from: formatAirportByIata(h.from, airList),
      to: formatAirportByIata(h.to, airList),
      time: h.dep || draft.time,
      arriveTime: h.arr || draft.arriveTime,
      terminal: h.terminal || draft.terminal,
    });
    setSchedOpen(false);
  };

  const nearTitle = draft.kind === 'flight' ? '가까운 공항 찾기' : draft.kind === 'bus' ? '가까운 버스터미널 찾기' : '가까운 역 찾기';
  const nearBtn = (which: 'from' | 'to') => (
    <button type="button" className={`${styles.iconBtn} ${near === which ? styles.iconOn : ''}`}
      onClick={() => setNear(near === which ? null : which)} aria-pressed={near === which}
      title={nearTitle} aria-label={`${which === 'from' ? '출발' : '도착'}${L.place}: ${nearTitle}`}>
      <Icon name="pin" />
    </button>
  );
  const nearBox = (which: 'from' | 'to') => (
    <NearStationPicker
      kind={draft.kind}
      entries={entries}
      date={draft.date}
      carrier={draft.carrier}
      other={which === 'from' ? draft.to : draft.from}
      otherLabel={which === 'from' ? `도착${L.place}` : `출발${L.place}`}
      onPick={(name) => { set(which, name); setNear(null); }}
      onClose={() => setNear(null)}
    />
  );

  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSubmit();
  };

  const draftRef = useRef(draft);
  draftRef.current = draft;
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);
  const pickReceipt = async (file: File | undefined) => {
    if (!file) return;
    setImgBusy(true);
    setImgError(null);
    try {
      const img = await shrinkImage(file);
      // 줄이는 동안 고친 칸을 덮지 않게 가장 새 값에, 그사이 상자가 닫혔으면 버린다
      if (alive.current) onChange({ ...draftRef.current, receipt: img });
    } catch (err) {
      setImgError((err as Error).message);
    } finally {
      setImgBusy(false);
    }
  };

  return (
    <form className={page.card} onSubmit={submit} aria-label={editing ? '교통편 고치기' : '새 교통편'}>
      <div className={styles.formHead}>
        <h3 className={styles.formTitle}>{editing ? '교통편 고치기' : '새 교통편'}</h3>
        <button type="button" className={styles.iconBtn} onClick={onClose} title="닫기" aria-label="교통편 상자 닫기">
          <Icon name="x" />
        </button>
      </div>
      <div className={styles.form}>
        <WhoPicker travelers={travelers} who={draft.who} onChange={(who) => set('who', who)} />
        <div className={`${styles.wide} ${styles.seg}`} role="radiogroup" aria-label="교통편 종류">
          {KINDS.map((k) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={draft.kind === k}
              className={draft.kind === k ? styles.segOn : ''}
              onClick={() => { setNear(null); setSchedOpen(false); set('kind', k); }}
            >
              {TRANSPORT_LABEL[k].name}
            </button>
          ))}
        </div>

        <label>
          {L.carrier}
          <CarrierInput key={draft.kind} value={draft.carrier} onChange={(v) => set('carrier', v)} kind={draft.kind} />
        </label>
        <label>
          <span className={styles.labelHead}>
            <span>{L.number}</span>
            {(draft.kind === 'train' || draft.kind === 'flight') && (
              <button type="button" className={styles.linkBtn} onClick={() => void lookupSchedule()}>
                시간표 조회
              </button>
            )}
          </span>
          <input value={draft.number} onChange={(e) => set('number', e.target.value)} maxLength={20}
            placeholder={draft.kind === 'train' ? '예: 101' : draft.kind === 'flight' ? '예: KE703' : '예: 1234'} />
        </label>
        {schedOpen && (draft.kind === 'train' || draft.kind === 'flight') && (
          <div className={`${styles.wide} ${styles.nearBox}`} role="group" aria-label="정기 시간표 조회">
            <div className={styles.nearHead}>
              <span className={styles.placeLabel}>{draft.kind === 'train' ? '국내 정기 열차 시간표' : '국내 · 국제 정기 항공편'}</span>
              <button type="button" className={styles.iconBtn} onClick={() => setSchedOpen(false)} title="닫기" aria-label="시간표 조회 닫기">
                <Icon name="x" />
              </button>
            </div>
            {schedBusy && <p className={styles.nearNote}>시간표를 찾는 중…</p>}
            {schedNote && <p className={styles.nearNote}>{schedNote}</p>}
            {trainHits.length > 0 && (
              <ul className={styles.nearList}>
                {trainHits.map((h, i) => (
                  <li key={`${h.no}-${h.dep}-${i}`}>
                    <button type="button" onClick={() => applyTrain(h)}>
                      <b>{h.grade} {h.no}</b>
                      <span className={styles.nearKm}>{h.dep} → {h.arr} ({h.min}분)</span>
                      <span className={styles.nearOk}>{h.from} → {h.to}{h.fare ? ` · ${h.fare.toLocaleString()}원` : ''}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {flightHits.length > 0 && (
              <ul className={styles.nearList}>
                {flightHits.map((h, i) => (
                  <li key={`${h.no}-${h.from}-${h.dep}-${i}`}>
                    <button type="button" onClick={() => applyFlight(h)}>
                      <b>{h.no} {h.airline}</b>
                      <span className={styles.nearKm}>{h.dep} → {h.arr}</span>
                      <span className={styles.nearOk}>{h.from} → {h.to}{h.terminal ? ` · ${h.terminal}` : ''}{h.days ? ` · ${h.days}` : ''}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <p className={styles.nearNote}>항목을 누르면 운영사 · 출도착지 · 시각이 채워집니다. 실제 운항은 변동될 수 있습니다.</p>
          </div>
        )}

        <h4 className={styles.group}>출발 · 도착</h4>
        {/* 출발지 오른쪽의 + 로 경유지를 더한다(지나는 차례대로 출발지 아래에) */}
        <div className={`${styles.wide} ${styles.placeField}`}>
          <span className={styles.placeLabel}>출발{L.place}</span>
          <div className={styles.placeLine}>
            <PlaceInput value={draft.from} onChange={(v) => set('from', v)} lines={lines} label={`출발${L.place}`} listId={placeListId} />
            {nearBtn('from')}
            <button type="button" className={styles.iconBtn} title="경유지 더하기" aria-label="경유지 더하기"
              onClick={() => set('via', [...draft.via, { place: '', time: '' }])}>
              <Icon name="plus" />
            </button>
          </div>
          {near === 'from' && nearBox('from')}
        </div>
        {draft.via.map((v, i) => (
          <div key={i} className={`${styles.wide} ${styles.placeField}`}>
            <span className={styles.placeLabel}>경유 {draft.via.length > 1 ? i + 1 : ''}</span>
            <div className={styles.placeLine}>
              <PlaceInput value={v.place} onChange={(x) => setVia(i, { place: x })} lines={lines} label={`경유지 ${i + 1}`} listId={placeListId} />
              <input type="time" className={styles.viaTime} value={v.time} onChange={(e) => setVia(i, { time: e.target.value })}
                aria-label={`경유지 ${i + 1} 시각`} />
              <button type="button" className={styles.iconBtn} title="이 경유지 빼기" aria-label={`경유지 ${i + 1} 빼기`}
                onClick={() => set('via', draft.via.filter((_, j) => j !== i))}>
                <Icon name="x" />
              </button>
            </div>
          </div>
        ))}
        <div className={`${styles.wide} ${styles.placeField}`}>
          <span className={styles.placeLabel}>도착{L.place}</span>
          <div className={styles.placeLine}>
            <PlaceInput value={draft.to} onChange={(v) => set('to', v)} lines={lines} label={`도착${L.place}`} listId={placeListId} />
            {nearBtn('to')}
            <span className={styles.placeSpacer} />
          </div>
          {near === 'to' && nearBox('to')}
        </div>
        {draft.kind === 'flight' && airOptions.length > 0 && (
          <datalist id="transit-airports">
            {airOptions.map((o) => <option key={o} value={o} />)}
          </datalist>
        )}
        {draft.kind === 'bus' && busOptions.length > 0 && (
          <datalist id="transit-bus-terminals">
            {busOptions.map((o) => <option key={o} value={o} />)}
          </datalist>
        )}
        <label>
          <span>출발 날짜 <span className={styles.req}>(꼭)</span></span>
          <input type="date" value={draft.date} onChange={(e) => set('date', e.target.value)} required />
        </label>
        <label>
          출발 시각
          <input type="time" value={draft.time} onChange={(e) => set('time', e.target.value)} />
        </label>
        <label>
          <span>도착 날짜 <span className={styles.req}>(다른 날이면)</span></span>
          <input type="date" value={draft.arriveDate} min={draft.date || undefined} onChange={(e) => set('arriveDate', e.target.value)} />
        </label>
        <label>
          도착 시각
          <input type="time" value={draft.arriveTime} onChange={(e) => set('arriveTime', e.target.value)} />
        </label>
        {L.terminal && (
          <label className={styles.wide}>
            {L.terminal}
            <input value={draft.terminal} onChange={(e) => set('terminal', e.target.value)} maxLength={40} />
          </label>
        )}

        <h4 className={styles.group}>이용자 · 좌석</h4>
        <label className={styles.wide}>
          이용자
          <input value={draft.passengers} onChange={(e) => set('passengers', e.target.value)} maxLength={120} autoComplete="off"
            placeholder="여럿이면 쉼표로" />
        </label>
        <label className={styles.wide}>
          좌석 등급
          <input value={draft.seatClass} onChange={(e) => set('seatClass', e.target.value)} maxLength={30} list="seat-classes"
            placeholder={draft.kind === 'flight' ? '예: 이코노미' : '예: 일반실'} />
          <datalist id="seat-classes">
            {(draft.kind === 'flight' ? ['이코노미', '프리미엄 이코노미', '비즈니스', '퍼스트'] : draft.kind === 'train' ? ['일반실', '특실', '우등실', '입석', '자유석'] : ['일반', '우등', '프리미엄'])
              .map((c) => <option key={c} value={c} />)}
          </datalist>
        </label>
        <div className={`${styles.wide} ${styles.seats}`}>
          {draft.seats.map((s, i) => (
            <div key={i} className={styles.seatRow}>
              {i === 0 ? (
                <span className={styles.seatFrom}>출발부터</span>
              ) : (
                <input value={s.from ?? ''} onChange={(e) => setSeat(i, { from: e.target.value })} maxLength={40}
                  placeholder={`어디부터(${L.place})`} aria-label={`${i + 1}번째 좌석: 어디부터`} list="transport-stops" />
              )}
              {draft.kind === 'train' && (
                <input value={s.car ?? ''} onChange={(e) => setSeat(i, { car: e.target.value })} maxLength={6}
                  inputMode="numeric" placeholder="호차" aria-label={`${i + 1}번째 좌석: 호차`} className={styles.seatCar} />
              )}
              <input value={s.seat ?? ''} onChange={(e) => setSeat(i, { seat: e.target.value })} maxLength={12}
                placeholder="좌석" aria-label={`${i + 1}번째 좌석: 좌석 번호`} className={styles.seatNo} />
              {i > 0 && (
                <button type="button" className={styles.iconBtn} title="이 좌석 빼기" aria-label={`${i + 1}번째 좌석 빼기`}
                  onClick={() => set('seats', draft.seats.filter((_, j) => j !== i))}>
                  <Icon name="x" />
                </button>
              )}
            </div>
          ))}
          <button type="button" className={page.btn} onClick={() => set('seats', [...draft.seats, {}])}>+ 좌석 바뀜</button>
          <datalist id="transport-stops">
            {[draft.from, ...draft.via.map((v) => v.place), draft.to].filter(Boolean).map((s, i) => <option key={`${s}-${i}`} value={s} />)}
          </datalist>
        </div>

        <h4 className={styles.group}>승차권 · 영수증</h4>
        <label>
          {L.ticket}
          <input value={draft.ticketNo} onChange={(e) => set('ticketNo', e.target.value)} maxLength={60} autoComplete="off" />
        </label>
        <label>
          예매처
          <input value={draft.site} onChange={(e) => set('site', e.target.value)} maxLength={60}
            placeholder={draft.kind === 'train' ? '예: 코레일톡' : '예: 항공사 누리집'} />
        </label>
        <div className={styles.priceRow}>
          <input inputMode="decimal" value={draft.price} onChange={(e) => set('price', e.target.value)} placeholder="결제 금액(총)" aria-label="결제 금액(총)" />
          <select value={draft.currency} onChange={(e) => set('currency', e.target.value)} aria-label="화폐">
            {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </div>
        {/* 나눠 낸 결제(예: 포인트 + 간편결제). 결제 금액을 비우면 합으로 채운다 */}
        <div className={`${styles.wide} ${styles.seats}`}>
          {draft.payments.map((p, i) => (
            <div key={i} className={styles.seatRow}>
              <input value={p.method} onChange={(e) => setPay(i, { method: e.target.value })} maxLength={40}
                placeholder="결제 수단(예: 포인트)" aria-label={`${i + 1}번째 결제 수단`} list="pay-methods" />
              <input inputMode="decimal" className={styles.seatNo} value={p.amount} onChange={(e) => setPay(i, { amount: e.target.value })}
                placeholder="금액" aria-label={`${i + 1}번째 결제 금액`} />
              <button type="button" className={styles.iconBtn} title="이 결제 빼기" aria-label={`${i + 1}번째 결제 빼기`}
                onClick={() => set('payments', draft.payments.filter((_, j) => j !== i))}>
                <Icon name="x" />
              </button>
            </div>
          ))}
          <button type="button" className={page.btn} onClick={() => set('payments', [...draft.payments, { method: '', amount: '' }])}>
            + 결제 수단
          </button>
          <datalist id="pay-methods">
            {['카드', '포인트', '카카오페이', '카카오페이 머니', '네이버페이', '토스페이', '마일리지', '현금'].map((m) => <option key={m} value={m} />)}
          </datalist>
        </div>
        <label className={styles.wide}>
          결제 일시
          <input type="datetime-local" value={draft.paidAt} onChange={(e) => set('paidAt', e.target.value)} />
        </label>
        <div className={`${styles.wide} ${styles.receipt}`}>
          <span className={styles.receiptLabel}>영수증 사진 <span className={styles.req}>(선택 · 작게 줄여 저장)</span></span>
          {draft.receipt ? (
            <div className={styles.receiptBox}>
              <AssetImg src={draft.receipt} alt="영수증" />
              <button type="button" className={page.btn} onClick={() => set('receipt', '')}>사진 빼기</button>
            </div>
          ) : (
            <label className={`${page.btn} ${styles.fileBtn}`}>
              <Icon name="image" /> {imgBusy ? '줄이는 중…' : '사진 고르기'}
              <input type="file" accept="image/*" hidden disabled={imgBusy}
                onChange={(e) => { void pickReceipt(e.target.files?.[0]); e.target.value = ''; }} />
            </label>
          )}
          {imgError && <span className={page.error}>{imgError}</span>}
        </div>
        <label className={styles.wide}>
          메모
          <textarea rows={2} value={draft.memo} onChange={(e) => set('memo', e.target.value)} maxLength={1000} />
        </label>
        <p className={`${styles.wide} ${styles.note}`}>승차권 번호 · 이용자 · 영수증은 본인만 읽는 플랜에만 저장합니다.</p>
      </div>
      <div className={page.row}>
        <button className={page.btnPrimary} disabled={busy || imgBusy}>
          {busy ? '저장 중…' : editing ? '고친 내용 저장' : '교통편 넣기'}
        </button>
        <button type="button" className={page.btn} onClick={onClose} disabled={busy}>닫기</button>
        {editing && onRemove && (
          <button type="button" className={page.btn} onClick={onRemove} disabled={busy}>교통편 지우기</button>
        )}
        {error && <span className={page.error}>{error}</span>}
      </div>
    </form>
  );
}
