import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import type { ParkingInfo, ParkingLot } from '../types/plan';
import { inSouthKorea } from '../services/geo';
import { searchPlace } from '../services/geocode';
import { openInMap } from '../services/mapApp';
import { distanceKm } from '../services/nearStation';
import type { MapApp } from '../services/settings';
import { MAP_APP_TEXT } from './Ratings';
import { lotLetter, nearParking, walkMinOf } from '../services/parking';
import { loadKrParking } from '../services/transit';
import { createBaseMap, disposeMap, textTooltip, watchSize } from './leafletBase';
import { BottomSheet } from './BottomSheet';
import { Icon } from './Icon';
import page from './Page.module.css';
import styles from './PlaceSheet.module.css';

export interface PlaceTarget {
  id: string;
  name: string;
  lat?: number;
  lng?: number;
  address?: string;
  overseas?: boolean;
  parking?: ParkingInfo;
  /** 지도 앱 단추를 눌러 왔으면 그 앱: 주차장을 먼저 보이고, 고른 곳을 이 앱으로 연다 */
  app?: MapApp;
}

type Point = { lat: number; lng: number };
const pointOf = (x: { lat?: number; lng?: number }): Point | null =>
  typeof x.lat === 'number' && typeof x.lng === 'number' ? { lat: x.lat, lng: x.lng } : null;

/**
 * 지도 아이콘을 누르면 아래에서 올라오는 서랍: 행선지 지도와 추천 주차장 A ~ Z.
 * - 대상에 주차공간이 있으면(parking.onsite) 주변 주차장은 찾지 않는다.
 * - 플랜에 적어 둔 주차장(AI 입력)이 먼저. 없으면 국내만 공공데이터에서 가까운 곳을 찾는다.
 * - 기본정보가 대중교통 여행이면 저절로 찾지 않고 단추로만.
 */
