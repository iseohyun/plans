import { createPlanFromData } from '../services/planStore';
import { sampleTrip } from '../services/sampleTrip';
import { addDays, todayStr, type Plan } from '../types/plan';
import page from './Page.module.css';

const AREA = { 경복궁: '종로', '인사동 점심': '인사동', '북촌 한옥마을': '북촌', '남산서울타워 야경': '남산', 창덕궁: '종로', '광장시장 점심': '종로', 서울숲: '성수', '한강 공연(예시)': '여의도', '홍대 거리': '홍대', 명동: '명동' };

/** 시제품에서만: 오늘이 둘째 날인 서울 여행과 앞뒤 여행 열넷을 이 기기에 넣는다 */
async function addSamples() {
  const today = todayStr();
  const names = Object.keys(AREA) as (keyof typeof AREA)[];
  // sampleTrip은 오늘 뒤의 목요일부터 잡으므로 날짜를 옮긴다
  const t = sampleTrip();
  const from = t.entries[0].date;
  const day = (d: string) => addDays(today, Math.round((Date.parse(d) - Date.parse(from)) / 86_400_000) - 1);
  await createPlanFromData('', {
    id: 'plan-demo-seoul',
    title: '예시 · 서울 사흘',
    basics: { text: '대중교통 · 어른 2명' },
    entries: t.entries.map((e, i) => ({
      ...e, date: day(e.date), name: names[i], place: names[i], area: AREA[names[i]], memo: undefined, links: undefined, details: undefined, alternatives: undefined,
      move: e.move && { ...e.move, by: e.move.mode === 'walk' ? '도보' : '지하철' },
    })),
    stays: t.stays.map((s) => ({ ...s, name: '숙소(예시)', memo: undefined, checkIn: day(s.checkIn), checkOut: day(s.checkOut), visits: s.visits?.map((v) => ({ ...v, date: day(v.date) })) })),
  });
  const at = (regionCode: string, lat: number, lng: number, area: string) => ({ scope: 'domestic' as const, regionCode, lat, lng, area });
  const d = (n: number) => addDays(today, n);
  const entries: Record<string, Plan['entries']> = {
    busan: [
      { id: 'b1', date: d(40), time: '11:00', name: '해운대', place: '해운대', ...at('21', 35.1587, 129.1604, '해운대') },
      { id: 'b2', date: d(40), time: '18:00', name: '광안리 야경', place: '광안리', ...at('21', 35.1532, 129.1186, '광안리') },
      { id: 'b3', date: d(41), time: '10:00', name: '감천문화마을', place: '감천문화마을', ...at('21', 35.0975, 129.0106, '감천') },
      { id: 'b4', date: d(41), time: '13:00', name: '자갈치시장', place: '자갈치시장', ...at('21', 35.0966, 129.0307, '남포동') },
    ],
    jeju: [
      { id: 'j1', date: d(-90), time: '09:00', name: '성산일출봉', place: '성산일출봉', ...at('39', 33.458, 126.9425, '성산') },
      { id: 'j2', date: d(-90), time: '15:00', name: '정방폭포', place: '정방폭포', ...at('39', 33.2449, 126.5718, '서귀포') },
      { id: 'j3', date: d(-89), time: '11:00', name: '협재해수욕장', place: '협재', ...at('39', 33.394, 126.2396, '협재') },
    ],
  };
  await createPlanFromData('', { id: 'plan-demo-busan', title: '예시 · 부산 바다', entries: entries.busan });
  await createPlanFromData('', { id: 'plan-demo-jeju', title: '예시 · 제주 한 바퀴', entries: entries.jeju });
  // 목록이 한 화면을 넘을 때(굴리기 · 찾기 · 보던 자리)를 보려는 것. [이름, 며칠 뒤, 날마다 들르는 곳]
  const more: [string, number, string[]][] = [
    ['강릉 겨울 바다', 16, ['안목해변', '경포', '정동진']], ['전주 먹거리', 65, ['한옥마을', '남부시장']], ['경주 벚꽃', 92, ['대릉원', '보문단지', '불국사']],
    ['여수 밤바다', 128, ['오동도', '돌산', '낭만포차거리']], ['담양 대나무숲', 150, ['죽녹원', '메타세쿼이아길']], ['속초 설악산', -35, ['설악동', '속초중앙시장']],
    ['통영 섬 여행', -62, ['동피랑', '미륵산', '한산도']], ['안동 하회마을', -120, ['하회마을', '월영교']], ['단양 패러글라이딩', -155, ['도담삼봉', '양방산']],
    ['순천만 갈대', -190, ['순천만습지', '국가정원', '낙안읍성']], ['남해 드라이브', -230, ['독일마을', '다랭이마을']], ['춘천 당일치기', -260, ['남이섬', '소양강']],
  ];
  for (const [i, [title, from, stops]] of more.entries()) {
    await createPlanFromData('', {
      id: `plan-demo-more${i}`, title: `예시 · ${title}`,
      entries: stops.map((name, k) => ({ id: `m${i}-${k}`, date: d(from + Math.floor(k / 2)), time: `${10 + (k % 2) * 4}:00`, name, place: name })),
    });
  }
}

export function ProtoSampleButton() {
  return <button type="button" className={page.btnPrimary} style={{ minHeight: 44, justifyContent: 'center' }} onClick={() => void addSamples()}>예시 일정 넣기 (시제품)</button>;
}