export function PlaceSheet({ target, autoParking, onClose }: { target: PlaceTarget; autoParking: boolean; onClose: () => void }) {
  const { parking } = target;
  const saved = parking?.lots ?? [];
  const onsite = !!parking?.onsite;
  const given = pointOf(target);
  const [found, setFound] = useState<Point | null>(null);
  const [placing, setPlacing] = useState(!given);
  const point = given ?? found;
  const [lots, setLots] = useState<ParkingLot[] | null>(null);
  const [state, setState] = useState<'idle' | 'loading' | 'error'>('idle');
  const [wanted, setWanted] = useState(autoParking);
  const [picked, setPicked] = useState<number | null>(null);
  const [lat, lng] = [point?.lat, point?.lng];

  // 좌표가 없으면 주소(없으면 이름)로 한 번 찾는다
  const query = (target.address || target.name).trim();
  useEffect(() => {
    if (given) return;
    let alive = true;
    searchPlace(query)
      .then((hits) => alive && hits[0] && setFound({ lat: hits[0].lat, lng: hits[0].lng }))
      .catch(() => {})
      .finally(() => alive && setPlacing(false));
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target.id]);

  const domestic = !target.overseas && lat !== undefined && lng !== undefined && inSouthKorea(lat, lng);
  const canSearch = domestic && !onsite && !saved.length;
  const search = canSearch && wanted;
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (!search || lat === undefined || lng === undefined) return;
    let alive = true;
    setState('loading');
    loadKrParking([lat, lng])
      .then((all) => {
        if (!alive) return;
        setLots(nearParking({ lat, lng }, all));
        setState('idle');
      })
      .catch((err) => {
        console.warn('[plans] 주차장 자료를 받지 못함', err);
        if (alive) setState('error');
      });
    return () => { alive = false; };
  }, [search, lat, lng, tries]);

  const shown = saved.length ? saved : canSearch ? lots ?? [] : [];

  const mapEl = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  useEffect(() => {
    if (!mapEl.current || lat === undefined || lng === undefined) return;
    const map = createBaseMap(mapEl.current, [lat, lng], 16);
    mapRef.current = map;
    layerRef.current = L.layerGroup().addTo(map);
    const unwatch = watchSize(map, mapEl.current);
    return () => {
      unwatch();
      mapRef.current = null;
      layerRef.current = null;
      disposeMap(map);
    };
  }, [lat, lng]);

  // 핀: 행선지 하나와 주차장 A ~ Z. 모두 보이게 맞춘다
  useEffect(() => {
    const [map, layer] = [mapRef.current, layerRef.current];
    if (!map || !layer || lat === undefined || lng === undefined) return;
    layer.clearLayers();
    const icon = (cls: string, text: string, size: number) => {
      const el = document.createElement('span');
      el.className = cls;
      el.textContent = text;
      return L.divIcon({ className: '', html: el, iconSize: [size, size], iconAnchor: [size / 2, size / 2] });
    };
    const pts: L.LatLngTuple[] = [[lat, lng]];
    shown.forEach((l, i) => {
      const p = pointOf(l);
      if (!p) return;
      pts.push([p.lat, p.lng]);
      L.marker([p.lat, p.lng], { icon: icon(`${styles.lotPin} ${picked === i ? styles.lotPinOn : ''}`, lotLetter(i), 26), zIndexOffset: picked === i ? 500 : 0, title: l.name })
        .on('click', () => setPicked(i))
        .addTo(layer);
    });
    L.marker([lat, lng], { icon: icon(styles.destPin, '', 22), zIndexOffset: 1000, title: target.name })
      .bindTooltip(textTooltip(target.name), { direction: 'top', offset: [0, -12] })
      .addTo(layer);
    const cur = picked !== null ? pointOf(shown[picked] ?? {}) : null;
    if (cur) map.panTo([cur.lat, cur.lng]);
    else if (pts.length > 1) map.fitBounds(L.latLngBounds(pts), { padding: [28, 28], maxZoom: 17, animate: false });
    else map.setView([lat, lng], 16, { animate: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lat, lng, lots, parking, picked]);

  const open = (x: { name: string; lat?: number; lng?: number; address?: string }) => openInMap({ name: x.name, lat: x.lat, lng: x.lng, address: x.address, overseas: target.overseas }, target.app);
  const appText = target.app && MAP_APP_TEXT[target.app];
  const titleId = `place-${target.id}`;
  const facts = (l: ParkingLot) => {
    const p = pointOf(l);
    const walk = l.walkMin ?? (p && point ? walkMinOf(distanceKm([point.lat, point.lng], [p.lat, p.lng])) : undefined);
    return [walk !== undefined ? `걸어서 약 ${walk}분` : '', l.fee, l.spots ? `${l.spots}면` : '', l.hours].filter(Boolean).join(' · ');
  };

  return (
    <BottomSheet
      labelledBy={titleId}
      resetKey={titleId}
      startFull
      onClose={onClose}
      head={
        <div className={styles.head}>
          <h3 id={titleId} className={styles.title}>{target.name}</h3>
          <button type="button" className={`${page.btn} ${styles.appBtn}`} onClick={() => open(point ? { ...target, ...point } : target)}>{appText ? '목적지로 열기' : '지도 앱'}</button>
          <button type="button" className="cg-icon-btn" title="닫기" aria-label="지도 서랍 닫기" onClick={onClose}><Icon name="x" /></button>
        </div>
      }
    >
      {appText && <p className={styles.appGuide}>차를 댈 곳을 고르면 {appText} 지도로 엽니다.</p>}
      {point ? (
        // 지도를 끄는 손짓이 서랍을 움직이지 않게
        <div className={styles.map} ref={mapEl} onPointerDown={(e) => e.stopPropagation()} aria-label={`${target.name} 지도`} />
      ) : (
        <p className={page.muted}>{placing ? '위치를 찾는 중…' : '위치를 찾지 못했습니다. 일정을 고쳐 주소나 지도 위치를 넣어 주세요.'}</p>
      )}
      <section className={styles.parking} aria-label="주차장" aria-live="polite">
        {onsite && <p className={styles.onsite}><b>주차공간 있음</b>{parking?.note ? ` · ${parking.note}` : ' · 이곳에 주차할 수 있습니다'}</p>}
        {!onsite && parking?.note && <p className={page.muted}>{parking.note}</p>}
        {shown.length > 0 && (
          <>
            <h4 className={styles.subTitle}>{saved.length ? '추천 주차장' : '가까운 주차장'}</h4>
            <ol className={styles.lots}>
              {shown.map((l, i) => (
                <li key={`${l.name}-${i}`} className={`${styles.lot} ${picked === i ? styles.lotOn : ''}`}>
                  <button type="button" className={styles.lotMain} aria-pressed={picked === i} onClick={() => setPicked(picked === i ? null : i)}>
                    <span className={styles.letter}>{lotLetter(i)}</span>
                    <span className={styles.lotText}>
                      <span className={styles.lotName}>{l.name}</span>
                      <span className={styles.lotFacts}>{facts(l)}</span>
                      {l.memo && <span className={styles.lotFacts}>{l.memo}</span>}
                    </span>
                  </button>
                  {appText
                    ? <button type="button" className={`${page.btn} ${styles.appBtn}`} aria-label={`${l.name} ${appText} 지도로 열기`} onClick={() => open(l)}>{appText}</button>
                    : <button type="button" className="cg-icon-btn" title="지도 앱으로 열기" aria-label={`${l.name} 지도 앱으로 열기`} onClick={() => open(l)}><Icon name="pin" /></button>}
                </li>
              ))}
            </ol>
            {!saved.length && <p className={styles.note}>전국주차장정보표준데이터 기준입니다. 요금과 운영시간은 가기 전에 확인해 주세요.</p>}
          </>
        )}
        {canSearch && !wanted && <button type="button" className={page.btn} onClick={() => setWanted(true)}>주변 주차장 찾기</button>}
        {search && state === 'loading' && <p className={page.muted}>주변 주차장을 찾는 중…</p>}
        {search && state === 'error' && (
          <p className={page.muted}>주차장 자료를 받지 못했습니다. <button type="button" className={page.btn} onClick={() => setTries((n) => n + 1)}>다시 받기</button></p>
        )}
        {search && state === 'idle' && lots && !lots.length && <p className={page.muted}>1.5km 안에 등록된 주차장이 없습니다.</p>}
        {!onsite && !saved.length && point && !domestic && autoParking && <p className={page.muted}>해외 주차장은 플랜에 적어 둔 것만 보입니다.</p>}
      </section>
    </BottomSheet>
  );
}
